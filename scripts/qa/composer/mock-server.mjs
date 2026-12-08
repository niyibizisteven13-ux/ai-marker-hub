import http from 'node:http';
let aborted = 0, started = 0;
const user = { id: 'u1', name: 'Administrator', email: 'admin@example.com', role: 'ADMIN' };
http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  const json = (o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (url === '/api/auth/refresh') return json({ accessToken: 'test-token', expiresIn: 3600 });
  if (url === '/api/auth/me') return json({ user });
  if (url === '/api/billing/me') return json({ plan: 'PRO', planName: 'Pro', wallet: 0, subscription: null, usage: { day: { used: 12, limit: 475 }, month: { used: 400, limit: 9000 } }, verified: false });
  if (url === '/__stats') return json({ aborted, started });
  if (url === '/api/ai/chat' && req.method === 'POST') {
    started++;
    let body = ''; req.on('data', (c) => (body += c));
    req.on('end', () => {
      const q = (() => { try { return JSON.parse(body).query || ''; } catch { return ''; } })();
      if (/fail/i.test(q)) return json({ error: 'The AI service is not available right now.' }, 503);
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      const words = ('Here is a longer answer that arrives token by token so the composer, the scroll position and the stop button can be checked while it streams.\n\n' + Array.from({ length: 30 }, (_, k) => `Paragraph ${k + 1} has several words that make the message tall enough to scroll in the conversation pane.\n\n`).join('')).split(' ');
      let i = 0; let closed = false;
      res.on('close', () => { if (!res.writableEnded) { aborted++; closed = true; } });
      const t = setInterval(() => {
        if (closed) return clearInterval(t);
        if (i >= words.length) { res.write('data: {"type":"done"}\n\n'); res.end(); return clearInterval(t); }
        res.write(`data: ${JSON.stringify({ type: 'text', text: words[i++] + ' ' })}\n\n`);
      }, 25);
    });
    return;
  }
  if (req.method === 'GET') return json(url.endsWith('s') ? { items: [], data: [] } : {});
  json({});
}).listen(3000, '127.0.0.1', () => console.log('mock on 3000'));
