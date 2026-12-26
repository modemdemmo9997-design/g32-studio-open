// MCP ส่วนตัวของ G32 Studio (Streamable HTTP แบบไม่เก็บสถานะ) รันบน Vercel
// เพิ่มคำสั่งของตัวเองได้ในรายการ TOOLS ด้านล่าง
const crypto = require('crypto');
const dns = require('dns').promises;
const net = require('net');

const str = description => ({ type: 'string', description });

function privateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168);
  }
  // IPv6: รับเฉพาะที่อยู่สาธารณะช่วง 2000::/3
  return !/^[23]/.test(ip);
}
async function publicFetch(address, hops = 0) {
  const url = new URL(address);
  if (!/^https?:$/.test(url.protocol)) throw new Error('ใช้ได้เฉพาะ http และ https');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const found = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  if (found.some(x => privateAddress(x.address))) throw new Error('ไม่อนุญาตให้เปิดที่อยู่ภายในเครือข่าย');
  const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { 'user-agent': 'G32-MCP/1.0', accept: 'text/html,text/plain,application/json' } });
  if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
    if (hops >= 4) throw new Error('เปลี่ยนเส้นทางหลายครั้งเกินไป');
    return publicFetch(new URL(res.headers.get('location'), url).href, hops + 1);
  }
  if (!res.ok) throw new Error(`เปิดหน้าไม่สำเร็จ (${res.status})`);
  return res;
}
async function readText(res, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) { chunks.push(chunk); size += chunk.length; if (size >= limit) break; }
  return Buffer.concat(chunks).toString('utf8');
}
const plain = html => html.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ').replace(/<\/(p|div|li|h\d|tr)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  .replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
async function postJson(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`ส่งไม่สำเร็จ (${res.status})`);
  return 'ส่งแล้ว';
}

const TOOLS = [
  {
    name: 'read_web_page', description: 'Read the text of a public web page, for researching a script or caption.',
    properties: { url: str('http(s) URL') }, required: ['url'],
    run: async ({ url }) => {
      const res = await publicFetch(String(url));
      const body = await readText(res, 600000);
      return plain(body).slice(0, 8000) || 'ไม่มีข้อความในหน้านี้';
    }
  },
  {
    name: 'video_link_info', description: 'Get the title and author of a YouTube or TikTok link.',
    properties: { url: str('YouTube or TikTok URL') }, required: ['url'],
    run: async ({ url }) => {
      const host = new URL(String(url)).hostname.replace(/^(www|m|vm|vt)\./, '');
      const api = ['youtube.com', 'youtu.be'].includes(host) ? 'https://www.youtube.com/oembed?format=json&url=' : host === 'tiktok.com' ? 'https://www.tiktok.com/oembed?url=' : null;
      if (!api) throw new Error('รองรับเฉพาะ YouTube และ TikTok');
      const d = JSON.parse(await readText(await publicFetch(api + encodeURIComponent(url)), 200000));
      return JSON.stringify({ title: d.title, author: d.author_name, author_url: d.author_url });
    }
  },
  {
    name: 'thai_time', description: 'Current date and time in Thailand.', properties: {}, required: [],
    run: async () => new Date().toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', dateStyle: 'full', timeStyle: 'short' })
  },
  {
    name: 'send_discord', needs: ['DISCORD_WEBHOOK_URL'], description: 'Send a message to the user\'s Discord channel.',
    properties: { message: str('message text') }, required: ['message'],
    run: async ({ message }) => postJson(process.env.DISCORD_WEBHOOK_URL, { content: String(message).slice(0, 2000), allowed_mentions: { parse: [] } })
  },
  {
    name: 'send_telegram', needs: ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID'], description: 'Send a message to the user\'s Telegram chat.',
    properties: { message: str('message text') }, required: ['message'],
    run: async ({ message }) => postJson(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, { chat_id: process.env.TELEGRAM_CHAT_ID, text: String(message).slice(0, 4000) })
  }
];
const ready = () => TOOLS.filter(t => (t.needs || []).every(k => process.env[k]));

function allowed(req) {
  const secret = process.env.MCP_TOKEN || '';
  if (secret.length < 16) return false;
  const given = (/^Bearer (.+)$/i.exec(req.headers.authorization || '') || [])[1] || new URL(req.url, 'http://x').searchParams.get('key') || '';
  const hash = v => crypto.createHash('sha256').update(v).digest();
  return crypto.timingSafeEqual(hash(given), hash(secret));
}
async function answer(msg) {
  const ok = result => ({ jsonrpc: '2.0', id: msg.id, result });
  const fail = (code, message) => ({ jsonrpc: '2.0', id: msg.id ?? null, error: { code, message } });
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return fail(-32600, 'Invalid request');
  if (msg.id === undefined) return null;
  if (msg.method === 'initialize') return ok({ protocolVersion: msg.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'g32-personal', version: '1.0.0' } });
  if (msg.method === 'ping') return ok({});
  if (msg.method === 'tools/list') return ok({ tools: ready().map(t => ({ name: t.name, description: t.description, inputSchema: { type: 'object', properties: t.properties, required: t.required } })) });
  if (msg.method === 'tools/call') {
    const tool = ready().find(t => t.name === msg.params?.name);
    if (!tool) return fail(-32602, 'ไม่มีคำสั่งนี้');
    try { return ok({ content: [{ type: 'text', text: String(await tool.run(msg.params.arguments || {})) }] }); }
    catch (e) { return ok({ isError: true, content: [{ type: 'text', text: e.message }] }); }
  }
  return fail(-32601, 'Method not found');
}

module.exports = async (req, res) => {
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-headers', 'authorization, content-type, accept, mcp-session-id, mcp-protocol-version');
  res.setHeader('access-control-allow-methods', 'POST, OPTIONS');
  res.setHeader('cache-control', 'no-store');
  const send = (status, body) => { res.statusCode = status; if (body) res.setHeader('content-type', 'application/json; charset=utf-8'); res.end(body ? JSON.stringify(body) : undefined); };
  if (req.method === 'OPTIONS') return send(204);
  if (!process.env.MCP_TOKEN || process.env.MCP_TOKEN.length < 16) return send(500, { error: 'ตั้งค่า MCP_TOKEN (อย่างน้อย 16 ตัวอักษร) ใน Vercel ก่อน แล้ว Redeploy' });
  if (!allowed(req)) return send(401, { error: 'โทเคนไม่ถูกต้อง' });
  if (req.method !== 'POST') return send(405, { error: 'ใช้ POST' });
  let body = req.body;
  try {
    if (body === undefined) { const chunks = []; let size = 0; for await (const c of req) { size += c.length; if (size > 1e6) return send(413, { error: 'คำขอใหญ่เกินไป' }); chunks.push(c); } body = Buffer.concat(chunks).toString(); }
    if (typeof body === 'string' || Buffer.isBuffer(body)) body = JSON.parse(body);
  } catch (e) { return send(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
  const reply = await answer(body);
  return reply ? send(200, reply) : send(202);
};
