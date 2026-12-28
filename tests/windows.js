// ทดสอบแอป Windows ที่ build แล้ว (รันใน GitHub Actions)
const { _electron } = require('playwright');
const { execFileSync, spawn } = require('child_process');
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ffmpeg = path.resolve('bin/ffmpeg.exe');
const media = path.resolve('media'), shots = path.resolve('shots');
for (const d of [media, shots]) fs.mkdirSync(d, { recursive: true });
const make = args => execFileSync(ffmpeg, ['-y', '-v', 'error', ...args]);
const wavPath = path.join(media, 'thai.wav');
const clip = path.join(media, 'test.mp4'), speech = path.join(media, 'speech.mp4');
make(['-f', 'lavfi', '-i', 'testsrc2=s=720x1280:d=3', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', clip]);
const photo = path.join(media, 'photo.jpg');
make(['-f', 'lavfi', '-i', 'testsrc2=s=1600x1200', '-frames:v', '1', photo]);
make(['-f', 'lavfi', '-i', 'color=c=navy:s=720x1280', '-i', wavPath, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', speech]);

(async () => {
  const server = http.createServer((req, res) => { const data = fs.readFileSync(clip); res.writeHead(200, { 'content-type': 'video/mp4', 'content-length': data.length }); res.end(req.method === 'HEAD' ? undefined : data); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const app = await _electron.launch({ executablePath: path.resolve('dist/win-unpacked/G32 Studio.exe') });
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => console.log('[app]', m.type(), m.text()));
  const shot = name => page.screenshot({ path: path.join(shots, name) });
  try {
    await page.waitForSelector('#splash', { state: 'detached', timeout: 60000 });
    await shot('1-home.png');
    await page.click('[data-new="9:16"]');
    await page.setInputFiles('#file', clip);
    await page.waitForSelector('.clip.video');

    await page.click('#keyBtn');
    await page.check('#mcpOn');
    await page.waitForSelector('#mcpInfo', { state: 'visible' });
    const url = await page.textContent('#mcpUrl');
    await shot('2-settings.png');
    await page.click('#settingsNo');

    let id = 0;
    const post = (body, headers = {}, to = url) => fetch(to, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    const rpc = async (method, params) => (await (await post({ jsonrpc: '2.0', id: ++id, method, params })).json());
    const tool = async (name, args = {}) => {
      const r = await rpc('tools/call', { name, arguments: args });
      assert(r.result && !r.result.isError, `${name}: ${JSON.stringify(r).slice(0, 500)}`);
      console.log('ok', name, r.result.content[0].text.slice(0, 200));
      return r.result.content;
    };
    assert((await post({}, { origin: 'http://example.com' })).status === 403, 'origin must be refused');
    assert((await post({}, {}, url.slice(0, -4) + 'zzzz')).status === 401, 'wrong token must be refused');
    assert((await rpc('initialize', { protocolVersion: '2025-06-18' })).result.serverInfo.name === 'g32-studio');
    const tools = (await rpc('tools/list')).result.tools;
    assert(tools.length >= 18, 'tools ' + tools.length);
    await tool('add_text', { text: 'สวัสดี G32 ทดสอบภาษาไทย', start: 0, duration: 2.5, y: 0.25 });
    const frames = await tool('view_timeline', { times: [1] });
    fs.writeFileSync(path.join(shots, '3-frame.jpg'), Buffer.from(frames[1].data, 'base64'));
    await shot('4-editor.png');
    await page.click('#aiBtn');
    await shot('5-chat.png');
    await page.click('#aiBtn');

    const saved = JSON.parse((await tool('export_video'))[0].text).saved;
    assert(fs.statSync(saved).size > 20000, 'export too small');
    try { execFileSync(ffmpeg, ['-hide_banner', '-i', saved], { stdio: 'pipe' }); } catch (e) { console.log(String(e.stderr)); }

    const link = JSON.parse((await tool('download_link', { url: `http://127.0.0.1:${server.address().port}/test.mp4` }))[0].text);
    assert(link.duration > 2, 'downloaded clip');

    await tool('new_project', { name: 'ทดสอบซับ', ratio: '9:16' });
    await page.setInputFiles('#file', speech);
    await page.waitForSelector('.clip.video');
    const info = JSON.parse((await tool('get_project'))[0].text);
    await tool('make_subtitles', { clip_id: info.clips[0].id, engine: 'local' });
    await shot('6-subtitles.png');

    // เทอร์มินัล: เปิดและคำสั่งจาก AI ต้องผ่านกล่องยืนยันของระบบ (กดแทนในการทดสอบ)
    const answer = n => app.evaluate(({ dialog }, n) => { dialog.showMessageBox = async () => ({ response: n }); }, n);
    const ai = () => page.evaluate(() => runTool(TOOLS, 'run_command', { command: 'echo from-ai' }, 'Claude').then(x => x.data.output, e => e.message));
    await page.click('#termBtn');
    await answer(1);
    await page.click('#termEnable');
    await page.waitForSelector('#termOn', { state: 'visible' });
    await page.fill('#termIn', 'echo สวัสดี; ffmpeg -version | Select-Object -First 1');
    await page.click('#termRun');
    await page.waitForFunction(() => !termBusy && $('#termOut').textContent.includes('ffmpeg version'), null, { timeout: 60000 });
    assert((await page.textContent('#termOut')).includes('สวัสดี'), 'thai output');
    assert((await ai()).includes('ยังไม่ได้อนุญาต'), 'ai blocked by default');
    await page.check('#termAi');
    await page.waitForFunction(() => termState.ai);
    await answer(0);
    assert((await ai()).includes('ไม่อนุญาต'), 'ai command refused');
    await answer(1);
    assert((await ai()).includes('from-ai'), 'ai command approved');
    await shot('7-terminal.png');
    await page.click('#termClose');
    assert(!(await rpc('tools/list')).result.tools.some(t => t.name === 'run_command'), 'terminal must not be on local MCP');

    // ประวัติ AI
    await page.click('#aiBtn');
    await page.click('#actBtn');
    assert(await page.locator('#actList details').count() > 3, 'activity log');
    await shot('8-activity.png');
    await page.click('#actClose');
    await page.click('#aiBtn');

    // เครื่องมือตัดต่อ: ค่าที่ปรับต้องมีผลกับภาพจริง
    await tool('new_project', { name: 'เครื่องมือตัดต่อ', ratio: '9:16' });
    await page.setInputFiles('#file', clip);
    await page.waitForSelector('.clip.video');
    const vid = JSON.parse((await tool('get_project'))[0].text).clips[0].id;
    const middle = () => page.evaluate(() => [...ctx.getImageData(canvas.width / 4, canvas.height / 2, 1, 1).data].slice(0, 3));
    await tool('update_clip', { clip_id: vid, saturation: 0, effect: 'vignette' });
    await page.evaluate(() => seek(1));
    await page.waitForTimeout(600);
    const grey = await middle();
    assert(Math.max(...grey) - Math.min(...grey) < 12, 'black and white ' + grey);
    await tool('freeze_frame', { at: 1, seconds: 1 });
    await tool('detach_audio', { clip_id: vid });
    const made = JSON.parse((await tool('get_project'))[0].text).clips;
    assert(made.length === 4, 'clips after freeze and detach ' + made.length);
    for (const look of ['b', 'c', 'a']) { await page.evaluate(l => setLook(l), look); await shot(`9-look-${look}.png`); }

    // เสียงพากย์และเพลงจากคอม: เปิดเซิร์ฟเวอร์ตัวจริง ใช้โมเดลปลอมเพราะ CI ไม่มีการ์ดจอ
    const audio = spawn(process.platform === 'win32' ? 'python' : 'python3', ['-u', 'tests/fake_audio/run.py'], { stdio: 'inherit' });
    try {
      const tokenFile = path.join(os.homedir(), '.g32_audio_token');
      for (let i = 0; i < 50 && !fs.existsSync(tokenFile); i++) await page.waitForTimeout(200);
      await page.waitForTimeout(1500);
      await page.evaluate(token => { localStorage.setItem('g32-aud-engine', 'local'); localStorage.setItem('g32-aud-url', 'http://127.0.0.1:8808'); localStorage.setItem('g32-aud-token', token); }, fs.readFileSync(tokenFile, 'utf8').trim());
      const voice = JSON.parse((await tool('generate_voiceover', { text: 'สวัสดีครับ' }))[0].text);
      assert(voice.type === 'audio' && Math.abs(voice.duration - 2) < 0.2, 'local voice ' + JSON.stringify(voice));
      const song = JSON.parse((await tool('generate_music', { prompt: 'calm' }))[0].text);
      assert(song.type === 'audio' && song.duration > 1, 'local music ' + JSON.stringify(song));
      await page.click('footer [data-tab="sound"]');
      await page.click('#dock [data-act="voice"]');
      await shot('9-audio-window.png');
      await page.click('#audClose');
    } finally { audio.kill(); }

    // โหมดแต่งรูป
    await page.click('#homeBtn');
    await page.setInputFiles('#photoFile', photo);
    await page.waitForFunction(() => S.photo && S.clips.length === 1);
    await page.click('footer [data-tab="text"]');
    await page.click('#addText');
    await shot('10-photo.png');
    await page.click('#export');
    await page.click('#exportGo');
    await page.waitForFunction(() => $('#toast').textContent.includes('บันทึกแล้ว'), null, { timeout: 60000 });

    await page.click('#homeBtn');
    await page.waitForSelector('#projects li');
    await shot('11-home-projects.png');
    assert(!errors.length, errors.join('\n'));
    console.log('ALL OK');
  } catch (e) {
    await shot('failed.png').catch(() => { });
    throw e;
  } finally {
    await app.close();
    server.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
