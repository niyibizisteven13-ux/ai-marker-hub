/**
 * Domain helpers: canonical URLs for de-duplication, operator block and allow lists, and a source-type INDICATOR.
 *
 * The indicator says what kind of publisher a domain belongs to (a government, a university, a news outlet, a reference work). It
 * is not a verdict on whether a particular page is correct: official sites can be wrong or out of date, and unrated sites can be
 * right. It exists so a reader can weigh a citation, and so the ranking can prefer primary sources.
 */
export type SourceKind = 'official' | 'academic' | 'news' | 'reference' | 'unrated';
export interface SourceIndicator { kind: SourceKind; label: string }

const OFFICIAL_SUFFIX = ['.gov', '.gov.rw', '.gov.uk', '.go.ke', '.go.tz', '.go.ug', '.gouv.fr', '.gouv.rw', '.gob.es', '.mil', '.int'];
const OFFICIAL_HOSTS = ['un.org', 'who.int', 'worldbank.org', 'imf.org', 'unesco.org', 'unicef.org', 'au.int', 'bnr.rw', 'nisr.gov.rw', 'rra.gov.rw', 'rdb.rw', 'eac.int'];
const ACADEMIC_SUFFIX = ['.edu', '.ac.rw', '.edu.rw', '.ac.uk', '.ac.ke', '.ac.tz', '.ac.ug', '.edu.au'];
const ACADEMIC_HOSTS = ['arxiv.org', 'doi.org', 'ncbi.nlm.nih.gov', 'nature.com', 'science.org', 'sciencedirect.com', 'springer.com', 'jstor.org', 'plos.org', 'thelancet.com', 'researchgate.net', 'scholar.google.com'];
const NEWS_HOSTS = ['reuters.com', 'apnews.com', 'bbc.com', 'bbc.co.uk', 'aljazeera.com', 'newtimes.co.rw', 'ktpress.rw', 'igihe.com', 'theeastafrican.co.ke', 'nation.africa', 'theguardian.com', 'nytimes.com', 'france24.com', 'rfi.fr', 'dw.com', 'cnn.com', 'bloomberg.com', 'ft.com', 'allafrica.com'];
const REFERENCE_HOSTS = ['wikipedia.org', 'britannica.com'];

const matches = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);
const endsWithAny = (host: string, suffixes: string[]) => suffixes.some((s) => host.endsWith(s) || host === s.slice(1));

export function hostOf(url: string): string | null {
  try { const u = new URL(url); return /^https?:$/.test(u.protocol) ? u.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '') : null; } catch { return null; }
}

export function classifyDomain(host: string, extraTrusted: string[] = []): SourceIndicator {
  if (endsWithAny(host, OFFICIAL_SUFFIX) || OFFICIAL_HOSTS.some((d) => matches(host, d)) || extraTrusted.some((d) => matches(host, d))) return { kind: 'official', label: 'Official source' };
  if (endsWithAny(host, ACADEMIC_SUFFIX) || ACADEMIC_HOSTS.some((d) => matches(host, d))) return { kind: 'academic', label: 'Academic' };
  if (NEWS_HOSTS.some((d) => matches(host, d))) return { kind: 'news', label: 'News outlet' };
  if (REFERENCE_HOSTS.some((d) => matches(host, d))) return { kind: 'reference', label: 'Reference work' };
  return { kind: 'unrated', label: 'Unrated' };
}

const TRACKING = /^(utm_[a-z]+|fbclid|gclid|mc_cid|mc_eid|igshid|ref|ref_src|cmpid|spm|yclid)$/i;
/** The same page reached through tracking links or alternative spellings gets the same key. */
export function canonicalUrl(raw: string): string {
  try {
    const u = new URL(raw);
    u.hash = ''; u.hostname = u.hostname.toLowerCase().replace(/^www\./, '');
    if ((u.protocol === 'https:' && u.port === '443') || (u.protocol === 'http:' && u.port === '80')) u.port = '';
    for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
    u.searchParams.sort();
    let path = u.pathname.replace(/\/{2,}/g, '/'); if (path.length > 1) path = path.replace(/\/$/, '');
    u.pathname = path;
    return `${u.protocol === 'http:' ? 'https:' : u.protocol}//${u.host}${u.pathname}${u.search}`;
  } catch { return raw; }
}

const list = (v: string | undefined) => (v ?? '').split(',').map((d) => d.trim().toLowerCase().replace(/^\*?\./, '')).filter(Boolean);
export interface DomainPolicy { blocked: string[]; allowed: string[]; trusted: string[] }
/** IFA_WEB_BLOCKED_DOMAINS, IFA_WEB_ALLOWED_DOMAINS (if set, only these) and IFA_WEB_TRUSTED_DOMAINS (shown as official). Comma-separated. */
export const domainPolicy = (env: Record<string, string | undefined> = process.env): DomainPolicy => ({ blocked: list(env.IFA_WEB_BLOCKED_DOMAINS), allowed: list(env.IFA_WEB_ALLOWED_DOMAINS), trusted: list(env.IFA_WEB_TRUSTED_DOMAINS) });
export function domainAllowed(host: string, p: DomainPolicy): boolean {
  if (p.blocked.some((d) => matches(host, d))) return false;
  return p.allowed.length === 0 || p.allowed.some((d) => matches(host, d));
}
