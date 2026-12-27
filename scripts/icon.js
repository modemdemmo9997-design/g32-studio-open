// สร้างไอคอนและหน้าเปิดแอปทุกขนาดจากโลโก้ assets/logo.jpg ถ้าไม่มีไฟล์นี้ (เช่นรีโปที่ fork ไป) จะวาดไอคอนเริ่มต้น
const fs = require('fs'), path = require('path'), sharp = require('sharp');
const source = 'assets/logo.jpg', BACK = '#171d27';
let logo;
const svg = (size, body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${body}</svg>`);
const cut = async (size, shape) => sharp(await sharp(logo).resize(size, size).ensureAlpha().toBuffer()).composite([{ input: svg(size, shape), blend: 'dest-in' }]).png().toBuffer();
const rounded = size => cut(size, `<rect width="${size}" height="${size}" rx="${size * .15}" fill="#fff"/>`);
const onBack = async (size, scale, circle) => {
  const inner = Math.round(size * scale), r = inner / 2;
  const soft = await cut(inner, `<defs><radialGradient id="g"><stop offset=".86" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><circle cx="${r}" cy="${r}" r="${r * 1.12}" fill="url(#g)"/>`);
  const back = circle ? `<circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="${BACK}"/>` : '';
  return sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([...(circle ? [{ input: svg(size, back) }] : []), { input: soft, gravity: 'center' }]).png().toBuffer();
};

(async () => {
  if (!fs.existsSync(source)) return require('./icon-default.js');
  logo = await sharp(source).extract({ left: 173, top: 173, width: 678, height: 678 }).png().toBuffer();
  fs.mkdirSync('build', { recursive: true });
  fs.writeFileSync('build/icon.png', await rounded(512));
  fs.writeFileSync('www/logo.png', await rounded(256));
  const res = 'android/app/src/main/res';
  if (!fs.existsSync(res)) return;
  for (const [dpi, size] of Object.entries({ mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 })) {
    fs.writeFileSync(`${res}/mipmap-${dpi}/ic_launcher.png`, await rounded(size));
    fs.writeFileSync(`${res}/mipmap-${dpi}/ic_launcher_round.png`, await onBack(size, .86, true));
    fs.writeFileSync(`${res}/mipmap-${dpi}/ic_launcher_foreground.png`, await onBack(size * 108 / 48, .64));
  }
  const xml = '<?xml version="1.0" encoding="utf-8"?>\n';
  for (const name of ['ic_launcher', 'ic_launcher_round'])
    fs.writeFileSync(`${res}/mipmap-anydpi-v26/${name}.xml`, `${xml}<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n  <background android:drawable="@color/ic_launcher_background"/>\n  <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n</adaptive-icon>\n`);
  fs.writeFileSync(`${res}/values/ic_launcher_background.xml`, `${xml}<resources><color name="ic_launcher_background">${BACK}</color></resources>\n`);
  for (const dir of fs.readdirSync(res)) fs.rmSync(path.join(res, dir, 'splash.png'), { force: true });
  fs.mkdirSync(`${res}/drawable-nodpi`, { recursive: true });
  fs.writeFileSync(`${res}/drawable-nodpi/g32_logo.png`, await rounded(384));
  fs.writeFileSync(`${res}/drawable/splash.xml`, `${xml}<layer-list xmlns:android="http://schemas.android.com/apk/res/android">\n  <item android:drawable="@android:color/white"/>\n  <item><bitmap android:gravity="center" android:src="@drawable/g32_logo"/></item>\n</layer-list>\n`);
})().catch(e => { console.error(e); process.exit(1); });
