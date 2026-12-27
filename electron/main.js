const { app, BrowserWindow, ipcMain, net, protocol, shell } = require('electron');
const { execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
if (!app.requestSingleInstanceLock()) app.exit(0);

const root = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.woff2': 'font/woff2' };
const bin = name => app.isPackaged ? path.join(process.resourcesPath, 'bin', name) : path.join(__dirname, '..', 'bin', name);
let win = null, ready;
const rendererReady = new Promise(res => ready = res);

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => {
  protocol.handle('app', async req => {
    const file = path.join(root, decodeURIComponent(new URL(req.url).pathname));
    if (!file.startsWith(root + path.sep)) return new Response('', { status: 404 });
    const headers = { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' };
    // บนคอมมีเทอร์มินัล จึงห้ามสคริปต์ที่แทรกในหน้าโดยตรง
    if (file.endsWith('index.html')) headers['content-security-policy'] = "script-src 'self' 'wasm-unsafe-eval' blob:; object-src 'none'; base-uri 'none'";
    try { return new Response(await fs.promises.readFile(file), { headers }); }
    catch (e) { return new Response('', { status: 404 }); }
  });
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 420, minHeight: 560, show: false, backgroundColor: '#ffffff', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false }
  });
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => app.quit());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.loadURL('app://g32/index.html');
  applyMcp(readConfig());
});
app.on('window-all-closed', () => app.quit());
require('./terminal.js')(() => win, path.dirname(bin('ffmpeg.exe')));

/* ---------- โหลดคลิปจากลิงก์ ---------- */
ipcMain.handle('download', async (_e, url) => {
  if (!/^https?:\/\/\S+$/.test(url)) throw new Error('ลิงก์ไม่ถูกต้อง');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'g32-'));
  try {
    await new Promise((res, rej) => execFile(bin('yt-dlp.exe'),
      ['--no-playlist', '-f', 'bv*[height<=1920]+ba/b', '-S', 'vcodec:h264,acodec:aac', '--merge-output-format', 'mp4',
        '--ffmpeg-location', bin('ffmpeg.exe'), '--js-runtimes', `node:${process.execPath}`, '-o', path.join(dir, 'clip.%(ext)s'), '--', url],
      { maxBuffer: 1 << 25, timeout: 600000, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } },
      (err, _out, stderr) => err ? rej(new Error(String(stderr).slice(-300) || err.message)) : res()));
    const name = fs.readdirSync(dir)[0];
    if (!name) throw new Error('ไม่ได้ไฟล์กลับมา');
    return { name, data: fs.readFileSync(path.join(dir, name)) };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/* ---------- บันทึกไฟล์ส่งออก ---------- */
ipcMain.handle('save', (_e, name, data) => {
  const file = path.join(app.getPath('downloads'), path.basename(name));
  fs.writeFileSync(file, Buffer.from(data));
  shell.showItemInFolder(file);
  return file;
});

/* ---------- เรียกบริการ MCP ภายนอก (เลี่ยง CORS) ---------- */
ipcMain.handle('http', async (_e, { url, method, headers, body }) => {
  if (!/^https?:\/\//.test(url)) throw new Error('ลิงก์ไม่ถูกต้อง');
  const res = await net.fetch(url, { method, headers, body, signal: AbortSignal.timeout(120000) });
  return { status: res.status, headers: Object.fromEntries(res.headers), text: await res.text() };
});

/* ---------- MCP server: ให้ AI โปรแกรมอื่นสั่งตัดต่อ ---------- */
const configFile = () => path.join(app.getPath('userData'), 'mcp.json');
function readConfig() {
  try { return JSON.parse(fs.readFileSync(configFile(), 'utf8')); }
  catch (e) { return { enabled: false, port: 8732, token: crypto.randomBytes(24).toString('hex') }; }
}
const urlOf = c => `http://127.0.0.1:${c.port}/mcp/${c.token}`;
let server = null;
function applyMcp(config) {
  if (server) { server.close(); server.closeAllConnections(); server = null; }
  if (!config.enabled) return Promise.resolve();
  return new Promise((res, rej) => {
    const s = http.createServer((req, out) => serve(config, req, out));
    s.once('error', rej);
    s.listen(config.port, '127.0.0.1', () => { server = s; res(); });
  }).catch(e => console.error('MCP:', e.message));
}
ipcMain.handle('mcp', async (_e, enabled) => {
  const config = readConfig();
  if (enabled !== undefined) {
    config.enabled = !!enabled;
    fs.writeFileSync(configFile(), JSON.stringify(config));
    await applyMcp(config);
    if (config.enabled && !server) throw new Error(`เปิดพอร์ต ${config.port} ไม่ได้`);
  }
  return { enabled: config.enabled, port: config.port, url: urlOf(config) };
});

const digest = v => crypto.createHash('sha256').update(v).digest();
const same = (a, b) => crypto.timingSafeEqual(digest(a), digest(b));
function serve(config, req, out) {
  const send = (status, body) => { out.writeHead(status, body ? { 'content-type': 'application/json' } : {}); out.end(body && JSON.stringify(body)); };
  // หน้าเว็บในเบราว์เซอร์จะส่ง Origin มาเสมอ จึงปฏิเสธทั้งหมด
  if (req.headers.origin) return send(403);
  const given = req.url.startsWith('/mcp/') ? req.url.slice(5) : String(req.headers.authorization || '').replace(/^Bearer /, '');
  if (!/^\/mcp(\/|$)/.test(req.url) || !same(given, config.token)) return send(401);
  if (req.method !== 'POST') return send(405);
  let text = '';
  req.on('data', d => { text += d; if (text.length > 4e6) req.destroy(); });
  req.on('end', async () => {
    let msg;
    try { msg = JSON.parse(text); } catch (e) { return send(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
    if (msg.id === undefined) return send(202);
    try { send(200, { jsonrpc: '2.0', id: msg.id, result: await handle(msg) }); }
    catch (e) { send(200, { jsonrpc: '2.0', id: msg.id, error: { code: e.code || -32603, message: e.message } }); }
  });
}
let queue = Promise.resolve();
async function handle({ method, params }) {
  if (method === 'initialize') return { protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'g32-studio', version: app.getVersion() }, instructions: 'Video editor. Call get_project (or new_project) first, edit, then check with view_timeline.' };
  if (method === 'ping') return {};
  if (method === 'tools/list') return { tools: await askRenderer('list') };
  if (method === 'tools/call') {
    const run = () => askRenderer('call', params);
    return queue = queue.then(run, run);
  }
  throw Object.assign(new Error('Method not found'), { code: -32601 });
}
const waiting = new Map();
let seq = 0;
async function askRenderer(method, params) {
  await rendererReady;
  return new Promise((res, rej) => {
    const id = ++seq;
    waiting.set(id, { res, rej });
    win.webContents.send('mcp-request', { id, method, params });
  });
}
ipcMain.on('ready', () => ready());
ipcMain.on('mcp-response', (_e, { id, result, error }) => {
  const w = waiting.get(id);
  if (!w) return;
  waiting.delete(id);
  if (error) w.rej(new Error(error)); else w.res(result);
});
