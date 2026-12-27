'use strict';
// หน้าตาสามแบบ แถบเครื่องมือ โหมดแต่งรูป หน้าต่างส่งออก และการลากภาพบนจอพรีวิว
const LOOKS = ['a', 'b', 'c'];
function setLook(id) {
  const look = LOOKS.includes(id) ? id : 'a';
  localStorage.setItem('g32-look', look);
  document.body.dataset.look = look;
  for (const b of document.querySelectorAll('[data-look-pick]')) b.setAttribute('aria-pressed', b.dataset.lookPick === look);
  if (pid) requestAnimationFrame(drawTimeline);
}
for (const b of document.querySelectorAll('[data-look-pick]')) b.onclick = () => setLook(b.dataset.lookPick);

/* ---------- แถบเครื่องมือ ---------- */
let category = 'cut';
const PHOTO_CATEGORIES = ['look', 'text'];
function refreshDock() {
  if (S.photo && !PHOTO_CATEGORIES.includes(category)) category = 'look';
  for (const g of document.querySelectorAll('#dockTools>div')) g.hidden = g.dataset.cat !== category;
  for (const b of document.querySelectorAll('footer [data-tab]')) { b.setAttribute('aria-pressed', b.dataset.tab === category); b.hidden = !!S.photo && !PHOTO_CATEGORIES.includes(b.dataset.tab); }
  drawLayers();
}
for (const b of document.querySelectorAll('footer [data-tab]')) b.onclick = () => { category = b.dataset.tab; closePanels(); refreshDock(); };

const KINDS = { text: ['text'], color: ['video', 'image'], crop: ['video', 'image'], effect: ['video', 'image'], sound: ['video', 'audio'], trans: ['video', 'image', 'text'] };
// เปิดแผงปรับแต่งตรงหมวดที่ต้องการ ถ้ายังไม่ได้เลือกคลิปจะเลือกคลิปใต้เส้นเล่นให้
function openSection(id) {
  const kinds = KINDS[id] || ['video', 'image', 'text', 'audio'];
  if (!picked() || !kinds.includes(picked().type)) {
    const found = S.clips.filter(c => kinds.includes(c.type) && (S.photo || (t >= c.start && t < c.start + c.dur))).sort((a, b) => b.layer - a.layer)[0] || S.clips.find(c => kinds.includes(c.type));
    if (!found) return toast(id === 'text' ? 'ใส่ข้อความก่อน' : 'เพิ่มคลิปที่ปรับแบบนี้ได้ก่อน');
    sel = found.id; refresh();
  }
  openPanel('inspect');
  const at = id && $(`#fields [data-sec="${id}"]`);
  if (at) at.scrollIntoView({ block: 'start' }); else $('#inspect').scrollTop = 0;
}
function raise(step) {
  const c = picked();
  if (!c) return toast('เลือกชั้นภาพก่อน');
  const layer = Math.max(0, c.layer + step);
  if (layer === c.layer) return;
  const other = S.clips.find(x => x !== c && x.layer === layer && x.start < c.start + c.dur - .01 && x.start + x.dur > c.start + .01);
  mark();
  if (other) other.layer = c.layer;
  c.layer = layer; S.layers = Math.max(S.layers, layer + 1); refresh();
}
async function askAndRun(title, tool, key) {
  const value = await ask(title, { input: '', max: 2000, ok: 'สร้าง' });
  if (!value) return;
  await runTool(TOOLS, tool, { [key]: value, ...(tool === 'generate_voiceover' ? { start: t } : {}) }, 'ปุ่มในแอป');
}
const ACTIONS = {
  ripple: act(() => rippleDelete()), head: act(() => trim('head')), tail: act(() => trim('tail')),
  freeze: act(() => freezeFrame()), detach: act(() => detachAudio()), silence: act(() => removeSilence()),
  up: () => raise(1), down: () => raise(-1), photo: () => $('#file').click(),
  voice: act(() => askAndRun('พิมพ์ข้อความที่จะพากย์', 'generate_voiceover', 'text')),
  image: act(() => askAndRun('อยากได้รูปอะไร', 'generate_image', 'prompt'))
};
for (const b of document.querySelectorAll('#dock [data-act]')) b.onclick = ACTIONS[b.dataset.act];
for (const b of document.querySelectorAll('#dock [data-sec-open]')) b.onclick = () => openSection(b.dataset.secOpen);

function ai(text) {
  if (!text.trim()) return openPanel('chat');
  openPanel('chat'); send(text);
}
$('#dockAsk').onsubmit = e => { e.preventDefault(); const v = $('#dockPrompt').value; $('#dockPrompt').value = ''; ai(v); };
for (const b of $('#dockChips').children) b.onclick = () => ai(b.textContent);

/* ---------- โหมดแต่งรูป ---------- */
function drawLayers() {
  const box = $('#layers');
  box.textContent = '';
  if (!S.photo) return;
  for (const c of [...S.clips].sort((a, b) => b.layer - a.layer)) {
    const b = document.createElement('button'), m = media.get(c.media);
    b.type = 'button'; b.setAttribute('aria-pressed', c.id === sel);
    if (m) { const i = document.createElement('i'); i.style.backgroundImage = `url("${m.url}")`; b.append(i, 'รูป'); } else b.append(c.text.slice(0, 14));
    b.onclick = () => { sel = c.id; refresh(); };
    box.append(b);
  }
}
async function newPhoto(file) {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('เปิดรูปนี้ไม่ได้'); });
  const long = Math.max(bitmap.width, bitmap.height), fit = 1280 / long;
  const photo = { w: Math.round(bitmap.width * fit / 2) * 2, h: Math.round(bitmap.height * fit / 2) * 2, k: Math.min(long, 4096) / 1280 };
  bitmap.close();
  await leaveProject();
  pid = uid(); pname = `รูป ${new Date().toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`;
  await loadMedia();
  category = 'look';
  enter({ ratio: '9:16', photo, layers: 1, clips: [] });
  await importFiles([file]);
  await flush();
}
$('#homePhoto').onclick = () => $('#photoFile').click();
$('#photoFile').onchange = e => { const file = e.target.files[0]; e.target.value = ''; if (file) newPhoto(file).catch(err => toast(err.message)); };

async function exportImage(type = 'image/png') {
  if (!S.clips.length) throw new Error('ยังไม่มีรูป');
  pause();
  setCanvas(S.photo.k); draw();
  const blob = await new Promise(res => canvas.toBlob(res, type, .93));
  setCanvas(1); draw();
  if (!blob) throw new Error('บันทึกรูปไม่สำเร็จ');
  const name = `G32-${Date.now()}.${type === 'image/png' ? 'png' : 'jpg'}`;
  const where = await deliver(blob, name);
  toast(`บันทึกแล้ว ${where || name}`);
  return where || name;
}

/* ---------- ส่งออก ---------- */
const chosen = { res: 720, fps: 30, format: 'image/jpeg' };
function openExport() {
  if (!S.clips.length) return toast('ยังไม่มีอะไรให้ส่งออก');
  $('#expVideo').hidden = !!S.photo; $('#expPhoto').hidden = !S.photo;
  for (const b of document.querySelectorAll('#exportDlg [data-set]')) b.setAttribute('aria-pressed', String(chosen[b.dataset.set]) === b.dataset.v);
  $('#exportDlg').showModal();
}
for (const b of document.querySelectorAll('#exportDlg [data-set]')) b.onclick = () => {
  chosen[b.dataset.set] = b.dataset.set === 'format' ? b.dataset.v : Number(b.dataset.v);
  for (const x of b.parentElement.children) x.setAttribute('aria-pressed', x === b);
};
$('#exportNo').onclick = () => $('#exportDlg').close();
$('#exportGo').onclick = () => {
  $('#exportDlg').close();
  if (S.photo) exportImage(chosen.format).catch(e => toast(e.message));
  else exportVideo(chosen).catch(() => { });
};

/* ---------- ลากภาพบนจอพรีวิว ---------- */
let pull = null;
canvas.addEventListener('pointerdown', e => {
  if (recorder || playing) return;
  const visible = c => c && c.type !== 'audio' && (S.photo || (t >= c.start && t < c.start + c.dur));
  const c = visible(picked()) ? picked() : S.clips.filter(visible).sort((a, b) => b.layer - a.layer)[0];
  if (!c) return;
  e.preventDefault();
  canvas.setPointerCapture(e.pointerId);
  pull = { c, x: e.clientX, y: e.clientY, fromX: c.x, fromY: c.y, snapshot: JSON.stringify(S), moved: false };
});
canvas.addEventListener('pointermove', e => {
  if (!pull) return;
  if (!pull.moved && Math.hypot(e.clientX - pull.x, e.clientY - pull.y) < 4) return;
  pull.moved = true;
  const box = canvas.getBoundingClientRect(), near = v => Math.abs(v) < .02 ? 0 : v;
  pull.c.x = near(clamp(pull.fromX + (e.clientX - pull.x) / box.width, -.6, .6));
  pull.c.y = near(clamp(pull.fromY + (e.clientY - pull.y) / box.height, -.6, .6));
  draw();
});
const release = () => {
  if (!pull) return;
  const { c, snapshot, moved } = pull; pull = null;
  if (moved) history.push(snapshot);
  if (moved || sel !== c.id) { sel = c.id; refresh(); }
};
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
setLook(localStorage.getItem('g32-look'));
