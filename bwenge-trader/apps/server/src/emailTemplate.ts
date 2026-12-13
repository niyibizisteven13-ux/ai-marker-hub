export interface AlertEmail {
  /** "alert" when a level was reached, "recheck" for the agent's follow-up. */ kind: 'alert' | 'recheck';
  symbol: string; /** What happened, e.g. "BTCUSD trades above 47,896.77". */ headline: string; price?: number | null; /** The person's own note, or the agent's follow-up text. */ note?: string; url: string;
  /** A tidy table under the headline, e.g. [['Market', 'Bitcoin (BTCUSD)'], ['Triggered', '13 Dec 2026, 15:02 UTC']]. */ rows?: Array<[string, string]>;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const fmt = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/**
 * The alert as a professional email: a dark brand band, a white card with the headline, the price and a tidy details table, one clear button, and a footer that says
 * how to stop it and that nothing was traded. Inline styles and tables only, so Gmail, Outlook and phones render it the same; a plain-text twin is included.
 */
export function renderAlertEmail(a: AlertEmail): { subject: string; text: string; html: string } {
  const recheck = a.kind === 'recheck', label = recheck ? 'Agent re-check' : 'Alert triggered', price = a.price && !recheck ? fmt(a.price) : '';
  const subject = recheck ? `Bwenge re-check · ${a.symbol}` : `Bwenge alert · ${a.headline}`.slice(0, 120);
  const rows = a.rows ?? [], pre = recheck ? 'Your agent looked at the market again after your alert.' : `${a.headline}${price ? ` · price now ${price}` : ''}`;
  const text = [
    'BWENGE TRADER', label.toUpperCase(), '', a.headline, price ? `Price now: ${price}` : '', '',
    ...rows.map(([k, v]) => `${k}: ${v}`), ...(a.note ? ['', `${recheck ? 'Agent note' : 'Your note'}: ${a.note}`] : []), '',
    `Open the chart: ${a.url}`, '', 'To stop an alert, open the chat in Bwenge Trader and press Cancel on it.', 'This is analysis, not financial advice. No order was placed and nothing was traded.',
  ].filter((l, i, arr) => l !== '' || arr[i - 1] !== '').join('\n');
  const rowHtml = rows.map(([k, v], i) => `<tr><td style="padding:10px 0;${i ? 'border-top:1px solid #e8ebf0;' : ''}font-size:13px;color:#667085;width:38%">${esc(k)}</td><td style="padding:10px 0;${i ? 'border-top:1px solid #e8ebf0;' : ''}font-size:14px;color:#101828;font-weight:600;text-align:right">${esc(v)}</td></tr>`).join('');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#eef1f5">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(pre)}&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f5"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="580" cellpadding="0" cellspacing="0" style="width:100%;max-width:580px;font-family:${FONT}">
<tr><td style="background:#0b0e13;border-radius:16px 16px 0 0;padding:20px 28px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="font-size:17px;font-weight:800;letter-spacing:.4px;color:#ffffff"><span style="color:#e6b84a">&#9679;</span>&nbsp; Bwenge Trader</td>
<td align="right" style="font-size:11px;font-weight:700;letter-spacing:.8px;text-transform:uppercase;color:#e6b84a">${label}</td></tr></table></td></tr>
<tr><td style="background:#ffffff;padding:30px 28px 8px;border-left:1px solid #dde2ea;border-right:1px solid #dde2ea">
<div style="font-size:12px;font-weight:700;letter-spacing:.6px;text-transform:uppercase;color:#667085">${esc(a.symbol)}</div>
<div style="font-size:24px;line-height:1.3;font-weight:800;color:#101828;margin-top:6px">${esc(a.headline)}</div>
${price ? `<div style="margin-top:16px;font-size:38px;line-height:1;font-weight:800;color:#101828;font-variant-numeric:tabular-nums">${price}<span style="font-size:13px;font-weight:600;color:#667085;margin-left:8px">price now</span></div>` : ''}
</td></tr>
${rows.length ? `<tr><td style="background:#ffffff;padding:18px 28px 4px;border-left:1px solid #dde2ea;border-right:1px solid #dde2ea"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e8ebf0">${rowHtml}</table></td></tr>` : ''}
${a.note ? `<tr><td style="background:#ffffff;padding:14px 28px 4px;border-left:1px solid #dde2ea;border-right:1px solid #dde2ea"><div style="background:#f7f8fa;border-left:3px solid #e6b84a;border-radius:6px;padding:12px 14px;font-size:14px;line-height:1.55;color:#344054"><div style="font-size:11px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;color:#667085;margin-bottom:4px">${recheck ? 'Agent note' : 'Your note'}</div>${esc(a.note)}</div></td></tr>` : ''}
<tr><td align="left" style="background:#ffffff;padding:22px 28px 30px;border-left:1px solid #dde2ea;border-right:1px solid #dde2ea"><a href="${esc(a.url)}" style="display:inline-block;background:#0b0e13;color:#ffffff;font-weight:700;font-size:15px;text-decoration:none;padding:13px 26px;border-radius:10px;border:1px solid #0b0e13">Open the chart</a></td></tr>
<tr><td style="background:#f7f8fa;border:1px solid #dde2ea;border-radius:0 0 16px 16px;padding:18px 28px;font-size:12px;line-height:1.6;color:#667085">
To stop an alert like this, open the chat in Bwenge Trader and press <b>Cancel</b> on it.<br>This is analysis, not financial advice. <b>No order was placed and nothing was traded.</b><br><span style="color:#98a2b3">Bwenge Trader &middot; trader.bwenge.space</span></td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text, html };
}
