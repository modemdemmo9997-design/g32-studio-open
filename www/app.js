'use strict';
const $ = s => document.querySelector(s);
const SIZES = { '9:16': [720, 1280], '16:9': [1280, 720], '1:1': [1080, 1080] };
const FILTERS = { none: ['ปกติ', 'none'], bw: ['ขาวดำ', 'grayscale(1) contrast(1.15)'], warm: ['อุ่น', 'sepia(.3) saturate(1.3)'], cool: ['เย็น', 'hue-rotate(14deg) saturate(.9)'], pop: ['สีจัด', 'saturate(1.5) contrast(1.1)'], soft: ['ละมุน', 'brightness(1.08) contrast(.9)'], blur: ['เบลอ', 'blur(10px)'] };
const TRANS = { none: ['ไม่มี'], fade: ['จางเข้า-ออก'], flash: ['แฟลชขาว'], zoom: ['ซูมเข้า'], slide: ['เลื่อนเข้า'] };
const I = { undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3', key: 'M15 7a4 4 0 1 1-3 6.6L6 20H3v-3l6.4-6A4 4 0 0 1 15 7z', x: 'M6 6l12 12M18 6 6 18', play: 'M8 5v14l11-7z', pause: 'M8 5v14M16 5v14', split: 'M12 3v18M8 8H4v8h4M16 8h4v8h-4', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', media: 'M3 5h18v14H3zM3 16l5-5 5 5 3-3 5 5', text: 'M5 6V4h14v2M12 4v16M9 20h6', adjust: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4', sub: 'M3 5h18v14H3zM7 15h6M15 15h2M7 11h2M12 11h5' };
Object.assign(I, { back: 'M15 5l-7 7 7 7', chat: 'M4 5h16v11H10l-5 4v-4H4z', plus: 'M12 5v14M5 12h14', history: 'M4 12a8 8 0 1 0 2.5-5.8L4 8M4 4v4h4M12 8v4l3 2', term: 'M3 5h18v14H3zM7 9l3 3-3 3M13 15h4', copy: 'M9 9h11v11H9zM5 15H4V4h11v1' });
const LANE = 52;
const icon = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${I[n]}"/></svg>`;
document.querySelectorAll('[data-i]').forEach(b => b.insertAdjacentHTML('afterbegin', icon(b.dataset.i)));

const canvas = $('#view'), ctx = canvas.getContext('2d');
let S = { ratio: '9:16', layers: 3, clips: [] };
const media = new Map(), els = new Map(), history = [];
let t = 0, playing = false, sel = null, pps = 50, clock = 0, audio = null, recorder = null, db = null;

const uid = () => Math.random().toString(36).slice(2, 10);
const total = () => S.clips.reduce((m, c) => Math.max(m, c.start + c.dur), 0);
const picked = () => S.clips.find(c => c.id === sel);
const fmt = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(1).padStart(4, '0')}`;
function toast(msg) { $('#toast').textContent = msg; clearTimeout(toast.id); toast.id = setTimeout(() => $('#toast').textContent = '', 4500); }

/* ---------- เก็บงาน ---------- */
let pid = null, pname = '', saveTimer = 0;
const idb = (name, mode, fn) => new Promise((res, rej) => {
  if (!db) return res();
  const tx = db.transaction(name, mode), r = fn(tx.objectStore(name));
  tx.oncomplete = () => res(r && r.result); tx.onerror = tx.onabort = () => rej(tx.error);
});
function snapshot() {
  const c = document.createElement('canvas'), k = 240 / Math.max(canvas.width, canvas.height);
  c.width = canvas.width * k; c.height = canvas.height * k;
  c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', .7);
}
function save() { clearTimeout(saveTimer); saveTimer = setTimeout(flush, 500); }
function flush() {
  clearTimeout(saveTimer);
  if (!pid) return Promise.resolve();
  return idb('projects', 'readwrite', o => o.put({ id: pid, name: pname, updated: Date.now(), duration: total(), thumb: snapshot(), state: S }))
    .catch(() => toast('บันทึกโปรเจกต์ไม่สำเร็จ พื้นที่ในเครื่องอาจเต็ม'));
}
function mark() { history.push(JSON.stringify(S)); if (history.length > 60) history.shift(); }
function undo() { if (!history.length) return toast('ไม่มีอะไรให้เลิกทำ'); pause(); S = JSON.parse(history.pop()); if (!picked()) sel = null; refresh(); }
function openDb() {
  return new Promise(res => {
    const r = indexedDB.open('g32', 2);
    r.onupgradeneeded = () => { for (const n of ['media', 'projects']) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, { keyPath: 'id' }); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => res(null);
  });
}

/* ---------- สื่อ ---------- */
function register(m) { m.url = URL.createObjectURL(m.blob); if (m.type === 'image') { m.img = new Image(); m.img.onload = draw; m.img.src = m.url; } media.set(m.id, m); }
function inspectFile(url, type) {
  return new Promise((res, rej) => {
    if (type === 'image') return res({ dur: 5, thumb: '' });
    const v = document.createElement(type);
    v.muted = true; v.preload = 'auto';
    v.onerror = () => rej(new Error('เปิดไฟล์ไม่ได้'));
    v.onloadedmetadata = async () => {
      const dur = isFinite(v.duration) ? v.duration : 10;
      if (type === 'audio') return res({ dur, thumb: '' });
      const c = document.createElement('canvas'); c.width = 72; c.height = 92;
      const g = c.getContext('2d'), frames = [], count = Math.max(1, Math.min(20, Math.ceil(dur)));
      for (let i = 0; i < count && v.videoWidth; i++) {
        const ok = await new Promise(done => { const wait = setTimeout(() => done(false), 1500); v.onseeked = () => { clearTimeout(wait); done(true); }; v.currentTime = (i + .5) * dur / count; });
        if (!ok) break;
        const k = Math.max(72 / v.videoWidth, 92 / v.videoHeight);
        g.drawImage(v, (72 - v.videoWidth * k) / 2, (92 - v.videoHeight * k) / 2, v.videoWidth * k, v.videoHeight * k);
        frames.push(c.toDataURL('image/jpeg', .6));
      }
      res({ dur, frames, thumb: frames[Math.floor(frames.length / 3)] || '' });
    };
    v.src = url;
  });
}
async function peaksOf(file) {
  try {
    const buf = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(await file.arrayBuffer());
    const d = buf.getChannelData(0), n = 600, out = [];
    for (let i = 0; i < n; i++) { let m = 0; for (let j = Math.floor(i * d.length / n); j < (i + 1) * d.length / n; j += 8) m = Math.max(m, Math.abs(d[j] || 0)); out.push(m); }
    const top = Math.max(...out, .01);
    return out.map(v => Math.round(v / top * 100) / 100);
  } catch (e) { return []; }
}
async function importFiles(files, place = true) {
  const added = [];
  for (const f of files) {
    const type = f.type.split('/')[0] || (/\.(mp3|m4a|wav|ogg)$/i.test(f.name) ? 'audio' : /\.(jpe?g|png|webp)$/i.test(f.name) ? 'image' : 'video');
    const url = URL.createObjectURL(f);
    try {
      const m = { id: uid(), name: f.name, type, project: pid, blob: f, ...await inspectFile(url, type) };
      if (type === 'audio') m.peaks = await peaksOf(f);
      await idb('media', 'readwrite', o => o.put({ ...m }));
      register(m); added.push(m); if (place) addClip(m);
    } catch (e) { toast(`${f.name}: ${e.message}`); }
    URL.revokeObjectURL(url);
  }
  drawBin();
  return added;
}
function drawBin() {
  $('#media').textContent = '';
  for (const m of media.values()) {
    const li = document.createElement('li'), th = document.createElement('div'), name = document.createElement('span'), rm = document.createElement('button');
    th.className = 'th';
    if (m.type === 'image') th.style.backgroundImage = `url("${m.url}")`;
    else if (m.thumb) th.style.backgroundImage = `url("${m.thumb}")`;
    else th.textContent = 'เสียง';
    name.textContent = m.name;
    rm.innerHTML = icon('x'); rm.setAttribute('aria-label', 'เอาออกจากคลัง');
    rm.onclick = e => {
      e.stopPropagation();
      if (!confirm(`เอา ${m.name} ออกจากคลังและไทม์ไลน์?`)) return;
      pause(); S.clips = S.clips.filter(c => c.media !== m.id); media.delete(m.id); history.length = 0;
      idb('media', 'readwrite', o => o.delete(m.id));
      drawBin(); refresh();
    };
    li.onclick = () => { addClip(m); toast('เพิ่มลงไทม์ไลน์แล้ว'); };
    li.append(th, name, rm); $('#media').append(li);
  }
}

/* ---------- คลิป ---------- */
function freeLayer(from, start, dur) {
  for (let l = from; l < S.layers; l++)
    if (!S.clips.some(c => c.layer === l && c.start < start + dur - .01 && c.start + c.dur > start + .01)) return l;
  return S.layers++;
}
const base = o => ({ id: uid(), start: 0, dur: 3, in: 0, speed: 1, vol: 1, scale: 1, x: 0, y: 0, fit: 'contain', filter: 'none', trans: 'none', ...o });
function addClip(m) {
  mark();
  const c = base({ type: m.type, media: m.id, dur: m.dur });
  if (m.type === 'audio') { c.layer = freeLayer(1, 0, m.dur); }
  else { c.start = S.clips.filter(x => x.layer === 0).reduce((a, x) => Math.max(a, x.start + x.dur), 0); c.layer = 0; }
  S.clips.push(c); sel = c.id; refresh(); return c;
}
function addText(text = 'พิมพ์ข้อความ') {
  mark();
  const c = base({ type: 'text', text, size: 64, color: '#ffffff', start: t });
  c.layer = freeLayer(1, t, c.dur);
  S.clips.push(c); sel = c.id; refresh();
  openPanel('inspect');
}
function split() {
  const c = picked() && t > picked().start && t < picked().start + picked().dur ? picked() : S.clips.find(x => t > x.start + .05 && t < x.start + x.dur - .05);
  if (!c) return toast('เลื่อนเส้นสีแดงไปกลางคลิปก่อน แล้วกดตัด');
  pause(); mark();
  const cut = t - c.start, b = { ...c, id: uid(), start: t, dur: c.dur - cut, in: c.in + cut * c.speed, trans: 'none' };
  c.dur = cut; S.clips.push(b); sel = b.id; refresh();
}
function remove() { if (!picked()) return toast('แตะคลิปที่จะลบก่อน'); pause(); mark(); S.clips = S.clips.filter(c => c.id !== sel); sel = null; refresh(); }

/* ---------- เล่นและวาดภาพ ---------- */
function initAudio() {
  if (!audio) {
    const ac = new AudioContext(); audio = { ac, out: ac.createMediaStreamDestination() };
    for (const e of els.values()) wire(e);
  }
  return audio.ac.resume();
}
function wire(e) { if (!audio || e.gain) return; e.gain = audio.ac.createGain(); audio.ac.createMediaElementSource(e.el).connect(e.gain); e.gain.connect(audio.ac.destination); e.gain.connect(audio.out); }
function element(c) {
  let e = els.get(c.id);
  if (!e) {
    const el = document.createElement(c.type === 'audio' ? 'audio' : 'video');
    el.src = media.get(c.media).url; el.playsInline = true; el.preload = 'auto';
    el.onseeked = () => { if (!playing) draw(); };
    // Android บางรุ่นไม่ถอดเฟรมแรกจนกว่าจะเลื่อนตำแหน่ง
    el.onloadeddata = () => { if (!playing) { if (!el.currentTime) el.currentTime = .001; draw(); } };
    e = { el }; els.set(c.id, e); wire(e);
  }
  return e;
}
function sync() {
  for (const [id, e] of els) if (!S.clips.some(c => c.id === id)) { e.el.pause(); els.delete(id); }
  for (const c of S.clips) {
    if ((c.type !== 'video' && c.type !== 'audio') || !media.has(c.media)) continue;
    const e = element(c), el = e.el, p = t - c.start;
    if (p >= 0 && p < c.dur) {
      const want = c.in + p * c.speed;
      el.playbackRate = c.speed;
      if (Math.abs(el.currentTime - want) > (playing ? .3 : .04) && !el.seeking) el.currentTime = want;
      if (playing && el.paused) el.play().catch(() => { }); else if (!playing && !el.paused) el.pause();
      const fade = c.trans === 'fade' ? Math.max(0, Math.min(1, p / .5, (c.dur - p) / .5)) : 1;
      if (e.gain) e.gain.gain.value = c.vol * fade; else el.volume = Math.min(1, c.vol * fade);
    } else {
      if (!el.paused) el.pause();
      if (p < 0 && p > -1 && Math.abs(el.currentTime - c.in) > .05 && !el.seeking) el.currentTime = c.in;
    }
  }
}
const segmenter = window.Intl && Intl.Segmenter ? new Intl.Segmenter('th', { granularity: 'word' }) : null;
function wrap(text, max) {
  const out = [];
  for (const row of String(text).split('\n')) {
    const words = segmenter ? [...segmenter.segment(row)].map(s => s.segment) : row.split(/(\s+)/);
    let line = '';
    for (const w of words) {
      if (line && ctx.measureText(line + w).width > max) { out.push(line.trim()); line = ''; }
      line += w;
    }
    out.push(line.trim());
  }
  return out;
}
function paint(c) {
  const W = canvas.width, H = canvas.height, p = t - c.start, k = Math.max(0, 1 - p / .5);
  let scale = c.scale, dx = 0, alpha = 1;
  if (c.trans === 'fade') alpha = Math.max(0, Math.min(1, p / .5, (c.dur - p) / .5));
  if (c.trans === 'zoom') scale *= 1 + .35 * k * k;
  if (c.trans === 'slide') dx = W * k * k * k;
  ctx.save();
  ctx.globalAlpha = alpha; ctx.filter = FILTERS[c.filter][1];
  ctx.translate(W / 2 + c.x * W + dx, H / 2 + c.y * H); ctx.scale(scale, scale);
  if (c.type === 'text') {
    ctx.font = `700 ${c.size}px Plex, "Noto Sans Thai", sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    ctx.lineWidth = c.size / 7; ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.fillStyle = c.color;
    const lines = wrap(c.text, W * .9), lh = c.size * 1.45;
    lines.forEach((s, i) => { const y = (i - (lines.length - 1) / 2) * lh; ctx.strokeText(s, 0, y); ctx.fillText(s, 0, y); });
  } else if (media.has(c.media)) {
    const src = c.type === 'image' ? media.get(c.media).img : element(c).el;
    const w = src.videoWidth || src.naturalWidth, h = src.videoHeight || src.naturalHeight;
    if (w) { const f = (c.fit === 'cover' ? Math.max : Math.min)(W / w, H / h); ctx.drawImage(src, -w * f / 2, -h * f / 2, w * f, h * f); }
  }
  ctx.restore();
  if (c.trans === 'flash' && p < .35) { ctx.fillStyle = `rgba(255,255,255,${1 - p / .35})`; ctx.fillRect(0, 0, W, H); }
}
function draw() {
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  S.clips.filter(c => c.type !== 'audio' && t >= c.start && t < c.start + c.dur).sort((a, b) => a.layer - b.layer).forEach(paint);
}
function playhead() {
  $('#head').style.left = t * pps + 'px';
  $('#time').textContent = fmt(t); $('#total').textContent = '/ ' + fmt(total());
}
function seek(to) { t = Math.max(0, Math.min(to, total())); clock = performance.now() - t * 1000; sync(); draw(); playhead(); }
function frame() {
  if (!playing) return;
  t = (performance.now() - clock) / 1000;
  const end = total();
  if (t >= end) { t = end; pause(); if (recorder) recorder.stop(); return; }
  sync(); draw(); playhead();
  const box = $('#timeline'), x = t * pps;
  if (x > box.scrollLeft + box.clientWidth - 30) box.scrollLeft = x - 30;
  if (recorder) $('#bar').value = t / end;
  requestAnimationFrame(frame);
}
async function play() {
  if (playing || !S.clips.length) return;
  await initAudio();
  if (t >= total() - .05) t = 0;
  playing = true; clock = performance.now() - t * 1000;
  $('#play').innerHTML = icon('pause');
  requestAnimationFrame(frame);
}
function pause() { if (!playing) return; playing = false; $('#play').innerHTML = icon('play'); sync(); draw(); playhead(); }

/* ---------- ไทม์ไลน์ ---------- */
const nameOf = c => c.type === 'text' ? c.text : (media.get(c.media) || {}).name || '';
function place(div, c) {
  const width = Math.max(8, c.dur * pps);
  div.style.left = c.start * pps + 'px'; div.style.width = width + 'px';
  div.querySelectorAll('.frames,.wave').forEach(x => x.remove());
  const m = media.get(c.media);
  if (!m) return;
  if (c.type === 'video' || c.type === 'image') {
    const strip = document.createElement('div'); strip.className = 'frames';
    for (let x = 0; x < Math.min(width, 4000); x += 36) {
      const img = new Image(); img.draggable = false;
      img.src = c.type === 'image' ? m.url : (m.frames || [])[Math.min((m.frames || []).length - 1, Math.floor((c.in + x / pps * c.speed) / m.dur * (m.frames || []).length))] || m.thumb;
      strip.append(img);
    }
    div.prepend(strip);
  } else if (c.type === 'audio' && m.peaks && m.peaks.length) {
    const n = m.peaks.length, a = Math.floor(c.in / m.dur * n), b = Math.max(a + 2, Math.ceil((c.in + c.dur * c.speed) / m.dur * n));
    const bars = m.peaks.slice(a, b).map((v, i) => `M${i} ${50 - v * 46}h.62v${Math.max(4, v * 92)}h-.62z`).join('');
    div.insertAdjacentHTML('afterbegin', `<svg class="wave" viewBox="0 0 ${b - a} 100" preserveAspectRatio="none"><path d="${bars}"/></svg>`);
  }
}
function drawTimeline() {
  const lanes = $('#lanes'), ruler = $('#ruler'), span = Math.max(total() + 5, $('#timeline').clientWidth / pps);
  $('#inner').style.width = span * pps + 'px';
  ruler.textContent = ''; lanes.textContent = '';
  const step = [1, 2, 5, 10, 30, 60].find(s => s * pps >= 44) || 120;
  for (let s = 0; s < span; s += step) { const i = document.createElement('i'); i.style.left = s * pps + 'px'; i.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; ruler.append(i); }
  for (let l = S.layers - 1; l >= 0; l--) {
    const lane = document.createElement('div'); lane.className = 'lane'; lane.dataset.layer = l;
    for (const c of S.clips.filter(c => c.layer === l)) {
      const d = document.createElement('div');
      d.className = `clip ${c.type}${c.id === sel ? ' sel' : ''}`; d.dataset.id = c.id; const tag = document.createElement('span'); tag.textContent = nameOf(c); d.append(tag);
      if (c.id === sel) d.insertAdjacentHTML('beforeend', '<b class="l"></b><b class="r"></b>');
      place(d, c); lane.append(d);
    }
    lanes.append(lane);
  }
}
let drag = null;
$('#lanes').addEventListener('pointerdown', ev => {
  const d = ev.target.closest('.clip');
  if (!d || d.dataset.id !== sel) return;
  ev.preventDefault();
  const c = picked();
  drag = { c, d, mode: ev.target.tagName === 'B' ? ev.target.className : 'move', x: ev.clientX, y: ev.clientY, from: { ...c }, snapshot: JSON.stringify(S), moved: false };
});
$('#lanes').addEventListener('click', ev => {
  if (drag && drag.moved) { drag = null; return; }
  drag = null;
  const d = ev.target.closest('.clip');
  if (d) { sel = d.dataset.id; refresh(); }
  else { sel = null; pause(); seek((ev.clientX - $('#lanes').getBoundingClientRect().left) / pps); refresh(); }
});
addEventListener('pointermove', ev => {
  if (!drag) return;
  const { c, d, from, mode } = drag, m = media.get(c.media);
  if (!drag.moved && Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < 4) return;
  drag.moved = true; pause();
  let delta = (ev.clientX - drag.x) / pps;
  const timed = c.type === 'video' || c.type === 'audio';
  if (mode === 'move') {
    let s = Math.max(0, from.start + delta);
    for (const o of S.clips) if (o !== c) for (const edge of [o.start + o.dur, o.start - c.dur, o.start]) if (Math.abs(s - edge) * pps < 8 && edge >= 0) s = edge;
    c.start = s;
    const lane = [...document.querySelectorAll('.lane')].find(l => { const r = l.getBoundingClientRect(); return ev.clientY >= r.top && ev.clientY < r.bottom; });
    if (lane) { c.layer = +lane.dataset.layer; d.style.transform = `translateY(${(from.layer - c.layer) * LANE}px)`; d.parentElement.style.zIndex = 4; }
  } else if (mode === 'l') {
    delta = Math.max(-from.start, Math.min(delta, from.dur - .2));
    if (timed) delta = Math.max(delta, -from.in / c.speed);
    c.start = from.start + delta; c.dur = from.dur - delta;
    if (timed) c.in = from.in + delta * c.speed;
  } else {
    c.dur = Math.max(.2, from.dur + delta);
    if (timed) c.dur = Math.min(c.dur, (m.dur - c.in) / c.speed);
  }
  place(d, c); draw();
});
function endDrag() {
  if (!drag) return;
  if (drag.moved) { history.push(drag.snapshot); const done = drag; refresh(); setTimeout(() => { if (drag === done) drag = null; }, 60); }
  else drag = null;
}
addEventListener('pointerup', endDrag);
addEventListener('pointercancel', endDrag);
let scrubbing = false;
const scrub = ev => seek((ev.clientX - $('#ruler').getBoundingClientRect().left) / pps);
$('#ruler').onpointerdown = ev => { scrubbing = true; pause(); $('#ruler').setPointerCapture(ev.pointerId); scrub(ev); };
$('#ruler').onpointermove = ev => { if (scrubbing) scrub(ev); };
$('#ruler').onpointerup = () => scrubbing = false;

/* ---------- แผงปรับแต่ง ---------- */
const SHOW = { size: v => v, vol: v => Math.round(v * 100) + '%', scale: v => Math.round(v * 100) + '%', x: v => Math.round(v * 100), y: v => Math.round(v * 100) };
function apply(c, key, v) {
  const m = media.get(c.media), timed = c.type === 'video' || c.type === 'audio';
  if (key === 'speed' && timed) c.dur = c.dur * c.speed / v;
  if (key === 'dur') { v = Math.max(.2, v); if (timed) v = Math.min(v, (m.dur - c.in) / c.speed); }
  if (key === 'start') v = Math.max(0, v);
  c[key] = v; save(); sync(); draw(); drawTimeline(); playhead();
}
function block(label) {
  const wrapper = document.createElement('div'), title = document.createElement('span');
  wrapper.className = 'f'; title.textContent = label; wrapper.append(title); $('#fields').append(wrapper);
  return { wrapper, title };
}
function field(label, tag, props, key, parse) {
  const c = picked(), { wrapper, title } = block(label), el = document.createElement(tag), out = document.createElement('output');
  Object.assign(el, props); el.value = c[key]; el.setAttribute('aria-label', label);
  if (props.type === 'range') { out.value = SHOW[key](c[key]); title.append(out); }
  let marked = false;
  el.oninput = () => {
    const v = parse ? parse(el.value) : el.value;
    if (typeof v === 'number' && !isFinite(v)) return;
    if (!marked) { mark(); marked = true; }
    apply(c, key, v);
    if (props.type === 'range') out.value = SHOW[key](v);
  };
  el.onchange = () => marked = false;
  wrapper.append(el);
}
function choices(label, options, key, thumb) {
  const c = picked(), { wrapper } = block(label), row = document.createElement('div');
  row.className = thumb === undefined ? 'pick' : 'chips';
  for (const [value, [name, css]] of Object.entries(options)) {
    const b = document.createElement('button');
    b.setAttribute('aria-pressed', key === 'speed' ? c[key] === Number(value) : String(c[key]) === value);
    if (thumb !== undefined) { const i = document.createElement('i'); if (thumb) i.style.backgroundImage = `url("${thumb}")`; i.style.filter = css === 'blur(10px)' ? 'blur(3px)' : css; b.append(i); }
    b.append(name);
    b.onclick = () => { mark(); apply(c, key, key === 'speed' ? Number(value) : value); drawFields(); };
    row.append(b);
  }
  wrapper.append(row);
}
function drawFields() {
  const box = $('#fields'), c = picked();
  box.textContent = '';
  if (!c) { box.innerHTML = '<p class="note">แตะคลิปในไทม์ไลน์เพื่อปรับแต่ง</p>'; return; }
  const range = (min, max, step) => ({ type: 'range', min, max, step });
  const m = media.get(c.media), pic = m ? (m.type === 'image' ? m.url : m.thumb) : '';
  if (c.type === 'text') {
    field('ข้อความ', 'textarea', { rows: 3 }, 'text');
    field('ขนาดตัวอักษร', 'input', range(24, 160, 2), 'size', Number);
    field('สีตัวอักษร', 'input', { type: 'color' }, 'color');
  }
  if (c.type === 'video' || c.type === 'image') { choices('ฟิลเตอร์', FILTERS, 'filter', pic); choices('การวางภาพ', { contain: ['เห็นทั้งภาพ'], cover: ['เต็มจอ'] }, 'fit'); }
  if (c.type !== 'audio') choices('ทรานสิชันตอนเข้า', { none: ['ไม่มี'], fade: ['จาง'], flash: ['แฟลช'], zoom: ['ซูม'], slide: ['เลื่อน'] }, 'trans');
  if (c.type === 'video' || c.type === 'audio') {
    field('ความดังเสียง', 'input', range(0, 2, .05), 'vol', Number);
    choices('ความเร็ว', { '0.5': ['0.5x'], '1.0': ['1x'], '1.5': ['1.5x'], '2.0': ['2x'] }, 'speed');
  }
  if (c.type !== 'audio') {
    field('ขนาด', 'input', range(.2, 3, .05), 'scale', Number);
    field('ซ้าย-ขวา', 'input', range(-.5, .5, .01), 'x', Number);
    field('บน-ล่าง', 'input', range(-.5, .5, .01), 'y', Number);
  }
  field('เริ่มที่ (วินาที)', 'input', { type: 'number', step: .1 }, 'start', parseFloat);
  field('ความยาว (วินาที)', 'input', { type: 'number', step: .1 }, 'dur', parseFloat);
}
function refresh() {
  const [w, h] = SIZES[S.ratio];
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  for (const b of $('#ratio').children) b.setAttribute('aria-pressed', b.dataset.v === S.ratio);
  $('#empty').hidden = S.clips.length > 0;
  t = Math.min(t, total()); clock = performance.now() - t * 1000;
  save(); sync(); draw(); drawTimeline(); drawFields(); playhead();
}

/* ---------- ส่งออก ---------- */
const toBase64 = blob => new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result.split(',')[1]); r.readAsDataURL(blob); });
async function deliver(blob, name) {
  if (window.g32native) return window.g32native.save(name, await blob.arrayBuffer());
  const cap = window.Capacitor;
  if (cap && cap.isNativePlatform && cap.isNativePlatform()) {
    const { Filesystem, Share } = cap.Plugins, size = 3 * 256 * 1024;
    for (let i = 0; i < blob.size; i += size) {
      const data = await toBase64(blob.slice(i, i + size));
      await Filesystem[i ? 'appendFile' : 'writeFile']({ path: name, data, directory: 'CACHE' });
    }
    const { uri } = await Filesystem.getUri({ path: name, directory: 'CACHE' });
    await Share.share({ title: name, files: [uri] });
  } else {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
}
let cancelled = false;
function busy(text, progress) { $('#busy').hidden = !text; $('#busyText').textContent = text || ''; $('#bar').hidden = !progress; $('#cancel').hidden = !progress; $('#bar').value = 0; }
let exportDone = null;
async function exportVideo() {
  if (recorder) throw new Error('กำลังส่งออกอยู่');
  if (!S.clips.length) { toast('ยังไม่มีคลิปในไทม์ไลน์'); throw new Error('ยังไม่มีคลิปในไทม์ไลน์'); }
  pause(); closePanels(); await initAudio();
  const type = ['video/mp4;codecs=avc1.4D0028,mp4a.40.2', 'video/mp4;codecs=avc1.42E028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'].find(m => MediaRecorder.isTypeSupported(m));
  seek(0); busy('กำลังส่งออก อย่าสลับออกจากแอปจนกว่าจะเสร็จ', true);
  await new Promise(r => setTimeout(r, 600));
  const stream = canvas.captureStream(30);
  audio.out.stream.getAudioTracks().forEach(a => stream.addTrack(a.clone()));
  const chunks = [];
  cancelled = false;
  recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8e6, audioBitsPerSecond: 160000 });
  recorder.ondataavailable = e => chunks.push(e.data);
  let done, fail;
  const result = new Promise((res, rej) => { done = res; fail = rej; });
  recorder.onstop = async () => {
    recorder = null; stream.getTracks().forEach(x => x.stop());
    if (cancelled) { busy(''); return fail(new Error('ยกเลิกการส่งออกแล้ว')); }
    const ext = type.includes('mp4') ? 'mp4' : 'webm';
    busy('กำลังบันทึกไฟล์');
    const name = `G32-${Date.now()}.${ext}`;
    try { const where = await deliver(new Blob(chunks, { type }), name); toast(`ส่งออกแล้ว ${where || name}`); done(where || name); }
    catch (e) { toast('บันทึกไฟล์ไม่สำเร็จ: ' + e.message); fail(e); }
    busy('');
  };
  recorder.onerror = e => cancelExport('ส่งออกไม่สำเร็จ: ' + (e.error?.message || 'ตัวเข้ารหัสวิดีโอขัดข้อง'));
  recorder.start(1000);
  play();
  return result;
}
function cancelExport(reason) { if (!recorder) return; cancelled = true; pause(); recorder.stop(); if (reason) toast(reason); }
document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelExport('ยกเลิกการส่งออก เพราะสลับออกจากแอป'); pause(); } });

/* ---------- ซับอัตโนมัติ ---------- */
function wav(samples, rate) {
  const v = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const str = (o, s) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true));
  return new Blob([v], { type: 'audio/wav' });
}
async function speechAudio(c) {
  await initAudio();
  const buf = await audio.ac.decodeAudioData(await media.get(c.media).blob.arrayBuffer());
  const len = Math.min(c.dur * c.speed, 600);
  const off = new OfflineAudioContext(1, Math.ceil(len * 16000), 16000), src = off.createBufferSource();
  src.buffer = buf; src.connect(off.destination); src.start(0, c.in, len);
  return { samples: (await off.startRendering()).getChannelData(0), len };
}
async function geminiSubs(samples) {
  const key = localStorage.getItem('g32-key-gemini');
  if (!key) throw new Error('ยังไม่ได้ใส่ Gemini API key ในตั้งค่า');
  const data = await toBase64(wav(samples, 16000));
  const model = encodeURIComponent(localStorage.getItem('g32-model-gemini') || 'gemini-3.8-flash');
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({ contents: [{ parts: [{ inlineData: { mimeType: 'audio/wav', data } }, { text: 'ถอดเสียงพูดเป็นคำบรรยายภาษาไทย แบ่งเป็นท่อนสั้นๆ ไม่เกินประมาณ 30 ตัวอักษร ตอบเป็น JSON array ของ {"start":วินาที,"end":วินาที,"text":"ข้อความ"} เท่านั้น ถ้าไม่มีเสียงพูดตอบ []' }] }], generationConfig: { responseMimeType: 'application/json' } })
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error?.message || res.status);
  return JSON.parse(json.candidates[0].content.parts.map(p => p.text || '').join(''));
}
// ตัวถอดเสียงที่ฝึกมาเพื่อภาษาไทย: รุ่นเบาสำหรับมือถือ รุ่นแม่นสำหรับคอม
const WHISPER = { light: 'supersuphot/distill-whisper-th-small-timestamped', accurate: 'phagehunter/whisper-th-small-onnx' };
function whisperModel() {
  const saved = localStorage.getItem('g32-whisper');
  return Object.values(WHISPER).includes(saved) ? saved : nativeApp() ? WHISPER.light : WHISPER.accurate;
}
let sttWorker = null;
function localSubs(samples, language) {
  return new Promise((res, rej) => {
    sttWorker = sttWorker || new Worker('stt-worker.js', { type: 'module' });
    const stop = e => { sttWorker.terminate(); sttWorker = null; rej(new Error(e)); };
    sttWorker.onerror = e => stop(e.message || 'เปิดตัวถอดเสียงไม่ได้');
    sttWorker.onmessage = ({ data }) => {
      if (data.status) return busy(data.status);
      if (data.error) return stop(data.error);
      res(data.chunks.map(x => ({ start: x.timestamp[0], end: x.timestamp[1] ?? samples.length / 16000, text: x.text.trim() })));
    };
    sttWorker.postMessage({ samples, language, model: whisperModel() });
  });
}
function shortLines(subs) {
  const out = [];
  for (const s of subs) {
    const start = Number(s.start), end = Number(s.end);
    // ตัวถอดเสียงบางครั้งวนซ้ำตัวเดิมยาวๆ จึงยุบเหลือสองรอบ
    const text = String(s.text || '').replace(/(.{1,12}?)\1{4,}/g, '$1$1').trim();
    if (!(end > start) || !text) continue;
    const words = segmenter ? [...segmenter.segment(text)].map(x => x.segment) : text.split(/(\s+)/);
    const lines = [''];
    for (const w of words) { if (lines[lines.length - 1] && (lines[lines.length - 1] + w).length > 34) lines.push(''); lines[lines.length - 1] += w; }
    let at = start;
    for (const line of lines) { const d = (end - start) * line.length / text.length; out.push({ start: at, end: at + d, text: line.trim() }); at += d; }
  }
  return out;
}
async function transcribe(c, engine, language = 'th') {
  if (!c || !['video', 'audio'].includes(c.type)) throw new Error('เลือกคลิปที่มีเสียงพูดก่อน');
  engine = engine || localStorage.getItem('g32-stt') || (localStorage.getItem('g32-key-gemini') ? 'gemini' : 'local');
  pause(); await flush(); busy('กำลังถอดเสียงเป็นซับ');
  try {
    const { samples, len } = await speechAudio(c);
    const subs = shortLines(engine === 'gemini' ? await geminiSubs(samples) : await localSubs(samples, language));
    if (!subs.length) throw new Error('ไม่พบเสียงพูด');
    mark();
    const layer = S.layers++;
    for (const s of subs) {
      const to = Math.min(s.end, len);
      if (to > s.start) S.clips.push(base({ type: 'text', text: s.text, size: 52, color: '#ffffff', layer, y: .3, start: c.start + s.start / c.speed, dur: (to - s.start) / c.speed }));
    }
    refresh(); toast(`เพิ่มซับ ${subs.length} ท่อนแล้ว`);
    return subs;
  } finally { busy(''); }
}
function autoSub() {
  const c = picked() && ['video', 'audio'].includes(picked().type) ? picked() : S.clips.find(x => x.type === 'video');
  transcribe(c).catch(e => toast('ทำซับไม่สำเร็จ: ' + e.message));
}

/* ---------- ปุ่ม ---------- */
function closePanels() { document.querySelectorAll('aside').forEach(a => a.classList.remove('open')); $('main').classList.remove('chatting'); }
function openPanel(id) { closePanels(); $('#' + id).classList.add('open'); $('main').classList.toggle('chatting', id === 'chat'); }
document.querySelectorAll('[data-open]').forEach(b => b.onclick = () => openPanel(b.dataset.open));
document.querySelectorAll('.close').forEach(b => b.onclick = closePanels);
$('#file').onchange = e => { closePanels(); importFiles([...e.target.files]).then(() => e.target.value = ''); };
$('#play').onclick = () => playing ? pause() : play();
$('#split').onclick = split;
$('#del').onclick = remove;
$('#undo').onclick = undo;
$('#addText').onclick = () => addText();
$('#sub').onclick = autoSub;
$('#export').onclick = () => exportVideo().catch(() => { });
$('#cancel').onclick = () => cancelExport();
for (const b of $('#ratio').children) b.onclick = () => { mark(); S.ratio = b.dataset.v; refresh(); };
$('#start').onclick = () => $('#file').click();
$('#copy').onclick = () => {
  const c = picked();
  if (!c) return toast('แตะคลิปที่จะคัดลอกก่อน');
  pause(); mark();
  const d = { ...c, id: uid(), start: c.start + c.dur };
  d.layer = freeLayer(c.layer, d.start, d.dur); S.clips.push(d); sel = d.id; refresh();
};
let pinch = null;
const spread = e => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
$('#timeline').addEventListener('touchstart', e => { if (e.touches.length === 2) { drag = null; pinch = { d: spread(e), pps }; } }, { passive: true });
$('#timeline').addEventListener('touchmove', e => { if (pinch && e.touches.length === 2) { e.preventDefault(); pps = Math.max(12, Math.min(160, pinch.pps * spread(e) / pinch.d)); $('#zoom').value = pps; drawTimeline(); playhead(); } }, { passive: false });
$('#timeline').addEventListener('touchend', () => pinch = null, { passive: true });
$('#zoom').oninput = e => { pps = +e.target.value; drawTimeline(); playhead(); };
const nativeApp = () => window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform();
const canDownload = () => !!(window.g32native || (nativeApp() && window.Capacitor.Plugins.G32Download));
async function downloadLink(url) {
  if (!canDownload()) throw new Error('โหลดจากลิงก์ใช้ได้เฉพาะในแอปที่ติดตั้ง');
  url = (String(url).match(/https?:\/\/\S+/) || [''])[0];
  if (!url) throw new Error('ไม่พบลิงก์');
  busy('กำลังโหลดคลิปจากลิงก์ ครั้งแรกอาจนานกว่าปกติ');
  try {
    let name, data;
    if (window.g32native) ({ name, data } = await window.g32native.download(url));
    else {
      const r = await window.Capacitor.Plugins.G32Download.download({ url });
      name = r.name; data = await (await fetch(window.Capacitor.convertFileSrc(r.path))).blob();
    }
    const added = await importFiles([new File([data], `link-${name}`, { type: 'video/mp4' })]);
    if (!added.length) throw new Error('เปิดคลิปที่โหลดมาไม่ได้');
    return added[0];
  } finally { busy(''); }
}
const linkFrom = input => downloadLink(input.value).then(() => input.value = '').catch(e => toast('โหลดไม่สำเร็จ: ' + e.message));
$('#linkBtn').onclick = () => linkFrom($('#link'));
addEventListener('keydown', e => {
  if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || recorder || !$('#home').hidden || document.querySelector('dialog[open]')) return;
  if (e.code === 'Space') { e.preventDefault(); playing ? pause() : play(); }
  else if (e.code === 'KeyS' && !e.ctrlKey) split();
  else if (e.code === 'Delete') remove();
  else if (e.ctrlKey && e.code === 'KeyZ') undo();
});
addEventListener('resize', drawTimeline);

