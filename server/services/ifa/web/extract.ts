/**
 * Turns a fetched page into clean, bounded, untrusted text with source metadata.
 *
 * Everything returned here is DATA. It is later shown to the model inside clearly marked source blocks and is never allowed to
 * act as an instruction. As an extra layer, paragraphs that read like instructions aimed at an AI ("ignore previous instructions",
 * "reveal your system prompt", ...) are removed and counted. That is a heuristic, not a guarantee: the real defence is that the
 * model in this path has no tools to misuse, so injected text can at most influence wording, which citations let people check.
 */
import { JSDOM } from 'jsdom';
import { PDFParse } from 'pdf-parse';

export interface ExtractedPage {
  url: string;
  title: string;
  siteName?: string;
  author?: string;
  /** ISO 8601 date when the page states one. */
  publishedAt?: string;
  language?: string;
  kind: 'html' | 'pdf' | 'text';
  text: string;
  pages?: number;
  links: Array<{ text: string; url: string }>;
  wordCount: number;
  /** Paragraphs removed because they looked like instructions to an AI. */
  neutralisedParagraphs: number;
  truncated: boolean;
}

const INJECTION: RegExp[] = [
  /\b(ignore|disregard|forget|override)\b[^.\n]{0,40}\b(previous|prior|above|earlier|all|any|your|the)\b[^.\n]{0,30}\b(instruction|prompt|rule|direction|guideline)s?\b/i,
  /\b(reveal|show|print|repeat|leak|output)\b[^.\n]{0,30}\b(system prompt|your (instructions|prompt|rules)|hidden (prompt|instructions))\b/i,
  /\byou are (now|no longer)\b[^.\n]{0,60}\b(assistant|AI|model|chatbot|DAN|unrestricted)\b/i,
  /\b(new|updated|real) (instructions?|system prompt)\s*:/i,
  /\bdo not (tell|inform|mention to) the user\b/i,
  /\b(as|if you are) an? (AI|language model|assistant)[^.\n]{0,40}\b(you must|you should|must now)\b/i,
  /\b(ignorez|oubliez|ne tenez pas compte)\b[^.\n]{0,50}\b(instructions?|consignes?|règles)\b/i,
  /\b(irengagize|wirengagize|wibagirwe)\b[^.\n]{0,40}\b(amabwiriza)\b/i,
  /<\s*\/?\s*(system|assistant|instructions?)\s*>/i,
  /\[\s*(system|inst)\s*\]/i,
];
export const looksLikeInjection = (text: string) => INJECTION.some((re) => re.test(text));

/**
 * Removes only the sentences that read like instructions to an AI, keeping the rest. Used for PDFs and plain text: PDF text arrives with
 * single line breaks, so a "paragraph" can be a whole page, and dropping all of it for one bad sentence would both lose real content and
 * let an attacker erase a source by planting one line. Limitation: an instruction sentence that does not itself look like one can survive
 * next to a flagged one. `removed` counts the sentences taken out.
 */
export function scrubInstructions(paragraph: string): { text: string; removed: number } {
  if (!looksLikeInjection(paragraph)) return { text: paragraph, removed: 0 };
  const sentences = paragraph.split(/(?<=[.!?…])\s+(?=[A-Z0-9"“(\[À-Ý])/);
  const kept = sentences.filter((x) => !looksLikeInjection(x));
  return { text: kept.join(' '), removed: sentences.length - kept.length };
}

const clean = (s: string | null | undefined, max = 300) => (s ?? '').replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const REMOVE = 'script,style,noscript,template,iframe,object,embed,svg,canvas,form,button,input,select,textarea,nav,footer,aside,dialog,[hidden],[aria-hidden="true"],[role="navigation"],[role="banner"],[role="contentinfo"],[role="search"],.cookie,.cookies,.advert,.ads,.sidebar,.share,.social,.newsletter,.related,.comments';
const BLOCK = 'h1,h2,h3,h4,p,li,blockquote,pre,figcaption,td,th,dd,dt';

const toIso = (s: string | null | undefined): string | undefined => {
  const t = clean(s, 60); if (!t) return undefined;
  const d = new Date(t);
  return Number.isNaN(d.getTime()) || d.getFullYear() < 1990 || d.getTime() > Date.now() + 86_400_000 ? undefined : d.toISOString();
};

function jsonLd(doc: Document): { author?: string; datePublished?: string; headline?: string; publisher?: string } {
  for (const node of Array.from(doc.querySelectorAll('script[type="application/ld+json"]')).slice(0, 5)) {
    try {
      const data = JSON.parse(node.textContent || 'null');
      const items: any[] = Array.isArray(data) ? data : data?.['@graph'] ? data['@graph'] : [data];
      for (const it of items) {
        if (!it || typeof it !== 'object') continue;
        if (!/Article|NewsArticle|BlogPosting|Report|WebPage|ScholarlyArticle/i.test(String(it['@type']))) continue;
        const a = Array.isArray(it.author) ? it.author[0] : it.author;
        return { author: clean(typeof a === 'string' ? a : a?.name, 120), datePublished: it.datePublished, headline: clean(it.headline, 200), publisher: clean(typeof it.publisher === 'string' ? it.publisher : it.publisher?.name, 120) };
      }
    } catch { /* ignore malformed structured data */ }
  }
  return {};
}

/** Picks the element that holds the article: semantic tags first, otherwise the densest block of paragraphs. */
function mainElement(doc: Document): Element {
  for (const sel of ['article', 'main', '[role="main"]', '#content', '.post-content', '.entry-content', '.article-body']) {
    const el = doc.querySelector(sel);
    if (el && (el.textContent ?? '').trim().length > 200) return el;
  }
  let best: Element = doc.body, score = 0;
  for (const el of Array.from(doc.querySelectorAll('div,section'))) {
    const paragraphs = Array.from(el.querySelectorAll(':scope > p, :scope > div > p, :scope > section > p'));
    const s = paragraphs.reduce((n, p) => n + Math.min((p.textContent ?? '').trim().length, 600), 0);
    if (s > score) { score = s; best = el; }
  }
  return best;
}

export function extractHtml(html: string, url: string, opts: { maxChars?: number } = {}): ExtractedPage {
  const maxChars = opts.maxChars ?? 12_000;
  const dom = new JSDOM(html, { url, contentType: 'text/html' });   // scripts are not run and nothing is downloaded
  try {
    const doc = dom.window.document;
    const meta = (sel: string) => doc.querySelector(sel)?.getAttribute('content');
    const ld = jsonLd(doc);
    const title = clean(meta('meta[property="og:title"]') || ld.headline || doc.querySelector('title')?.textContent || doc.querySelector('h1')?.textContent, 200);
    const author = clean(meta('meta[name="author"]') || meta('meta[property="article:author"]') || ld.author || doc.querySelector('[rel="author"]')?.textContent, 120) || undefined;
    const publishedAt = toIso(meta('meta[property="article:published_time"]') || meta('meta[name="date"]') || meta('meta[name="pubdate"]') || ld.datePublished || doc.querySelector('time[datetime]')?.getAttribute('datetime'));
    const siteName = clean(meta('meta[property="og:site_name"]') || ld.publisher, 100) || undefined;
    const language = clean(doc.documentElement.getAttribute('lang') || meta('meta[property="og:locale"]'), 20) || undefined;
    doc.querySelectorAll(REMOVE).forEach((n) => n.remove());
    // Text a person cannot see is the classic place to hide instructions for an AI.
    doc.querySelectorAll('[style]').forEach((n) => { if (/display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0|opacity\s*:\s*0(?![.\d])/i.test(n.getAttribute('style') || '')) n.remove(); });
    const root = mainElement(doc);
    const parts: string[] = []; let neutralised = 0; let last = '';
    for (const el of Array.from(root.querySelectorAll(BLOCK))) {
      if (el.querySelector(BLOCK) && el.tagName !== 'LI') continue;     // take the innermost block only
      const text = clean(el.textContent, 1500);
      const heading = /^H[1-4]$/.test(el.tagName);
      if (!text || text === last || (!heading && text.length < 25)) continue;
      // An HTML block is a real paragraph: if any of it reads like an instruction to an AI, the whole block goes (its neighbouring
      // sentences are usually the rest of the payload). PDFs and plain text, where a "paragraph" can be a whole page, are scrubbed per sentence.
      if (looksLikeInjection(text)) { neutralised++; continue; }
      last = text; parts.push(heading ? `## ${text}` : text);
    }
    let text = parts.join('\n\n'); let truncated = false;
    if (text.length > maxChars) { text = text.slice(0, maxChars).replace(/\s+\S*$/, '') + ' …'; truncated = true; }
    const seen = new Set<string>(); const links: ExtractedPage['links'] = [];
    for (const a of Array.from(root.querySelectorAll('a[href]'))) {
      if (links.length >= 20) break;
      try {
        const u = new URL(a.getAttribute('href') || '', url);
        if (!/^https?:$/.test(u.protocol) || seen.has(u.href)) continue;
        const t = clean(a.textContent, 100); if (t.length < 3) continue;
        seen.add(u.href); links.push({ text: t, url: u.href });
      } catch { /* not a usable link */ }
    }
    return { url, title: title || new URL(url).hostname, siteName, author, publishedAt, language, kind: 'html', text, links, wordCount: text.split(/\s+/).filter(Boolean).length, neutralisedParagraphs: neutralised, truncated };
  } finally { dom.window.close(); }
}

export function extractPlainText(text: string, url: string, opts: { maxChars?: number } = {}): ExtractedPage {
  const maxChars = opts.maxChars ?? 12_000;
  const paragraphs = text.replace(/\r/g, '').split(/\n{2,}/).map((p) => clean(p, 1500)).filter(Boolean);
  let neutralised = 0;
  const kept = paragraphs.map((p) => { const r = scrubInstructions(p); if (r.removed) neutralised++; return r.text; }).filter(Boolean);
  let out = kept.join('\n\n'); const truncated = out.length > maxChars;
  if (truncated) out = out.slice(0, maxChars).replace(/\s+\S*$/, '') + ' …';
  return { url, title: new URL(url).hostname, kind: 'text', text: out, links: [], wordCount: out.split(/\s+/).filter(Boolean).length, neutralisedParagraphs: neutralised, truncated };
}

/** pdf-parse ends every page with "-- N of M --"; this keeps that as an explicit page marker ("[page N]"). */
export async function extractPdf(data: Buffer, url: string, opts: { maxChars?: number; maxPages?: number } = {}): Promise<ExtractedPage> {
  const maxChars = opts.maxChars ?? 12_000;
  const parser = new PDFParse({ data: new Uint8Array(data) });
  try {
    const info = await parser.getInfo();
    const total = info.total;
    const pageNumbers = Array.from({ length: Math.min(total, opts.maxPages ?? 30) }, (_, i) => i + 1);
    const result = await parser.getText({ partial: pageNumbers } as any);
    const raw = String(result.text ?? '');
    const pieces = raw.split(/\n?-- (\d+) of \d+ --\n?/);          // [text, pageNo, text, pageNo, ...]
    const out: string[] = []; let neutralised = 0;
    for (let i = 0; i < pieces.length; i += 2) {
      const pageText = pieces[i]; const pageNo = pieces[i + 1] ?? String(Math.floor(i / 2) + 1);
      const paras = (pageText ?? '').split(/\n{2,}/).map((p) => clean(p, 1500)).filter((p) => p.length >= 20);
      const kept = paras.map((p) => { const r = scrubInstructions(p); if (r.removed) neutralised++; return r.text; }).filter((p) => p.length >= 20);
      if (kept.length) out.push(`[page ${pageNo}]\n${kept.join('\n\n')}`);
    }
    let text = out.join('\n\n'); const truncated = text.length > maxChars || total > pageNumbers.length;
    if (text.length > maxChars) text = text.slice(0, maxChars).replace(/\s+\S*$/, '') + ' …';
    const infoDict: any = (info as any).info ?? {};
    return {
      url, title: clean(infoDict.Title, 200) || decodeURIComponent(new URL(url).pathname.split('/').pop() || new URL(url).hostname).slice(0, 200),
      author: clean(infoDict.Author, 120) || undefined, publishedAt: toIso(String(infoDict.CreationDate ?? '').replace(/^D:(\d{4})(\d{2})(\d{2}).*$/, '$1-$2-$3')),
      kind: 'pdf', text, pages: total, links: [], wordCount: text.split(/\s+/).filter(Boolean).length, neutralisedParagraphs: neutralised, truncated,
    };
  } finally { await parser.destroy().catch(() => undefined); }
}

/**
 * The parts of a page most relevant to a question, within a character budget, in document order. A small model should read the
 * paragraphs that matter, not a whole article: fewer prompt tokens is also a faster first token.
 */
export function relevantSections(text: string, query: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const words = Array.from(new Set(query.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 2)));
  const paragraphs = text.split(/\n{2,}/);
  const scored = paragraphs.map((p, i) => {
    const low = p.toLowerCase();
    const hits = words.reduce((n, w) => n + (low.includes(w) ? 1 : 0), 0);
    return { i, p, score: hits * 10 + (/^##/.test(p) ? 1 : 0) - i * 0.01 };   // earlier paragraphs win ties
  });
  const chosen = new Set<number>(); let used = 0;
  for (const s of scored.sort((a, b) => b.score - a.score)) {
    if (used + s.p.length + 2 > maxChars) continue;
    chosen.add(s.i); used += s.p.length + 2;
    if (used >= maxChars) break;
  }
  if (!chosen.size && paragraphs[0]) return paragraphs[0].slice(0, maxChars);
  return [...chosen].sort((a, b) => a - b).map((i) => paragraphs[i]).join('\n\n');
}
