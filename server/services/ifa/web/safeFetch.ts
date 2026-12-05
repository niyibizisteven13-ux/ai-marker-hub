/**
 * SSRF-safe HTTP(S) GET for content the model or a user asked IFA to read.
 *
 * The threat: a person (or a web page, or a model) supplies a URL, and the server fetches it from inside our network. Without
 * care that reaches localhost services, the cloud metadata address, databases and other machines on the private network.
 *
 * What this enforces, on every request AND every redirect hop:
 *  - http and https only, no credentials in the URL, only standard ports (configurable);
 *  - the host name is resolved by our own `lookup`, and EVERY address it resolves to must be public; the connection is then made
 *    to that same validated address, so the name cannot resolve to something else between the check and the connection
 *    (DNS rebinding);
 *  - IPv4 and IPv6 literals, IPv4-mapped and translated IPv6 forms, and numeric host tricks are judged by the address they mean;
 *  - redirects are followed by us, a few at most, each re-checked;
 *  - the response is limited by content type, declared size, decoded size and time, and compression bombs are cut off;
 *  - no cookies, no credentials and no caller headers are ever sent.
 * Nothing here trusts the content it fetches.
 */
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import zlib from 'node:zlib';
import type { IncomingMessage } from 'node:http';

export class FetchBlockedError extends Error {
  constructor(public code: 'BAD_URL' | 'BLOCKED_ADDRESS' | 'BLOCKED_PORT' | 'TOO_MANY_REDIRECTS' | 'UNSUPPORTED_CONTENT_TYPE' | 'TOO_LARGE' | 'TIMEOUT' | 'HTTP_ERROR' | 'NETWORK_ERROR', message: string) { super(message); }
}

/* ---------------------------------------------------------------- addresses */

function ipv4ToInt(ip: string): number | null {
  const p = ip.split('.');
  if (p.length !== 4) return null;
  let n = 0;
  for (const part of p) { if (!/^\d{1,3}$/.test(part)) return null; const v = Number(part); if (v > 255) return null; n = n * 256 + v; }
  return n;
}
const inV4 = (n: number, base: string, bits: number) => { const b = ipv4ToInt(base)!; const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0; return ((n & mask) >>> 0) === ((b & mask) >>> 0); };
const BLOCKED_V4: Array<[string, number]> = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
];

/** Parses any textual IPv6 form into 16 bytes, or null. */
export function parseIPv6(input: string): number[] | null {
  let s = input.replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
  let tail: number[] = [];
  const v4 = s.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const n = ipv4ToInt(v4[1]); if (n === null) return null;
    tail = [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
    s = s.slice(0, -v4[1].length) + '0:0';
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const groups = (x: string) => (x === '' ? [] : x.split(':'));
  const head = groups(halves[0]); const rest = halves.length === 2 ? groups(halves[1]) : [];
  if (halves.length === 1 && head.length !== 8) return null;
  const fill = 8 - head.length - rest.length;
  if (halves.length === 2 && fill < 1) return null;
  const all = halves.length === 2 ? [...head, ...Array(fill).fill('0'), ...rest] : head;
  if (all.length !== 8 || !all.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null;
  const bytes = all.flatMap((g) => { const v = parseInt(g, 16); return [v >> 8, v & 255]; });
  if (tail.length) bytes.splice(12, 4, ...tail);
  return bytes;
}

/** True when an address must never be fetched: private, loopback, link-local, metadata, multicast, reserved or unparseable. */
export function isBlockedAddress(address: string): boolean {
  const family = net.isIP(address.replace(/^\[|\]$/g, ''));
  if (family === 4) { const n = ipv4ToInt(address); return n === null || BLOCKED_V4.some(([b, bits]) => inV4(n, b, bits)); }
  if (family === 6 || address.includes(':')) {
    const b = parseIPv6(address);
    if (!b) return true;
    const embedded = (o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
    if (b.every((x) => x === 0)) return true;                                                          // ::
    if (b.slice(0, 15).every((x) => x === 0) && b[15] === 1) return true;                             // ::1
    if (b.slice(0, 10).every((x) => x === 0) && b[10] === 255 && b[11] === 255) return isBlockedAddress(v4String(embedded(12)));   // ::ffff:a.b.c.d
    if (b.slice(0, 12).every((x) => x === 0)) return isBlockedAddress(v4String(embedded(12)));         // ::a.b.c.d (deprecated)
    if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && b.slice(4, 12).every((x) => x === 0)) return isBlockedAddress(v4String(embedded(12))); // 64:ff9b::/96 NAT64
    if (b[0] === 0x20 && b[1] === 0x02) return isBlockedAddress(v4String(embedded(2)));                // 2002::/16 6to4
    if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x00 && b[3] === 0x00) return true;                // 2001::/32 Teredo
    if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x0d && b[3] === 0xb8) return true;                // 2001:db8::/32 documentation
    if ((b[0] & 0xfe) === 0xfc) return true;                                                           // fc00::/7 unique local
    if (b[0] === 0xfe && (b[1] & 0xc0) === 0x80) return true;                                          // fe80::/10 link-local
    if (b[0] === 0xfe && (b[1] & 0xc0) === 0xc0) return true;                                          // fec0::/10 site-local
    if (b[0] === 0xff) return true;                                                                    // ff00::/8 multicast
    return false;
  }
  return true;
}
const v4String = (n: number) => `${(n >>> 24) & 255}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`;

const BLOCKED_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.localdomain', '.lan', '.home', '.corp', '.intranet', '.home.arpa'];

export interface SafeFetchOptions {
  maxBytes?: number;                 // decoded body cap (default 2 MB; PDFs 10 MB)
  maxPdfBytes?: number;
  timeoutMs?: number;                // whole request including redirects (default 15 s)
  maxRedirects?: number;             // default 4
  allowedPorts?: number[];           // default 80, 443
  allowedContentTypes?: RegExp;
  userAgent?: string;
  /** TESTS ONLY: treat specific addresses as public (for example a local test server). Never set from user, model or environment input. */
  unsafeAllowAddress?: (address: string) => boolean;
}
export interface SafeFetchResult { finalUrl: string; status: number; contentType: string; body: Buffer; redirects: string[]; truncated: boolean }

const DEFAULT_TYPES = /^(text\/html|application\/xhtml\+xml|text\/plain|application\/pdf|application\/json|text\/xml|application\/xml|application\/(rss|atom)\+xml)\b/i;

/** Validates a URL string without any network access. */
export function assertAllowedUrl(raw: string, opts: Pick<SafeFetchOptions, 'allowedPorts' | 'unsafeAllowAddress'> = {}): URL {
  if (typeof raw !== 'string' || raw.length > 2048) throw new FetchBlockedError('BAD_URL', 'The address is not valid.');
  let url: URL;
  try { url = new URL(raw.trim()); } catch { throw new FetchBlockedError('BAD_URL', 'The address is not valid.'); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new FetchBlockedError('BAD_URL', 'Only http and https addresses can be read.');
  if (url.username || url.password) throw new FetchBlockedError('BAD_URL', 'Addresses with a login are not allowed.');
  const port = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80;
  if (!(opts.allowedPorts ?? [80, 443]).includes(port)) throw new FetchBlockedError('BLOCKED_PORT', 'That port is not allowed.');
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (!host) throw new FetchBlockedError('BAD_URL', 'The address has no host.');
  if (net.isIP(host)) {
    if (isBlockedAddress(host) && !opts.unsafeAllowAddress?.(host)) throw new FetchBlockedError('BLOCKED_ADDRESS', 'That address is not a public website.');
  } else {
    if (host === 'localhost' || BLOCKED_HOST_SUFFIXES.some((s) => host.endsWith(s)) || !host.includes('.')) {
      if (!opts.unsafeAllowAddress) throw new FetchBlockedError('BLOCKED_ADDRESS', 'That address is not a public website.');
    }
  }
  return url;
}

/** DNS lookup that refuses non-public answers and pins the connection to the validated address. */
function makeLookup(opts: SafeFetchOptions) {
  return (hostname: string, options: any, callback: any) => {
    const cb = typeof options === 'function' ? options : callback;
    const wantAll = typeof options === 'object' && options?.all;
    dns.lookup(hostname, { all: true, verbatim: true }, (err, addresses) => {
      if (err) return cb(err);
      if (!addresses.length) return cb(new FetchBlockedError('NETWORK_ERROR', 'The address could not be found.'));
      // Every answer must be public: a name that also resolves to a private address is refused outright.
      const bad = addresses.find((a) => isBlockedAddress(a.address) && !opts.unsafeAllowAddress?.(a.address));
      if (bad) return cb(new FetchBlockedError('BLOCKED_ADDRESS', 'That address is not a public website.'));
      if (wantAll) return cb(null, addresses.map((a) => ({ address: a.address, family: a.family })));
      cb(null, addresses[0].address, addresses[0].family);
    });
  };
}

function decoder(res: IncomingMessage): NodeJS.ReadableStream {
  const enc = String(res.headers['content-encoding'] ?? '').toLowerCase().trim();
  if (enc === 'gzip' || enc === 'x-gzip') return res.pipe(zlib.createGunzip());
  if (enc === 'deflate') return res.pipe(zlib.createInflate());
  if (enc === 'br') return res.pipe(zlib.createBrotliDecompress());
  if (enc && enc !== 'identity') throw new FetchBlockedError('UNSUPPORTED_CONTENT_TYPE', 'The page uses an unsupported encoding.');
  return res;
}

function requestOnce(url: URL, opts: SafeFetchOptions, deadline: number): Promise<{ res: IncomingMessage; req: http.ClientRequest }> {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === 'https:' ? https : http;
    const left = Math.max(1, deadline - Date.now());
    const req = lib.request(url, {
      method: 'GET', lookup: makeLookup(opts) as any, agent: false, timeout: left,
      headers: { 'User-Agent': opts.userAgent ?? 'Bwenge-IFA/1.0 (+https://bwenge.space)', Accept: 'text/html,application/xhtml+xml,application/pdf,text/plain;q=0.8,*/*;q=0.1', 'Accept-Encoding': 'gzip, deflate, br' },
    }, (res) => resolve({ res, req }));
    req.on('timeout', () => { req.destroy(new FetchBlockedError('TIMEOUT', 'The website took too long to respond.')); });
    req.on('error', (e) => reject(e instanceof FetchBlockedError ? e : new FetchBlockedError('NETWORK_ERROR', 'The website could not be reached.')));
    req.end();
  });
}

export async function safeFetch(rawUrl: string, options: SafeFetchOptions = {}): Promise<SafeFetchResult> {
  const maxRedirects = options.maxRedirects ?? 4;
  const deadline = Date.now() + (options.timeoutMs ?? 15_000);
  const redirects: string[] = [];
  let url = assertAllowedUrl(rawUrl, options);
  for (let hop = 0; ; hop++) {
    const { res, req } = await requestOnce(url, options, deadline);
    const status = res.statusCode ?? 0;
    if (status >= 300 && status < 400 && res.headers.location) {
      res.resume(); req.destroy();
      if (hop >= maxRedirects) throw new FetchBlockedError('TOO_MANY_REDIRECTS', 'The website redirected too many times.');
      url = assertAllowedUrl(new URL(String(res.headers.location), url).toString(), options);   // re-validated like a first request
      redirects.push(url.toString());
      continue;
    }
    if (status < 200 || status >= 300) { res.resume(); req.destroy(); throw new FetchBlockedError('HTTP_ERROR', `The website answered with status ${status}.`); }
    const contentType = String(res.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (!(options.allowedContentTypes ?? DEFAULT_TYPES).test(contentType)) { res.resume(); req.destroy(); throw new FetchBlockedError('UNSUPPORTED_CONTENT_TYPE', 'That kind of file cannot be read.'); }
    const isPdf = contentType === 'application/pdf';
    const cap = isPdf ? options.maxPdfBytes ?? 10_000_000 : options.maxBytes ?? 2_000_000;
    const declared = Number(res.headers['content-length']);
    if (isPdf && Number.isFinite(declared) && declared > cap) { res.resume(); req.destroy(); throw new FetchBlockedError('TOO_LARGE', 'The document is too large.'); }
    const stream = decoder(res);
    const chunks: Buffer[] = []; let size = 0; let truncated = false;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => { req.destroy(); reject(new FetchBlockedError('TIMEOUT', 'The website took too long to respond.')); }, Math.max(1, deadline - Date.now()));
      stream.on('data', (c: Buffer) => {
        size += c.length;
        if (size > cap) {
          if (isPdf) { clearTimeout(timer); req.destroy(); return reject(new FetchBlockedError('TOO_LARGE', 'The document is too large.')); }
          truncated = true; chunks.push(c.subarray(0, c.length - (size - cap))); clearTimeout(timer); req.destroy(); return resolve();
        }
        chunks.push(c);
      });
      stream.on('end', () => { clearTimeout(timer); resolve(); });
      stream.on('error', (e) => { clearTimeout(timer); if (truncated) return resolve(); reject(e instanceof FetchBlockedError ? e : new FetchBlockedError('NETWORK_ERROR', 'The page could not be read.')); });
      res.on('error', () => { clearTimeout(timer); if (truncated) resolve(); else reject(new FetchBlockedError('NETWORK_ERROR', 'The page could not be read.')); });
    });
    return { finalUrl: url.toString(), status, contentType, body: Buffer.concat(chunks), redirects, truncated };
  }
}
