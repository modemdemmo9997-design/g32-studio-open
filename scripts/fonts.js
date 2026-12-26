const fs = require('fs');
fs.mkdirSync('www/fonts', { recursive: true });
for (const s of ['thai', 'latin']) for (const w of [400, 600, 700])
  fs.copyFileSync(`node_modules/@fontsource/ibm-plex-sans-thai/files/ibm-plex-sans-thai-${s}-${w}-normal.woff2`, `www/fonts/${s}-${w}.woff2`);
