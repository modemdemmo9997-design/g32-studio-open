// เทอร์มินัลฝั่งเครื่อง การเปิดใช้และคำสั่งจาก AI ต้องผ่านกล่องยืนยันของระบบ หน้าเว็บข้ามไม่ได้
const { app, dialog, ipcMain } = require('electron');
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

module.exports = (getWindow, binDir) => {
  const windows = process.platform === 'win32';
  const configFile = () => path.join(app.getPath('userData'), 'terminal.json');
  const home = () => { const dir = path.join(app.getPath('documents'), 'G32 Studio'); fs.mkdirSync(dir, { recursive: true }); return dir; };
  let cwd = null, child = null, running = false;
  const read = () => { try { return JSON.parse(fs.readFileSync(configFile(), 'utf8')); } catch (e) { return { enabled: false, ai: false }; } };
  const status = () => { const c = read(); return { enabled: !!c.enabled, ai: !!c.enabled && !!c.ai, cwd: cwd || home() }; };
  const confirm = async (message, detail, ok) => (await dialog.showMessageBox(getWindow(), { type: 'warning', buttons: ['ยกเลิก', ok], defaultId: 0, cancelId: 0, noLink: true, title: 'G32 Studio', message, detail })).response === 1;
  const fromApp = e => { if (!e.senderFrame || !e.senderFrame.url.startsWith('app://g32/')) throw new Error('ไม่อนุญาต'); };

  ipcMain.handle('term-status', e => { fromApp(e); return status(); });
  ipcMain.handle('term-set', async (e, change) => {
    fromApp(e);
    const c = read();
    if (change.enabled === true && !c.enabled && await confirm('เปิดใช้เทอร์มินัล?', 'คำสั่งในเทอร์มินัลแก้และลบไฟล์ในคอมได้จริง', 'เปิดใช้')) c.enabled = true;
    if (change.enabled === false) { c.enabled = false; c.ai = false; }
    if (change.ai === true && c.enabled && !c.ai && await confirm('ให้ AI เสนอคำสั่งได้?', 'แอปจะแสดงคำสั่งให้คุณอนุญาตก่อนรันทุกครั้ง', 'อนุญาต')) c.ai = true;
    if (change.ai === false) c.ai = false;
    fs.writeFileSync(configFile(), JSON.stringify(c));
    return status();
  });
  ipcMain.handle('term-stop', e => { fromApp(e); stop(); });
  function stop() {
    if (!child) return;
    if (windows) execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], () => { });
    else try { process.kill(-child.pid, 'SIGKILL'); } catch (err) { }
  }
  app.on('will-quit', stop);
  ipcMain.handle('term-run', async (e, { cmd, source }) => {
    fromApp(e);
    const c = read();
    cmd = String(cmd);
    if (!c.enabled) throw new Error('เทอร์มินัลปิดอยู่');
    if (running) throw new Error('มีคำสั่งกำลังรันอยู่');
    running = true;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'g32t-'));
    try {
      if (source !== 'user' && !(c.ai && await confirm('AI ขอรันคำสั่งนี้', cmd.slice(0, 1500) + (cmd.length > 1500 ? '\n… (ยาวเกินกว่าจะแสดงหมด)' : ''), 'รัน'))) throw new Error('ผู้ใช้ไม่อนุญาต');
      // ไม่รับคำสั่งจาก AI ที่ยาวจนแสดงในกล่องยืนยันไม่หมด
      if (source !== 'user' && cmd.length > 1500) throw new Error('คำสั่งยาวเกินไป');
      if (!cwd || !fs.existsSync(cwd)) cwd = home();
      const where = path.join(dir, 'cwd');
      let file, args;
      if (windows) {
        const q = s => `'${s.replace(/'/g, "''")}'`;
        const script = path.join(dir, 'run.ps1');
        fs.writeFileSync(script, `\ufeff$ProgressPreference='SilentlyContinue'\r\n[Console]::OutputEncoding=[Text.UTF8Encoding]::new()\r\nSet-Location -LiteralPath ${q(cwd)}\r\ntry {\r\n${cmd}\r\n} finally { [IO.File]::WriteAllText(${q(where)}, (Get-Location).Path) }\r\nexit $LASTEXITCODE\r\n`);
        file = 'powershell.exe'; args = ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script];
      } else {
        const q = s => `'${s.replace(/'/g, "'\\''")}'`;
        file = '/bin/sh'; args = ['-c', `trap 'pwd > ${where.replace(/'/g, '')}' EXIT\ncd ${q(cwd)}\n${cmd}`];
      }
      let output = '';
      const code = await new Promise((res, rej) => {
        const key = Object.keys(process.env).find(k => k.toUpperCase() === 'PATH') || 'PATH';
        child = spawn(file, args, { cwd, windowsHide: true, detached: !windows, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, [key]: binDir + path.delimiter + (process.env[key] || '') } });
        const take = stream => { stream.setEncoding('utf8'); stream.on('data', text => { output = (output + text).slice(-60000); e.sender.send('term-data', text); }); };
        take(child.stdout); take(child.stderr);
        const limit = setTimeout(stop, 30 * 60000);
        child.on('error', err => { clearTimeout(limit); rej(err); });
        child.on('close', n => { clearTimeout(limit); res(n ?? 1); });
      });
      try { cwd = fs.readFileSync(where, 'utf8').trim() || cwd; } catch (err) { }
      return { code, output, cwd };
    } finally { running = false; child = null; fs.rmSync(dir, { recursive: true, force: true }); }
  });
};
