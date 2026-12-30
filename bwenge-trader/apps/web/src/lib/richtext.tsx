import type { ReactNode } from 'react';

/** Safe, tiny formatting for AI replies: **bold**, "- " bullets, paragraphs, and gold chips for gold prices (like 2403.70). No HTML is ever inserted. */
const PRICE = /(?<![\d.,])\d{4}(?:\.\d{1,2})?\b/g;
function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = []; const parts = text.split(/(\*\*[^*]+\*\*)/g);
  parts.forEach((p, i) => {
    const bold = /^\*\*([^*]+)\*\*$/.exec(p); const body = bold ? bold[1]! : p; const nodes: ReactNode[] = []; let last = 0;
    for (const m of body.matchAll(PRICE)) { const n = Number(m[0]); if (n < 500 || n > 20000 || (/^(19|20)\d\d$/.test(m[0]) && n < 2100 && !m[0].includes('.'))) continue; nodes.push(body.slice(last, m.index)); nodes.push(<code key={`${key}-${i}-${m.index}`} className="px">{m[0]}</code>); last = (m.index ?? 0) + m[0].length; }
    nodes.push(body.slice(last)); out.push(bold ? <strong key={`${key}-${i}`}>{nodes}</strong> : <span key={`${key}-${i}`}>{nodes}</span>);
  });
  return out;
}
export function RichText({ text }: { text: string }) {
  const blocks: ReactNode[] = []; let list: string[] = [];
  const flush = () => { if (list.length) { const items = list; blocks.push(<ul key={`u${blocks.length}`}>{items.map((l, i) => <li key={i}>{inline(l, `l${blocks.length}-${i}`)}</li>)}</ul>); list = []; } };
  for (const raw of text.split('\n')) { const line = raw.trim(); const b = /^(?:[-•*]|\d+[.)])\s+(.*)$/.exec(line); if (b) list.push(b[1]!); else { flush(); if (line) blocks.push(<p key={`p${blocks.length}`}>{inline(line, `p${blocks.length}`)}</p>); } }
  flush(); return <>{blocks}</>;
}
