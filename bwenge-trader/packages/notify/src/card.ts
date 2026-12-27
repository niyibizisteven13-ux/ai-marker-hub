/** The one design every email uses: the logo, what happened, the trade as a ladder of prices, the chart, the facts, and small print. */
export type Tone = 'up' | 'down' | 'plain';
export interface CardRow { label: string; value: string; /** Said more quietly after the value, like "1.5R". */ more?: string; tone?: Tone }
/** One price of a trade. The ladder stands in price order, the way the chart does. */
export interface Step { label: string; price: number; text: string; more?: string; tone?: Tone }
export interface CardMail {
  title: string; tone?: Tone; /** The market and the side, under the title. */ sub?: string; /** The one number that matters, beside the title: "+2.0R", "$42.10". */ big?: string;
  ladder?: Step[]; rows?: CardRow[]; /** The chart goes with the email as `cid:chart`. */ chart?: boolean; /** Longer words, like a note or a review. Empty lines make paragraphs. */ words?: string; /** The small line under the picture. */ line?: string; link?: { text: string; url: string }; /** Extra small print, such as how to stop these emails. */ foot?: string;
  /** A sponsor, always marked as an ad. */ ad?: { by: string; line: string; url: string }; /** Leave out the line about trading, for letters that are not about it. */ business?: boolean;
}

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const INK: Record<Tone, string> = { up: '#3ecf8e', down: '#ff6b6b', plain: '#ffffff' }, DIM = '#9a9a9a', LINE = '#242424', FONT = "'Geist',system-ui,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
export const RISK = 'AI analysis, not financial advice. Trading can lose money and any signal can be wrong.';
const hostOf = (url?: string) => { try { return new URL(url!).host.replace(/^www\./, ''); } catch { return ''; } };
const small = (m: CardMail) => [m.line, m.foot, m.business ? '' : RISK].filter(Boolean) as string[];

/** Tables and inline styles only, so Gmail, Outlook and phones all show the same card. */
export function cardHtml(m: CardMail): string {
  const part = (html: string, top = 0) => `<tr><td style="padding:${top}px 28px 0">${html}</td></tr>`, table = (inner: string, more = '') => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse${more}">${inner}</table>`;
  const ladder = [...(m.ladder ?? [])].sort((a, b) => b.price - a.price).map((s) => { const c = INK[s.tone ?? 'plain'], here = !s.tone || s.tone === 'plain', pad = here ? 15 : 12; return `<tr${here ? ' bgcolor="#161616"' : ''}><td width="3" style="width:3px;padding:0;background:${c};font-size:0;line-height:0">&nbsp;</td><td style="padding:${pad}px 0 ${pad}px 14px;font-size:14px;color:${here ? '#ffffff' : c}">${esc(s.label)}${s.more ? `<span style="color:${DIM}">&nbsp; ${esc(s.more)}</span>` : ''}</td><td align="right" style="padding:${pad}px 14px ${pad}px 0;font-size:${here ? 18 : 16}px;font-weight:600;color:#ffffff;white-space:nowrap">${esc(s.text)}</td></tr>`; }).join('');
  const rows = (m.rows ?? []).map((r) => `<tr><td style="padding:10px 16px 10px 0;border-top:1px solid ${LINE};color:${DIM};vertical-align:top;white-space:nowrap">${esc(r.label)}</td><td align="right" style="padding:10px 0;border-top:1px solid ${LINE};color:${INK[r.tone ?? 'plain']};font-weight:500">${esc(r.value)}${r.more ? ` <span style="color:${DIM};font-weight:400">${esc(r.more)}</span>` : ''}</td></tr>`).join('');
  const words = (m.words ?? '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).map((p) => `<p style="margin:0 0 14px">${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>${esc(m.title)}</title></head>
<body style="margin:0;padding:0;background:#000000"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#000000"><tr><td align="center" style="padding:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#000000" style="max-width:560px;background:#000000;color:#ffffff;font-family:${FONT};text-align:left">
${part('<img src="cid:logo" alt="Fidxtrade" width="117" height="20" style="display:block;width:117px;height:20px;border:0;color:#ffffff;font-size:16px;font-weight:600">', 30)}
${part(table(`<tr><td style="font-size:30px;line-height:1.15;font-weight:600;letter-spacing:-.02em;color:${m.big ? '#ffffff' : INK[m.tone ?? 'plain']}">${esc(m.title)}</td>${m.big ? `<td align="right" style="padding-left:16px;font-size:30px;line-height:1.15;font-weight:600;letter-spacing:-.02em;white-space:nowrap;vertical-align:top;color:${INK[m.tone ?? 'plain']}">${esc(m.big)}</td>` : ''}</tr>`), 34)}
${m.sub ? part(`<div style="font-size:15px;line-height:1.5;color:${DIM}">${esc(m.sub)}</div>`, 8) : ''}
${ladder ? part(table(ladder), 24) : ''}
${m.chart ? part('<img src="cid:chart" alt="Chart" width="504" style="display:block;width:100%;height:auto;border:0">', 22) : ''}
${words ? part(`<div style="font-size:16px;line-height:1.6;color:#e8e8e8">${words}</div>`, 22) : ''}
${rows ? part(table(rows, ';font-size:14px;line-height:1.45'), words ? 6 : 22) : ''}
${m.link ? part(`<a href="${esc(m.link.url)}" style="display:inline-block;padding:13px 24px;border-radius:24px;background:#ffffff;color:#000000;font-size:14px;font-weight:600;text-decoration:none">${esc(m.link.text)}</a>`, 24) : ''}
${m.ad ? part(table(`<tr><td style="padding:14px 0;border-top:1px solid ${LINE};border-bottom:1px solid ${LINE};font-size:13px;line-height:1.5;color:#cfcfcf"><span style="color:${DIM}">Ad&nbsp;&nbsp;</span><a href="${esc(m.ad.url)}" style="color:#ffffff;text-decoration:none"><b style="font-weight:600">${esc(m.ad.by)}</b> &nbsp;<span style="color:#cfcfcf">${esc(m.ad.line)}</span></a></td></tr>`), 28) : ''}
<tr><td style="padding:26px 28px 34px;font-size:12px;line-height:1.6;color:${DIM}">${small(m).map(esc).join('<br>')}${m.link && hostOf(m.link.url) ? `<br><a href="${esc(m.link.url)}" style="color:${DIM};text-decoration:underline">${esc(hostOf(m.link.url))}</a>` : ''}</td></tr>
</table></td></tr></table></body></html>`;
}
/** The same facts for mail apps that show plain text. */
export const cardText = (m: CardMail) => [[m.title, m.big].filter(Boolean).join('  '), m.sub, [...(m.ladder ?? []).map((s) => `${s.label}: ${s.text}${s.more ? ` (${s.more})` : ''}`), ...(m.rows ?? []).map((r) => `${r.label}: ${r.value}${r.more ? ` (${r.more})` : ''}`)].join('\n'), m.words?.trim(), m.link && `${m.link.text}: ${m.link.url}`, m.ad && `Ad: ${m.ad.by}, ${m.ad.line} ${m.ad.url}`, small(m).join('\n')].filter(Boolean).join('\n\n');
