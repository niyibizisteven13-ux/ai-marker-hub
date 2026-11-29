import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { mountMySebBrandAssets, MYSEB_BRAND_FILES } from '../server/services/mysebBrandAssets.js';
import { isMySebHost, renderMySebShell } from '../server/services/mysebShell.js';

// MySEB as its own app: its own name, colour, icons and manifest, so installing it gives MySEB, not Bwenge.
test('the MySEB page shell carries MySEB’s own identity and drops Bwenge’s', () => {
  const html = '<html><head><title>Bwenge</title><meta name="description" content="Bwenge"><link rel="manifest" href="/manifest.webmanifest"><meta name="theme-color" content="#060B12"><link rel="icon" href="/favicon.svg"></head><body></body></html>';
  const out = renderMySebShell(html, 'https://www.bwenge.space/');
  assert.match(out, /<title>MySEB Secure Exam Browser \| Live Rooms for Lecturers<\/title>/); assert.match(out, /rel="manifest" href="\/myseb\.webmanifest"/); assert.match(out, /theme-color" content="#0A1424"/);
  assert.match(out, /apple-mobile-web-app-title" content="MySEB"/); assert.match(out, /canonical" href="https:\/\/www\.bwenge\.space\/ms"/); assert.match(out, /og:image" content="https:\/\/www\.bwenge\.space\/myseb\/icon-512\.png"/);
  for (const gone of ['/manifest.webmanifest', '#060B12', 'href="/favicon.svg"', '<title>Bwenge</title>']) assert.ok(!out.includes(gone), gone);
  assert.equal((out.match(/rel="manifest"/g) ?? []).length, 1); assert.equal((out.match(/name="theme-color"/g) ?? []).length, 1);
});
test('a myseb.<domain> host opens the app at its root', () => { assert.equal(isMySebHost('myseb.bwenge.space'), true); assert.equal(isMySebHost('MySEB.example.com'), true); assert.equal(isMySebHost('www.bwenge.space'), false); assert.equal(isMySebHost('bwenge.space'), false); });
test('the MySEB manifest is installable: its own id, start page, colour and icons that exist', () => {
  const m = JSON.parse(readFileSync('public/myseb.webmanifest', 'utf8')); const main = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8'));
  assert.equal(m.name.startsWith('MySEB'), true); assert.equal(m.short_name, 'MySEB'); assert.equal(m.display, 'standalone'); assert.notEqual(m.id, main.id, 'a different app id: it installs next to Bwenge, not over it'); assert.match(m.start_url, /^\/ms/);
  assert.ok(m.icons.some((i: any) => i.sizes === '192x192') && m.icons.some((i: any) => i.sizes === '512x512' && i.purpose === 'maskable'));
  for (const i of [...m.icons, ...m.shortcuts.flatMap((s: any) => s.icons)]) assert.ok(existsSync(`public${i.src}`), i.src);
});


test('modern and Apple mobile capability metadata appears only once', () => {
  const html = '<html><head><meta name="mobile-web-app-capable" content="no"><meta name="apple-mobile-web-app-capable" content="no"></head><body></body></html>';
  const out = renderMySebShell(html, 'https://bwenge.space');
  for (const name of ['mobile-web-app-capable', 'apple-mobile-web-app-capable']) {
    assert.equal(out.split('name="' + name + '"').length - 1, 1);
    assert.ok(out.includes('name="' + name + '" content="yes"'));
  }
});
test('branding assets bypass the MySEB proxy, with real PNG dimensions and correct MIME types', async () => {
  const app = express();
  mountMySebBrandAssets(app, path.resolve('public'));
  app.use('/myseb', (_req, res) => { res.status(418).send('exam backend'); });
  for (const name of MYSEB_BRAND_FILES) {
    const res = await request(app).get('/myseb/' + name).expect(200);
    assert.match(res.headers['content-type'], name.endsWith('.png') ? /^image\/png/ : /^image\/svg\+xml/);
    if (name.endsWith('.png')) {
      assert.equal(res.body.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
      const size = name.includes('192') ? 192 : 512;
      assert.equal(res.body.readUInt32BE(16), size);
      assert.equal(res.body.readUInt32BE(20), size);
    }
  }
  await request(app).get('/myseb/api/heartbeat').expect(418);
});
test('missing branding asset returns a real non-cacheable 404', async () => {
  const app = express();
  mountMySebBrandAssets(app, path.resolve('nonexistent-pwa-test-directory'));
  app.use((_req, res) => { res.send('<html>SPA fallback</html>'); });
  await request(app).get('/myseb/icon-192.png').expect(404).expect('Cache-Control', 'no-store');
});
