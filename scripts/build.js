// เตรียมไฟล์ที่แอปต้องใช้: ฟอนต์ ตัวถอดเสียง และไอคอน
const fs = require('fs');
require('./fonts.js');
require('esbuild').buildSync({ entryPoints: ['src/stt-worker.js'], bundle: true, format: 'esm', platform: 'browser', minify: true, outfile: 'www/stt-worker.js', logLevel: 'warning' });
fs.mkdirSync('www/ort', { recursive: true });
for (const ext of ['mjs', 'wasm']) {
  const name = `ort-wasm-simd-threaded.asyncify.${ext}`;
  fs.copyFileSync(require.resolve('onnxruntime-web').replace(/[^\\/]+$/, name), `www/ort/${name}`);
}
require('./icon.js');
