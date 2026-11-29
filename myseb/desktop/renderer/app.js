'use strict';
const $ = (id) => document.getElementById(id);
let authPending=false, authLoading=false, authTimer=null, providerLoaded=false, prepRequirements=null, prepIdentity=null, examKind = 'site', prepSeconds = 0, prepOnline = true, prepSignature = '', setupError = '', setupBusy = false, preparing = false, pendingUrl = '', deadline = 0, tick = null, ended = false, paused = false, closing = false;

function overlay(title, text, buttons = []) {
  $('oTitle').textContent = title; $('oText').textContent = text;
  $('oBtns').replaceChildren(...buttons.map(([label, cls, fn]) => { const b = document.createElement('button'); b.textContent = label; b.className = cls || ''; b.onclick = fn; return b; }));
  $('overlay').hidden = false;
}
const hideOverlay = () => { $('overlay').hidden = true; };

function showTimer() {
  if (preparing) { $('timer').textContent = 'Not started'; return; }
  const s = Math.max(0, Math.round((deadline - Date.now()) / 1000));
  $('timer').textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('err').textContent = ''; $('go').disabled = true; $('go').textContent = 'Checking…';
  const r = await window.myseb.verify($('code').value, $('name').value);
  $('go').disabled = false; $('go').textContent = 'Join examination';
  if (r.error) { $('err').textContent = r.error; return; }
  $('title').textContent = r.title;
  preparing = r.status === 'PREPARING'; pendingUrl = r.examUrl; examKind = r.kind; authPending=!!r.authPending; prepRequirements=r.requirements; prepIdentity=r.idStatus; prepSeconds = r.remainingSeconds; $('preflight').hidden = !preparing; $('wv').hidden = preparing;
  deadline = Date.now() + r.remainingSeconds * 1000; showTimer(); clearInterval(tick); tick = setInterval(showTimer, 1000);
  $('start').hidden = true; $('examView').hidden = false;
  $('submitted').hidden = preparing || r.kind !== 'form';   // a form tool: the student can also tell MySEB they are done
  if (r.examKey) { $('keyShow').textContent = 'Exam key ' + r.examKey; $('keyShow').hidden = false; }
  if (!preparing) $('wv').src = r.examUrl;                    // the main process adds the secret header; nothing secret is here
  if (preparing && !authPending) window.setupMonitor.configure(r.requirements,r.idStatus);
  if (r.status !== 'IN_EXAM') onStatus(r);
  if (preparing && authPending) connectAssessment();
});

function connectAssessment(){
  if(!preparing||!authPending||ended||authLoading)return;
  setupError='';authLoading=true;renderAuth();
  const wv=$('wv');
  if(wv.getAttribute('src')===pendingUrl){try{wv.reload();}catch{wv.src=pendingUrl;}}
  else wv.src=pendingUrl;
  clearTimeout(authTimer);
  authTimer=setTimeout(()=>{if(!authPending||!preparing||ended)return;authLoading=false;setupError='The form is taking too long to open. Check your connection and retry.';renderAuth();},30000);
}
function renderAuth(){
  $('preflight').hidden=false; $('wv').hidden=true; hideOverlay();
  $('prepTitle').textContent=authLoading?'Checking form access…':'Connect your assessment';
  $('prepDescription').textContent='Public forms open without signing in. If the provider requires an account, sign in privately. Your timer and monitoring have not started.';
  $('prepCount').textContent='0 / 1';$('prepPercent').textContent='0%';$('prepProgress').value=0;
  $('prepDuration').textContent=String(Math.floor(prepSeconds/60)).padStart(2,'0')+':'+String(prepSeconds%60).padStart(2,'0');
  $('prepStatus').textContent=authLoading?'Checking respondent access':'Form connection needs attention';$('prepStart').disabled=true;$('prepError').textContent=setupError;
  $('prepFormNote').textContent='MySEB does not receive your password or verification code.';
  const b=document.createElement('button');b.className='primary';b.textContent=authLoading?'Checking…':'Retry form connection';b.disabled=authLoading;b.onclick=connectAssessment;
  $('prepChecks').replaceChildren(b);
}
window.myseb.onProviderPage(async s=>{
  if(!authPending||!preparing||ended)return;
  if(s.loading){$('wv').hidden=true;return;}
  if(s.login){clearTimeout(authTimer);authLoading=true;$('preflight').hidden=true;$('wv').hidden=false;return;}
  clearTimeout(authTimer);$('wv').hidden=true;authLoading=false;
  if(s.ready){
    const r=await window.myseb.providerReady();
    if(r.ok){providerLoaded=true;authPending=false;prepSignature='';window.setupMonitor.configure(prepRequirements,prepIdentity);renderPreparation();return;}
    setupError=r.error||'Could not confirm access.';
  }else setupError=s.error||'Could not connect.';
  renderAuth();
});
function renderPreparation(){
  if (!preparing || ended || closing || setupBusy) return;
  if(authPending){if(!authLoading)renderAuth();return;}
  const items=window.setupMonitor.items(), ready=prepOnline && window.setupMonitor.ready();
  const signature=JSON.stringify([items,ready,setupError,prepOnline,prepSeconds]);
  if(signature===prepSignature)return; prepSignature=signature;
  $('preflight').hidden=false; $('wv').hidden=true; hideOverlay();
  $('prepTitle').textContent=ready?"You're all set!":'Prepare for your test';
  $('prepDescription').textContent=ready?'All required checks are complete. Start when you are ready.':'Complete the requirements selected by your lecturer.';
  $('stepPrepare').classList.toggle('done',ready);
  if(ready){$('stepPrepare').removeAttribute('aria-current');$('stepReady').setAttribute('aria-current','step');}
  else{$('stepReady').removeAttribute('aria-current');$('stepPrepare').setAttribute('aria-current','step');}
  const count=items.filter(x=>x[2]).length,total=items.length;
  $('prepCount').textContent=count+' / '+total;
  $('prepProgress').max=Math.max(1,total);$('prepProgress').value=total?count:1;
  $('prepPercent').textContent=(total?Math.round(100*count/total):100)+'%';
  $('prepDuration').textContent=String(Math.floor(prepSeconds/60)).padStart(2,'0')+':'+String(prepSeconds%60).padStart(2,'0');
  $('prepStatus').textContent=!prepOnline?'Connection lost. Reconnecting…':ready?'Ready to start':'Complete the remaining checks to continue.';
  $('prepError').textContent=setupError;
  $('prepFormNote').textContent=examKind==='form'?'Your connected respondent form opens when you start.':'Your assessment opens after Start.';
  $('prepChecks').replaceChildren(...items.map(([kind,label,ok])=>{
    const row=document.createElement('div');row.className='prep-check'+(ok?' is-ready':'');
    const icon=document.createElement('span');icon.className='check-mark';icon.textContent=ok?'✓':'○';icon.setAttribute('aria-hidden','true');
    const info=document.createElement('div');info.className='check-info';const name=document.createElement('strong');name.textContent=label;const desc=document.createElement('small');desc.textContent=ok?'Confirmed':({camera:'Allow camera access',screen:'Share your entire screen',mic:'Allow microphone access',id:'Show your student card to the camera'})[kind];info.append(name,desc);row.append(icon,info);
    if(ok){const status=document.createElement('span');status.className='check-ok';status.textContent='Ready';row.append(status);}
    else{const button=document.createElement('button');button.textContent=kind==='id'?'Capture ID':'Set up';button.onclick=async()=>{setupBusy=true;setupError='';$('prepStart').disabled=true;for(const b of $('prepChecks').querySelectorAll('button'))b.disabled=true;button.textContent='Connecting…';try{await window.setupMonitor.setup(kind);}catch(e){setupError=e.message||'Permission failed. Try again.';}finally{setupBusy=false;prepSignature='';renderPreparation();}};row.append(button);}
    return row;
  }));
  if(!total){const p=document.createElement('p');p.textContent='No additional monitoring is required for this assessment.';$('prepChecks').append(p);}
  $('prepStart').disabled=!ready;
}
$('prepStart').onclick=async()=>{
  if(!preparing||authPending||closing||setupBusy||!prepOnline||!window.setupMonitor.ready())return;
  closing=true;$('prepStart').disabled=true;$('prepStart').textContent='Starting…';
  try{await window.setupMonitor.report();const r=await window.myseb.startPreparedExam();closing=false;if(r.error){setupError=r.error;prepSignature='';renderPreparation();}else onStatus(r);}
  catch(e){closing=false;setupError='Could not start. Please retry.';prepSignature='';renderPreparation();}
  finally{$('prepStart').textContent='Start test';}
};
function onStatus(s) {
  if (ended) return;
  if (s.status === 'PREPARING') {
    preparing = true; prepOnline=!s.offline; if(s.remainingSeconds!=null)prepSeconds=s.remainingSeconds; showTimer();
    prepRequirements=s.requirements||prepRequirements;prepIdentity=s.idStatus||prepIdentity;
    if(!authPending) window.setupMonitor.configure(prepRequirements,prepIdentity);
    if (!closing && !setupBusy) renderPreparation();
    return;
  }
  if (preparing && s.status === 'IN_EXAM') { preparing = false; $('preflight').hidden=true; $('wv').hidden=false; if (!providerLoaded) $('wv').src = pendingUrl; $('submitted').hidden = examKind !== 'form'; }
  if (s.remainingSeconds != null) deadline = Date.now() + s.remainingSeconds * 1000;
  $('dot').className = s.status === 'IN_EXAM' && !s.offline ? '' : 'bad';
  if (s.status === 'ENDED') {
    clearTimeout(authTimer);ended = true; preparing=false; $('preflight').hidden=true; window.setupMonitor.end(); $('wv').remove(); clearInterval(tick);
    overlay(s.reason === 'submitted' ? 'Submitted' : 'Exam finished', s.reason === 'time_up' ? 'Time is up.' : s.reason === 'submitted' ? 'Your answers were sent. You can close MySEB now.' : 'Your exam has ended. You can close MySEB now.', [['Exit MySEB', 'primary', () => window.myseb.confirmExit()]]);
  } else if (s.offline) {
    closing = false;
    overlay('Connection lost', 'Trying to reconnect… Stay on this screen. Your teacher can see you are offline.');
  } else if (s.status === 'PAUSED' || s.status === 'LEFT') {
    paused = true; closing = false;
    overlay('Exam paused', 'You left the exam screen, so your teacher has been notified. Wait for them to let you continue.');
  } else if (s.status === 'IN_EXAM') {
    if (paused) $('wv').reload();             // pick up exactly where the exam page is
    const wasPaused = paused; paused = false;
    if (!closing || wasPaused) { closing = false; hideOverlay(); }   // a heartbeat must not dismiss the "Are you sure?" prompt
  }
}
// A link from the lecturer: fill in the code and name and start (only on the start screen, never during a test).
function applyJoin(j) {
  if (!j || ended || !$('examView').hidden) return;
  $('code').value = String(j.code || ''); if (j.name) $('name').value = j.name;
  if (j.code && j.name) $('form').requestSubmit(); else (j.name ? $('code') : $('name')).focus();
}
window.myseb.onJoinLink(applyJoin);
window.myseb.pendingJoin().then(applyJoin).catch(() => undefined);
window.myseb.onStatus(onStatus);
window.myseb.onNotice((n) => { if (!ended) overlay(String(n.title || ''), String(n.text || ''), [['OK', 'primary', () => { if (!paused && !closing) hideOverlay(); }]]); });

window.myseb.onCloseAttempt(() => {
  if (ended) return window.myseb.confirmExit();
  if ($('examView').hidden) return window.myseb.quitIdle();
  closing = true;
  overlay('Are you sure?', 'Exam will end. You will not be able to come back in.', [
    ['Keep taking the exam', 'primary', () => { closing = false; if (!paused && !ended) hideOverlay(); }],
    ['End my exam', 'danger', () => window.myseb.confirmExit()],
  ]);
});
$('quitIdle').onclick = () => window.myseb.quitIdle();
$('submitted').onclick = () => { closing = true; overlay('Have you submitted?', 'Press Yes only if you pressed Submit in the form and saw the confirmation. Your exam will end and you cannot come back in.', [['Not yet, keep working', 'primary', () => { closing = false; if (!paused && !ended) hideOverlay(); }], ['Yes, I have submitted', 'danger', () => window.myseb.formSubmitted()]]); };

let dismissedUpdateVersion;

// Update controls live only on the start screen; main also refuses installation while an exam is active.
function showUpdate(s) {
  if (!$('examView').hidden || (s.status === 'available' && s.version === dismissedUpdateVersion)) return;
  $('updateLater').onclick = () => {
    if (s.status === 'available') dismissedUpdateVersion = s.version;
    $('updateInfo').hidden = true;
  };
  $('updateLater').hidden = ['downloading', 'installing'].includes(s.status);
  $('updateInfo').hidden = false; $('updateAction').hidden = true;
  $('updateText').textContent = s.status === 'available' ? `MySEB ${s.version} is ready. ${s.manual ? 'Download the installer.' : 'MySEB will restart after updating.'}`
    : s.status === 'downloaded' ? 'Update downloaded. Install and restart MySEB now?'
    : s.status === 'downloading' ? `Downloading update… ${s.percent ?? 0}%`
    : s.status === 'installing' ? 'Restarting MySEB to finish the update…'
    : s.status === 'checking' ? 'Checking for updates…'
    : s.status === 'current' ? 'MySEB is up to date.' : s.message || 'Updates are not available for this build.';
  if (s.status === 'available' || s.status === 'downloaded') {
    $('updateAction').hidden = false;
    $('updateAction').textContent = s.status === 'downloaded' ? 'Install & restart' : s.manual ? 'Download update' : 'Update now';
    $('updateAction').onclick = () => s.status === 'downloaded' ? window.myseb.installUpdate() : window.myseb.downloadUpdate().then(showUpdate);
  }
}
window.myseb.onUpdate(showUpdate);
$('checkUpdate').onclick = () => { dismissedUpdateVersion = undefined; window.myseb.checkUpdate().then(showUpdate); };

document.getElementById('directLink').onclick = () => window.myseb.openLinkRoom('direct');
document.getElementById('liveRoom').onclick = () => window.myseb.openLinkRoom('join');

document.getElementById('managedRoom').onclick = () => window.myseb.openLinkRoom('managed');
