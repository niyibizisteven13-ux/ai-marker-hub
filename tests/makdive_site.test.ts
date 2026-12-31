import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { createMakdiveSiteRouter, makdiveHosts } from '../server/routes/makdiveSite.ts';

import http from 'node:http';
// fetch will not let a caller choose the Host header, so use http directly.
async function get(path: string, host: string, method = 'GET') {
  const app = express(); app.use(createMakdiveSiteRouter()); app.use((_q, r) => r.status(204).end());
  const server = app.listen(0);
  try {
    return await new Promise<{ status: number; headers: http.IncomingHttpHeaders; text: () => Promise<string> }>((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: (server.address() as AddressInfo).port, path, method, headers: { host } }, (res) => {
        let body = ''; res.setEncoding('utf8'); res.on('data', (c) => (body += c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, text: async () => body }));
      });
      req.on('error', reject); req.end();
    });
  } finally { server.close(); }
}

test('the Makdive page is served on its own hosts and nowhere else', async () => {
  for (const h of ['makdive.bwenge.space', 'makdive.com', 'www.makdive.com']) {
    const r = await get('/', h); assert.equal(r.status, 200, h);
    const html = await r.text(); assert.match(html, /Marking,<br>made visible/); assert.match(String(r.headers['content-type'] ?? ''), /text\/html/);
  }
  assert.equal((await get('/', 'bwenge.space')).status, 204, 'the main site is untouched');
  assert.equal((await get('/', 'www.bwenge.space')).status, 204);
});
test('the page has no script and makes no claim with a number', async () => {
  const html = await (await get('/', 'makdive.bwenge.space')).text();
  assert.doesNotMatch(html, /<script/i);
  const words = html.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<[^>]+>/g, ' ');
  assert.doesNotMatch(words, /\d+\s?%|accura|\d+x faster|trusted by|customers|\d{2,} (lecturers|universities|papers)/i);
  assert.doesNotMatch(html.replace(/<style>[\s\S]*?<\/style>/, ''), /bwenge/i);
});
test('other paths and methods fall through to the app', async () => {
  assert.equal((await get('/api/exams', 'makdive.bwenge.space')).status, 204);
  assert.equal((await get('/', 'makdive.bwenge.space', 'POST')).status, 204);
});
test('hosts can be set from the environment', () => {
  assert.deepEqual([...makdiveHosts(' A.example , b.example ,')], ['a.example', 'b.example']);
  assert.ok(makdiveHosts('').has('makdive.bwenge.space'));
});

test('Log in and Get started go to the Makdive sign-in, not the Bwenge home page', async () => {
  const html = await (await get('/', 'makdive.bwenge.space')).text();
  assert.match(html, /href="\/login"/); assert.match(html, /href="\/signup"/);
  assert.doesNotMatch(html, /href="https:\/\/bwenge\.space"[^>]*>(Log in|Get started)/);
});
test('the browser recognises the Makdive hosts', async () => {
  const { isMakdiveHost } = await import('../src/auth/makdiveHost.ts');
  for (const h of ['makdive.bwenge.space', 'makdive.com', 'www.makdive.com', 'makdive.localhost']) assert.ok(isMakdiveHost(h), h);
  for (const h of ['bwenge.space', 'www.bwenge.space', 'notmakdive.com', 'makdive.com.evil.example', 'research.bwenge.space']) assert.ok(!isMakdiveHost(h), h);
});

test('Makdive has its own privacy and terms, its own icon and manifest, and links nowhere else', async () => {
  for (const [path, word] of [['/privacy', /30 days/], ['/terms', /proposals/]] as const) {
    const r = await get(path, 'makdive.bwenge.space'); assert.equal(r.status, 200, path);
    const html = await r.text(); assert.match(html, word); assert.doesNotMatch(html, /<script/i);
  }
  const icon = await get('/favicon.svg', 'makdive.bwenge.space'); assert.equal(icon.status, 200); assert.match(String(icon.headers['content-type']), /svg/);
  for (const sz of [180, 192, 512]) assert.equal((await get(`/icons-${sz}.png`, 'makdive.bwenge.space')).status, 200, String(sz));
  const m = JSON.parse(await (await get('/manifest.webmanifest', 'makdive.bwenge.space')).text()); assert.equal(m.name, 'Makdive'); assert.equal(m.start_url, '/dashboard');
  for (const path of ['/', '/privacy', '/terms']) {
    const html = await (await get(path, 'makdive.bwenge.space')).text();
    assert.doesNotMatch(html.replace(/<style>[\s\S]*?<\/style>/, ''), /bwenge/i, `${path} must not mention or link the other product`);
  }
  assert.equal((await get('/favicon.svg', 'bwenge.space')).status, 204, 'the main site keeps its own icon');
});
test('the app shell on a Makdive host carries Makdive, not Bwenge, in the head', async () => {
  const { renderMakdiveShell } = await import('../server/services/makdiveShell.ts');
  const out = renderMakdiveShell('<!doctype html><html><head><title>Bwenge.space | AI Tools</title><meta name="description" content="Bwenge.space tools"><meta property="og:title" content="Bwenge.space"><link rel="canonical" href="https://bwenge.space/"><link rel="icon" type="image/svg+xml" href="/favicon.svg"><link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icons-192.png"><meta name="theme-color" content="#060B12"><script type="application/ld+json">{"name":"Bwenge.space"}</script></head><body><div id="root"></div></body></html>', 'https://makdive.bwenge.space');
  assert.match(out, /<title>Makdive/); assert.doesNotMatch(out.replace(/https?:\/\/[^"\s<]+/g, ''), /Bwenge/i, 'no Bwenge name or logo, only the address'); assert.match(out, /theme-color" content="#000000"/); assert.match(out, /<div id="root"><\/div>/);
});
