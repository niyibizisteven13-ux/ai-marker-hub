import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Short-lived upload links. The AI app cannot carry hundreds of pages through a chat, so the lecturer gets a link,
 * opens it in the browser and drops the whole folder of scripts there. The link is bound to one lecturer and one
 * exam, expires, and can only add scripts to that exam. It reads nothing and marks nothing.
 */
export type LinkPurpose = 'upload' | 'live' | 'notebook';
export interface UploadLinkClaims { u: string; e: string; x: number; p: LinkPurpose }
export const UPLOAD_LINK_TTL_MS = 2 * 60 * 60 * 1000;

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');
const mac = (secret: string, body: string) => createHmac('sha256', `upload-link:${secret}`).update(body).digest();

export function signUploadLink(userId: string, examId: string, secret: string, now = Date.now(), ttlMs = UPLOAD_LINK_TTL_MS, purpose: LinkPurpose = 'upload'): string {
  const body = b64(JSON.stringify({ u: userId, e: examId, x: now + Math.min(ttlMs, UPLOAD_LINK_TTL_MS), p: purpose } satisfies UploadLinkClaims));
  return `${body}.${b64(mac(secret, body))}`;
}

export function verifyUploadLink(token: string, secret: string, now = Date.now(), purpose: LinkPurpose = 'upload'): UploadLinkClaims | null {
  const [body, sig, extra] = token.split('.');
  if (!body || !sig || extra !== undefined || token.length > 600) return null;
  let given: Buffer; try { given = Buffer.from(sig, 'base64url'); } catch { return null; }
  const want = mac(secret, body);
  if (given.length !== want.length || !timingSafeEqual(given, want)) return null;
  try {
    const c = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as UploadLinkClaims;
    if (typeof c.u !== 'string' || typeof c.e !== 'string' || typeof c.x !== 'number' || c.x < now || c.p !== purpose) return null;
    return c;
  } catch { return null; }
}

/** The page the lecturer sees: plain, black and white, many files at once, sent in small batches so a big class does not fail as one request. */
export const uploadPageHtml = (token: string, examTitle: string, o: { heading?: string; hint?: string; endpoint?: string; accept?: string; exts?: string } = {}) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Upload</title>
<style>*{box-sizing:border-box;margin:0}body{background:#000;color:#fff;font:15px/1.5 Inter,system-ui,sans-serif;min-height:100dvh;display:flex;align-items:center;justify-content:center;padding:20px}
main{width:100%;max-width:520px}.drop svg{margin-bottom:12px}.logo{margin-bottom:28px}h1{font-size:28px;font-weight:600;letter-spacing:-.03em}p{color:#8b8b90;margin-top:6px}
.drop{display:block;margin-top:24px;border:1.5px dashed rgba(255,255,255,.22);border-radius:22px;padding:44px 20px;text-align:center;background:rgba(255,255,255,.04);backdrop-filter:blur(20px);cursor:pointer}.drop.on{border-color:#fff;background:rgba(255,255,255,.09)}
.drop svg{display:block;margin:0 auto 12px}.bar{height:5px;border-radius:5px;background:rgba(255,255,255,.12);margin-top:22px;overflow:hidden;display:none}.bar i{display:block;height:100%;width:0;background:#fff;transition:width .2s}
#msg{margin-top:14px;min-height:22px}.row{display:flex;gap:10px;margin-top:18px}button{flex:1;border:0;border-radius:14px;padding:14px;font:600 15px Inter,system-ui,sans-serif;background:#fff;color:#000;cursor:pointer}button.o{background:transparent;color:#fff;border:1px solid rgba(255,255,255,.2)}
.n{color:#8b8b90;font-size:13px;margin-top:22px}</style></head><body><main>
<svg class="logo" width="38" height="38" viewBox="0 0 64 64" fill="none"><path d="M11 42V12L32 54 53 12v30" stroke="#fff" stroke-width="7" stroke-linejoin="miter"/></svg>
<h1>${(o.heading ?? 'Upload scripts').replace(/[<>&"]/g, '')}</h1><p>${examTitle.replace(/[<>&"]/g, '')}</p>
<label class="drop" id="drop"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5M12 3v12"/></svg>Drop files or a folder here<input id="f" type="file" multiple accept="${o.accept ?? 'application/pdf,image/*'}" hidden></label>
<div class="row"><button class="o" id="pick">Choose a folder</button><button id="go" disabled>Upload</button></div><div class="bar" id="bar"><i id="fill"></i></div><div id="msg"></div>
<div class="n">${o.hint ?? 'Name each file with the registration number, for example <b>REG001.pdf</b>. This link works for one exam and expires in two hours.'}</div></main>
<script>const T=${JSON.stringify(token)};let files=[];const $=id=>document.getElementById(id),msg=t=>{$('msg').textContent=t};
const set=l=>{files=[...l].filter(f=>${o.exts ?? '/\\.(pdf|png|jpe?g|webp|heic|tiff?)$/i'}.test(f.name));$('go').disabled=!files.length;msg(files.length?files.length+' files ready':'No scripts found')};
$('f').onchange=e=>set(e.target.files);$('pick').onclick=()=>{const i=document.createElement('input');i.type='file';i.webkitdirectory=true;i.onchange=()=>set(i.files);i.click()};
const d=$('drop');['dragover','dragenter'].forEach(x=>d.addEventListener(x,e=>{e.preventDefault();d.classList.add('on')}));['dragleave','drop'].forEach(x=>d.addEventListener(x,e=>{e.preventDefault();d.classList.remove('on')}));d.addEventListener('drop',e=>set(e.dataTransfer.files));
$('go').onclick=async()=>{$('go').disabled=true;$('bar').style.display='block';let ok=0,bad=[];for(let i=0;i<files.length;i+=8){const fd=new FormData();files.slice(i,i+8).forEach(f=>fd.append('scripts',f,f.name));try{const r=await fetch(${JSON.stringify(o.endpoint ?? '/api/upload-link/')}+encodeURIComponent(T),{method:'POST',body:fd});const j=await r.json().catch(()=>({}));if(r.status===410||r.status===404){msg('This link has expired. Ask for a new one.');return}ok+=(j.accepted||[]).length;bad.push(...(j.rejected||[]))}catch{bad.push({fileName:'a batch',reason:'network'})}$('fill').style.width=Math.min(100,(i+8)/files.length*100)+'%';msg(ok+' of '+files.length+' uploaded')}
msg(ok+' uploaded'+(bad.length?', '+bad.length+' not accepted':'')+'. Go back to your AI app.')};</script></body></html>`;

/** The live marking screen: black and white, refreshes every few seconds. Read-only: registration numbers and marks, no names. */
export const livePageHtml = (token: string, title: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Live marking</title>
<style>*{box-sizing:border-box;margin:0}body{background:#000;color:#fff;font:15px/1.5 Inter,system-ui,sans-serif;min-height:100dvh;padding:22px;display:flex;justify-content:center}
main{width:100%;max-width:560px}.g{background:rgba(255,255,255,.055);backdrop-filter:blur(24px);border:1px solid rgba(255,255,255,.1);border-radius:22px;padding:20px}.f{background:#0b0b0c;border:1px solid rgba(255,255,255,.07);border-radius:20px;padding:4px 16px;margin-top:14px}
.m{color:#8b8b90}h1{font-size:30px;font-weight:600;letter-spacing:-.04em}.top{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px}.chip{display:inline-flex;gap:7px;align-items:center;border:1px solid rgba(255,255,255,.14);border-radius:999px;padding:5px 12px;font-size:12.5px}
.dot{width:8px;height:8px;border-radius:50%;background:#fff;box-shadow:0 0 0 4px rgba(255,255,255,.14);animation:p 1.6s infinite}@keyframes p{50%{box-shadow:0 0 0 7px rgba(255,255,255,.04)}}
.big{font-size:46px;font-weight:600;letter-spacing:-.04em;line-height:1}.bar{height:6px;border-radius:6px;background:rgba(255,255,255,.12);margin-top:14px;overflow:hidden}.bar i{display:block;height:100%;background:#fff;transition:width .6s}
.r{display:flex;gap:12px;align-items:center;padding:12px 0;border-top:1px solid rgba(255,255,255,.07)}.r:first-child{border:0}.r b:last-child{margin-left:auto}.tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-top:14px}.t{padding:12px;border:1px solid rgba(255,255,255,.07);border-radius:16px;background:#0b0b0c}.t b{display:block;font-size:22px;font-weight:600;letter-spacing:-.03em}</style></head><body><main>
<div class="top"><h1>Marking</h1><span class="chip"><span class="dot"></span><span id="st">Live</span></span></div><div class="m" id="ti">${title.replace(/[<>&"]/g, '')}</div>
<div class="g" style="margin-top:16px"><div style="display:flex;justify-content:space-between;align-items:end"><span class="big" id="pc">0%</span><span class="m" id="of"></span></div><div class="bar"><i id="fl" style="width:0"></i></div></div>
<div class="tiles"><div class="t"><span class="m" style="font-size:12px">Scripts</span><b id="a">0</b></div><div class="t"><span class="m" style="font-size:12px">Marked</span><b id="b">0</b></div><div class="t"><span class="m" style="font-size:12px">Flags</span><b id="c">0</b></div><div class="t"><span class="m" style="font-size:12px">Average</span><b id="d">–</b></div></div>
<div class="f" id="rows"></div><div class="m" style="font-size:12.5px;margin-top:14px">Marks are proposals until you confirm them in Makdive. Updates every few seconds.</div></main>
<script>const T=${JSON.stringify(token)};const $=i=>document.getElementById(i);async function tick(){try{const r=await fetch('/api/live-link/'+encodeURIComponent(T),{cache:'no-store'});if(!r.ok){$('st').textContent='Link expired';return}const j=await r.json();
const done=j.scripts?Math.round(100*j.proposedOrMarked/j.scripts):0;$('pc').textContent=done+'%';$('of').textContent=j.proposedOrMarked+' of '+j.scripts;$('fl').style.width=done+'%';$('a').textContent=j.scripts;$('b').textContent=j.proposedOrMarked;$('c').textContent=j.needLecturerAttention;
const t=j.table||[];$('d').textContent=t.length?Math.round(t.reduce((s,x)=>s+x.percent,0)/t.length)+'%':'–';$('st').textContent=j.remaining?'Marking':'Done';
$('rows').innerHTML=t.slice(-8).reverse().map(x=>'<div class="r"><b>'+x.registrationNumber+'</b><span class="m">'+(x.flags.length?'flag':'')+'</span><b>'+x.total+'/'+x.maxTotal+'</b></div>').join('')}catch{}}tick();setInterval(tick,3000);</script></body></html>`;
