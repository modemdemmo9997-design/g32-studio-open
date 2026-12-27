// วาดไอคอน (สี่เหลี่ยมมนสีดำ + สามเหลี่ยมเล่น) โดยไม่พึ่งไลบรารีภาพ
const fs = require('fs'), zlib = require('zlib'), path = require('path');
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0); body.copy(out, 4);
  let c = 0xffffffff;
  for (const b of body) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  out.writeUInt32BE((c ^ 0xffffffff) >>> 0, body.length + 4);
  return out;
}
function png(w, h, pixel) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(pixel(x, y), y * (w * 4 + 1) + 1 + x * 4);
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const inSquare = (u, v) => { const r = .24, dx = Math.max(r - u, u - (1 - r), 0), dy = Math.max(r - v, v - (1 - r), 0); return u >= 0 && u <= 1 && v >= 0 && v <= 1 && dx * dx + dy * dy <= r * r; };
const inPlay = (u, v) => u >= .38 && u <= .71 && Math.abs(v - .5) <= (.71 - u) * .606;
// box คือขนาดของสี่เหลี่ยมเทียบกับด้านสั้นของภาพ
function mark(w, h, box, background) {
  const side = Math.min(w, h) * box, x0 = (w - side) / 2, y0 = (h - side) / 2, bg = background ? 255 : 0;
  return png(w, h, (x, y) => {
    if (x + 1 < x0 || x > x0 + side || y + 1 < y0 || y > y0 + side) return [bg, bg, bg, bg];
    let dark = 0, light = 0;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const u = (x + (i + .5) / 4 - x0) / side, v = (y + (j + .5) / 4 - y0) / side;
      if (inPlay(u, v)) light++; else if (inSquare(u, v)) dark++;
    }
    const cover = (dark + light) / 16;
    if (background) { const c = Math.round(255 * (1 - cover) + (light * 255 + dark * 17) / 16); return [c, c, c, 255]; }
    const c = cover ? Math.round((light * 255 + dark * 17) / (dark + light)) : 0;
    return [c, c, c, Math.round(255 * cover)];
  });
}
fs.mkdirSync('build', { recursive: true });
fs.writeFileSync('build/icon.png', mark(512, 512, .92));
fs.writeFileSync('www/logo.png', mark(256, 256, 1));

const res = 'android/app/src/main/res';
if (fs.existsSync(res)) {
  for (const [dpi, size] of Object.entries({ mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 })) {
    for (const name of ['ic_launcher', 'ic_launcher_round']) fs.writeFileSync(`${res}/mipmap-${dpi}/${name}.png`, mark(size, size, .92));
    fs.writeFileSync(`${res}/mipmap-${dpi}/ic_launcher_foreground.png`, mark(size * 108 / 48, size * 108 / 48, .5));
  }
  fs.rmSync(`${res}/mipmap-anydpi-v26`, { recursive: true, force: true });
  for (const dir of fs.readdirSync(res)) {
    const file = path.join(res, dir, 'splash.png');
    if (!fs.existsSync(file)) continue;
    const old = fs.readFileSync(file);
    fs.writeFileSync(file, mark(old.readUInt32BE(16), old.readUInt32BE(20), .22, true));
  }
}
