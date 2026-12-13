export interface AlertEmail { /** "alert" when a level was reached, "recheck" for the agent's follow-up. */ kind: 'alert' | 'recheck'; symbol: string; /** What happened, e.g. "BTCUSD trades above 47896.77". */ headline: string; price?: number | null; note?: string; url: string }

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const fmt = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The alert as a clean, dark, branded email (inline styles, table layout, so Gmail and Outlook show it properly) with a plain-text twin. */
export function renderAlertEmail(a: AlertEmail): { subject: string; text: string; html: string } {
  const recheck = a.kind === 'recheck', label = recheck ? 'Re-check' : 'Alert', subject = `${recheck ? 'Bwenge re-check' : 'Bwenge alert'} · ${a.symbol}${!recheck && a.price ? ` · ${fmt(a.price)}` : ''}`;
  const price = a.price && !recheck ? fmt(a.price) : '';
  const text = [`${label} · ${a.symbol}`, '', a.headline, price ? `Price now ${price}` : '', a.note ? `Note: ${a.note}` : '', '', `Open the chart: ${a.url}`, '', 'You set this alert in Bwenge Trader. It is analysis, not financial advice, and no order was placed.'].filter((l, i, arr) => l !== '' || arr[i - 1] !== '').join('\n');
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#07090d">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#07090d"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#0f131a;border:1px solid #232b38;border-radius:18px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#e8ecf1">
<tr><td style="padding:22px 26px 6px"><span style="display:inline-block;padding:4px 11px;border-radius:999px;background:rgba(230,184,74,.14);color:#e6b84a;font-size:12px;font-weight:700;letter-spacing:.6px;text-transform:uppercase">${label}</span><span style="margin-left:10px;color:#8b95a5;font-size:13px">${esc(a.symbol)}</span></td></tr>
<tr><td style="padding:8px 26px 4px;font-size:22px;line-height:1.3;font-weight:700;color:#fff">${esc(a.headline)}</td></tr>
${price ? `<tr><td style="padding:4px 26px 0;font-size:34px;font-weight:800;color:#e6b84a;font-variant-numeric:tabular-nums">${price}<span style="font-size:13px;font-weight:500;color:#8b95a5;margin-left:8px">price now</span></td></tr>` : ''}
${a.note ? `<tr><td style="padding:14px 26px 0;font-size:15px;line-height:1.5;color:#c6cdd8">${esc(a.note)}</td></tr>` : ''}
<tr><td style="padding:22px 26px 8px"><a href="${esc(a.url)}" style="display:inline-block;background:#e6b84a;color:#10131a;font-weight:700;font-size:15px;text-decoration:none;padding:12px 22px;border-radius:12px">Open the chart</a></td></tr>
<tr><td style="padding:14px 26px 24px;font-size:12px;line-height:1.5;color:#6e7888;border-top:1px solid #1b222d">You set this alert in Bwenge Trader. It is analysis, not financial advice, and no order was placed.</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text, html };
}
