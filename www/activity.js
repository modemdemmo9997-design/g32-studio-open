'use strict';
// บันทึกว่า AI ทำอะไรไปบ้าง และย้อนงานกลับไปก่อนคำสั่งนั้นได้
const ACTIVITY_KEY = 'g32-activity';
const READ_ONLY = new Set(['get_project', 'view_timeline', 'view_media', 'list_projects']);
const activity = (() => { try { const list = JSON.parse(localStorage.getItem(ACTIVITY_KEY)); return Array.isArray(list) ? list : []; } catch (e) { return []; } })();
const before = new Map(); // สถานะงานก่อนแต่ละคำสั่ง เก็บเฉพาะรอบที่เปิดแอปนี้
const cut = v => { const s = typeof v === 'string' ? v : JSON.stringify(v ?? {}); return s.length > 1500 ? s.slice(0, 1500) + '…' : s; };
const labelOf = e => e.name === 'run_command' ? 'รันคำสั่งในเทอร์มินัล' : LABEL[e.name] || e.name.replace(/^x\d+_/, '');
function keep() {
  activity.splice(200);
  for (const id of [...before.keys()].slice(0, -40)) before.delete(id);
  try { localStorage.setItem(ACTIVITY_KEY, JSON.stringify(activity)); } catch (e) { }
}
function logStart(source, name, args) {
  const e = { id: uid(), at: Date.now(), source, name, args: cut(args), status: 'run', result: '' };
  if (pid && !READ_ONLY.has(name)) before.set(e.id, { pid, state: JSON.stringify(S) });
  activity.unshift(e); keep(); drawActivity();
  return e;
}
function logEnd(e, error, result) {
  e.status = error ? 'fail' : 'ok';
  e.result = cut(error ? error.message : result);
  e.ms = Date.now() - e.at;
  const snap = before.get(e.id);
  if (snap && snap.pid === pid && snap.state === JSON.stringify(S)) before.delete(e.id);
  keep(); drawActivity();
}
function revertTo(e) {
  const snap = before.get(e.id);
  if (!snap || snap.pid !== pid) return toast('เปิดโปรเจกต์เดิมก่อน ถึงจะย้อนคำสั่งนี้ได้');
  pause(); mark();
  S = JSON.parse(snap.state); S.clips = S.clips.filter(c => c.type === 'text' || media.has(c.media));
  sel = null; refresh(); $('#activity').close(); toast('ย้อนงานกลับแล้ว กด "เลิกทำ" ถ้าเปลี่ยนใจ');
}
function drawActivity() {
  const box = $('#actList');
  if (!$('#activity').open) return;
  const open = new Set([...box.querySelectorAll('details[open]')].map(d => d.dataset.id));
  box.textContent = '';
  if (!activity.length) { const p = document.createElement('p'); p.className = 'note'; p.textContent = 'ยังไม่มีคำสั่งจาก AI'; box.append(p); return; }
  for (const e of activity) {
    const d = document.createElement('details'), s = document.createElement('summary'), title = document.createElement('b'), info = document.createElement('small'), body = document.createElement('pre');
    d.dataset.id = e.id; d.open = open.has(e.id); d.className = e.status;
    title.textContent = labelOf(e);
    info.textContent = `${{ ok: 'สำเร็จ', fail: 'ไม่สำเร็จ', run: 'กำลังทำ' }[e.status]}  ${e.source}  ${new Date(e.at).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
    body.textContent = `ส่งไป: ${e.args}\nได้กลับ: ${e.result || '-'}`;
    s.append(title, info); d.append(s, body);
    if (before.get(e.id)?.pid === pid && e.status !== 'run') {
      const back = document.createElement('button'); back.type = 'button'; back.textContent = 'ย้อนงานกลับไปก่อนคำสั่งนี้'; back.onclick = () => revertTo(e); d.append(back);
    }
    box.append(d);
  }
}
$('#actBtn').onclick = () => { $('#activity').showModal(); drawActivity(); };
$('#actClear').onclick = () => { activity.length = 0; before.clear(); keep(); drawActivity(); };
$('#actClose').onclick = () => $('#activity').close();
