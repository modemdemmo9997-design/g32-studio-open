'use strict';
const SHAPES = { '9:16': 'แนวตั้ง', '16:9': 'แนวนอน', '1:1': 'จัตุรัส' };

let askQueue = Promise.resolve();
function ask(title, { body = '', input, ok = 'ตกลง', max = 80 } = {}) {
  const run = () => new Promise(res => {
    const d = $('#askDlg'), field = $('#askInput');
    $('#askTitle').textContent = title; $('#askBody').textContent = body; $('#askBody').hidden = !body;
    $('#askOk').textContent = ok; field.hidden = input === undefined; field.maxLength = max; field.value = input || '';
    d.returnValue = '';
    d.onclose = () => res(d.returnValue === 'ok' ? (input === undefined ? true : field.value.trim()) : null);
    d.showModal();
  });
  return askQueue = askQueue.then(run, run);
}
$('#askNo').onclick = () => $('#askDlg').close('cancel');

async function allProjects() {
  const list = await idb('projects', 'readonly', o => o.getAll()) || [];
  return list.sort((a, b) => b.updated - a.updated);
}
async function loadMedia() {
  for (const m of media.values()) URL.revokeObjectURL(m.url);
  media.clear();
  for (const m of await idb('media', 'readonly', o => o.getAll()) || []) if (m.project === pid) register(m);
}
async function leaveProject() {
  if (recorder) throw new Error('กำลังส่งออกอยู่');
  pause();
  await flush();
}
function showEditor() {
  $('#home').hidden = true;
  $('#pname').value = pname;
  if (!window.history.state) window.history.pushState({ editor: 1 }, '');
}
function enter(state) {
  S = state; history.length = 0; sel = null; t = 0;
  closePanels(); showEditor(); drawBin(); refresh();
}
async function openProject(id) {
  await leaveProject();
  const p = (await allProjects()).find(x => x.id === id);
  if (!p) throw new Error('ไม่พบโปรเจกต์');
  pid = p.id; pname = p.name;
  await loadMedia();
  p.state.clips = p.state.clips.filter(c => c.type === 'text' || media.has(c.media));
  enter(p.state);
}
async function newProject(name, ratio) {
  await leaveProject();
  pid = uid();
  pname = name || `โปรเจกต์ ${new Date().toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`;
  await loadMedia();
  enter({ ratio: SIZES[ratio] ? ratio : '9:16', layers: 3, clips: [] });
  await flush();
  return pid;
}
async function deleteProject(id) {
  if (id === pid) { pause(); clearTimeout(saveTimer); pid = null; }
  await idb('projects', 'readwrite', o => o.delete(id));
  for (const m of await idb('media', 'readonly', o => o.getAll()) || []) if (m.project === id) await idb('media', 'readwrite', o => o.delete(m.id));
}
async function renderHome() {
  const list = await allProjects(), box = $('#projects');
  box.textContent = '';
  $('#noProjects').hidden = list.length > 0;
  for (const p of list) {
    const card = document.createElement('li'), open = document.createElement('button'), pic = document.createElement('div'), name = document.createElement('b'), info = document.createElement('small'), tools = document.createElement('div');
    open.className = 'open'; pic.className = 'pic';
    if (p.thumb) pic.style.backgroundImage = `url("${p.thumb}")`;
    name.textContent = p.name;
    info.textContent = `${p.state && p.state.photo ? 'รูปภาพ' : fmt(p.duration || 0)}  ${new Date(p.updated).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })}`;
    open.append(pic, name, info);
    open.onclick = () => openProject(p.id).catch(e => toast(e.message));
    const rename = document.createElement('button'), del = document.createElement('button');
    rename.textContent = 'เปลี่ยนชื่อ'; del.textContent = 'ลบ';
    rename.onclick = async () => {
      const value = await ask('เปลี่ยนชื่อโปรเจกต์', { input: p.name });
      if (!value) return;
      await idb('projects', 'readwrite', o => o.put({ ...p, name: value }));
      if (p.id === pid) pname = value;
      renderHome();
    };
    del.onclick = async () => {
      if (!await ask(`ลบ ${p.name}?`, { body: 'คลิปที่นำเข้าในโปรเจกต์นี้จะถูกลบด้วย กู้คืนไม่ได้', ok: 'ลบ' })) return;
      await deleteProject(p.id); renderHome();
    };
    tools.append(rename, del); card.append(open, tools); box.append(card);
  }
}
async function showHome() {
  try { await leaveProject(); } catch (e) { return toast(e.message); }
  closePanels();
  await renderHome();
  $('#home').hidden = false;
}
addEventListener('popstate', () => { if ($('#home').hidden) showHome(); });
$('#homeBtn').onclick = () => window.history.state ? window.history.back() : showHome();
$('#pname').onchange = e => { pname = e.target.value.trim() || pname; e.target.value = pname; save(); };
for (const b of document.querySelectorAll('[data-new]')) b.onclick = () => newProject('', b.dataset.new);
$('#homeImport').onclick = async () => { await newProject(); $('#file').click(); };
$('#homeLinkBtn').onclick = async () => {
  if (!/https?:\/\//.test($('#homeUrl').value)) return toast('วางลิงก์คลิปก่อน');
  await newProject(); await linkFrom($('#homeUrl'));
};
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

(async () => {
  db = await openDb();
  const old = localStorage.getItem('g32-project');
  if (old && db) {
    try {
      const state = JSON.parse(old), id = uid();
      if (state.clips.length) {
        for (const m of await idb('media', 'readonly', o => o.getAll())) if (!m.project) await idb('media', 'readwrite', o => o.put({ ...m, project: id }));
        await idb('projects', 'readwrite', o => o.put({ id, name: 'งานก่อนหน้า', updated: Date.now(), state }));
      }
      localStorage.removeItem('g32-project');
    } catch (e) { console.warn(e); }
  }
  const oldKey = localStorage.getItem('g32-key');
  if (oldKey) { localStorage.setItem('g32-key-gemini', oldKey); localStorage.removeItem('g32-key'); localStorage.removeItem('g32-model'); }
  if (canDownload()) $('#linkbox').hidden = $('#homeLink').hidden = false;
  if (!db) toast('เปิดที่เก็บข้อมูลไม่ได้ งานจะไม่ถูกบันทึก');
  await renderHome();
  if (document.fonts) await document.fonts.load('700 64px Plex', 'กA').catch(() => { });
  $('#splash').classList.add('gone');
  setTimeout(() => $('#splash').remove(), 400);
  if (window.g32native) window.g32native.ready();
})();
