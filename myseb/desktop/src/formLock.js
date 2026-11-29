'use strict';
/**
 * The page lock for an exam that lives on a form tool (Google Forms and others): the student may stay on the exam's own sites and nowhere else.
 * Pure functions, so they are tested without Electron.
 */
const originOf = (u) => { try { return new URL(u).origin; } catch { return null; } };
/** The lock the server sent with the exam (or, for older servers, just the exam's own origin). */
function lockOf(data) {
  const origins = new Set(((data && data.lock && data.lock.origins) || []).filter((o) => typeof o === 'string'));
  const examOrigin = originOf(data && data.examUrl); if (examOrigin) origins.add(examOrigin);
  const l = (data && data.lock) || {};
  const w = l.windows || {};
  const windows = { level: w.level === 'strict' ? 'strict' : 'standard', block: Array.isArray(w.block) ? w.block.filter((b) => typeof b === 'string') : ['taskmgr', 'winkey', 'lock', 'snip'] };
  return { windows, origins, examOrigin, examUrl: data.examUrl, sendKey: l.sendKey !== false, kind: l.kind === 'form' ? 'form' : 'site', done: Array.isArray(l.done) ? l.done.filter((d) => typeof d === 'string' && d).slice(0, 5) : [] };
}
/** May the page go to this address? Only allowed origins, about:blank, and same-policy blob URLs. */
function allowed(url, lock) {
  if (url === 'about:blank') return true;
  if (!lock || !lock.origins.has(originOf(url))) return false;
  // Blob URLs inherit their creator origin; the allowlist above still applies.
  if (new URL(url).protocol === 'blob:') return originOf(url) !== 'null';
  if (lock.kind !== 'form') return true;
  try {
    const u = new URL(url), initial = new URL(lock.examUrl);
    if (u.protocol !== 'https:' || u.username || u.password) return false;
    const path = decodeURIComponent(u.pathname);
    if (/(?:^|\/)(?:admin|dashboard|edit|copy|builder|design|results|reports|manage|analytics)(?:\/|$)/i.test(path)) return false;
    if (u.hostname === 'docs.google.com') {
      const form = p => p.match(/^\/forms\/(?:u\/\d+\/)?d\/(e\/)?([^/]+)\/(?:viewform|formResponse)\/?$/i);
      const next = form(path);
      if (!next) return false;
      const first = initial.hostname === u.hostname ? form(initial.pathname) : null;
      return !first || (first[1] === next[1] && first[2] === next[2]);
    }
    if (['forms.office.com','forms.microsoft.com','forms.cloud.microsoft'].includes(u.hostname)) {
      if (!/^\/(?:r\/[^/]+|pages\/responsepage\.aspx)\/?$/i.test(path)) return false;
      const id = initial.searchParams.get('id'), nextId = u.searchParams.get('id');
      return !id || id === nextId;
    }
    return true;
  } catch { return false; }
}
/** Does this address mean the student has submitted the form? */
const isDone = (url, lock) => !!lock && lock.done.some((d) => String(url).includes(d));
/** What goes in the violation log for a blocked page: the site only, never the whole address (it can hold personal data). */
const hostOf = (url) => { try { return new URL(url).hostname.slice(0, 80); } catch { return 'unknown'; } };
// Classify identity-provider redirects without opening an account sign-in screen.
function providerPage(url,lock){
  try{
    const u=new URL(url);
    if(u.protocol!=='https:'||u.username||u.password||!lock?.origins.has(u.origin))return 'blocked';
    const h=u.hostname;
    if(isAccountPage(url))return 'login';
    const initial=new URL(lock.examUrl);
    if(h==='forms.gle'||h==='forms.google.com'||(['forms.office.com','forms.microsoft.com','forms.cloud.microsoft'].includes(h)&&/^\/r\//i.test(u.pathname)))return 'loading';
    if(h==='docs.google.com')return allowed(url,lock)&&/\/viewform\/?$/i.test(u.pathname)?'respondent':'blocked';
    if(['forms.office.com','forms.microsoft.com','forms.cloud.microsoft'].includes(h))return allowed(url,lock)&&/\/pages\/responsepage\.aspx\/?$/i.test(u.pathname)?'respondent':'blocked';
    if(u.origin!==initial.origin)return 'blocked';
    // Generic public forms: accept the lecturer-selected origin and existing page policy.
    // This is a navigation classification, not proof that the provider accepts submissions.
    return allowed(url,lock)?'respondent':'blocked';
  }catch{return 'blocked';}
}
// Public respondent-only mode must not open login pages, including when
// an otherwise permitted resource redirects there. Provider access rules remain intact.
function isAccountPage(url) {
  try {
    const u = new URL(url);
    return ['accounts.google.com','login.microsoftonline.com','login.live.com'].includes(u.hostname) ||
      /(?:^|\/)(?:login|log-in|signin|sign-in|sso|oauth|authorize|auth|saml)(?:\/|$)/i.test(decodeURIComponent(u.pathname));
  } catch { return false; }
}
function respondentNavigation(url, lock, preparing, accessPending) {
  if (!lock) return false;
  if (lock.kind !== 'form') return allowed(url,lock);
  if (url === 'about:blank') return true;
  if (isAccountPage(url)) return false;
  if (!preparing) return allowed(url,lock);
  const kind = providerPage(url,lock);
  return kind === 'respondent' || (accessPending && kind === 'loading');
}
module.exports = { lockOf, allowed, isDone, hostOf, originOf, providerPage, isAccountPage, respondentNavigation };
