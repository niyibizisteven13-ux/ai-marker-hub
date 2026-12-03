export function inspectFormLink(raw: unknown): { url: string; error?: never } | { error: string; url?: never } {
  let u: URL;
  try { u = new URL(String(raw ?? '').trim()); } catch { return { error: 'Enter a valid respondent link.' }; }
  const h = u.hostname.toLowerCase();
  if (u.protocol !== 'https:' || u.username || u.password || u.port || !h.includes('.') || /^[\d.]+$/.test(h) || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.localhost') || u.href.length > 1000 || /(?:^|\.)bwenge\.space$/.test(h)) return { error: 'Use a public HTTPS form link without credentials or a custom port.' };
  if (h === 'docs.google.com' && (!u.pathname.startsWith('/forms/') || /\/(edit|copy)(\/|$)/.test(u.pathname))) return { error: 'Use the Google Forms respondent link, not the editing link.' };
  let path: string;
  try { path = decodeURIComponent(u.pathname).toLowerCase(); }
  catch { return { error: 'The form address contains an invalid escape sequence.' }; }
  if (/(?:^|\/)(?:admin|dashboard|edit|copy|builder|design|results|reports|manage|analytics)(?:\/|$)/.test(path)) return { error: 'Use the published respondent link, not an editing or administration page.' };
  if (h === 'docs.google.com' && !/^\/forms\/(?:u\/\d+\/)?d\/(?:e\/)?[^/]+\/viewform\/?$/i.test(u.pathname)) return { error: 'Google Forms: copy the published responder link ending in /viewform.' };
  if (['forms.office.com','forms.microsoft.com','forms.cloud.microsoft'].includes(h) && !/^\/(?:r\/[^/]+|pages\/responsepage\.aspx)\/?$/i.test(u.pathname)) return { error: 'Microsoft Forms: use Collect responses and copy the response link.' };
  if (h === 'forms.gle' && !/^\/[a-z0-9_-]+\/?$/i.test(u.pathname)) return { error: 'Use the original Google Forms short response link.' };
  return { url: u.href };
}
