const http = require('http'), assert = require('assert'), handler = require('./api/mcp.js');
process.env.MCP_TOKEN = 'test-token-0123456789';
(async () => {
  const server = http.createServer(handler); await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/mcp`;
  const post = (body, token = process.env.MCP_TOKEN, to = url) => fetch(to, { method: 'POST', headers: { 'content-type': 'application/json', ...(token && { authorization: 'Bearer ' + token }) }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  const rpc = async (method, params) => (await post({ jsonrpc: '2.0', id: 1, method, params })).json();
  assert.equal((await post({}, '')).status, 401);
  assert.equal((await post({}, 'wrong-token-0123456789')).status, 401);
  assert.equal((await fetch(url, { method: 'OPTIONS' })).status, 204);
  assert.equal((await post('{bad')).status, 400);
  assert.equal((await post({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
  assert.equal((await post({ jsonrpc: '2.0', id: 2, method: 'ping' }, '', url + '?key=' + process.env.MCP_TOKEN)).status, 200);
  assert.equal((await rpc('initialize', { protocolVersion: '2025-06-18' })).result.serverInfo.name, 'g32-personal');
  const names = (await rpc('tools/list')).result.tools.map(t => t.name);
  assert.deepEqual(names, ['read_web_page', 'video_link_info', 'thai_time']);
  process.env.DISCORD_WEBHOOK_URL = 'https://example.invalid/hook';
  assert((await rpc('tools/list')).result.tools.some(t => t.name === 'send_discord'));
  for (const bad of ['http://127.0.0.1:1/', 'http://localhost/', 'http://169.254.169.254/latest', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://10.1.2.3/', 'file:///etc/passwd', 'http://2130706433/']) {
    const r = await rpc('tools/call', { name: 'read_web_page', arguments: { url: bad } });
    assert(r.result.isError, bad); console.log('blocked', bad, '->', r.result.content[0].text);
  }
  console.log((await rpc('tools/call', { name: 'thai_time', arguments: {} })).result.content[0].text);
  server.close(); console.log('ALL OK');
})().catch(e => { console.error(e); process.exit(1); });
