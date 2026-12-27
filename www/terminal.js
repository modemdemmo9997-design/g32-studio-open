'use strict';
// เทอร์มินัลในแอป (Windows ใช้ PowerShell, Android ใช้ sh ภายในพื้นที่ของแอป)
// การเปิดใช้และคำสั่งจาก AI ถูกถามยืนยันด้วยกล่องของระบบในโค้ดฝั่งเครื่อง
const terminal = (() => {
  if (window.g32native && window.g32native.term) return window.g32native.term;
  const plugin = window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins.G32Terminal;
  if (!plugin) return null;
  return { status: () => plugin.status(), set: o => plugin.set(o), run: o => plugin.run(o), stop: () => plugin.stop(), onData: fn => plugin.addListener('data', d => fn(d.text)) };
})();
let termState = { enabled: false, ai: false, cwd: '' }, termBusy = false, termStopped = false;
// ตัดคำนำหน้าที่ Electron ใส่ให้ข้อความผิดพลาด
const plain = e => String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const past = [];
let pastAt = 0;
function termWrite(text) {
  const out = $('#termOut');
  out.textContent = (out.textContent + text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r(?!\n)/g, '\n')).slice(-60000);
  out.scrollTop = out.scrollHeight;
}
function drawTerm() {
  $('#termOff').hidden = termState.enabled;
  $('#termOn').hidden = !termState.enabled;
  $('#termAi').checked = termState.ai;
  $('#termCwd').textContent = termState.cwd;
  $('#termRun').textContent = termBusy ? 'หยุด' : 'รัน';
}
async function termSet(change) {
  try { termState = await terminal.set(change); } catch (e) { toast(plain(e)); }
  drawTerm();
}
async function runCommand(cmd, source = 'user') {
  if (termBusy) throw new Error('มีคำสั่งกำลังรันอยู่');
  termBusy = true; termStopped = false; drawTerm();
  termWrite(`\n${source === 'ai' ? '[AI] ' : ''}> ${cmd}\n`);
  try {
    const r = await terminal.run({ cmd, source });
    if (termStopped) termWrite('(หยุดแล้ว)\n');
    else if (r.code) termWrite(`(จบด้วยรหัส ${r.code})\n`);
    termState.cwd = r.cwd || termState.cwd;
    return r;
  } catch (e) { termWrite(plain(e) + '\n'); throw new Error(plain(e)); }
  finally { termBusy = false; drawTerm(); }
}
if (terminal) {
  terminal.onData(termWrite);
  terminal.status().then(s => { termState = s; drawTerm(); });
  $('#termBtn').hidden = false;
  $('#termBtn').onclick = async () => { termState = await terminal.status(); drawTerm(); $('#term').showModal(); };
  $('#termClose').onclick = () => $('#term').close();
  $('#termClear').onclick = () => $('#termOut').textContent = '';
  $('#termEnable').onclick = () => termSet({ enabled: true });
  $('#termDisable').onclick = () => termSet({ enabled: false });
  $('#termAi').onchange = e => termSet({ ai: e.target.checked });
  $('#termForm').onsubmit = e => {
    e.preventDefault();
    if (termBusy) { termStopped = true; return terminal.stop(); }
    const cmd = $('#termIn').value.trim();
    if (!cmd) return;
    $('#termIn').value = ''; past.push(cmd); pastAt = past.length;
    runCommand(cmd).catch(() => { });
  };
  $('#termIn').onkeydown = e => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    pastAt = Math.max(0, Math.min(past.length, pastAt + (e.key === 'ArrowUp' ? -1 : 1)));
    e.target.value = past[pastAt] || '';
  };
  for (const b of $('#termQuick').children) b.onclick = () => { $('#termIn').value = b.textContent; $('#termIn').focus(); };
  tool('run_command', `Run one shell command in the app terminal (${window.g32native ? 'PowerShell on Windows; ffmpeg and yt-dlp are on PATH' : 'Android sh inside the app sandbox; ffmpeg and yt-dlp are available'}). The user must approve each command.`, { command: str('the command') }, ['command'], async a => {
    if (!termState.enabled || !termState.ai) throw new Error('ผู้ใช้ยังไม่ได้อนุญาตให้ AI ใช้เทอร์มินัล');
    const r = await runCommand(String(a.command), 'ai');
    return { data: { exit_code: r.code, output: String(r.output).slice(-8000), cwd: r.cwd } };
  }, true);
  // เฉพาะแชตในแอป ไม่เปิดให้โปรแกรมอื่นผ่าน MCP
  TOOLS[TOOLS.length - 1].terminal = true;
}
