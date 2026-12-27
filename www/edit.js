'use strict';
// คำสั่งตัดต่อ: ลบแบบชิด ตัดหัว/ท้าย หยุดภาพ แยกเสียง ตัดช่วงเงียบ
const under = types => {
  const fits = c => c && types.includes(c.type) && t > c.start + .05 && t < c.start + c.dur - .05;
  return fits(picked()) ? picked() : S.clips.filter(fits).sort((a, b) => a.layer - b.layer)[0];
};
// เลื่อนคลิปหลังจุด from ไปทางซ้าย/ขวา (layer ว่าง = ทุกชั้น)
function ripple(from, by, layer, skip) {
  for (const x of S.clips) if (x !== skip && x.start >= from - .01 && (layer === undefined || x.layer === layer)) x.start = Math.max(0, x.start + by);
}
function rippleDelete(c = picked()) {
  if (!c) throw new Error('แตะคลิปที่จะลบก่อน');
  pause(); mark();
  S.clips = S.clips.filter(x => x !== c);
  ripple(c.start + c.dur, -c.dur, c.layer);
  if (sel === c.id) sel = null;
  refresh();
}
// side = 'head' ลบส่วนก่อนเส้นเล่น, 'tail' ลบส่วนหลังเส้นเล่น คลิปในแทร็กหลักจะเลื่อนมาชิดกัน
function trim(side, c = under(['video', 'audio', 'image', 'text'])) {
  if (!c || !(t > c.start + .05 && t < c.start + c.dur - .05)) throw new Error('เลื่อนเส้นสีแดงไปกลางคลิปก่อน');
  pause(); mark();
  const end = c.start + c.dur;
  if (side === 'head') {
    const cut = t - c.start;
    if (c.type === 'video' || c.type === 'audio') c.in += cut * c.speed;
    c.dur -= cut;
    if (c.layer === 0) ripple(end, -cut, 0, c); else c.start += cut;
    seek(c.start);
  } else {
    const cut = end - t;
    c.dur -= cut;
    if (c.layer === 0) ripple(end, -cut, 0, c);
  }
  sel = c.id; refresh();
  return c;
}
async function freezeFrame(seconds = 2) {
  const c = under(['video']) || S.clips.find(x => x.type === 'video' && t >= x.start && t < x.start + x.dur);
  if (!c) throw new Error('เลื่อนเส้นสีแดงไปบนวิดีโอก่อน');
  pause(); busy('กำลังหยุดภาพ');
  try {
    const at = t; await renderAt(at);
    const v = element(c).el, shot = document.createElement('canvas');
    shot.width = v.videoWidth; shot.height = v.videoHeight;
    shot.getContext('2d').drawImage(v, 0, 0);
    const blob = await new Promise(res => shot.toBlob(res, 'image/jpeg', .92));
    const [m] = await importFiles([new File([blob], 'freeze.jpg', { type: 'image/jpeg' })], false);
    mark();
    if (at > c.start + .05 && at < c.start + c.dur - .05) {
      const cut = at - c.start, rest = { ...c, id: uid(), start: at, dur: c.dur - cut, in: c.in + cut * c.speed, trans: 'none', fadeIn: 0 };
      c.dur = cut; c.fadeOut = 0; S.clips.push(rest);
    }
    ripple(at, seconds, c.layer, c);
    const still = { ...c, id: uid(), type: 'image', media: m.id, start: at, dur: seconds, in: 0, speed: 1, trans: 'none', motion: 'none', fadeIn: 0, fadeOut: 0 };
    S.clips.push(still); sel = still.id; refresh();
    return still;
  } finally { busy(''); }
}
async function detachAudio(c = under(['video']) || picked()) {
  if (!c || c.type !== 'video') throw new Error('เลือกคลิปวิดีโอก่อน');
  const m = media.get(c.media);
  if (!m.peaks) { m.peaks = await peaksOf(m.blob); const { url, img, ...stored } = m; await idb('media', 'readwrite', o => o.put(stored)); }
  if (!m.peaks.length) throw new Error('คลิปนี้ไม่มีเสียง');
  pause(); mark();
  const sound = base({ type: 'audio', media: c.media, start: c.start, dur: c.dur, in: c.in, speed: c.speed, vol: c.vol });
  sound.layer = freeLayer(1, sound.start, sound.dur);
  c.vol = 0; S.clips.push(sound); sel = sound.id; refresh();
  return sound;
}
// หาช่วงที่มีเสียงพูด คืนเป็นวินาทีในสัญญาณ [[เริ่ม, จบ], ...]
function speechParts(samples, rate, { minGap = .45, pad = .12 } = {}) {
  const size = Math.round(rate * .02), level = [];
  for (let i = 0; i < samples.length; i += size) {
    let sum = 0, n = Math.min(size, samples.length - i);
    for (let j = i; j < i + n; j++) sum += samples[j] * samples[j];
    level.push(Math.sqrt(sum / n));
  }
  const sorted = [...level].sort((a, b) => a - b), loud = sorted[Math.floor(sorted.length * .95)] || 0;
  const threshold = Math.max(loud * .08, .004), parts = [], length = samples.length / rate;
  level.forEach((v, i) => {
    if (v < threshold) return;
    const from = Math.max(0, i * .02 - pad), to = Math.min(length, (i + 1) * .02 + pad), last = parts[parts.length - 1];
    if (last && from - last[1] < minGap) last[1] = to; else parts.push([from, to]);
  });
  return parts;
}
async function removeSilence(c = picked() && ['video', 'audio'].includes(picked().type) ? picked() : S.clips.find(x => x.type === 'video')) {
  if (!c || !['video', 'audio'].includes(c.type)) throw new Error('เลือกคลิปที่มีเสียงพูดก่อน');
  pause(); busy('กำลังหาช่วงเงียบ');
  try {
    const { samples, len } = await speechAudio(c);
    const parts = speechParts(samples, 16000);
    if (!parts.length) throw new Error('ไม่พบเสียงพูดในคลิปนี้');
    const kept = parts.reduce((a, [from, to]) => a + (to - from), 0), removed = (len - kept) / c.speed;
    if (removed < .3) throw new Error('คลิปนี้ไม่มีช่วงเงียบให้ตัด');
    mark();
    const end = c.start + c.dur;
    let at = c.start;
    const pieces = parts.map(([from, to], i) => {
      const piece = { ...c, id: uid(), start: at, in: c.in + from, dur: (to - from) / c.speed, trans: i ? 'none' : c.trans, fadeIn: i ? 0 : c.fadeIn, fadeOut: i === parts.length - 1 ? c.fadeOut : 0 };
      at += piece.dur; return piece;
    });
    S.clips = S.clips.filter(x => x !== c);
    ripple(end, at - end);
    S.clips.push(...pieces); sel = pieces[0].id; refresh();
    toast(`ตัดช่วงเงียบออก ${removed.toFixed(1)} วินาที`);
    return { pieces: pieces.length, removed_seconds: +removed.toFixed(2) };
  } finally { busy(''); }
}
const act = fn => async () => { try { await fn(); } catch (e) { toast(e.message); } };

/* ---------- ให้ AI ใช้ได้ด้วย ---------- */
const needTimeline = () => { if (S.photo) throw new Error('งานแต่งรูปไม่มีไทม์ไลน์'); };
tool('ripple_delete', 'Delete one clip and close the gap on its track.', { clip_id: str('clip id') }, ['clip_id'], a => { needTimeline(); rippleDelete(clipById(a.clip_id)); return { data: projectInfo() }; });
tool('freeze_frame', 'Hold the video frame at a timeline time as a still image and push the rest of the track back.', { at: num('timeline seconds'), seconds: num('length of the still, default 2') }, ['at'], async a => { needTimeline(); sel = null; seek(clamp(a.at, 0, 36000)); return { data: brief(await freezeFrame(clamp(a.seconds || 2, .2, 30))) }; });
tool('detach_audio', 'Move the sound of a video clip onto its own audio track and mute the video.', { clip_id: str('video clip id') }, ['clip_id'], async a => { needTimeline(); return { data: brief(await detachAudio(clipById(a.clip_id))) }; });
tool('remove_silence', 'Cut the silent gaps out of one video or audio clip with speech. Later clips move earlier. Do this before making subtitles.', { clip_id: str('clip id') }, ['clip_id'], async a => { needTimeline(); return { data: await removeSilence(clipById(a.clip_id)) }; });
