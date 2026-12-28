// ทดสอบ APK บนอีมูเลเตอร์ (รันใน GitHub Actions)
const { _android } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

(async () => {
  fs.mkdirSync('shots', { recursive: true });
  const [device] = await _android.devices();
  await device.shell('am start -n com.g32.studio/.MainActivity');
  const page = await (await device.webView({ pkg: 'com.g32.studio' }, { timeout: 120000 })).page();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => console.log('[app]', m.type(), m.text()));
  const shot = name => device.screenshot({ path: `shots/${name}` });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  // อีมูเลเตอร์บน CI มักมีกล่อง "Pixel Launcher isn't responding" มาบังกล่องยืนยันของแอป
  const closeSystemDialog = () => device.tap({ text: 'Wait' }, { timeout: 4000 }).catch(() => { });
  await device.shell('am force-stop com.google.android.apps.nexuslauncher');
  try {
    await page.waitForSelector('#splash', { state: 'detached', timeout: 120000 });
    await shot('1-home.png');
    await page.click('[data-new="9:16"]');
    await wait(1000);
    await shot('2-editor-empty.png');
    const name = await page.evaluate(() => downloadLink('http://10.0.2.2:8000/test.mp4').then(m => m.name));
    console.log('downloaded', name);
    await wait(1500);
    await shot('3-downloaded.png');
    await page.click('#aiBtn');
    await wait(500);
    await shot('4-chat.png');
    await page.click('#chat .close');
    const lines = await page.evaluate(async () => {
      await downloadLink('http://10.0.2.2:8000/speech.mp4');
      return (await transcribe(S.clips[S.clips.length - 1], 'local')).map(x => x.text);
    });
    console.log('subtitles', lines);
    assert(lines.length, 'no subtitles');
    await shot('5-subtitles.png');
    // เทอร์มินัล: กดปุ่ม "เปิดใช้" ในกล่องของระบบจริง
    await page.evaluate(() => document.querySelector('#termBtn').click());
    await page.click('#termEnable');
    await wait(2000);
    await shot('6-terminal-confirm.png');
    await closeSystemDialog();
    await device.tap({ text: 'เปิดใช้' });
    await page.waitForSelector('#termOn', { state: 'visible', timeout: 20000 });
    const term = await page.evaluate(async () => (await runCommand('echo สวัสดี; ffmpeg -version | head -1; yt-dlp --version')).output);
    console.log('terminal', term);
    assert(term.includes('สวัสดี') && term.includes('ffmpeg version') && /\d{4}\.\d\d/.test(term), 'terminal: ' + term);
    await wait(500);
    await shot('6-terminal.png');
    await page.click('#termClose');

    // เสียงพากย์และเพลงจากคอม: มือถือจำลองต่อเซิร์ฟเวอร์บนเครื่องแม่ผ่าน http (10.0.2.2)
    const audio = spawn('python3', ['-u', 'tests/fake_audio/run.py'], { stdio: 'inherit' });
    try {
      const tokenFile = path.join(os.homedir(), '.g32_audio_token');
      for (let i = 0; i < 50 && !fs.existsSync(tokenFile); i++) await wait(200);
      await wait(1500);
      const made = await page.evaluate(async token => {
        localStorage.setItem('g32-aud-engine', 'local'); localStorage.setItem('g32-aud-url', 'http://10.0.2.2:8808'); localStorage.setItem('g32-aud-token', token);
        const voice = (await runTool(TOOLS, 'generate_voiceover', { text: 'สวัสดีครับ' })).data;
        const song = (await runTool(TOOLS, 'generate_music', { prompt: 'calm' })).data;
        return { voice, song };
      }, fs.readFileSync(tokenFile, 'utf8').trim());
      console.log('audio', JSON.stringify(made));
      assert(made.voice.type === 'audio' && Math.abs(made.voice.duration - 2) < .2 && made.song.type === 'audio', 'audio from computer ' + JSON.stringify(made));
      await page.evaluate(() => openAudio('music'));
      await wait(800);
      await shot('6-audio-window.png');
      await page.click('#audClose');
    } finally { audio.kill(); }

    page.evaluate(() => exportVideo()).catch(e => console.log('export', e.message));
    await wait(30000);
    await shot('6-share.png');
    await device.shell('input keyevent 4');
    await wait(2000);
    // สามธีมและโหมดแต่งรูปบนจอมือถือ
    for (const look of ['b', 'c', 'a']) { await page.evaluate(l => setLook(l), look); await wait(500); await shot(`7-look-${look}.png`); }
    const photo = await page.evaluate(async () => {
      const c = document.createElement('canvas'); c.width = 1600; c.height = 1200;
      const g = c.getContext('2d'); g.fillStyle = '#00ff00'; g.fillRect(0, 0, 1600, 1200); g.fillStyle = '#c02020'; g.fillRect(500, 300, 600, 600);
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      await newPhoto(new File([blob], 'photo.png', { type: 'image/png' }));
      await runTool(TOOLS, 'update_clip', { clip_id: S.clips[0].id, green_screen: '#00ff00' });
      await new Promise(r => setTimeout(r, 800));
      const at = (x, y) => [...ctx.getImageData(canvas.width * x, canvas.height * y, 1, 1).data].slice(0, 3);
      return { background: at(.1, .1), subject: at(.5, .5) };
    });
    console.log('photo', JSON.stringify(photo));
    assert(photo.background[1] < 40 && photo.subject[0] > 150, 'green screen on device ' + JSON.stringify(photo));
    await shot('8-photo.png');
    await page.evaluate(() => document.querySelector('#homeBtn').click());
    await wait(1500);
    await shot('9-home-projects.png');
    assert(!errors.length, errors.join('\n'));
    console.log('ALL OK');
  } catch (e) {
    await shot('failed.png').catch(() => { });
    throw e;
  } finally {
    await device.close();
  }
// ตัวช่วย Android ของ Playwright ค้าง process ไว้หลังปิด จึงต้องสั่งจบเอง
})().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
