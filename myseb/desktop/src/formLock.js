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
// Known identity providers and teacher-approved external identity origins are usable only in preparation.
function providerPage(url,lock){
  try{
    const u=new URL(url);
    if(u.protocol!=='https:'||u.username||u.password||!lock?.origins.has(u.origin))return 'blocked';
    const h=u.hostname;
    if(['accounts.google.com','login.microsoftonline.com','login.live.com'].includes(h))return 'login';
    const initial=new URL(lock.examUrl);
    if(h==='forms.gle'||(h==='forms.office.com'&&/^\/r\//i.test(u.pathname)))return 'loading';
    if(h==='docs.google.com')return allowed(url,lock)&&/\/viewform\/?$/i.test(u.pathname)?'respondent':'blocked';
    if(['forms.office.com','forms.microsoft.com','forms.cloud.microsoft'].includes(h))return allowed(url,lock)&&/\/pages\/responsepage\.aspx\/?$/i.test(u.pathname)?'respondent':'blocked';
    if(u.origin!==initial.origin)return 'login';
    if(/(?:^|\/)(?:login|log-in|signin|sign-in|sso|oauth|authorize|auth|saml)(?:\/|$)/i.test(u.pathname))return 'login';
    // Unknown sites cannot be certified as authenticated from their URL alone.
    return allowed(url,lock)?'unverified':'blocked';
  }catch{return 'blocked';}
}
module.exports = { lockOf, allowed, isDone, hostOf, originOf, providerPage };
