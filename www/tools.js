'use strict';
// คำสั่งที่ AI ใช้ได้ ทั้งแชตในแอปและ MCP
const num = d => ({ type: 'number', description: d }), str = d => ({ type: 'string', description: d });
const pickOf = (values, d) => ({ type: 'string', enum: values, description: d });
const TOOLS = [];
function tool(name, description, properties, required, run, global) {
  TOOLS.push({ name, description, schema: { type: 'object', properties, required }, run, global });
}
const clipById = id => { const c = S.clips.find(x => x.id === id); if (!c) throw new Error(`ไม่พบคลิป ${id}`); return c; };
const clamp = (v, lo, hi) => { v = Number(v); if (!isFinite(v)) throw new Error('ค่าตัวเลขไม่ถูกต้อง'); return Math.max(lo, Math.min(hi, v)); };
// ชื่อที่ AI ใช้ กับชื่อค่าในคลิป [ต่ำสุด, สูงสุด]
const NUMBERS = { brightness: ['bright', .4, 1.8], contrast: ['contrast', .4, 1.8], saturation: ['sat', 0, 2], hue: ['hue', -180, 180], rotate: ['rot', -360, 360], opacity: ['opacity', 0, 1], fade_in: ['fadeIn', 0, 5], fade_out: ['fadeOut', 0, 5], crop_left: ['cropL', 0, .45], crop_right: ['cropR', 0, .45], crop_top: ['cropT', 0, .45], crop_bottom: ['cropB', 0, .45] };
const CHOICES = { effect: ['fx', () => EFFECTS], motion: ['motion', () => MOTIONS], blend: ['blend', () => BLENDS], text_style: ['style', () => STYLES], text_animation: ['anim', () => ANIMS] };
const extras = c => Object.fromEntries([...Object.entries(NUMBERS), ...Object.entries(CHOICES)].filter(([, [key]]) => c[key] !== undefined && c[key] !== DEFAULTS[key]).map(([name, [key]]) => [name, c[key]]));
const brief = c => ({ ...extras(c), ...(c.flipH && { flip_horizontal: true }), ...(c.flipV && { flip_vertical: true }), ...(c.key && { green_screen: c.keyColor || '#00ff00' }), id: c.id, type: c.type, layer: c.layer, start: +c.start.toFixed(2), duration: +c.dur.toFixed(2), ...(c.type === 'text' ? { text: c.text, size: c.size, color: c.color } : { media_id: c.media, source_in: +c.in.toFixed(2), speed: c.speed, volume: c.vol, fit: c.fit, filter: c.filter }), transition: c.trans, scale: c.scale, x: c.x, y: c.y });
const projectInfo = () => ({ project_id: pid, name: pname, ratio: S.ratio, duration: +total().toFixed(2), playhead: +t.toFixed(2), layers: S.layers, clips: S.clips.map(brief), media: [...media.values()].map(m => ({ media_id: m.id, name: m.name, type: m.type, duration: +m.dur.toFixed(2) })), filters: Object.keys(FILTERS), transitions: Object.keys(TRANS), effects: Object.keys(EFFECTS), motions: Object.keys(MOTIONS), text_styles: Object.keys(STYLES), text_animations: Object.keys(ANIMS), ...(S.photo && { kind: 'photo', ratio: undefined, size: [S.photo.w, S.photo.h] }) });

const settle = el => new Promise(res => { const from = Date.now(); (function check() { if ((!el.seeking && el.readyState >= 2) || Date.now() - from > 4000) res(); else setTimeout(check, 30); })(); });
function jpeg(source, w, h, max = 512) {
  const c = document.createElement('canvas'), k = Math.min(1, max / Math.max(w, h));
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', .7).split(',')[1];
}
async function renderAt(time) {
  pause();
  t = Math.max(0, Math.min(time, Math.max(0, total() - .02)));
  sync();
  await Promise.all(S.clips.filter(c => c.type === 'video' && t >= c.start && t < c.start + c.dur).map(c => settle(element(c).el)));
  draw(); playhead();
}

tool('get_project', 'Get the open project: clips, media library, ratio, duration. Call this before editing. Layer 0 is drawn first (bottom); higher layers are on top. Times are in seconds.', {}, [], () => ({ data: projectInfo() }));
tool('view_timeline', 'See the edited video: returns rendered frames at the given times (max 8). Without times, samples evenly.', { times: { type: 'array', items: { type: 'number' } } }, [], async a => {
  if (!S.clips.length) throw new Error('ไทม์ไลน์ว่าง');
  const back = t;
  const times = (a.times && a.times.length ? a.times : [0, 1, 2, 3, 4, 5].map(i => total() * (i + .5) / 6)).slice(0, 8).map(Number);
  const images = [];
  for (const at of times) { await renderAt(at); images.push(jpeg(canvas, canvas.width, canvas.height)); }
  seek(back);
  return { data: { frame_times: times.map(x => +x.toFixed(2)) }, images };
});
tool('view_media', 'See frames of a source clip or image in the media library.', { media_id: str('from get_project'), count: num('number of frames, 1-8') }, ['media_id'], async a => {
  const m = media.get(a.media_id);
  if (!m || m.type === 'audio') throw new Error('ไม่พบวิดีโอหรือรูปนี้');
  if (m.type === 'image') return { data: { name: m.name }, images: [jpeg(m.img, m.img.naturalWidth, m.img.naturalHeight)] };
  const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.src = m.url;
  await settle(v);
  const n = Math.round(clamp(a.count || 4, 1, 8)), images = [], times = [];
  for (let i = 0; i < n; i++) { const at = (i + .5) * m.dur / n; v.currentTime = at; await settle(v); images.push(jpeg(v, v.videoWidth, v.videoHeight)); times.push(+at.toFixed(2)); }
  v.removeAttribute('src'); v.load();
  return { data: { name: m.name, frame_times: times }, images };
});
tool('add_clip', 'Put a media item on the timeline. Without start, video/images are appended to the main track and audio starts at 0.', { media_id: str('from get_project'), start: num('seconds'), layer: num('track number') }, ['media_id'], a => {
  const m = media.get(a.media_id);
  if (!m) throw new Error('ไม่พบสื่อ');
  const c = addClip(m);
  if (a.start !== undefined) c.start = clamp(a.start, 0, 36000);
  if (a.layer !== undefined) c.layer = Math.round(clamp(a.layer, 0, 20));
  else if (a.start !== undefined) { c.layer = -1; c.layer = freeLayer(m.type === 'audio' ? 1 : 0, c.start, c.dur); }
  S.layers = Math.max(S.layers, c.layer + 1); refresh();
  return { data: brief(c) };
});
tool('add_text', 'Add a text overlay.', { text: str('the text'), start: num('seconds'), duration: num('seconds'), size: num('font size 24-160'), color: str('#rrggbb'), y: num('vertical position -0.5 (top) to 0.5 (bottom), 0 = center') }, ['text', 'start', 'duration'], a => {
  mark();
  const c = base({ type: 'text', text: String(a.text), start: clamp(a.start, 0, 36000), dur: clamp(a.duration, .2, 36000), size: clamp(a.size || 64, 24, 160), color: /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : '#ffffff', y: clamp(a.y || 0, -.5, .5) });
  c.layer = freeLayer(1, c.start, c.dur); S.clips.push(c); sel = c.id; refresh();
  return { data: brief(c) };
});
tool('update_clip', 'Change properties of one clip. Only send the fields to change.', { clip_id: str('clip id'), start: num('timeline start'), duration: num('length on timeline'), source_in: num('where to start inside the source media'), layer: num('track'), speed: num('0.25-4'), volume: num('0-2'), scale: num('0.2-3'), x: num('-0.5 to 0.5'), y: num('-0.5 to 0.5'), fit: pickOf(['contain', 'cover'], 'cover fills the frame'), filter: pickOf(Object.keys(FILTERS), 'color filter'), transition: pickOf(Object.keys(TRANS), 'entry transition'), text: str('text clips only'), size: num('text size'), color: str('#rrggbb'), ...Object.fromEntries(Object.entries(NUMBERS).map(([name, [, lo, hi]]) => [name, num(`${lo} to ${hi}`)])), flip_horizontal: { type: 'boolean' }, flip_vertical: { type: 'boolean' }, effect: pickOf(['none', 'vignette', 'pixel', 'shake', 'mirror'], 'picture effect'), motion: pickOf(['none', 'zoomin', 'zoomout', 'left', 'right', 'up'], 'slow camera move over the clip'), blend: pickOf(['source-over', 'screen', 'multiply', 'overlay', 'lighten'], 'blend mode'), text_style: pickOf(['outline', 'box', 'shadow', 'neon', 'plain'], 'text clips'), text_animation: pickOf(['none', 'pop', 'type', 'rise'], 'text clips'), green_screen: str('#rrggbb color to make transparent, or "off"') }, ['clip_id'], a => {
  const c = clipById(a.clip_id), timed = c.type === 'video' || c.type === 'audio';
  mark();
  if (a.speed !== undefined && timed) apply(c, 'speed', clamp(a.speed, .25, 4));
  if (a.source_in !== undefined && timed) { c.in = clamp(a.source_in, 0, media.get(c.media).dur - .2); c.dur = Math.min(c.dur, (media.get(c.media).dur - c.in) / c.speed); }
  if (a.start !== undefined) apply(c, 'start', clamp(a.start, 0, 36000));
  if (a.duration !== undefined) apply(c, 'dur', clamp(a.duration, .2, 36000));
  if (a.layer !== undefined) { c.layer = Math.round(clamp(a.layer, 0, 20)); S.layers = Math.max(S.layers, c.layer + 1); }
  if (a.volume !== undefined) c.vol = clamp(a.volume, 0, 2);
  if (a.scale !== undefined) c.scale = clamp(a.scale, .1, 3);
  if (a.x !== undefined) c.x = clamp(a.x, -.5, .5);
  if (a.y !== undefined) c.y = clamp(a.y, -.5, .5);
  if (a.fit !== undefined) c.fit = a.fit === 'cover' ? 'cover' : 'contain';
  if (a.filter !== undefined) { if (!FILTERS[a.filter]) throw new Error('ไม่มีฟิลเตอร์นี้'); c.filter = a.filter; }
  if (a.transition !== undefined) { if (!TRANS[a.transition]) throw new Error('ไม่มีทรานสิชันนี้'); c.trans = a.transition; }
  for (const [name, [key, lo, hi]] of Object.entries(NUMBERS)) if (a[name] !== undefined) c[key] = clamp(a[name], lo, hi);
  for (const [name, [key, list]] of Object.entries(CHOICES)) if (a[name] !== undefined) { if (!list()[a[name]]) throw new Error(`ไม่มี ${name} นี้`); c[key] = a[name]; }
  if (a.flip_horizontal !== undefined) c.flipH = !!a.flip_horizontal;
  if (a.flip_vertical !== undefined) c.flipV = !!a.flip_vertical;
  if (a.green_screen !== undefined) { c.key = /^#[0-9a-f]{6}$/i.test(a.green_screen); if (c.key) c.keyColor = a.green_screen; }
  if (c.type === 'text') { if (a.text !== undefined) c.text = String(a.text); if (a.size !== undefined) c.size = clamp(a.size, 24, 160); if (/^#[0-9a-f]{6}$/i.test(a.color)) c.color = a.color; }
  refresh();
  return { data: brief(c) };
});
tool('split_clip', 'Cut a clip in two at a timeline time.', { clip_id: str('clip id'), at: num('timeline seconds, inside the clip') }, ['clip_id', 'at'], a => {
  const c = clipById(a.clip_id), at = Number(a.at);
  if (!(at > c.start + .05 && at < c.start + c.dur - .05)) throw new Error('จุดตัดต้องอยู่ภายในคลิป');
  mark();
  const cut = at - c.start, b = { ...c, id: uid(), start: at, dur: c.dur - cut, in: c.in + cut * c.speed, trans: 'none' };
  c.dur = cut; S.clips.push(b); refresh();
  return { data: { first: brief(c), second: brief(b) } };
});
tool('delete_clips', 'Delete clips from the timeline (undo can restore them).', { clip_ids: { type: 'array', items: { type: 'string' } } }, ['clip_ids'], a => {
  const ids = a.clip_ids.map(id => clipById(id).id);
  mark(); S.clips = S.clips.filter(c => !ids.includes(c.id)); sel = null; refresh();
  return { data: { deleted: ids.length } };
});
tool('set_ratio', 'Change the video aspect ratio.', { ratio: pickOf(Object.keys(SIZES), 'aspect ratio') }, ['ratio'], a => {
  if (S.photo) throw new Error('งานแต่งรูปใช้ขนาดของรูปต้นฉบับ');
  if (!SIZES[a.ratio]) throw new Error('สัดส่วนไม่ถูกต้อง');
  mark(); S.ratio = a.ratio; refresh();
  return { data: { ratio: S.ratio } };
});
tool('undo', 'Undo the last edit.', {}, [], () => { undo(); return { data: projectInfo() }; });
tool('make_subtitles', 'Transcribe speech in a video/audio clip and add subtitle text clips.', { clip_id: str('clip id'), engine: pickOf(['local', 'gemini'], 'local = offline Whisper, gemini = needs Gemini key') }, ['clip_id'], async a => ({ data: { lines: await transcribe(clipById(a.clip_id), a.engine) } }));
tool('download_link', 'Download a video from a link into the media library and timeline.', { url: str('http(s) URL') }, ['url'], async a => { const m = await downloadLink(a.url); return { data: { media_id: m.id, name: m.name, duration: m.dur } }; });
tool('remove_media', 'Remove a file from the media library and timeline. Asks the user to confirm.', { media_id: str('media id') }, ['media_id'], async a => {
  const m = media.get(a.media_id);
  if (!m) throw new Error('ไม่พบสื่อ');
  if (!await ask(`AI ขอลบ ${m.name}`, { body: 'ไฟล์จะถูกเอาออกจากคลังและไทม์ไลน์ กู้คืนไม่ได้', ok: 'ลบ' })) throw new Error('ผู้ใช้ไม่อนุญาต');
  pause(); S.clips = S.clips.filter(c => c.media !== m.id); media.delete(m.id); history.length = 0;
  await idb('media', 'readwrite', o => o.delete(m.id)); drawBin(); refresh();
  return { data: { removed: m.name } };
});
tool('export_video', 'Render and save the final video (takes as long as the video is). In a photo project this saves the image.', { resolution: pickOf(['720', '1080'], 'video resolution, default 720'), fps: pickOf(['30', '60'], 'default 30') }, [], async a => ({ data: { saved: await exportVideo({ res: Number(a.resolution) || 720, fps: Number(a.fps) || 30 }) } }));
tool('list_projects', 'List saved projects.', {}, [], async () => ({ data: (await allProjects()).map(p => ({ project_id: p.id, name: p.name, duration: p.duration, updated: new Date(p.updated).toISOString(), open: p.id === pid })) }), true);
tool('new_project', 'Create and open a new project.', { name: str('project name'), ratio: pickOf(Object.keys(SIZES), 'aspect ratio') }, [], async a => ({ data: { project_id: await newProject(a.name, a.ratio) } }), true);
tool('open_project', 'Open a saved project.', { project_id: str('from list_projects') }, ['project_id'], async a => { await openProject(a.project_id); return { data: projectInfo() }; }, true);
tool('rename_project', 'Rename the open project.', { name: str('new name') }, ['name'], a => { pname = String(a.name).slice(0, 80); $('#pname').value = pname; save(); return { data: { name: pname } }; });
tool('delete_project', 'Delete a saved project. Asks the user to confirm.', { project_id: str('from list_projects') }, ['project_id'], async a => {
  const p = (await allProjects()).find(x => x.id === a.project_id);
  if (!p) throw new Error('ไม่พบโปรเจกต์');
  if (!await ask(`AI ขอลบโปรเจกต์ ${p.name}`, { body: 'กู้คืนไม่ได้', ok: 'ลบ' })) throw new Error('ผู้ใช้ไม่อนุญาต');
  const current = p.id === pid;
  await deleteProject(p.id);
  if (current || !$('#home').hidden) await showHome();
  return { data: { deleted: p.name } };
}, true);
tool('generate_voiceover', 'Create a spoken voiceover from text with the configured AI service and place it on the timeline.', { text: str('words to speak'), style: str('how to say it, e.g. warm, excited, slow'), voice: str('cloud voice: Kore, Puck, Charon, Aoede, Leda, Fenrir, Sulafat or Enceladus'), start: num('timeline seconds') }, ['text'], async a => {
  const file = await whileMaking('กำลังสร้างเสียงพากย์', signal => voiceFile(String(a.text), { voice: a.voice, style: String(a.style || ''), signal }));
  return { data: brief(await placeSound(file, a.start, false)) };
});
tool('generate_music', 'Create background music with the configured AI service (the cloud one costs money) and place it on the timeline, quieter and trimmed to the video.', { prompt: str('style, mood, instruments'), seconds: num('length in seconds'), instrumental: { type: 'boolean', description: 'no vocals, default true' }, lyrics: str('only when instrumental is false'), start: num('timeline seconds') }, ['prompt'], async (a, source) => {
  if (source !== 'ปุ่มในแอป' && audioEngine() === 'gemini' && !await ask('AI ขอสร้างเพลงด้วย Lyria 4', { body: 'คิดเงินกับคีย์ของคุณประมาณ 0.10 ดอลลาร์', ok: 'สร้าง' })) throw new Error('ผู้ใช้ไม่อนุญาต');
  const file = await whileMaking('กำลังสร้างเพลง', signal => musicFile({ prompt: String(a.prompt), lyrics: String(a.lyrics || ''), instrumental: a.instrumental !== false, seconds: clamp(a.seconds || 60, 10, 300), signal }));
  return { data: brief(await placeSound(file, a.start, true)) };
});
tool('generate_image', 'Create an image with the configured AI service and put it on the timeline.', { prompt: str('what to draw'), start: num('timeline seconds'), duration: num('seconds') }, ['prompt'], async a => {
  busy('กำลังสร้างรูป');
  try {
    const [m] = await importFiles([await imageFile(String(a.prompt))], false);
    const c = addClip(m);
    if (a.duration !== undefined) c.dur = clamp(a.duration, .2, 600);
    if (a.start !== undefined) { c.start = clamp(a.start, 0, 36000); c.layer = -1; c.layer = freeLayer(0, c.start, c.dur); }
    refresh();
    return { data: brief(c) };
  } finally { busy(''); }
});

async function runTool(list, name, args, source = 'แชต') {
  const found = list.find(x => x.name === name);
  if (!found) throw new Error(`ไม่มีคำสั่ง ${name}`);
  if (recorder) throw new Error('กำลังส่งออกวิดีโออยู่ รอให้เสร็จก่อน');
  if (!found.global && !found.external) {
    if (!pid) throw new Error('ยังไม่ได้เปิดโปรเจกต์ ใช้ new_project หรือ open_project ก่อน');
    if (!$('#home').hidden) showEditor();
  }
  const entry = logStart(source, name, args);
  try {
    const r = await found.run(args || {}, source);
    logEnd(entry, null, r.data);
    return r;
  } catch (e) { logEnd(entry, e); throw e; }
}
