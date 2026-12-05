import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { BraveProvider, SearxngProvider, TavilyProvider, SearchService, SearchError, providerFromEnv, rankHits, type SearchHit } from '../server/services/ifa/web/search.js';
import { canonicalUrl, classifyDomain, domainAllowed, domainPolicy, hostOf } from '../server/services/ifa/web/domains.js';

// Request and response shapes follow each provider's public documentation; here they are exercised against local mock servers.
type Handler = (req: http.IncomingMessage, res: http.ServerResponse, body: string) => void;
const servers: http.Server[] = [];
async function mock(handler: Handler) {
  const calls: Array<{ method?: string; url?: string; headers: http.IncomingHttpHeaders; body: string }> = [];
  const server = http.createServer((req, res) => { let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => { calls.push({ method: req.method, url: req.url, headers: req.headers, body }); handler(req, res, body); }); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); servers.push(server);
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, calls };
}
const json = (res: http.ServerResponse, data: unknown, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
test.after(() => { for (const s of servers) { s.closeAllConnections(); s.close(); } });

const ROWS = [
  { title: 'Rwanda inflation <b>eases</b> &amp; falls', url: 'https://www.nisr.gov.rw/cpi?utm_source=x', content: 'CPI fell to 5.2 percent.', publishedDate: '2026-11-28T08:00:00Z' },
  { title: 'Inflation news', url: 'http://localhost:6379/admin', content: 'private address must never be offered' },
  { title: 'Another', url: 'https://example.org/a', content: 'x'.repeat(2000) },
  { title: '', url: 'https://example.org/untitled', content: 'no title' },
];

test('SearXNG: sends the documented parameters, parses results, drops unsafe addresses, strips markup', async () => {
  const m = await mock((_q, res) => json(res, { results: ROWS }));
  const hits = await new SearxngProvider(m.base).search('rwanda inflation', { freshness: 'week', news: true, language: 'en' });
  const u = new URL(m.base + m.calls[0].url!);
  assert.equal(u.pathname, '/search'); assert.equal(u.searchParams.get('format'), 'json'); assert.equal(u.searchParams.get('categories'), 'news'); assert.equal(u.searchParams.get('time_range'), 'week'); assert.equal(u.searchParams.get('q'), 'rwanda inflation');
  assert.deepEqual(hits.map((h) => h.url), ['https://www.nisr.gov.rw/cpi?utm_source=x', 'https://example.org/a'], 'private address and untitled row are dropped');
  assert.equal(hits[0].title, 'Rwanda inflation eases & falls'); assert.equal(hits[0].publishedAt, '2026-11-28T08:00:00.000Z'); assert.ok(hits[1].snippet.length <= 600);
});

test('Brave: sends the subscription token and freshness, maps fields; an empty result is not an error', async () => {
  const m = await mock((req, res) => json(res, req.url!.includes('empty') ? { type: 'search' } : { web: { results: [{ title: 'T', url: 'https://example.org/b', description: 'D', page_age: '2026-11-01T00:00:00' }] } }));
  const p = new BraveProvider('secret-key', m.base + '/res/v1/web/search');
  const hits = await p.search('latest news', { freshness: 'day', count: 5, language: 'fr' });
  const call = m.calls[0]; const u = new URL(m.base + call.url!);
  assert.equal(call.headers['x-subscription-token'], 'secret-key'); assert.equal(u.searchParams.get('freshness'), 'pd'); assert.equal(u.searchParams.get('count'), '5'); assert.equal(u.searchParams.get('search_lang'), 'fr');
  assert.deepEqual(hits.map((h) => [h.title, h.snippet, h.provider]), [['T', 'D', 'brave']]);
  assert.deepEqual(await p.search('empty', {}), []);
});

test('Tavily: posts JSON with a bearer token, the news topic and time range', async () => {
  const m = await mock((_q, res) => json(res, { results: [{ title: 'Tavily result', url: 'https://example.org/t', content: 'content', published_date: 'Thu, 28 Nov 2026 08:00:00 GMT' }] }));
  const hits = await new TavilyProvider('tvly-key', m.base + '/search').search('who won', { news: true, freshness: 'month' });
  const c = m.calls[0]; const body = JSON.parse(c.body);
  assert.equal(c.method, 'POST'); assert.equal(c.headers.authorization, 'Bearer tvly-key');
  assert.deepEqual([body.query, body.topic, body.time_range, body.include_answer], ['who won', 'news', 'month', false]);
  assert.equal(hits[0].publishedAt, '2026-11-28T08:00:00.000Z');
});

test('provider errors are classified without leaking credentials', async () => {
  const cases: Array<[number | string, string]> = [[401, 'AUTH'], [403, 'AUTH'], [429, 'RATE_LIMITED'], [500, 'UNAVAILABLE'], ['garbage', 'BAD_RESPONSE'], ['shape', 'BAD_RESPONSE']];
  for (const [mode, code] of cases) {
    const m = await mock((_q, res) => { if (typeof mode === 'number') { res.writeHead(mode); return res.end('x'); } res.writeHead(200); res.end(mode === 'garbage' ? '<html>not json' : JSON.stringify({ nothing: true })); });
    const err = await new TavilyProvider('tvly-SECRET', m.base + '/s').search('q', {}).then(() => null, (e) => e) as SearchError;
    assert.ok(err instanceof SearchError, String(mode)); assert.equal(err.code, code, String(mode)); assert.ok(!/SECRET/.test(err.message));
  }
  const down = await new SearxngProvider('http://127.0.0.1:9').search('q', {}).then(() => null, (e) => e) as SearchError; assert.equal(down.code, 'UNAVAILABLE');
  const huge = await mock((_q, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"results":[],"pad":"' + 'x'.repeat(1_100_000) + '"}'); });
  assert.equal(((await new SearxngProvider(huge.base).search('q', {}).then(() => null, (e) => e)) as SearchError).code, 'BAD_RESPONSE', 'oversized responses are refused');
});

test('provider selection: nothing is configured by default, credentials in a URL are refused, a choice is respected', () => {
  assert.equal(providerFromEnv({}), null);
  assert.equal(providerFromEnv({ SEARXNG_URL: 'http://user:pw@127.0.0.1:8888' }), null);
  assert.equal(providerFromEnv({ SEARXNG_URL: 'file:///etc/passwd' }), null);
  assert.equal(providerFromEnv({ SEARXNG_URL: 'http://127.0.0.1:8888/' })?.id, 'searxng');
  assert.equal(providerFromEnv({ BRAVE_SEARCH_API_KEY: 'k', TAVILY_API_KEY: 't' })?.id, 'brave', 'first configured wins');
  assert.equal(providerFromEnv({ BRAVE_SEARCH_API_KEY: 'k', TAVILY_API_KEY: 't', IFA_SEARCH_PROVIDER: 'tavily' })?.id, 'tavily');
  assert.equal(providerFromEnv({ BRAVE_SEARCH_API_KEY: 'k', IFA_SEARCH_PROVIDER: 'tavily' }), null, 'a named provider that is not configured is not replaced silently');
});

test('canonical URLs, domain indicators and policies', () => {
  assert.equal(canonicalUrl('HTTP://WWW.Example.org:80/a/b/?utm_source=x&b=2&a=1#frag'), 'https://example.org/a/b?a=1&b=2');
  assert.equal(canonicalUrl('https://example.org//a//'), canonicalUrl('https://example.org/a'));
  assert.equal(hostOf('https://www.nisr.gov.rw/x'), 'nisr.gov.rw'); assert.equal(hostOf('javascript:alert(1)'), null);
  const kind = (h: string) => classifyDomain(h).kind;
  assert.deepEqual(['nisr.gov.rw', 'statistics.gov.uk', 'ur.ac.rw', 'mit.edu', 'bbc.co.uk', 'en.wikipedia.org', 'random-blog.com', 'evilgov.com'].map(kind), ['official', 'official', 'academic', 'academic', 'news', 'reference', 'unrated', 'unrated']);
  assert.equal(classifyDomain('myministry.example', ['myministry.example']).kind, 'official', 'operator-trusted domains');
  const policy = domainPolicy({ IFA_WEB_BLOCKED_DOMAINS: 'spam.com, *.bad.org', IFA_WEB_ALLOWED_DOMAINS: '' });
  assert.deepEqual([domainAllowed('spam.com', policy), domainAllowed('x.spam.com', policy), domainAllowed('a.bad.org', policy), domainAllowed('good.org', policy)], [false, false, false, true]);
  assert.equal(domainAllowed('other.com', domainPolicy({ IFA_WEB_ALLOWED_DOMAINS: 'only.com' })), false, 'an allow list restricts to itself');
});

const H = (title: string, url: string, extra: Partial<SearchHit> = {}): SearchHit => ({ title, url, snippet: 's', provider: 'x', ...extra });
test('ranking merges queries, removes duplicates, prefers primary and fresh sources and spreads across sites', () => {
  const now = Date.parse('2026-12-05T00:00:00Z');
  const q1 = [H('Rwanda inflation rate', 'https://blog.example/a'), H('Rwanda inflation rate (copy)', 'https://www.blog.example/a?utm_campaign=z'), H('Inflation falls in Rwanda', 'https://www.nisr.gov.rw/cpi'), H('Markets wrap', 'https://news.example/1'), H('Markets wrap', 'https://other.example/syndicated'), H('More', 'https://blog.example/b'), H('Even more', 'https://blog.example/c')];
  const q2 = [H('Inflation falls in Rwanda', 'https://nisr.gov.rw/cpi/'), H('Fresh story', 'https://news.example/fresh', { publishedAt: '2026-12-04T10:00:00Z' }), H('Old story', 'https://news.example/old', { publishedAt: '2024-01-01T00:00:00Z' })];
  const out = rankHits([q1, q2], 'rwanda inflation rate', { news: true, now, policy: domainPolicy({}) });
  const urls = out.map((h) => h.url);
  assert.equal(new Set(out.map((h) => hostOf(h.url) + h.title)).size, out.length);
  assert.equal(urls.filter((u) => /nisr/.test(u)).length, 1, 'tracking and slash variants are one page');
  assert.equal(out[0].host, 'nisr.gov.rw', 'an official source found by both queries ranks first');
  assert.ok(urls.indexOf('https://news.example/fresh') < urls.indexOf('https://news.example/old'), 'fresh beats old for news');
  assert.ok(out.filter((h) => h.host === 'blog.example').length <= 2, 'at most two per site');
  assert.equal(out.filter((h) => h.title === 'Markets wrap').length, 1, 'syndicated duplicates collapse');
  assert.ok(rankHits([q1], 'x', { policy: domainPolicy({ IFA_WEB_BLOCKED_DOMAINS: 'blog.example' }) }).every((h) => h.host !== 'blog.example'));
});

test('the service caches public results, survives one failing query and reports health honestly', async () => {
  let n = 0; const fail = new Set<string>();
  const provider = { id: 'searxng' as const, async search(q: string) { n++; if (fail.has(q)) throw new SearchError('UNAVAILABLE', 'down'); return [H(`Result for ${q}`, `https://example.org/${encodeURIComponent(q)}`)]; } };
  const svc = new SearchService(provider);
  const a = await svc.search(['alpha topic']); const b = await svc.search(['  ALPHA   topic ']);
  assert.equal(n, 1, 'the same query is answered from the cache'); assert.deepEqual(a, b);
  fail.add('beta'); const partial = await svc.search(['gamma', 'beta']); assert.equal(partial.length, 1, 'one failing query does not lose the other');
  fail.add('gamma2'); await assert.rejects(svc.search(['gamma2', 'beta']), SearchError);
  assert.notEqual(svc.health().status, 'NOT_CONFIGURED');
  const none = new SearchService(null); await assert.rejects(none.search(['x']), (e: any) => e.code === 'NOT_CONFIGURED'); assert.equal(none.health().status, 'NOT_CONFIGURED');
  const dead = new SearchService({ id: 'brave', async search() { throw new SearchError('AUTH', 'no'); } }); for (let i = 0; i < 3; i++) await dead.search([`q${i}`]).catch(() => undefined);
  assert.equal(dead.health().status, 'FAILED'); assert.equal(dead.health().lastErrorCode, 'AUTH');
});

test('the same story syndicated on another site collapses to one result (focused case)', () => {
  const out = rankHits([[H('Markets wrap: shares rise', 'https://news.example/1'), H('Markets wrap: shares rise!', 'https://other.example/syndicated'), H('A different story', 'https://third.example/x')]], 'markets', { policy: domainPolicy({}) });
  assert.deepEqual(out.map((h) => h.title).sort(), ['A different story', 'Markets wrap: shares rise']);
});
