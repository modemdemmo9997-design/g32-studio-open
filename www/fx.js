'use strict';
// วาดคลิปลงผืนภาพ: ครอป หมุน กลับด้าน สี เอฟเฟกต์ การเคลื่อนไหว ฉากเขียว และสไตล์ข้อความ
const EFFECTS = { none: ['ไม่มี'], vignette: ['ขอบมืด'], pixel: ['พิกเซล'], shake: ['สั่น'], mirror: ['กระจก'] };
const MOTIONS = { none: ['นิ่ง'], zoomin: ['ค่อยๆ ซูมเข้า'], zoomout: ['ค่อยๆ ซูมออก'], left: ['เลื่อนซ้าย'], right: ['เลื่อนขวา'], up: ['เลื่อนขึ้น'] };
const BLENDS = { 'source-over': ['ปกติ'], screen: ['สกรีน'], multiply: ['คูณ'], overlay: ['ซ้อน'], lighten: ['สว่างกว่า'] };
const STYLES = { outline: ['ขอบดำ'], box: ['กล่องพื้นหลัง'], shadow: ['เงา'], neon: ['นีออน'], plain: ['เรียบ'] };
const ANIMS = { none: ['ไม่มี'], pop: ['เด้งเข้า'], type: ['พิมพ์ทีละคำ'], rise: ['ลอยขึ้น'] };

// ขนาดผืนภาพเชิงตรรกะ (ขนาดตัวอักษรและตำแหน่งอิงค่านี้ ตอนส่งออกค่อยขยาย)
const logical = () => S.photo ? [S.photo.w, S.photo.h] : SIZES[S.ratio];
let renderScale = 1;
function setCanvas(k = 1) {
  renderScale = k;
  const [w, h] = logical(), W = Math.round(w * k / 2) * 2, H = Math.round(h * k / 2) * 2;
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
}

// ความทึบและความดังตอนเฟด
function fadeOf(c, p) {
  let v = 1;
  if (c.fadeIn > 0) v = Math.min(v, p / c.fadeIn);
  if (c.fadeOut > 0) v = Math.min(v, (c.dur - p) / c.fadeOut);
  if (c.trans === 'fade') v = Math.min(v, p / .5, (c.dur - p) / .5);
  return S.photo ? 1 : Math.max(0, Math.min(1, v));
}
function filterOf(c) {
  let f = FILTERS[c.filter] ? FILTERS[c.filter][1] : 'none';
  if (f === 'blur(10px)') f = `blur(${10 * renderScale}px)`;
  const extra = [];
  if ((c.bright ?? 1) !== 1) extra.push(`brightness(${c.bright})`);
  if ((c.contrast ?? 1) !== 1) extra.push(`contrast(${c.contrast})`);
  if ((c.sat ?? 1) !== 1) extra.push(`saturate(${c.sat})`);
  if (c.hue) extra.push(`hue-rotate(${c.hue}deg)`);
  return extra.length ? (f === 'none' ? '' : f + ' ') + extra.join(' ') : f;
}

// ลบพื้นสี (ฉากเขียว) ด้วย GPU
let keyer = null;
function chroma(src, sx, sy, sw, sh, color, tolerance) {
  if (!keyer) {
    const el = document.createElement('canvas'), gl = el.getContext('webgl'), input = document.createElement('canvas');
    if (!gl) return null;
    const shader = (type, text) => { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, 'attribute vec2 p;varying vec2 v;void main(){v=vec2(p.x+1.0,1.0-p.y)/2.0;gl_Position=vec4(p,0.0,1.0);}'));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, 'precision mediump float;varying vec2 v;uniform sampler2D s;uniform vec3 key;uniform float tol;vec2 cc(vec3 c){return vec2(-0.169*c.r-0.331*c.g+0.5*c.b,0.5*c.r-0.419*c.g-0.081*c.b);}void main(){vec4 c=texture2D(s,v);float a=smoothstep(tol,tol+0.08,distance(cc(c.rgb),cc(key)))*c.a;if(key.g>key.r&&key.g>key.b)c.g=min(c.g,max(c.r,c.b)+0.08);gl_FragColor=vec4(c.rgb*a,a);}'));
    gl.linkProgram(prog); gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const at = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    keyer = { el, gl, input, key: gl.getUniformLocation(prog, 'key'), tol: gl.getUniformLocation(prog, 'tol') };
  }
  const { el, gl, input } = keyer, k = Math.min(1, 1280 / Math.max(sw, sh)), w = Math.max(2, Math.round(sw * k)), h = Math.max(2, Math.round(sh * k));
  if (input.width !== w || input.height !== h) { input.width = el.width = w; input.height = el.height = h; }
  const g = input.getContext('2d'); g.clearRect(0, 0, w, h); g.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
  gl.viewport(0, 0, w, h);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, input);
  gl.uniform3fv(keyer.key, [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255));
  gl.uniform1f(keyer.tol, tolerance);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  return el;
}

const small = document.createElement('canvas');
function paintPicture(c, src, W, H) {
  const w = src.videoWidth || src.naturalWidth, h = src.videoHeight || src.naturalHeight;
  if (!w) return;
  let sx = w * (c.cropL || 0), sy = h * (c.cropT || 0);
  let sw = Math.max(2, w * (1 - (c.cropL || 0) - (c.cropR || 0))), sh = Math.max(2, h * (1 - (c.cropT || 0) - (c.cropB || 0)));
  const sideways = Math.abs((c.rot || 0) % 180) === 90;
  const f = (c.fit === 'cover' ? Math.max : Math.min)(W / (sideways ? sh : sw), H / (sideways ? sw : sh)), dw = sw * f, dh = sh * f;
  let img = src;
  if (c.key) { const out = chroma(src, sx, sy, sw, sh, c.keyColor || '#00ff00', c.keyTol ?? .15); if (out) { img = out; sx = 0; sy = 0; sw = out.width; sh = out.height; } }
  if (c.fx === 'pixel') {
    small.width = Math.max(2, Math.round(dw / 18)); small.height = Math.max(2, Math.round(dh / 18));
    small.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, small.width, small.height);
    img = small; sx = 0; sy = 0; sw = small.width; sh = small.height;
    ctx.imageSmoothingEnabled = false;
  }
  ctx.filter = filterOf(c);
  if (c.fx === 'mirror') {
    for (const side of [1, -1]) { ctx.save(); ctx.scale(side, 1); ctx.drawImage(img, sx, sy, sw / 2, sh, -dw / 2, -dh / 2, dw / 2 + .5, dh); ctx.restore(); }
  } else ctx.drawImage(img, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
  if (c.fx === 'vignette') {
    ctx.filter = 'none';
    const g = ctx.createRadialGradient(0, 0, Math.min(dw, dh) * .3, 0, 0, Math.hypot(dw, dh) / 2);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.8)');
    ctx.fillStyle = g; ctx.fillRect(-dw / 2, -dh / 2, dw, dh);
  }
}

function paintText(c, p, W) {
  const style = c.style || 'outline', anim = S.photo ? 'none' : c.anim || 'none';
  let text = c.text;
  if (anim === 'type') {
    const parts = segmenter ? [...segmenter.segment(text)].map(x => x.segment) : text.split(/(\s+)/);
    text = parts.slice(0, Math.max(1, Math.ceil(parts.length * Math.min(1, p / Math.min(1.2, c.dur * .7))))).join('');
  }
  if (anim === 'pop') { const q = Math.min(1, p / .3); const s = .5 + .5 * q + Math.sin(q * Math.PI) * .12; ctx.scale(s, s); }
  if (anim === 'rise') { const q = Math.min(1, p / .4); ctx.translate(0, (1 - q) * (1 - q) * c.size * 2); ctx.globalAlpha *= q; }
  ctx.filter = 'none';
  ctx.font = `700 ${c.size}px Plex, "Noto Sans Thai", sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  const full = wrap(c.text, W * .9), lines = anim === 'type' ? wrap(text, W * .9) : full, lh = c.size * 1.45;
  lines.forEach((s, i) => {
    const y = (i - (full.length - 1) / 2) * lh;
    if (style === 'box') {
      const bw = ctx.measureText(s).width + c.size * .7;
      ctx.fillStyle = 'rgba(0,0,0,.72)'; ctx.beginPath(); ctx.roundRect(-bw / 2, y - lh / 2, bw, lh + 1, c.size * .22); ctx.fill();
    }
    if (style === 'outline') { ctx.lineWidth = c.size / 7; ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.strokeText(s, 0, y); }
    if (style === 'shadow') { ctx.shadowColor = 'rgba(0,0,0,.9)'; ctx.shadowBlur = c.size * .18 * renderScale; ctx.shadowOffsetY = c.size * .07 * renderScale; }
    if (style === 'neon') { ctx.shadowColor = c.color; ctx.shadowBlur = c.size * .45 * renderScale; ctx.fillStyle = c.color; ctx.fillText(s, 0, y); ctx.fillText(s, 0, y); ctx.fillStyle = '#fff'; }
    else ctx.fillStyle = c.color;
    ctx.fillText(s, 0, y);
    ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  });
}

function paint(c) {
  const [W, H] = logical(), p = S.photo ? 0 : t - c.start, k = Math.max(0, 1 - p / .5);
  let scale = c.scale, dx = 0, dy = 0;
  if (!S.photo) {
    if (c.trans === 'zoom') scale *= 1 + .35 * k * k;
    if (c.trans === 'slide') dx = W * k * k * k;
    const q = c.dur ? Math.min(1, p / c.dur) : 0, move = c.motion;
    if (move === 'zoomin') scale *= 1 + .25 * q;
    if (move === 'zoomout') scale *= 1.25 - .25 * q;
    if (move === 'left' || move === 'right') { scale *= 1.18; dx += W * .08 * (move === 'left' ? 1 - 2 * q : 2 * q - 1); }
    if (move === 'up') { scale *= 1.18; dy += H * .08 * (1 - 2 * q); }
    if (c.fx === 'shake') { dx += Math.sin(p * 47) * W * .008; dy += Math.cos(p * 53) * H * .006; }
  }
  ctx.save();
  ctx.globalAlpha = (S.photo ? 1 : fadeOf(c, p)) * (c.opacity ?? 1);
  if (BLENDS[c.blend]) ctx.globalCompositeOperation = c.blend;
  ctx.translate(W / 2 + c.x * W + dx, H / 2 + c.y * H + dy);
  if (c.rot) ctx.rotate(c.rot * Math.PI / 180);
  ctx.scale(scale * (c.flipH ? -1 : 1), scale * (c.flipV ? -1 : 1));
  if (c.type === 'text') paintText(c, p, W);
  else if (media.has(c.media)) paintPicture(c, c.type === 'image' ? media.get(c.media).img : element(c).el, W, H);
  ctx.restore();
  if (!S.photo && c.trans === 'flash' && p < .35) { ctx.fillStyle = `rgba(255,255,255,${1 - p / .35})`; ctx.fillRect(0, 0, W, H); }
}
function draw() {
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  const [w, h] = logical();
  ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
  S.clips.filter(c => c.type !== 'audio' && (S.photo || (t >= c.start && t < c.start + c.dur))).sort((a, b) => a.layer - b.layer).forEach(paint);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
