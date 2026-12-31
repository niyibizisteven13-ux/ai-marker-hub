import { Router } from 'express';
import { MAKDIVE_ICON_SVG, MAKDIVE_PNG } from '../services/makdiveAssets.js';
import { makdiveManifest } from '../services/makdiveShell.js';

/**
 * The Makdive public site. It answers only on the hosts listed in MAKDIVE_SITE_HOSTS (default makdive.bwenge.space,
 * makdive.com, www.makdive.com), so bwenge.space itself is unchanged. Everything is one self-contained page (inline CSS,
 * no scripts), which suits the app's content security policy. Any other path on those hosts falls through to the app.
 * Nothing here states a number, a customer or an accuracy figure: the product has not measured any yet. It links nowhere else: Makdive is its own product, with its own privacy and terms.
 */
export function makdiveHosts(env: string | undefined = process.env.MAKDIVE_SITE_HOSTS): Set<string> {
  return new Set((env?.trim() ? env : 'makdive.bwenge.space,makdive.com,www.makdive.com').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean));
}

const M = (n: number, c = 'currentColor') => `<svg width="${n}" height="${n}" viewBox="0 0 64 64" fill="none" role="img" aria-label="Makdive"><path d="M11 42V12L32 54 53 12v30" stroke="${c}" stroke-width="7" stroke-linejoin="miter"/></svg>`;
const ICON = encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="#000"/><g transform="translate(14.8 11.5) scale(1.1)"><path d="M11 42V12L32 54 53 12v30" stroke="#fff" stroke-width="7" fill="none"/></g></svg>`);
const TICK = '<svg viewBox="0 0 36 36" width="30" height="30" fill="none" stroke="#1a9e5c" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 19l8 9L29 6"/></svg>';
const CROSS = '<svg viewBox="0 0 36 36" width="30" height="30" fill="none" stroke="#d93025" stroke-width="3.4" stroke-linecap="round" aria-hidden="true"><path d="M7 7l20 20M27 7L7 27"/></svg>';
const PART = '<svg viewBox="0 0 36 36" width="30" height="30" fill="none" stroke="#c77700" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 19l7 8L22 11"/></svg>';

const CSS = `
:root{--bg:#fff;--soft:#f5f5f7;--ink:#1d1d1f;--mute:#6e6e73;--line:#d2d2d7;--green:#10a37f;--paper:#fffefa}
@media(prefers-color-scheme:dark){:root{--bg:#000;--soft:#111113;--ink:#f5f5f7;--mute:#a1a1a6;--line:#2c2c2e;--paper:#f4f1e8}}
*{box-sizing:border-box}html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--ink);font:19px/1.4 -apple-system,BlinkMacSystemFont,"SF Pro Display","SF Pro Text","Inter","Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
a{color:inherit}
.wrap{max-width:1120px;margin:0 auto;padding:0 24px}
nav{position:sticky;top:0;z-index:5;background:color-mix(in srgb,var(--bg) 78%,transparent);backdrop-filter:saturate(180%) blur(20px);-webkit-backdrop-filter:saturate(180%) blur(20px)}
nav .wrap{display:flex;align-items:center;gap:28px;height:52px}
.brand{display:flex;align-items:center;gap:8px;font-weight:600;font-size:18px;letter-spacing:-.03em;text-decoration:none}
nav a.l{font-size:13px;color:var(--mute);text-decoration:none}nav a.l:hover{color:var(--ink)}
nav .r{margin-left:auto;display:flex;align-items:center;gap:20px}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:0 28px;border-radius:999px;background:var(--ink);color:var(--bg);font-weight:500;font-size:17px;text-decoration:none;transition:opacity .2s}
.btn:hover{opacity:.85}
.btn.sm{min-height:30px;padding:0 14px;font-size:13px}
.btn.ghost{background:transparent;color:var(--ink);border:1px solid var(--line)}
.link{color:var(--green);text-decoration:none;font-size:19px}.link:hover{text-decoration:underline}
.hero{padding:96px 0 0;text-align:center;overflow:hidden}
.pill{display:inline-block;font-size:13px;font-weight:600;color:var(--green);margin-bottom:18px;letter-spacing:.01em}
h1{font-size:clamp(46px,9.5vw,104px);line-height:1;letter-spacing:-.055em;margin:0 auto 20px;font-weight:700}
.lead{font-size:clamp(21px,3vw,30px);line-height:1.2;color:var(--mute);margin:0 auto 34px;letter-spacing:-.02em;font-weight:500}
.cta{display:flex;gap:14px;justify-content:center;align-items:center;flex-wrap:wrap}
.stage{margin:72px auto 0;max-width:660px;padding:0 24px;position:relative}
section{padding:120px 0}
section.soft{background:var(--soft)}
section.dark{background:#000;color:#f5f5f7}
section.dark .mute{color:#a1a1a6}
h2{font-size:clamp(36px,6.5vw,72px);line-height:1.03;letter-spacing:-.05em;margin:0 0 16px;font-weight:700}
.big{font-size:clamp(20px,2.6vw,28px);line-height:1.22;color:var(--mute);letter-spacing:-.02em;font-weight:500;max-width:22em}
.center{text-align:center}.center .big{margin-inline:auto}
.steps{display:grid;gap:56px;grid-template-columns:1fr;margin-top:72px;text-align:center}
@media(min-width:800px){.steps{grid-template-columns:repeat(3,1fr);gap:48px}}
.steps b{display:block;font-size:clamp(28px,3.6vw,40px);letter-spacing:-.04em;line-height:1.05;margin-bottom:10px}
.steps span{color:var(--mute);font-size:19px}
.steps i{display:block;font-style:normal;font-weight:600;font-size:15px;color:var(--green);margin-bottom:14px}
.paper{position:relative;background:var(--paper);color:#1b1b1b;border-radius:18px;padding:34px 30px;box-shadow:0 2px 0 rgba(0,0,0,.03),0 40px 90px -30px rgba(0,0,0,.42);font-family:"Bradley Hand","Segoe Print","Comic Sans MS",cursive;font-size:22px;line-height:1.5;text-align:left}
.paper .q{font:600 12px/1 -apple-system,"Inter",sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#8a8a8e;margin:0 0 14px}
.paper .row{display:flex;gap:14px;align-items:flex-start;margin-bottom:22px}
.paper .row>span:first-child{flex:1}
.paper .mk{flex:none;display:flex;flex-direction:column;align-items:center;font:600 12px/1.2 -apple-system,"Inter",sans-serif;color:#6b6b6f;gap:2px}
.paper .fix{display:block;margin-top:6px;font:500 14px/1.35 -apple-system,"Inter",sans-serif;color:#b45309;background:#fff4e0;border-radius:10px;padding:7px 11px}
.paper .tag{position:absolute;top:-12px;left:22px;background:var(--ink);color:var(--bg);font:600 11px/1 -apple-system,"Inter",sans-serif;letter-spacing:.06em;padding:6px 10px;border-radius:999px}
.total{position:absolute;right:14px;bottom:-22px;background:var(--ink);color:var(--bg);font:600 18px/1 -apple-system,"Inter",sans-serif;letter-spacing:-.02em;padding:14px 20px;border-radius:999px;box-shadow:0 12px 30px -8px rgba(0,0,0,.4)}
.total small{font-weight:500;opacity:.6;margin-right:8px;font-size:13px}
.four{display:grid;gap:48px 40px;grid-template-columns:1fr 1fr;margin-top:64px}
@media(min-width:900px){.four{grid-template-columns:repeat(4,1fr)}}
.four b{display:block;font-size:clamp(21px,2.4vw,26px);letter-spacing:-.03em;line-height:1.1;margin-bottom:8px}
.four span{color:var(--mute);font-size:17px;line-height:1.3;display:block}
section.dark .four span{color:#a1a1a6}
.logos{display:flex;gap:14px;justify-content:center;flex-wrap:wrap;margin-top:44px}
.logos span{border:1px solid #3a3a3c;border-radius:999px;padding:10px 20px;font-size:17px;font-weight:500}
footer{padding:36px 0 56px;color:var(--mute);font-size:13px}
footer .wrap{display:flex;gap:22px;flex-wrap:wrap;align-items:center;border-top:1px solid var(--line);padding-top:24px}
footer .brand{color:var(--ink);font-size:15px}
footer .r{margin-left:auto;display:flex;gap:22px;flex-wrap:wrap}
@keyframes rise{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}
.hero .pill,.hero h1,.hero .lead,.hero .cta{animation:rise .8s cubic-bezier(.2,.7,.2,1) both}
.hero h1{animation-delay:.06s}.hero .lead{animation-delay:.14s}.hero .cta{animation-delay:.22s}.stage{animation:rise 1s .3s cubic-bezier(.2,.7,.2,1) both}
@media(prefers-reduced-motion:reduce){*{animation:none!important;scroll-behavior:auto!important}}
@media(max-width:700px){nav .hide{display:none}.hero{padding-top:56px}section{padding:84px 0}.paper{font-size:19px;padding:26px 22px}.stage{margin-top:48px}}
`;

const page = () => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Makdive: marking, made visible</title>
<meta name="description" content="Marked papers that look marked. Ticks, crosses and comments on the original pages. You check and approve.">
<meta name="theme-color" content="#000000">
<meta property="og:title" content="Makdive"><meta property="og:description" content="Marking, made visible."><meta property="og:type" content="website">
<link rel="icon" href="data:image/svg+xml,${ICON}">
<style>${CSS}</style></head><body>
<nav><div class="wrap"><a class="brand" href="/">${M(22)}makdive</a>
<a class="l hide" href="#how">How it works</a><a class="l hide" href="#ai">Your AI</a><a class="l hide" href="#control">Control</a>
<div class="r"><a class="l hide" href="/login">Log in</a><a class="btn sm" href="/signup">Get started</a></div></div></nav>

<header class="hero"><div class="wrap">
<div class="pill">Early access</div>
<h1>Marking,<br>made visible.</h1>
<p class="lead">Marked papers that look marked.<br>You approve.</p>
<div class="cta"><a class="btn" href="/signup">Get started</a><a class="link" href="#how">How it works &rsaquo;</a></div>
</div>
<div class="stage"><div class="paper" role="img" aria-label="Illustration of a marked answer page with a tick, a cross and a partial mark"><span class="tag">ILLUSTRATION</span>
<p class="q">Question 2</p>
<div class="row"><span>Demand rises when the price falls.</span><span class="mk">${TICK}1/1</span></div>
<div class="row"><span>Supply is fixed in the long run.<em class="fix">Supply can adjust. See point 3.</em></span><span class="mk">${CROSS}0/1</span></div>
<div class="row"><span>Equilibrium is where the curves cross.</span><span class="mk">${PART}1/2</span></div>
<div class="total"><small>Total</small>2 / 4</div></div></div>
<div style="height:96px"></div></header>

<section id="how" class="soft center"><div class="wrap">
<h2>Scan. Mark. Approve.</h2>
<p class="big">Three steps. The last one is yours.</p>
<div class="steps">
<div><i>1</i><b>Scan</b><span>Upload, or scan with your phone.</span></div>
<div><i>2</i><b>Mark</b><span>Each answer, against your scheme.</span></div>
<div><i>3</i><b>Approve</b><span>Review, change, release.</span></div>
</div></div></section>

<section id="ai" class="dark center"><div class="wrap">
<h2>Your AI.<br>Your pile.</h2>
<p class="big mute">Connect Claude or ChatGPT. Marking runs on your own plan.</p>
<div class="logos"><span>Claude</span><span>ChatGPT</span></div>
<p class="mute" style="margin:28px 0 0;font-size:15px">Connectors are new and in testing. Start small.</p>
</div></section>

<section id="control" class="center"><div class="wrap">
<h2>You decide.</h2>
<p class="big">Nothing reaches a student until you release it.</p>
<div class="four">
<div><b>Proposals</b><span>AI marks wait for you.</span></div>
<div><b>Checked totals</b><span>Wrong sums are refused.</span></div>
<div><b>No names</b><span>Your AI sees numbers only.</span></div>
<div><b>Original kept</b><span>Marks go on a copy.</span></div>
</div></div></section>

<section class="soft center"><div class="wrap">
<h2>Notebooks.</h2>
<p class="big">Ask your own material. Every answer cites its passage.</p>
</div></section>

<section class="center"><div class="wrap">
<h2>Try a few scripts.</h2>
<div class="cta" style="margin-top:34px"><a class="btn" href="/signup">Get started</a></div>
</div></section>

<footer><div class="wrap"><a class="brand" href="/">${M(18)}makdive</a><span>&copy; Makdive</span>
<div class="r"><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/login">Log in</a></div></div></footer>
</body></html>`;

const legal = (title: string, body: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${title} · Makdive</title><meta name="theme-color" content="#000000"><link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>${CSS}.doc{max-width:720px;margin:0 auto;padding:56px 24px 96px}.doc h1{font-size:clamp(34px,6vw,52px);letter-spacing:-.045em;margin:0 0 6px;max-width:none}.doc h2{font-size:22px;letter-spacing:-.03em;margin:38px 0 8px}.doc p,.doc li{color:var(--mute);font-size:17px;line-height:1.55}.doc li{margin:6px 0}.doc .up{font-size:14px;margin:0 0 24px}</style></head><body>
<nav><div class="wrap"><a class="brand" href="/">${M(22)}makdive</a><div class="r"><a class="l" href="/login">Log in</a></div></div></nav>
<main class="doc">${body}</main>
<footer><div class="wrap"><a class="brand" href="/">${M(18)}makdive</a><span>&copy; Makdive</span><div class="r"><a href="/privacy">Privacy</a><a href="/terms">Terms</a></div></div></footer></body></html>`;

// What these pages say is what the code does. If a retention period or a data flow changes, change it here too.
export const PRIVACY = legal('Privacy', `<h1>Privacy</h1><p class="up">Last updated 31 December 2026. Makdive is in early access.</p>
<h2>What we keep</h2><ul>
<li><b>Your account:</b> your email address and name, while your account exists.</li>
<li><b>Your exams:</b> the question paper, the marking scheme, the scripts you add, the marks, your corrections and the marked papers.</li>
<li><b>Your notebooks:</b> the sources you add and the notes you save.</li></ul>
<h2>How long</h2><ul>
<li>Exams and everything in them are deleted 30 days after the last change to the exam.</li>
<li>Notebooks are kept for up to five years after the last change.</li>
<li>A link for uploading scripts or notebook files stops working after two hours.</li></ul>
<h2>AI</h2><p>Makdive uses AI models to read and mark scripts, so the content of a script is sent to those models to do that. If you connect your own Claude or ChatGPT, that AI works on your own plan and is given registration numbers, not student names. Marks from an AI are proposals; you check and approve them.</p>
<h2>Who sees it</h2><p>Your exams and notebooks are private to your account. We do not sell your data, and we do not show other people your students&rsquo; work.</p>
<h2>Cookies</h2><p>We use a sign-in cookie to keep you signed in. We do not use advertising cookies.</p>`);

export const TERMS = legal('Terms', `<h1>Terms</h1><p class="up">Last updated 31 December 2026. Makdive is in early access.</p>
<h2>Using Makdive</h2><p>Makdive helps lecturers mark scripts. Only add scripts and materials you have the right to use, and only for marking and teaching.</p>
<h2>You decide</h2><p>AI can make mistakes. Marks from Makdive or from an AI you connect are proposals. You are responsible for checking them and for the marks you release to students.</p>
<h2>Early access</h2><p>Makdive is new. Features can change, and records are deleted on the schedule in the privacy page. Keep your own copy of anything you need to keep, including marked papers and results you export.</p>
<h2>Your account</h2><p>Keep your sign-in details to yourself. Do not use Makdive to break the law, to attack the service, or to access anyone else&rsquo;s account.</p>
<h2>Changes</h2><p>We may update these terms and the privacy page. The date at the top shows the latest version.</p>`);

export function createMakdiveSiteRouter(hosts: Set<string> = makdiveHosts()) {
  const r = Router();
  r.use((req, res, next) => {
    if (!hosts.has(req.hostname.toLowerCase())) return next();
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path === '/') {
      res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' });
      return res.send(page());
    }
    if (req.path === '/robots.txt') return res.type('text/plain').send('User-agent: *\nAllow: /\nDisallow: /dashboard\nDisallow: /exams\nDisallow: /notebooks\n');
    const html = (body: string) => res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff' }).send(body);
    if (req.path === '/privacy') return html(PRIVACY);
    if (req.path === '/terms') return html(TERMS);
    if (req.path === '/favicon.svg') return res.set('Cache-Control', 'public, max-age=86400').type('image/svg+xml').send(MAKDIVE_ICON_SVG);
    const png = /^\/icons-(180|192|512)\.png$/.exec(req.path);
    if (png) return res.set('Cache-Control', 'public, max-age=86400').type('image/png').send(MAKDIVE_PNG[Number(png[1]) as 180 | 192 | 512]);
    if (req.path === '/manifest.webmanifest') return res.set('Cache-Control', 'public, max-age=3600').type('application/manifest+json').send(JSON.stringify(makdiveManifest()));
    return next();
  });
  return r;
}
