'use strict';
// เสียงพากย์และเพลงจาก AI: Gemini ด้วยคีย์ของผู้ใช้ หรือเซิร์ฟเวอร์บนคอมของผู้ใช้เอง (local/g32_audio_server.py)
const VOICES = [['Kore', 'หนักแน่น'], ['Puck', 'สดใส'], ['Charon', 'เล่าข้อมูล'], ['Aoede', 'สบายๆ'], ['Leda', 'อ่อนเยาว์'], ['Fenrir', 'ตื่นเต้น'], ['Sulafat', 'อบอุ่น'], ['Enceladus', 'กระซิบแผ่ว']];
const audioEngine = () => setting('aud-engine', 'gemini') === 'local' ? 'local' : 'gemini';
const pause2s = signal => new Promise((res, rej) => {
  const id = setTimeout(res, 2000);
  signal?.addEventListener('abort', () => { clearTimeout(id); rej(new Error('ยกเลิกแล้ว')); }, { once: true });
});

async function localCall(path, body, method = body ? 'POST' : 'GET') {
  const url = setting('aud-url').replace(/\/+$/, ''), token = setting('aud-token');
  if (!/^https?:\/\//.test(url) || !token) throw new Error('ใส่ที่อยู่และโทเคนของคอมในหน้าต่าง "เสียงจาก AI" ก่อน');
  const r = await rawHttp({ url: url + path, method, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: body && JSON.stringify(body) })
    .catch(() => { throw new Error('ต่อคอมไม่ได้ เปิด g32_audio_server.py อยู่ไหม และอยู่ Wi-Fi เดียวกันหรือเปล่า'); });
  let data = {};
  try { data = JSON.parse(r.text); } catch (e) { }
  if (r.status >= 400) throw new Error(data.error || `คอมตอบ ${r.status}`);
  return data;
}
async function localJob(path, body, signal) {
  const { job } = await localCall(path, body);
  try {
    for (let i = 0; i < 450; i++) {
      await pause2s(signal);
      const d = await localCall('/job/' + job);
      if (d.status === 'error') throw new Error(d.error);
      if (d.status === 'done') return { bytes: b64Bytes(d.audio), mime: d.mime };
    }
    throw new Error('คอมใช้เวลานานเกินไป');
  } catch (e) {
    localCall('/job/' + job, undefined, 'DELETE').catch(() => { });
    throw e;
  }
}
async function geminiAudio(model, parts, generationConfig, signal) {
  const key = setting('key-gemini');
  if (!key) throw new Error('ยังไม่ได้ใส่ Gemini API key ในตั้งค่า');
  const d = await api(`${GEMINI}/${encodeURIComponent(model)}:generateContent`, { headers: geminiHeaders(key), signal, body: { contents: [{ parts }], generationConfig } });
  const part = d.candidates?.[0]?.content?.parts?.find(p => p.inlineData);
  if (!part) throw new Error(d.promptFeedback?.blockReason ? 'บริการปฏิเสธข้อความนี้' : 'บริการไม่ส่งเสียงกลับมา');
  return { bytes: b64Bytes(part.inlineData.data), mime: part.inlineData.mimeType || '' };
}
function audioFile(name, { bytes, mime }) {
  if (/mpeg|mp3/.test(mime)) return new File([bytes], name + '.mp3', { type: 'audio/mpeg' });
  if (/wav|ogg/.test(mime)) return new File([bytes], name + '.wav', { type: mime });
  // เสียงดิบไม่มีหัวไฟล์
  const rate = Number(/rate=(\d+)/.exec(mime)?.[1] || 24000), pcm = new Int16Array(bytes.buffer, 0, bytes.length >> 1);
  return new File([wav(Float32Array.from(pcm, v => v / 32768), rate)], name + '.wav', { type: 'audio/wav' });
}

async function voiceFile(text, { voice, style = '', signal } = {}) {
  if (audioEngine() === 'local') return audioFile('voice', await localJob('/voice', { text, style }, signal));
  const name = VOICES.some(v => v[0] === voice) ? voice : setting('aud-voice', 'Kore');
  const part = style.trim() ? { text, speechMetadata: { style: style.trim() } } : { text };
  return audioFile('voice', await geminiAudio(setting('tts-gemini', 'gemini-3.8-flash-tts'), [part], { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: name } } } }, signal));
}
async function musicFile({ prompt, lyrics = '', instrumental = true, seconds = 60, signal }) {
  const words = instrumental ? '' : lyrics.trim();
  if (audioEngine() === 'local') return audioFile('music', await localJob('/music', { prompt, lyrics: words, seconds }, signal));
  const ask = `${prompt}\nLength: about ${Math.round(clamp(seconds, 45, 300))} seconds.\n` + (instrumental ? 'Instrumental only, no vocals.' : words ? `Lyrics:\n${words}` : '');
  return audioFile('music', await geminiAudio(setting('music-gemini', 'lyria-4'), [{ text: ask }], { responseModalities: ['AUDIO', 'TEXT'] }, signal));
}

// วางเสียงที่ได้ลงไทม์ไลน์ เพลงประกอบจะเบาลงและตัดให้พอดีกับวิดีโอ
async function placeSound(file, start, music) {
  const end = S.clips.reduce((a, c) => Math.max(a, c.start + c.dur), 0);
  const [m] = await importFiles([file], false);
  if (!m) throw new Error('เปิดไฟล์เสียงที่ได้มาไม่ได้');
  const c = addClip(m);
  c.start = clamp(start || 0, 0, 36000);
  if (music && end > c.start + 2) {
    c.vol = .4;
    if (c.dur > end - c.start) { c.dur = end - c.start; c.fadeOut = Math.min(1.5, c.dur / 2); }
  }
  c.layer = -1; c.layer = freeLayer(1, c.start, c.dur);
  refresh();
  return c;
}
// ครอบงานสร้างเสียงด้วยหน้ารอที่กดยกเลิกได้
async function whileMaking(label, make) {
  const stop = new AbortController(), began = Date.now();
  const tick = () => busy(`${label} ${Math.round((Date.now() - began) / 1000)} วินาที`, false, () => stop.abort());
  tick();
  const timer = setInterval(tick, 1000);
  try {
    return await make(stop.signal);
  } catch (e) {
    if (stop.signal.aborted) throw new Error('ยกเลิกแล้ว');
    throw e;
  } finally { clearInterval(timer); busy(''); }
}

/* ---------- หน้าต่าง "เสียงจาก AI" ---------- */
let audKind = 'voice';
function drawAudio() {
  const local = $('#audEngine').value === 'local';
  for (const b of $('#audKind').children) b.setAttribute('aria-pressed', b.dataset.v === audKind);
  for (const el of $('#audioDlg').querySelectorAll('[data-for]')) el.hidden = el.dataset.for !== audKind;
  for (const el of $('#audioDlg').querySelectorAll('[data-engine]')) el.hidden = el.dataset.engine !== (local ? 'local' : 'gemini');
  $('#audLyricsBox').hidden = $('#audInstr').checked;
  $('#audNote').textContent = local
    ? (audKind === 'voice' ? 'ใช้ VoxCPM2 บนคอมของคุณ ฟรี สัญญาอนุญาต Apache 2.0 ใช้เชิงพาณิชย์ได้' : 'ใช้ ACE-Step 1.5 บนคอมของคุณ ฟรี สัญญาอนุญาต MIT ใช้เชิงพาณิชย์ได้')
    : (audKind === 'voice' ? 'ใช้ Gemini API key ในตั้งค่า เสียงมีลายน้ำ SynthID ที่หูไม่ได้ยิน' : 'ใช้ Lyria 4 ของ Google ต้องเป็นคีย์ที่เปิดจ่ายเงินแล้ว ประมาณ 0.10 ดอลลาร์ต่อครั้ง เพลงมีลายน้ำ SynthID');
  $('#audGo').textContent = audKind === 'voice' ? 'สร้างเสียงพากย์' : 'สร้างเพลง';
}
function openAudio(kind) {
  if (recorder || !pid || S.photo) return toast('เปิดโปรเจกต์วิดีโอก่อน');
  audKind = kind; pause(); closePanels();
  $('#audEngine').value = audioEngine();
  $('#audVoice').value = setting('aud-voice', 'Kore');
  $('#audUrl').value = setting('aud-url'); $('#audToken').value = setting('aud-token');
  if (picked()?.type === 'text') $('#audText').value = picked().text;
  $('#audState').textContent = '';
  drawAudio();
  $('#audioDlg').showModal();
}
function keepAudio() {
  for (const [key, id] of [['aud-engine', '#audEngine'], ['aud-voice', '#audVoice'], ['aud-url', '#audUrl'], ['aud-token', '#audToken']]) localStorage.setItem('g32-' + key, $(id).value.trim());
}
for (const [value, label] of VOICES) $('#audVoice').append(new Option(`${value} · ${label}`, value));
for (const b of $('#audKind').children) b.onclick = () => { audKind = b.dataset.v; drawAudio(); };
$('#audEngine').onchange = () => { keepAudio(); drawAudio(); };
$('#audInstr').onchange = drawAudio;
$('#audClose').onclick = () => $('#audioDlg').close();
$('#audioDlg').onclose = keepAudio;
$('#audTest').onclick = async () => {
  keepAudio(); $('#audState').textContent = 'กำลังลองต่อ';
  try {
    const d = await localCall('/health');
    $('#audState').textContent = `ต่อได้ · พากย์${d.voice ? 'พร้อม' : 'ยังไม่ได้ติดตั้ง'} · เพลง${d.music ? 'พร้อม' : 'ยังไม่ได้เปิด ACE-Step'}`;
  } catch (e) { $('#audState').textContent = e.message; }
};
$('#audGo').onclick = async () => {
  const text = $('#audText').value.trim(), prompt = $('#audPrompt').value.trim();
  if (!(audKind === 'voice' ? text : prompt)) return toast(audKind === 'voice' ? 'พิมพ์ข้อความที่จะพากย์ก่อน' : 'บอกก่อนว่าอยากได้เพลงแบบไหน');
  keepAudio(); $('#audioDlg').close();
  const args = audKind === 'voice'
    ? { text, style: $('#audStyle').value, voice: $('#audVoice').value, start: t }
    : { prompt, lyrics: $('#audLyrics').value, instrumental: $('#audInstr').checked, seconds: Number($('#audLength').value), start: t };
  try { await runTool(TOOLS, audKind === 'voice' ? 'generate_voiceover' : 'generate_music', args, 'ปุ่มในแอป'); toast('ใส่ลงไทม์ไลน์แล้ว'); }
  catch (e) { toast(e.message); $('#audioDlg').showModal(); }
};
