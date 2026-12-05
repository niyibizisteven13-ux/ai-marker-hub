import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import dns from 'node:dns';
import zlib from 'node:zlib';
import type { AddressInfo } from 'node:net';
import { isBlockedAddress, assertAllowedUrl, safeFetch, FetchBlockedError } from '../server/services/ifa/web/safeFetch.js';

// The page reader fetches addresses people and web pages hand us. These tests are the guarantee that it cannot be pointed at our
// own network. Anything in the "must be blocked" lists failing is a security bug, not a test to loosen.

test('addresses that must never be fetched are blocked', () => {
  const blocked = [
    '0.0.0.0', '10.0.0.1', '10.255.255.255', '100.64.0.1', '100.127.255.255', '127.0.0.1', '127.255.255.254', '169.254.169.254', '169.254.0.1',
    '172.16.0.1', '172.31.255.255', '192.0.0.1', '192.0.2.5', '192.168.0.1', '192.168.255.255', '198.18.0.1', '198.19.255.255', '198.51.100.7', '203.0.113.9',
    '224.0.0.1', '239.255.255.255', '240.0.0.1', '255.255.255.255',
    '::', '::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.0.0.1', '::ffff:a9fe:a9fe', '::127.0.0.1', '64:ff9b::7f00:1', '64:ff9b::a00:1', '2002:7f00:1::', '2002:a9fe:a9fe::1',
    '2001:0:4136:e378:8000:63bf:3fff:fdd2', '2001:db8::1', 'fc00::1', 'fd12:3456:789a::1', 'fe80::1', 'fe80::1%eth0', 'fec0::1', 'ff02::1', '[::1]', 'not-an-ip', '',
  ];
  for (const ip of blocked) assert.equal(isBlockedAddress(ip), true, `${ip} must be blocked`);
});

test('ordinary public addresses are allowed', () => {
  for (const ip of ['8.8.8.8', '1.1.1.1', '93.184.216.34', '172.15.255.255', '172.32.0.1', '100.63.255.255', '100.128.0.1', '192.169.0.1', '11.0.0.1', '223.255.255.254', '2606:4700:4700::1111', '2001:4860:4860::8888', '::ffff:8.8.8.8', '64:ff9b::808:808'])
    assert.equal(isBlockedAddress(ip), false, `${ip} should be allowed`);
});

test('URL tricks that disguise a private address are refused', () => {
  const refused = [
    'http://127.0.0.1/', 'http://localhost/', 'http://LOCALHOST./', 'http://a.localhost/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://[::ffff:7f00:1]/',
    'http://2130706433/', 'http://0x7f000001/', 'http://0x7f.1/', 'http://017700000001/', 'http://127.1/', 'http://0/', 'http://0.0.0.0/',
    'http://169.254.169.254/latest/meta-data/', 'http://metadata.google.internal/', 'http://printer.local/', 'http://router.lan/', 'http://intranet/', 'http://redis/',
    'http://[fd00::1]/', 'http://100.64.0.1/', 'http://10.0.0.5/admin', 'http://192.168.1.1/',
  ];
  for (const u of refused) assert.throws(() => assertAllowedUrl(u), FetchBlockedError, u);
});

test('only plain http(s) on standard ports, without credentials, is accepted', () => {
  for (const u of ['file:///etc/passwd', 'ftp://example.com/', 'gopher://example.com/', 'javascript:alert(1)', 'data:text/html,hi', 'http://user:pw@example.com/', 'https://example.com:22/', 'http://example.com:6379/', 'http://example.com:5432/', 'http://example.com:18080/', 'http://example.com:8080/', '', 'example.com', 'http://', 'https://' + 'a'.repeat(3000) + '.com'])
    assert.throws(() => assertAllowedUrl(u), FetchBlockedError, u);
  for (const u of ['https://example.com/', 'http://example.com/a?b=c#d', 'https://www.nisr.gov.rw/statistics', 'https://8.8.8.8/', 'https://example.com:443/'])
    assert.doesNotThrow(() => assertAllowedUrl(u), u);
});

// ---- real network behaviour against local servers (the loopback address is allowed only here, via the test-only hook)
const local = { unsafeAllowAddress: (a: string) => a === '127.0.0.1' };
type Handler = (req: http.IncomingMessage, res: http.ServerResponse) => void;
async function serve(handler: Handler) {
  const server = http.createServer(handler);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port;
  return { port, base: `http://127.0.0.1:${port}`, close: () => { server.closeAllConnections(); server.close(); } };
}
const opts = (port: number, extra: object = {}) => ({ ...local, allowedPorts: [port], timeoutMs: 3000, ...extra });
const code = async (p: Promise<unknown>) => { try { await p; return 'no error'; } catch (e) { return (e as FetchBlockedError).code ?? String((e as Error).message); } };

test('fetches an ordinary page and sends no cookies, credentials or caller headers', async () => {
  let seen: http.IncomingHttpHeaders = {};
  const s = await serve((req, res) => { seen = req.headers; res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end('<html><title>Hi</title><p>Hello</p></html>'); });
  try {
    const r = await safeFetch(s.base + '/page', opts(s.port));
    assert.equal(r.status, 200); assert.equal(r.contentType, 'text/html'); assert.match(r.body.toString(), /Hello/);
    assert.equal(seen.cookie, undefined); assert.equal(seen.authorization, undefined);
    assert.match(String(seen['user-agent']), /Bwenge-IFA/);
  } finally { s.close(); }
});

test('a redirect to a private address is refused, even from a server we are allowed to reach', async () => {
  for (const target of ['http://169.254.169.254/latest/meta-data/', 'http://10.0.0.5/', 'http://[::1]/', 'http://localhost:6379/', 'file:///etc/passwd']) {
    const s = await serve((_q, res) => { res.statusCode = 302; res.setHeader('Location', target); res.end(); });
    try { assert.ok(['BLOCKED_ADDRESS', 'BAD_URL', 'BLOCKED_PORT'].includes(await code(safeFetch(s.base + '/', opts(s.port)))), target); } finally { s.close(); }
  }
});

test('relative redirects are followed, loops are stopped', async () => {
  const s = await serve((req, res) => {
    if (req.url === '/a') { res.statusCode = 301; res.setHeader('Location', '/b'); return res.end(); }
    if (req.url === '/b') { res.setHeader('Content-Type', 'text/plain'); return res.end('landed'); }
    res.statusCode = 302; res.setHeader('Location', '/loop'); res.end();
  });
  try {
    const r = await safeFetch(s.base + '/a', opts(s.port)); assert.equal(r.body.toString(), 'landed'); assert.deepEqual(r.redirects, [s.base + '/b']);
    assert.equal(await code(safeFetch(s.base + '/loop', opts(s.port))), 'TOO_MANY_REDIRECTS');
  } finally { s.close(); }
});

test('dangerous or unreadable content types are refused', async () => {
  for (const type of ['image/png', 'application/zip', 'application/octet-stream', 'video/mp4', 'application/x-msdownload']) {
    const s = await serve((_q, res) => { res.setHeader('Content-Type', type); res.end('xx'); });
    try { assert.equal(await code(safeFetch(s.base, opts(s.port))), 'UNSUPPORTED_CONTENT_TYPE', type); } finally { s.close(); }
  }
});

test('oversized bodies are cut off: HTML is truncated, PDFs refused, compression bombs cannot exhaust memory', async () => {
  const big = Buffer.alloc(5_000_000, 'a');
  const s = await serve((req, res) => {
    if (req.url === '/html') { res.setHeader('Content-Type', 'text/html'); return res.end(big); }
    if (req.url === '/pdf') { res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Length', String(big.length)); return res.end(big); }
    res.setHeader('Content-Type', 'text/html'); res.setHeader('Content-Encoding', 'gzip');
    zlib.gzip(Buffer.alloc(80_000_000, 0x61), (_e, z) => res.end(z));   // 80 MB once decoded, tiny on the wire
  });
  try {
    const html = await safeFetch(s.base + '/html', opts(s.port, { maxBytes: 100_000 }));
    assert.equal(html.truncated, true); assert.ok(html.body.length <= 100_000);
    assert.equal(await code(safeFetch(s.base + '/pdf', opts(s.port, { maxPdfBytes: 1_000_000 }))), 'TOO_LARGE');
    const bomb = await safeFetch(s.base + '/bomb', opts(s.port, { maxBytes: 200_000 }));
    assert.equal(bomb.truncated, true); assert.ok(bomb.body.length <= 200_000, 'decoded size is capped');
  } finally { s.close(); }
});

test('slow servers and error statuses fail cleanly', async () => {
  const s = await serve((req, res) => { if (req.url === '/slow') { setTimeout(() => res.end('late'), 5000).unref(); return; } res.statusCode = 503; res.end('no'); });
  try {
    assert.equal(await code(safeFetch(s.base + '/slow', opts(s.port, { timeoutMs: 300 }))), 'TIMEOUT');
    assert.equal(await code(safeFetch(s.base + '/x', opts(s.port))), 'HTTP_ERROR');
  } finally { s.close(); }
});

test('DNS rebinding: a name that resolves to a private address is refused, as is a name with mixed answers', async (t) => {
  const s = await serve((_q, res) => { res.setHeader('Content-Type', 'text/plain'); res.end('reached'); });
  const answers: Record<string, Array<{ address: string; family: number }>> = {
    'rebind.example.test': [{ address: '10.0.0.5', family: 4 }],
    'mixed.example.test': [{ address: '93.184.216.34', family: 4 }, { address: '169.254.169.254', family: 4 }],
    'ok.example.test': [{ address: '127.0.0.1', family: 4 }],
  };
  t.mock.method(dns, 'lookup', ((host: string, o: any, cb: any) => { const callback = typeof o === 'function' ? o : cb; const a = answers[host]; a ? callback(null, a) : callback(new Error('ENOTFOUND')); }) as any);
  try {
    assert.equal(await code(safeFetch(`http://rebind.example.test:${s.port}/`, opts(s.port))), 'BLOCKED_ADDRESS');
    assert.equal(await code(safeFetch(`http://mixed.example.test:${s.port}/`, opts(s.port))), 'BLOCKED_ADDRESS');
    const ok = await safeFetch(`http://ok.example.test:${s.port}/`, opts(s.port));
    assert.equal(ok.body.toString(), 'reached', 'a name that resolves only to an address the test allows still works');
  } finally { s.close(); }
});
