import { Router } from 'express';

/**
 * The Makdive public site. It answers only on the hosts listed in MAKDIVE_SITE_HOSTS (default makdive.bwenge.space,
 * makdive.com, www.makdive.com), so bwenge.space itself is unchanged. Everything is one self-contained page (inline CSS,
 * no scripts), which suits the app's content security policy. Any other path on those hosts falls through to the app.
 * Nothing here states a number, a customer or an accuracy figure: the product has not measured any yet.
 */
const APP = 'https://bwenge.space';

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
body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.5 -apple-system,BlinkMacSystemFont,"SF Pro Text","Inter","Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
a{color:inherit}
.wrap{max-width:1080px;margin:0 auto;padding:0 22px}
nav{position:sticky;top:0;z-index:5;background:color-mix(in srgb,var(--bg) 82%,transparent);backdrop-filter:saturate(180%) blur(18px);-webkit-backdrop-filter:saturate(180%) blur(18px);border-bottom:1px solid var(--line)}
nav .wrap{display:flex;align-items:center;gap:26px;height:56px}
.brand{display:flex;align-items:center;gap:9px;font-weight:600;font-size:19px;letter-spacing:-.03em;text-decoration:none}
nav a.l{font-size:14px;color:var(--mute);text-decoration:none}nav a.l:hover{color:var(--ink)}
nav .r{margin-left:auto;display:flex;align-items:center;gap:18px}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 22px;border-radius:999px;background:var(--ink);color:var(--bg);font-weight:600;font-size:15px;text-decoration:none}
.btn.sm{min-height:34px;padding:0 16px;font-size:14px}
.btn.ghost{background:transparent;color:var(--ink);border:1px solid var(--line)}
.hero{padding:84px 0 56px;text-align:center}
.pill{display:inline-block;font-size:13px;font-weight:600;color:var(--green);border:1px solid color-mix(in srgb,var(--green) 40%,transparent);border-radius:999px;padding:4px 12px;margin-bottom:22px}
h1{font-size:clamp(38px,7vw,72px);line-height:1.04;letter-spacing:-.045em;margin:0 auto 18px;max-width:14ch;font-weight:700}
.lead{font-size:clamp(18px,2.4vw,23px);color:var(--mute);max-width:34ch;margin:0 auto 30px;letter-spacing:-.01em}
.cta{display:flex;gap:12px;justify-content:center;flex-wrap:wrap}
.note{font-size:13px;color:var(--mute);margin-top:14px}
section{padding:72px 0}
section.soft{background:var(--soft)}
h2{font-size:clamp(28px,4.4vw,44px);line-height:1.08;letter-spacing:-.04em;margin:0 0 12px;font-weight:700}
.sub{color:var(--mute);font-size:19px;max-width:44ch;margin:0 0 40px}
.grid{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(230px,1fr))}
.card{background:var(--bg);border:1px solid var(--line);border-radius:20px;padding:24px}
section.soft .card{border-color:transparent}
.card h3{margin:0 0 6px;font-size:19px;letter-spacing:-.02em}
.card p{margin:0;color:var(--mute);font-size:16px}
.num{display:inline-grid;place-items:center;width:30px;height:30px;border-radius:50%;background:var(--ink);color:var(--bg);font-weight:600;font-size:14px;margin-bottom:14px}
.show{display:grid;gap:40px;grid-template-columns:1fr;align-items:center}
@media(min-width:900px){.show{grid-template-columns:1.05fr 1fr}}
.paper{position:relative;background:var(--paper);color:#1b1b1b;border-radius:14px;padding:26px 24px 26px 24px;box-shadow:0 1px 0 rgba(0,0,0,.04),0 24px 60px -20px rgba(0,0,0,.35);font-family:"Bradley Hand","Segoe Print","Comic Sans MS",cursive;font-size:19px;line-height:1.55;max-width:460px;margin:0 auto;width:100%}
.paper .q{font:600 12px/1 -apple-system,"Inter",sans-serif;letter-spacing:.06em;text-transform:uppercase;color:#6e6e73;margin:0 0 6px}
.paper .row{display:flex;gap:12px;align-items:flex-start;margin-bottom:18px}
.paper .row>span:first-child{flex:1}
.paper .mk{flex:none;display:flex;flex-direction:column;align-items:center;font:600 12px/1.2 -apple-system,"Inter",sans-serif;color:#555;gap:2px}
.paper .fix{display:block;margin-top:4px;font:500 13px/1.35 -apple-system,"Inter",sans-serif;color:#b45309;background:#fff4e0;border-radius:8px;padding:5px 9px}
.paper .tag{position:absolute;top:-11px;left:18px;background:var(--ink);color:var(--bg);font:600 11px/1 -apple-system,"Inter",sans-serif;letter-spacing:.05em;padding:5px 9px;border-radius:999px}
.list{list-style:none;padding:0;margin:0;display:grid;gap:14px}
.list li{display:flex;gap:12px;font-size:17px}
.list li:before{content:"";flex:none;width:7px;height:7px;border-radius:50%;background:var(--green);margin-top:10px}
.list b{font-weight:600}
.two{display:grid;gap:16px;grid-template-columns:1fr}
@media(min-width:700px){.two{grid-template-columns:repeat(2,1fr)}}
footer{padding:44px 0 60px;border-top:1px solid var(--line);color:var(--mute);font-size:14px}
footer .wrap{display:flex;gap:22px;flex-wrap:wrap;align-items:center}
footer .brand{color:var(--ink);font-size:16px}
footer .r{margin-left:auto;display:flex;gap:20px;flex-wrap:wrap}
@media(max-width:700px){nav .hide{display:none}.hero{padding:56px 0 36px}section{padding:52px 0}}
`;

const page = () => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Makdive: marking that shows its work</title>
<meta name="description" content="Marking for lecturers. Scripts come back as the original pages with ticks, crosses and comments beside each answer, checked and approved by you.">
<meta name="theme-color" content="#000000">
<meta property="og:title" content="Makdive"><meta property="og:description" content="Marked papers that look marked, checked and approved by the lecturer."><meta property="og:type" content="website">
<link rel="icon" href="data:image/svg+xml,${ICON}">
<style>${CSS}</style></head><body>
<nav><div class="wrap"><a class="brand" href="/">${M(26)}makdive</a>
<a class="l hide" href="#how">How it works</a><a class="l hide" href="#ai">Your AI</a><a class="l hide" href="#control">You stay in control</a><a class="l hide" href="#notebooks">Notebooks</a>
<div class="r"><a class="l hide" href="${APP}">Log in</a><a class="btn sm" href="${APP}">Get started</a></div></div></nav>

<header class="hero"><div class="wrap">
<span class="pill">Early access</span>
<h1>Marking that shows its work.</h1>
<p class="lead">Scripts come back as the original pages, with ticks, crosses and comments beside every answer. You check them and approve.</p>
<div class="cta"><a class="btn" href="${APP}">Get started</a><a class="btn ghost" href="#how">See how it works</a></div>
<p class="note">Built for lecturers. Students&rsquo; names are not needed to mark.</p>
</div></header>

<section id="how" class="soft"><div class="wrap">
<h2>From a pile of scripts to a marked pile.</h2>
<p class="sub">Four steps. You decide at the last one.</p>
<div class="grid">
<div class="card"><span class="num">1</span><h3>Set up the exam</h3><p>Add the question paper and your marking scheme, question by question, mark by mark.</p></div>
<div class="card"><span class="num">2</span><h3>Add the scripts</h3><p>Upload PDFs or photos, or open a link on your phone and scan the pages straight in.</p></div>
<div class="card"><span class="num">3</span><h3>Marking runs</h3><p>Each answer is marked against each point of your scheme, with the evidence it relied on.</p></div>
<div class="card"><span class="num">4</span><h3>You review and release</h3><p>Check what you want, change any mark, then release. Totals are always worked out by the system, never trusted from the marker.</p></div>
</div></div></section>

<section><div class="wrap"><div class="show">
<div>
<h2>A marked paper looks marked.</h2>
<p class="sub">Not a table of numbers. The student&rsquo;s own page, with the marks where a teacher would put them.</p>
<ul class="list">
<li><span><b>The original is kept.</b> The scan is never altered. Marks are drawn on a copy.</span></li>
<li><span><b>Every mark has a reason.</b> You can see which part of the answer earned it, and which point of the scheme it matched.</span></li>
<li><span><b>Unsure means flagged.</b> If the handwriting is unclear or the match is weak, it is marked for you to look at, not guessed.</span></li>
</ul></div>
<div class="paper" role="img" aria-label="Illustration of a marked answer page with a tick, a cross and a partial mark"><span class="tag">ILLUSTRATION</span>
<p class="q">Question 2</p>
<div class="row"><span>Demand rises when the price falls, other things equal.</span><span class="mk">${TICK}1/1</span></div>
<div class="row"><span>Supply is fixed in the long run.<em class="fix">Not quite: supply can adjust in the long run. See point 3 of the scheme.</em></span><span class="mk">${CROSS}0/1</span></div>
<div class="row"><span>The equilibrium price is where the curves cross.</span><span class="mk">${PART}1/2</span></div>
</div></div></div></section>

<section id="ai" class="soft"><div class="wrap">
<h2>Mark with the AI you already use.</h2>
<p class="sub">Connect your own Claude or ChatGPT. Makdive keeps the exam, the scripts and the marks. Your AI does the reading and reasoning.</p>
<div class="two">
<div class="card"><h3>Connect in a minute</h3><p>Add Makdive as a connector in Claude or ChatGPT, sign in, and choose Allow. Nothing is connected until you do.</p></div>
<div class="card"><h3>Your plan, your AI</h3><p>Marking runs on your own subscription. Makdive checks every mark against your scheme before it is saved.</p></div>
<div class="card"><h3>Large piles</h3><p>A chat has limits. For a big pile, Makdive can mark on its own, including overnight, and you review in the morning.</p></div>
<div class="card"><h3>Early access</h3><p>The connectors are new and still being tested with real accounts. Start with a few scripts, not the whole pile.</p></div>
</div></div></section>

<section id="control"><div class="wrap">
<h2>You stay in control.</h2>
<p class="sub">Marking is a proposal until you approve it.</p>
<div class="two">
<div class="card"><h3>Your approval comes first</h3><p>Marks from an AI are saved as proposals. Nothing reaches a student until you release it.</p></div>
<div class="card"><h3>Totals are checked</h3><p>Each criterion has a maximum. Totals are calculated by Makdive, and a wrong one is refused, not saved.</p></div>
<div class="card"><h3>Names stay out of it</h3><p>When your own AI marks, it sees registration numbers, not student names.</p></div>
<div class="card"><h3>Every change is yours</h3><p>Override any mark. The reason and the original are kept alongside it.</p></div>
</div></div></section>

<section id="notebooks" class="soft"><div class="wrap">
<h2>Notebooks for study and teaching.</h2>
<p class="sub">Add your notes, slides and readings. Ask questions and get answers that point to the exact passage.</p>
<div class="two">
<div class="card"><h3>Answers with sources</h3><p>Every answer shows where in your material it came from, so you can check it.</p></div>
<div class="card"><h3>Notes that keep their citations</h3><p>Save a note and its citations are checked against the source text.</p></div>
</div></div></section>

<section><div class="wrap" style="text-align:center">
<h2 style="margin-inline:auto">Try it on a few scripts.</h2>
<p class="sub" style="margin-inline:auto">Set up one exam, mark a handful, and look at the result before you trust it with more.</p>
<div class="cta"><a class="btn" href="${APP}">Get started</a></div>
</div></section>

<footer><div class="wrap"><a class="brand" href="/">${M(20)}makdive</a><span>&copy; Makdive</span>
<div class="r"><a href="${APP}/privacy">Privacy</a><a href="${APP}/terms">Terms</a><a href="${APP}">Log in</a></div></div></footer>
</body></html>`;

export function createMakdiveSiteRouter(hosts: Set<string> = makdiveHosts()) {
  const r = Router();
  r.use((req, res, next) => {
    if (!hosts.has(req.hostname.toLowerCase())) return next();
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path === '/') {
      res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' });
      return res.send(page());
    }
    if (req.path === '/robots.txt') return res.type('text/plain').send('User-agent: *\nAllow: /\n');
    if (req.path === '/privacy' || req.path === '/terms') return res.redirect(302, `${APP}${req.path}`);
    return next();
  });
  return r;
}
