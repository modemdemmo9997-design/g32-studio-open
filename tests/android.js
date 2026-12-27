// ทดสอบ APK บนอีมูเลเตอร์ (รันใน GitHub Actions)
const { _android } = require('playwright');
const assert = require('assert');
const fs = require('fs');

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

    page.evaluate(() => exportVideo()).catch(e => console.log('export', e.message));
    await wait(30000);
    await shot('6-share.png');
    await device.shell('input keyevent 4');
    await wait(2000);
    await page.evaluate(() => document.querySelector('#homeBtn').click());
    await wait(1500);
    await shot('7-home-projects.png');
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
