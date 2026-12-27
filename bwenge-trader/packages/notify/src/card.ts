/** The one design every email uses: a dark card with a clear title, the facts as rows, the chart, and one line of small print. */
export type Tone = 'up' | 'down' | 'plain';
export interface CardRow { label: string; value: string; /** Said more quietly after the value, like "1.5R". */ more?: string; tone?: Tone }
export interface CardMail { title: string; tone?: Tone; rows?: CardRow[]; /** The chart goes with the email as `cid:chart`. */ chart?: boolean; /** Longer words, like a note or a review. Empty lines make paragraphs. */ words?: string; /** The small line under the picture. */ line?: string; link?: { text: string; url: string }; /** Extra small print, such as how to stop these emails. */ foot?: string }

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const INK: Record<Tone, string> = { up: '#22c59a', down: '#f05252', plain: '#ffffff' }, DIM = '#8b95a5', FONT = "system-ui,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
export const RISK = 'AI analysis, not financial advice. Trading can lose money and any signal can be wrong.';

/** Tables and inline styles only, so Gmail, Outlook and phones all show the same card. */
export function cardHtml(m: CardMail): string {
  const part = (html: string, top = 0) => `<tr><td style="padding:${top}px 24px 0">${html}</td></tr>`;
  const rows = (m.rows ?? []).map((r) => `<tr><td style="padding:7px 12px 7px 0;color:${r.tone && r.tone !== 'plain' ? INK[r.tone] : DIM};vertical-align:top;white-space:nowrap">${esc(r.label)}</td><td align="right" style="padding:7px 0;color:#e8ecf2;font-weight:700">${esc(r.value)}${r.more ? ` <span style="color:${DIM};font-weight:400">(${esc(r.more)})</span>` : ''}</td></tr>`).join('');
  const words = (m.words ?? '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).map((p) => `<p style="margin:0 0 12px">${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><meta name="supported-color-schemes" content="dark light"><title>${esc(m.title)}</title></head>
<body style="margin:0;padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:8px 0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#0b0e13" style="max-width:560px;background:#0b0e13;border-radius:14px;color:#e8ecf2;font-family:${FONT};text-align:left">
${part(`<div style="font-size:21px;line-height:1.3;font-weight:800;color:${INK[m.tone ?? 'plain']}">${esc(m.title)}</div>`, 24)}
${rows ? part(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;line-height:1.4">${rows}</table>`, 14) : ''}
${m.chart ? part('<img src="cid:chart" alt="Chart" width="512" style="display:block;width:100%;height:auto;border-radius:10px;border:1px solid #232a36">', 16) : ''}
${words ? part(`<div style="font-size:15px;line-height:1.55;color:#e8ecf2">${words}</div>`, 18) : ''}
${m.link ? part(`<a href="${esc(m.link.url)}" style="display:inline-block;padding:11px 20px;border-radius:10px;background:#ffffff;color:#0b0e13;font-size:14px;font-weight:700;text-decoration:none">${esc(m.link.text)}</a>`, words ? 6 : 20) : ''}
<tr><td style="padding:18px 24px 24px;font-size:12px;line-height:1.55;color:${DIM}">${[m.line, m.foot, RISK].filter(Boolean).map((l) => esc(l!)).join('<br>')}</td></tr>
</table></td></tr></table></body></html>`;
}
/** The same facts for mail apps that show plain text. */
export const cardText = (m: CardMail) => [m.title, (m.rows ?? []).map((r) => `${r.label}: ${r.value}${r.more ? ` (${r.more})` : ''}`).join('\n'), m.words?.trim(), m.line, m.link && `${m.link.text}: ${m.link.url}`, [m.foot, RISK].filter(Boolean).join('\n')].filter(Boolean).join('\n\n');
