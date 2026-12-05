import React,{useState,useEffect,useRef} from 'react';
import {IfaPublicDataset} from '../components/IfaRuntimeLab';
import IfaPlayground from '../components/IfaPlayground';
import {authFetch} from '../utils/authFetch';
import {getDatasetScope,loadDataset,stageDatasetChanges,syncDataset,applyDatasetChanges,type DatasetChange} from '../utils/ifaDatasetStorage';
import {Brain,Cpu,Mic,Image,Database,Github,Download,ExternalLink,ShieldCheck,FileText,LayoutDashboard,Play,Box,Activity,Trash2,Square,ChevronRight} from 'lucide-react';


type Kind='text'|'speech'|'vision';
type Sample={id:string;name:string;sourcePath?:string;consent:true;text?:string;speaker?:string;voice_id?:'mugisha'|'gasaro';tts_consent?:true;label?:string;data?:string};
type Point={at:string;message:string;metrics:Record<string,number>};
type Worker={id:string;name:string;lastSeen:string|null;expiresAt:number;revoked:boolean;slot:string|null;gpu?:{name:string;memoryUsed:number;memoryTotal:number}};
type Run={workerId?:string;external?:boolean;reportingRevoked?:boolean;id:string;name:string;recipe:Kind;profile:string;status:string;createdAt:string;updatedAt:string;history:Point[];codeCommit:string;drivePath:string;config?:Record<string,unknown>;gpu?:{name:string;memoryUsed:number;memoryTotal:number}|null};
const kinds=[{id:'text' as const,title:'Language',sub:'Native language model',icon:FileText},{id:'speech' as const,title:'Voice',sub:'Speech recognition',icon:Mic},{id:'vision' as const,title:'Vision',sub:'Image classifier',icon:Image}];
const nav=[{id:'Overview',icon:LayoutDashboard},{id:'Training',icon:Play},{id:'Playground',icon:Activity},{id:'Datasets',icon:Database},{id:'Voice Lab',icon:Mic},{id:'Vision Lab',icon:Image},{id:'Models',icon:Box},{id:'Compute',icon:Cpu},{id:'Integrations',icon:Github}];
const panel='min-w-0 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-sm sm:p-5';
function IfaPerformanceMonitor(){
 const [data,setData]=useState<Record<string,number|string|null>|null>(null);
 const [error,setError]=useState('');
 useEffect(()=>{let alive=true,busy=false;const poll=async()=>{if(busy)return;busy=true;try{const r=await authFetch('/api/ifa/performance');if(!r.ok)throw Error('Performance data unavailable');const value=await r.json();if(alive){setData(value);setError('');}}catch{if(alive)setError('Performance data unavailable; last sample may be stale.');}finally{busy=false;}};void poll();const timer=setInterval(poll,10000);return()=>{alive=false;clearInterval(timer);};},[]);
 const fmt=(key:string,unit='')=>typeof data?.[key]==='number'?String(data[key])+unit:'—';
 return <section className={panel}><div className="flex items-center justify-between gap-3"><h2 className="flex items-center gap-2 font-semibold"><Activity size={18}/>IFA performance</h2><span className="text-xs text-slate-500">Refreshes every 10s</span></div><p className="mt-2 text-xs text-slate-500">Measured local adapter activity · last 200 samples · resets on server restart. First text includes queue and model preparation, not browser latency.</p>{error&&<p className="mt-2 text-sm text-amber-700">{error}</p>}<div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">{[['First text p50',fmt('firstTokenP50Ms',' ms')],['First text p95',fmt('firstTokenP95Ms',' ms')],['Queue p50',fmt('queueP50Ms',' ms')],['Generation p50',fmt('generationTokensPerSecondP50',' t/s')],['Inference p50',fmt('totalP50Ms',' ms')],['Instant replies',fmt('instant')],['Model completions',fmt('model')],['Failed samples',fmt('failed')],['Cached input tokens',fmt('cachedInputPercent','%')],['Cache measurements',fmt('cacheSamples')]].map(([label,value])=><div key={label} className="rounded-xl border border-slate-200 p-3"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{value}</p></div>)}</div></section>;
}
function IfaCapabilities(){
 const [data,setData]=useState<Record<string,boolean|string>|null>(null);
 const [error,setError]=useState('');
 useEffect(()=>{let alive=true;let busy=false;const poll=async()=>{if(busy)return;busy=true;try{const r=await authFetch('/api/ifa/capabilities');if(!r.ok)throw Error('Unavailable');const value=await r.json();if(alive){setData(value);setError('');}}catch{if(alive)setError('Runtime status unavailable; previous data may be stale.');}finally{busy=false;}};void poll();const timer=setInterval(poll,30000);return()=>{alive=false;clearInterval(timer);};},[]);
 const entries=[['Local text model','localReady'],['Fast Engine','fast'],['Calculator & statistics','tools'],['Local knowledge search','knowledge'],['Local memory recall','memory'],['Public paper search','research'],['Voice configuration','voiceConfigured'],['Native runtime health','nativeReady'],['Visual question answering','visionReady']];
 return <section className={panel}><h2 className="font-semibold">Assistant capabilities</h2><p className="mt-2 text-xs text-slate-500">Configuration and lightweight runtime probes, not proof of generation quality. Memory also requires an eligible account and user consent. Voice configuration alone does not mean speech inference is working.</p>{error&&<p className="mt-2 text-sm text-amber-700">{error}</p>}<div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{entries.map(([label,key])=><div key={key} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 p-3"><span className="text-sm font-medium">{label}</span><span className={'text-xs '+(data?.[key]===true?'text-teal-700':'text-slate-500')}>{data===null?'Unknown':data[key]===true?'Enabled / ready':'Off / not ready'}</span></div>)}</div></section>;
}
const input='mt-1.5 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500';
const secondary='inline-flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-40';
const primary='inline-flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-40';
function saveFile(value:unknown,name:string){const u=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json'}));const a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
type ImageLabelMode='manual'|'folder'|'filename';
function imageFile(f:File){return /^image\/(jpeg|png|webp|gif|bmp|avif|heic|heif)$/i.test(f.type)||/\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(f.name);}
function imageLabel(f:File,mode:ImageLabelMode,manual:string){
 const path=(f.webkitRelativePath||'').split('/').filter(Boolean);
 const stem=f.name.replace(/\.[^.]+$/,'').replace(/[_-]+/g,' ').trim();
 const raw=mode==='manual'?manual:mode==='folder'?(path.length>1?path[path.length-2]:manual):stem;
 const result=raw.normalize('NFC').trim();
 if(!result||result.length>80)throw Error('Enter a valid Kinyarwanda label (1–80 characters) for '+f.name+'.');
 return result;
}
function data64(file:Blob){return new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=()=>reject(new Error('Could not read file'));r.readAsDataURL(file);});}
// Decode locally and resize before bundling; camera photos otherwise quickly hit the bundle limit.
async function normalizeImage(file:File):Promise<Blob>{
 const url=URL.createObjectURL(file);
 try{
  const img=document.createElement('img');img.src=url;
  await img.decode();
  if(!img.naturalWidth||!img.naturalHeight||img.naturalWidth*img.naturalHeight>40000000)throw Error('Image dimensions exceed the supported limit.');
  const scale=Math.min(1,512/Math.max(img.naturalWidth,img.naturalHeight));
  const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('Image processing unavailable.');
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
  return await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Could not encode image')),'image/jpeg',0.85));
 }finally{URL.revokeObjectURL(url);}
}
// Authored Kinyarwanda prompts: no external AI service or quota required.
const wordPrompts=['bwenge','amahoro','muraho','amakuru','urukundo','umuryango','umwana','umubyeyi','umugabo','umugore','umunyeshuri','umwarimu','ishuri','igitabo','ikaramu','urupapuro','ikibaho','intebe','ameza','inzu','umuryango','idirishya','igikoni','amazi','amata','umuceri','ibishyimbo','ibirayi','imyumbati','igitoki','imbuto','imboga','umugati','isukari','umunyu','inka','ihene','intama','inkoko','imbwa','injangwe','inyoni','ifi','inzovu','intare','igiti','ishyamba','umusozi','ikibaya','uruzi','ikiyaga','imvura','izuba','ukwezi','inyenyeri','ikirere','umuyaga','ubutaka','urubura','ubuhinzi','ubworozi','ubukungu','isoko','amafaranga','akazi','umushahara','ubucuruzi','ikoranabuhanga','mudasobwa','telefone','ubumenyi','ubushakashatsi','imibare','inyuguti','ijambo','interuro','ururimi','igisubizo','ikibazo','amateka','umuco','igihugu','ubuyobozi','ubutabera','uburenganzira','inshingano','ubuzima','ubuvuzi','ibitaro','umuganga','umuti','imbaraga','umutima','ijisho','ugutwi','akanwa','ukuboko','ikirenge','umutwe','umusatsi','umunsi','ijoro','igitondo','nimugoroba','ejo','uyu munsi','munsi','hejuru','imbere','inyuma','hafi','kure','ibumoso','iburyo','rimwe','kabiri','gatatu','kane','gatanu','gutaha','gusoma','kwandika','kwiga','kwigisha','gukora','kurya','kunywa','kugenda','kwiruka','guseka','kuririmba','kubyina','gutekereza','gusubiza','kumva','kubona','kubaza','gufasha','gukunda','kwibuka','kwihangana','ubumwe','ubwenge','ubutwari','icyizere','ishimwe','umunezero','urugendo','imodoka','igare','indege','umuhanda','ikiraro','umujyi','umudugudu','akarere','intara','Kigali','Huye','Rwanda'];
const sentencePrompts=['Muraho, amakuru yawe?','Nitwa Bwenge.','Uyu munsi ni umunsi mwiza.','Niga ku ishuri.','Nkunda gusoma ibitabo.','Ndashaka kwiga imibare.','Umwana aranywa amata.','Abana barimo gukina.','Inka zirisha mu rwuri.','Imvura iragwa.','Izuba rirashe.','Amazi ni ingenzi mu buzima.','U Rwanda ni igihugu cyiza.','Ubuhinzi bufite akamaro mu bukungu.','Twubake igihugu cyacu dufatanyije.','Umwarimu asobanura isomo.','Ndagusaba ubufasha.','Reka tuganire mu Kinyarwanda.','Ni iki ushaka kumenya?','Nishimiye kukubona.','Turashaka kwiga ikoranabuhanga.','Abahinzi bajyanye ibirayi ku isoko.','Umuryango wanjye uba mu Rwanda.','Ndasoma igitabo buri munsi.','Uyu mwana akunda kuririmba.','Tugomba kubungabunga ibidukikije.','Umukozi yagiye ku kazi.','Ubwenge bujyana no kwiga.','Dukunde igihugu cyacu.','Murakoze cyane.'];
const words=Array.from(new Set(wordPrompts));
const foundations=['a','e','i','o','u','ba','be','bi','bo','bu','ma','me','mi','mo','mu','na','ne','ni','no','nu','ka','ke','ki','ko','ku','ra','re','ri','ro','ru','sha','she','shi','sho','shu','nya','nye','nyi','nyo','nyu','rwa','bwa','kwa','mwa','mbuto','inshuti','ishyamba','icyiza','kunywa'];
type PromptMode='foundations'|'words'|'sentences'|'custom';
const promptBank=(mode:PromptMode)=>mode==='foundations'?foundations:mode==='words'?words:mode==='sentences'?sentencePrompts:[];
function nextSpeechPrompt(bank:string[],after:string,recorded:ReadonlySet<string>){
 if(!bank.length)return '';
 const start=bank.indexOf(after);
 for(let i=1;i<=bank.length;i++){const candidate=bank[(start+i)%bank.length];if(!recorded.has(candidate))return candidate;}
 return '';
}
function MetricsChart({points}:{points:Record<string,number>[]}){
 const series=[{key:'loss',label:'Training loss',color:'#2563eb'},{key:'train_loss',label:'Epoch loss',color:'#7c3aed'},{key:'eval_loss',label:'Validation loss',color:'#0d9488'},{key:'wer',label:'Word error rate',color:'#d97706'},{key:'accuracy',label:'Accuracy',color:'#0891b2'}].filter(s=>points.some(p=>Number.isFinite(p[s.key])));
 const values=series.flatMap(s=>points.map(p=>p[s.key]).filter(Number.isFinite));
 if(!values.length)return <p className="p-6 text-sm text-slate-500">Awaiting numeric metrics.</p>;
 const yMax=Math.max(...values,0.001),xs=points.map(p=>p.index),xMin=Math.min(...xs),xMax=Math.max(...xs);
 const x=(v:number)=>52+590*(v-xMin)/Math.max(1,xMax-xMin),y=(v:number)=>174-148*v/yMax;
 return <div className="h-full"><svg viewBox="0 0 660 200" role="img" aria-label="Reported training metrics over steps or epochs" className="h-[calc(100%-28px)] w-full">
 {[0,.25,.5,.75,1].map(f=><g key={f}><line x1={52} x2={642} y1={y(yMax*f)} y2={y(yMax*f)} stroke="#e2e8f0" strokeDasharray="4 4"/><text x={45} y={y(yMax*f)+4} textAnchor="end" fontSize="10" fill="#64748b">{(yMax*f).toPrecision(2)}</text></g>)}
 {series.map(s=>{const rows=points.filter(p=>Number.isFinite(p[s.key]));return <g key={s.key}><polyline points={rows.map(p=>x(p.index)+','+y(p[s.key])).join(' ')} fill="none" stroke={s.color} strokeWidth={2}/>{rows.map((p,i)=><circle key={i} cx={x(p.index)} cy={y(p[s.key])} r={2.5} fill={s.color}><title>{s.label}: {p[s.key]} · {p.index}</title></circle>)}</g>;})}
 <text x={52} y={192} fontSize="10" fill="#64748b">{xMin}</text><text x={642} y={192} textAnchor="end" fontSize="10" fill="#64748b">{xMax}</text></svg>
 <div className="flex flex-wrap justify-center gap-3 text-xs text-slate-600">{series.map(s=><span key={s.key} className="flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{background:s.color}}/>{s.label}</span>)}</div></div>;
}
function RunStatus({run}:{run:Run}){const stale=['running','preparing'].includes(run.status)&&Date.now()-Date.parse(run.updatedAt)>120000;return <span className={'inline-flex rounded-full px-2.5 py-1 text-xs font-semibold '+(run.status==='succeeded'?'bg-emerald-100 text-emerald-800':run.status==='failed'?'bg-red-100 text-red-800':run.status==='running'&&!stale?'bg-teal-100 text-teal-800':'bg-slate-100 text-slate-600')}>{stale?'No recent report':run.status.replace(/_/g,' ')}</span>;}
export default function IfaStudioPage(){
 const [tab,setTab]=useState('Overview'),[recipe,setRecipe]=useState<Kind>('text'),[source,setSource]=useState('wiki'),[profile,setProfile]=useState('5m'),[name,setName]=useState('IFA-rw-experiment'),[steps,setSteps]=useState(300),[articles,setArticles]=useState(1000),[epochs,setEpochs]=useState(10),[batch,setBatch]=useState(4),[accum,setAccum]=useState(8);
 const [runs,setRuns]=useState<Run[]>([]),[selected,setSelected]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[fetchError,setFetchError]=useState(''),[report,setReport]=useState<unknown>(null);
 const [samples,setSamples]=useState<Record<Kind,Sample[]>>({text:[],speech:[],vision:[]}),[kind,setKind]=useState<Kind>('text'),[transcript,setTranscript]=useState(words[0]),[speaker,setSpeaker]=useState(''),[label,setLabel]=useState(''),[consent,setConsent]=useState(false),[recording,setRecording]=useState(false),[preview,setPreview]=useState('');
 const [storageScope,setStorageScope]=useState(''),[storageReady,setStorageReady]=useState(false),[storageMessage,setStorageMessage]=useState('Connecting to private dataset storage…'),[pendingSaves,setPendingSaves]=useState(0),[syncing,setSyncing]=useState(false);
 const storageBusy=useRef(false),syncBusy=useRef(false),storageReadyRef=useRef(false);
 async function syncSavedSamples(scope:string){
  if(!scope||syncBusy.current)return;
  syncBusy.current=true;setSyncing(true);
  try{const remaining=await syncDataset(scope,n=>setPendingSaves(n));setPendingSaves(remaining);setStorageMessage(remaining?'Local recovery copy saved; more changes awaiting upload.':'All saved samples synchronized with your Bwenge account.');}
  catch(e){setStorageMessage((e instanceof Error?e.message:'Synchronization failed')+' Local pending changes remain in this browser; export a backup.');}
  finally{syncBusy.current=false;setSyncing(false);}
 }
 async function initializeStorage(){
  if(storageBusy.current||syncBusy.current)return;
  storageBusy.current=true;storageReadyRef.current=false;setStorageReady(false);setStorageMessage('Loading saved text, recordings and images…');
  try{
   const scope=await getDatasetScope();const result=await loadDataset(scope);
   setStorageScope(scope);setSamples(result.samples);setPendingSaves(result.pending);
   storageReadyRef.current=true;setStorageReady(true);
   setStorageMessage(result.pending?'Recovered local changes; synchronizing…':'Saved dataset loaded from your account.');
   void syncSavedSamples(scope);
  }catch(e){setStorageMessage(e instanceof Error?e.message:'Could not load dataset. Retry before recording.');}
  finally{storageBusy.current=false;}
 }
 useEffect(()=>{void initializeStorage();},[]);
 useEffect(()=>{
  if(!storageScope)return;
  const retry=()=>void syncSavedSamples(storageScope);
  window.addEventListener('online',retry);
  const timer=setInterval(()=>{if(!addingRef.current)retry();},20000);
  return()=>{window.removeEventListener('online',retry);clearInterval(timer);};
 },[storageScope]);
 useEffect(()=>{
  if(!pendingSaves)return;
  const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};
  window.addEventListener('beforeunload',warn);
  return()=>window.removeEventListener('beforeunload',warn);
 },[pendingSaves]);
 async function persistChanges(changes:DatasetChange[]){
  if(!changes.length)return true;
  if(!storageReadyRef.current||!storageScope){setNotice('Dataset storage is not ready. Retry loading before saving.');return false;}
  try{
   await stageDatasetChanges(storageScope,changes);
   setSamples(old=>applyDatasetChanges(old,changes));
   setPendingSaves(n=>n+changes.length);setStorageMessage('Saved to local recovery storage; waiting for server confirmation.');
   void syncSavedSamples(storageScope);
   return true;
  }catch(e){setNotice('Could not save the recovery copy: '+(e instanceof Error?e.message:'Storage unavailable')+'. Retry or export your existing dataset.');return false;}
 }
 const [requestingMic,setRequestingMic]=useState(false),[adding,setAdding]=useState(false),[elapsed,setElapsed]=useState(0),[pendingAudio,setPendingAudio]=useState<File|null>(null);
 const [kaggleManifest,setKaggleManifest]=useState<{dataset:string;classes:Record<string,string>;max_per_class?:number;kind:string;rights_confirmed:boolean;license_note:string}|null>(null);
 async function importKaggleManifest(file:File){
  try{
   if(file.size>64*1024)throw Error('Kaggle manifest must be under 64 KB.');
   const b=JSON.parse(await file.text());
   if(b.kind!=='kaggle-vision'||typeof b.dataset!=='string'||! /^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+\/versions\/[1-9][0-9]*$/.test(b.dataset)||b.rights_confirmed!==true||typeof b.license_note!=='string'||!b.license_note.trim()||!b.classes||typeof b.classes!=='object'||Array.isArray(b.classes)||Object.keys(b.classes).length<2)throw Error('Expected a rights-reviewed kaggle-vision manifest with versioned dataset and class mappings.');
   setKaggleManifest(b);setNotice('Kaggle manifest loaded. Review the class labels and start a Colab training run.');
  }catch(e){setNotice(e instanceof Error?e.message:'Invalid Kaggle manifest');}
 }
 const [imageLabelMode,setImageLabelMode]=useState<ImageLabelMode>('folder'),[imageProgress,setImageProgress]=useState('');
 const [voiceId,setVoiceId]=useState<'asr'|'mugisha'|'gasaro'>('asr'),[ttsConsent,setTtsConsent]=useState(false);
 const [promptMode,setPromptMode]=useState<PromptMode>('words'),[quickCapture,setQuickCapture]=useState(false);
 const recordedWords=new Set(samples.speech.filter(s=>s.speaker===speaker.trim()).map(s=>s.text??''));
 const bank=promptBank(promptMode),doneCount=bank.filter(t=>recordedWords.has(t)).length;
 const speechLocked=recording||requestingMic||adding||!!pendingAudio;
 function advancePrompt(saved?:string){
  if(promptMode==='custom')return;
  const recorded=new Set(recordedWords);if(saved)recorded.add(saved);
  const next=nextSpeechPrompt(bank,transcript,recorded);setTranscript(next);
  if(!next)setNotice('All prompts in this set have been recorded for this speaker. Choose sentences or another speaker.');
 }
 function changePromptMode(mode:PromptMode){
  setPromptMode(mode);setTranscript(mode==='custom'?'':nextSpeechPrompt(promptBank(mode),'',recordedWords));
 }
 function changeSpeaker(value:string){
  setSpeaker(value);if(promptMode!=='custom'){const recorded=new Set(samples.speech.filter(s=>s.speaker===value.trim()).map(s=>s.text??''));setTranscript(nextSpeechPrompt(bank,'',recorded));}
 }
 const addingRef=useRef(false),micPending=useRef(false),mounted=useRef(true),recordTimer=useRef<ReturnType<typeof setInterval>|null>(null),recordLimit=useRef<ReturnType<typeof setTimeout>|null>(null);
 const [workers,setWorkers]=useState<Worker[]>([]),[workerId,setWorkerId]=useState(''),[computeMode,setComputeMode]=useState<'colab'|'dedicated'>('colab'),[workerError,setWorkerError]=useState('');
 useEffect(()=>{let alive=true,loading=false;const poll=async()=>{if(loading)return;loading=true;try{const r=await authFetch('/api/ifa/workers');if(!r.ok)throw Error('Dedicated worker registry unavailable');const data=await r.json();if(alive){setWorkers(data);setWorkerError('');}}catch(e){if(alive)setWorkerError(e instanceof Error?e.message:'Worker registry unavailable');}finally{loading=false;}};void poll();const timer=setInterval(poll,10000);return()=>{alive=false;clearInterval(timer);};},[]);
 const online=(w:Worker)=>!w.revoked&&w.expiresAt>Date.now()&&!!w.lastSeen&&Date.now()-Date.parse(w.lastSeen)<60000;
 const chosenWorker=workers.find(w=>w.id===workerId);
 const recorder=useRef<MediaRecorder|null>(null),streamRef=useRef<MediaStream|null>(null),previewRef=useRef('');
 useEffect(()=>{let alive=true;let loading=false;const poll=async()=>{if(loading)return;loading=true;try{const r=await authFetch('/api/ifa/runs');if(!r.ok)throw Error('Run registry unavailable');const data=await r.json();if(alive){setRuns(data);setFetchError('');}}catch(e){if(alive)setFetchError(e instanceof Error?e.message:'Connection unavailable');}finally{loading=false;}};void poll();const timer=setInterval(poll,10000);return()=>{alive=false;clearInterval(timer);};},[]);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;if(recordTimer.current)clearInterval(recordTimer.current);if(recordLimit.current)clearTimeout(recordLimit.current);if(recorder.current){recorder.current.onstop=null;if(recorder.current.state!=='inactive')recorder.current.stop();}streamRef.current?.getTracks().forEach(t=>t.stop());if(previewRef.current)URL.revokeObjectURL(previewRef.current);};},[]);
 const active=runs.find(r=>r.id===selected)??runs[0];
 const completed=runs.filter(r=>r.status==='succeeded'),running=runs.filter(r=>['running','preparing'].includes(r.status)&&Date.now()-Date.parse(r.updatedAt)<120000);
 const points=(active?.history??[]).filter(p=>Object.keys(p.metrics).length).map((p,i)=>({index:p.metrics.global_step??p.metrics.epoch??i+1,...p.metrics}));
 const latest=Object.assign({},...points) as Record<string,number>;
 function pick(k:Kind){if(k!=='text')setComputeMode('colab');setRecipe(k);setSource(k==='text'?'wiki':k==='speech'?'drive':'bundle');}
 function changeTab(t:string){if(speechLocked){setNotice('Finish the current import or save/discard the recording before switching tabs.');return;}setTab(t);if(t==='Voice Lab')setKind('speech');if(t==='Vision Lab')setKind('vision');if(t==='Datasets')setKind('text');}
 async function pairWorker(){
  const name=window.prompt('Name for your authorized dedicated GPU machine','IFA GPU');
  if(!name?.trim())return;
  setBusy(true);
  try{
   const r=await authFetch('/api/ifa/workers',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name})});
   if(!r.ok)throw Error('Could not register dedicated worker');
   const pair=await r.json();saveFile(pair,'IFA-dedicated-worker.json');setWorkerId(pair.workerId);
   setNotice('Private worker credential downloaded. Set up the worker on a dedicated or self-hosted CUDA GPU, not free Colab. Keep the credential private.');
  }catch(e){setNotice(e instanceof Error?e.message:'Worker registration failed');}finally{setBusy(false);}
 }
 async function queueTraining(){
  if(!chosenWorker||!online(chosenWorker)||recipe!=='text'||source!=='wiki'){setNotice('Select an online dedicated GPU and the Kinyarwanda Wikipedia text recipe.');return;}
  setBusy(true);
  try{
   const r=await authFetch('/api/ifa/worker-jobs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({workerId,name,recipe,source,profile,steps,articles,batch,accum})});
   const b=await r.json().catch(()=>({}));if(!r.ok)throw Error(b.error??'Training request failed');
   setSelected(b.runId);setTab('Training');setNotice('Training job queued. The connected GPU will claim it and report measured progress.');
  }catch(e){setNotice(e instanceof Error?e.message:'Training request failed');}finally{setBusy(false);}
 }
 async function cancelQueued(run:Run){
  setBusy(true);try{const r=await authFetch('/api/ifa/worker-jobs/'+encodeURIComponent(run.id)+'/cancel',{method:'POST'});if(!r.ok)throw Error('The job may already be running. Stop it on the GPU machine.');setNotice('Queued job cancelled.');}catch(e){setNotice(e instanceof Error?e.message:'Cancellation failed');}finally{setBusy(false);}
 }
 async function revokeWorker(w:Worker){
  if(!window.confirm('Revoke this GPU credential? It will stop accepting jobs; active execution may need to be stopped on the machine.'))return;
  setBusy(true);try{const r=await authFetch('/api/ifa/workers/'+encodeURIComponent(w.id)+'/revoke',{method:'POST'});if(!r.ok)throw Error('Could not revoke worker');setNotice('Worker authorization revoked.');}catch(e){setNotice(e instanceof Error?e.message:'Revocation failed');}finally{setBusy(false);}
 }
 async function exportNotebook(){
  setBusy(true);setNotice('');
  try{
   const staged=source==='bundle'&&samples[recipe].length?{kind:recipe,samples:samples[recipe].map(({id,name,sourcePath,...sample})=>sample)}:undefined;
   const embedded=staged&&new Blob([JSON.stringify(staged)]).size<=4*1024*1024?staged:undefined;
   if(embedded&&!window.confirm('This private notebook will contain the staged training samples. Keep it private in your Google account. Continue?'))return;
   if(staged&&!embedded)downloadBundle(recipe);
   const r=await authFetch('/api/ifa/notebook',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({recipe,source,profile,name,steps,articles,epochs,batch,accum,bundle:embedded,kaggle:source==='kaggle'?kaggleManifest:undefined})});
   if(!r.ok){const b=await r.json().catch(()=>({}));throw Error(b.error??'Notebook export failed');}
   const id=r.headers.get('X-IFA-Run');if(id)setSelected(id);
   const u=URL.createObjectURL(await r.blob());const a=document.createElement('a');a.href=u;a.download='IFA-'+(id??'training')+'.ipynb';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);
   setNotice('Training run registered. Open the notebook in Colab, select GPU and Run all. Keep this dashboard open for actual reports. Small staged datasets travel inside the private notebook; larger bundles must be uploaded when prompted. Do not share notebooks: they may contain private samples and a scoped reporting token.');
   setTab('Training');
  }catch(e){setNotice(e instanceof Error?e.message:'Export failed');}finally{setBusy(false);}
 }
 async function connectColabLoop(mode:'asr'|'tts'|'qwen'|'afrique'){
  if(busy||speechLocked)return;
  const selected=(mode==='qwen'||mode==='afrique')?[]:samples.speech.filter(s=>s.consent===true&&(mode==='asr'||(s.tts_consent===true&&s.voice_id)));
  if(mode==='asr'&&(selected.length<30||new Set(selected.map(s=>s.speaker)).size<3)){setNotice('Speech recognition smoke test requires 30 recordings from at least three consenting speakers.');return;}
  if(mode==='tts'){
   const groups=['mugisha','gasaro'].map(v=>selected.filter(s=>s.voice_id===v));
   if(groups.some(g=>new Set(g.map(s=>s.text?.trim().toLowerCase())).size<10||new Set(g.map(s=>s.speaker)).size!==1)||groups[0][0]?.speaker===groups[1][0]?.speaker){setNotice('Record at least 10 distinct utterances for each voice, with a different consenting designated speaker per voice.');return;}
  }
  if(mode!=='qwen'&&mode!=='afrique'&&!window.confirm('Export authorized recordings in a private connection JSON? Keep it private: it contains audio and a scoped reporting token.'))return;
  setBusy(true);setNotice('');
  try{
   const r=await authFetch('/api/ifa/external-runs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:(mode==='qwen'||mode==='afrique')?(mode==='afrique'?'IFA Afrique 4B fine-tuning':'IFA Mini Qwen fine-tuning'):mode==='asr'?'IFA Kinyarwanda speech recognition':'IFA Mugisha & Gasaro synthesis',recipe:(mode==='qwen'||mode==='afrique')?'text':'speech',profile:(mode==='qwen'||mode==='afrique')?(mode==='afrique'?'4b-qlora':'1.5b-qlora'):'custom'})});
   const pair=await r.json();if(!r.ok)throw Error(pair.error||'Could not register Colab run');
   const bundle={schema:1,kind:'ifa-colab-connection',...pair,recipe:mode,epochs:Math.max(1,Math.min(100,Number(epochs)||10)),steps:Math.max(1,Math.min(1000,Number(steps)||50)),...((mode==='qwen'||mode==='afrique')?{}:{dataset:{kind:'speech',samples:selected.map(({id,name,sourcePath,...sample})=>sample)}})};
   saveFile(bundle,'IFA-'+mode+'-connection-'+pair.runId.slice(0,8)+'.json');
   setSelected(pair.runId);setTab('Training');
   setNotice('Connection JSON downloaded. Open the connected Colab notebook, select GPU and upload this JSON. Progress returns to Studio and the candidate stays in Drive for review.');
  }catch(e){setNotice(e instanceof Error?e.message:'Could not create connection');}finally{setBusy(false);}
 }
 async function connectExisting(){
  const model=window.prompt('Actual model profile: 120k, 5m, 25m, 100m or custom', '120k');
  if(model===null)return;
  if(!['120k','5m','25m','100m','custom'].includes(model)){setNotice('Choose an actual supported profile.');return;}
  setBusy(true);
  try{
   const r=await authFetch('/api/ifa/external-runs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,recipe,profile:model})});
   if(!r.ok){const b=await r.json().catch(()=>({}));throw Error(b.error??'Could not register notebook');}
   const pair=await r.json();
   saveFile(pair,'IFA-report-connection.json');
   setSelected(pair.runId);
   setNotice('Private report-only connection downloaded. Upload IFA-report-connection.json into your existing Colab runtime using files.upload(). Do not share the file or paste its token into chat. Expires after seven days; revoke from this monitor when finished.');
  }catch(e){setNotice(e instanceof Error?e.message:'Could not create connection');}finally{setBusy(false);}
 }
 async function revokeReporting(run:Run){
  if(!window.confirm('Disconnect this reporting credential? This does not stop GPU training.'))return;
  setBusy(true);
  try{
   const r=await authFetch('/api/ifa/runs/'+encodeURIComponent(run.id)+'/revoke-reporting',{method:'POST'});
   if(!r.ok)throw Error('Could not disconnect reporting');
   setNotice('Reporting credential revoked. GPU training must be stopped separately in its runtime.');
  }catch(e){setNotice(e instanceof Error?e.message:'Could not disconnect');}finally{setBusy(false);}
 }
 async function resumeRun(run:Run){
  if(!window.confirm('Stop the original Colab notebook first. Continue the same text training experiment from its saved checkpoints?'))return;
  setBusy(true);setNotice('');
  try{
   const r=await authFetch('/api/ifa/runs/'+encodeURIComponent(run.id)+'/resume',{method:'POST'});
   if(!r.ok){const b=await r.json().catch(()=>({}));throw Error(b.error??'Recovery notebook export failed');}
   const u=URL.createObjectURL(await r.blob());const a=document.createElement('a');a.href=u;a.download='IFA-resume-'+run.id+'.ipynb';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);
   setNotice('Recovery notebook exported. Use the same Google Drive account and Run all in Colab. The previous reporting token is revoked. If a compatible checkpoint exists, the trainer will resume it; otherwise it starts from initialization.');
  }catch(e){setNotice(e instanceof Error?e.message:'Recovery failed');}finally{setBusy(false);}
 }
 function downloadBundle(k:Kind){saveFile({kind:k,samples:samples[k].map(({id,name,sourcePath,...s})=>s)},'IFA-'+k+'-dataset.json');}
 async function restoreBundle(file:File){
  if(!storageReadyRef.current||!consent||addingRef.current){setNotice('Load storage and confirm dataset permissions before restoring.');return;}
  addingRef.current=true;setAdding(true);
  try{
   if(file.size>32*1024*1024)throw Error('Bundle exceeds 32 MB.');
   const b=JSON.parse(await file.text());
   if(b.kind!==kind||!Array.isArray(b.samples)||!b.samples.length||b.samples.length>1000)throw Error('Select an IFA '+kind+' dataset bundle.');
   const existing=new Set(samples[kind].map(s=>JSON.stringify([s.text,s.speaker,s.label,s.data])));
   const next:Sample[]=[];
   for(const [i,raw] of b.samples.entries()){
    if(!raw||raw.consent!==true)throw Error('Every restored sample must have permission.');
    const id=crypto.randomUUID(),name='restored-'+(i+1);
    let sample:Sample={id,name,consent:true};
    if(kind==='text'){
     if(typeof raw.text!=='string'||raw.text.trim().length<80||raw.text.length>200000)throw Error('Invalid text sample.');
     sample.text=raw.text;
    }else{
     if(typeof raw.data!=='string'||!raw.data.length||raw.data.length>Math.ceil(8*1024*1024/3)*4)throw Error('Invalid media sample.');
     const bytes=Uint8Array.from(atob(raw.data),c=>c.charCodeAt(0));
     if(!bytes.length||bytes.length>8*1024*1024)throw Error('Invalid media size.');
     if(kind==='speech'){
      if(typeof raw.text!=='string'||!raw.text.trim()||raw.text.length>500||typeof raw.speaker!=='string'||!/^[A-Za-z0-9_-]{3,40}$/.test(raw.speaker))throw Error('Invalid transcript or speaker code.');
      sample={...sample,data:raw.data,text:raw.text.trim(),speaker:raw.speaker};
      if(raw.tts_consent===true){if(!ttsConsent||!['mugisha','gasaro'].includes(raw.voice_id))throw Error('Confirm synthetic voice permission and valid voice identity before restoring.');sample.tts_consent=true;sample.voice_id=raw.voice_id;}
     }else{
      if(typeof raw.label!=='string'||!raw.label.trim()||raw.label.length>80)throw Error('Invalid image label.');
      // Older exported bundles may contain PNGs or other formats; normalize before saving.
      const jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
      sample={...sample,data:jpeg?raw.data:await data64(await normalizeImage(new File([bytes],'restored-image',{type:'application/octet-stream'}))),label:raw.label.normalize('NFC').trim()};
     }
    }
    const key=JSON.stringify([sample.text,sample.speaker,sample.label,sample.data]);
    if(!existing.has(key)){existing.add(key);next.push(sample);}
   }
   const merged=[...samples[kind],...next];
   if(merged.length>1000||new Blob([JSON.stringify(merged)]).size>30*1024*1024)throw Error('Restored dataset would exceed 1,000 samples or 30 MB.');
   if(await persistChanges(next.map(sample=>({kind,id:sample.id,sample}))))setNotice(next.length+' samples restored to local recovery storage. Check synchronization status for server confirmation.');
  }catch(e){setNotice(e instanceof Error?e.message:'Bundle restore failed');}
  finally{addingRef.current=false;setAdding(false);}
 }
 async function addFiles(files:FileList|File[],k:Kind,mode:ImageLabelMode='manual'){
  if(!storageReadyRef.current){setNotice('Load your private dataset storage first.');return false;}
  if(!consent){setNotice('Confirm rights and contributor permission before adding data.');return false;}
  if(addingRef.current)return false;addingRef.current=true;setAdding(true);
  try{
   if(k==='speech'&&(!transcript.trim()||transcript.length>500||!/^[A-Za-z0-9_-]{3,40}$/.test(speaker.trim())))throw Error('Enter the exact transcript and an anonymous speaker code.');
   const incoming=Array.from(files);
   const list=k==='vision'?incoming.filter(imageFile):incoming;
   if(!list.length)throw Error('No supported files found. Choose JPEG, PNG or WebP images for Vision Lab.');
   if(k==='speech'&&voiceId!=='asr'&&!ttsConsent)throw Error('Confirm explicit permission for synthetic voice training.');
   if(k==='speech'&&list.length!==1)throw Error('Add one recording at a time, with its exact transcript.');
   const totalBytes=list.reduce((n,f)=>n+f.size,0);
   if(k==='vision'){
    if(list.length>1000||totalBytes>256*1024*1024)throw Error('Select at most 1,000 images / 256 MB at once. Import larger datasets in smaller bundles.');
    if(samples.vision.length+list.length>1000)throw Error('This bundle holds at most 1,000 images. Export it before creating another bundle.');
   }else if(list.length>100||totalBytes>16*1024*1024)throw Error('Add at most 100 files / 16 MB at once.');
   const next:Sample[]=[];
   const existingImages=new Map(samples.vision.filter(s=>s.data).map(s=>[s.data!,s.label]));
   let duplicates=0,skipped=incoming.length-list.length;
   let approximateSize=new Blob([JSON.stringify(samples[k])]).size;
   for(const [i,f] of list.entries()){
    if(!mounted.current)return false;
    if(k==='vision')setImageProgress('Processing '+(i+1)+' / '+list.length+' images…');
    if(!f.size||f.size>(k==='vision'?16:8)*1024*1024)throw Error('File is empty or too large: '+f.name+' (images 16 MB, other files 8 MB).');
    if(k==='text'){
     const raw=await f.text();const docs=f.name.endsWith('.jsonl')?raw.split(/\r?\n/).filter(Boolean).map(l=>{const x=JSON.parse(l);if(typeof x.text!=='string')throw Error('JSONL rows need a text field');return x.text;}):[raw];
     for(const text of docs){if(text.trim().length<80||text.length>200000)throw Error('Each document must contain 80–200,000 characters.');next.push({id:crypto.randomUUID(),name:f.name,text,consent:true});}
    }else if(k==='vision'){
     const assigned=imageLabel(f,mode,label);
     let data:string;
     try{data=await data64(await normalizeImage(f));}catch{throw Error('Cannot decode '+f.name+'. Convert it to JPEG or PNG, or remove it and retry.');}
     if(existingImages.has(data)){if(existingImages.get(data)!==assigned)throw Error('The same image has conflicting labels: '+f.name+'. Review your folders.');duplicates++;continue;}
     existingImages.set(data,assigned);
     const sample:Sample={id:crypto.randomUUID(),name:f.name,sourcePath:f.webkitRelativePath||undefined,consent:true,data,label:assigned};
     approximateSize+=new Blob([JSON.stringify(sample)]).size+1;
     if(approximateSize>30*1024*1024)throw Error('The compressed bundle exceeds 30 MB. Select a smaller folder or export the existing bundle first. No partial import was saved.');
     next.push(sample);
    }else{
     if(!f.type.startsWith('audio/')&&!f.type.startsWith('video/webm'))throw Error('Select audio recordings.');
     next.push({id:crypto.randomUUID(),name:f.name,consent:true,data:await data64(f),text:transcript.trim(),speaker:speaker.trim(),...(voiceId!=='asr'&&ttsConsent?{voice_id:voiceId,tts_consent:true as const}:{})});
    }
   }
   const merged=[...samples[k],...next];
   if(merged.length>1000||new Blob([JSON.stringify(merged)]).size>30*1024*1024)throw Error('This bundle is limited to 1,000 samples / 30 MB.');
   if(!mounted.current)return false;
   if(!await persistChanges(next.map(sample=>({kind:k,id:sample.id,sample}))))return false;
   setNotice(next.length+' sample(s) saved locally; server synchronization is tracked above.'+(duplicates?' '+duplicates+' duplicate images skipped.':'')+(skipped?' '+skipped+' non-image files skipped.':'')+ ' Export an optional backup.');return true;
  }catch(e){setNotice(e instanceof Error?e.message:'Dataset import failed');return false;}finally{addingRef.current=false;setAdding(false);setImageProgress('');}
 }
 async function editImageLabel(sample:Sample){
  const entered=window.prompt('Correct the Kinyarwanda class label for '+sample.name,sample.label??'');
  if(entered===null)return;
  const value=entered.normalize('NFC').trim();
  if(!value||value.length>80){setNotice('A class label must contain 1–80 characters.');return;}
  await persistChanges([{kind:'vision',id:sample.id,sample:{...sample,label:value}}]);
 }
 async function clearImages(){
  if(window.confirm('Delete all these images from your saved account dataset? Export a backup first if needed.'))await persistChanges(samples.vision.map(s=>({kind:'vision',id:s.id,sample:null})));
 }
 async function removeSample(k:Kind,id:string){if(window.confirm('Delete this sample from your saved dataset?'))await persistChanges([{kind:k,id,sample:null}]);}
 function clearRecordingTimers(){if(recordTimer.current)clearInterval(recordTimer.current);if(recordLimit.current)clearTimeout(recordLimit.current);recordTimer.current=null;recordLimit.current=null;}
 function discardRecording(){if(previewRef.current)URL.revokeObjectURL(previewRef.current);previewRef.current='';setPreview('');setPendingAudio(null);setElapsed(0);}
 async function saveRecording(){if(pendingAudio&&await addFiles([pendingAudio],'speech')){discardRecording();advancePrompt(transcript.trim());}}
 async function record(){
  if(recorder.current&&recorder.current.state!=='inactive'){recorder.current.stop();return;}
  if(micPending.current||addingRef.current||pendingAudio)return;
  if(!consent||!transcript.trim()||transcript.length>500||!/^[A-Za-z0-9_-]{3,40}$/.test(speaker.trim())){setNotice('Before recording: enter an anonymous speaker code (e.g. speaker-001), exact transcript, and tick consent.');return;}
  if(!storageReadyRef.current){setNotice('Load private dataset storage before recording.');return;}
  if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined'){setNotice('Microphone recording requires a supported browser on HTTPS. Use Chrome or Edge, or upload audio instead.');return;}
  micPending.current=true;setRequestingMic(true);setNotice('Allow microphone access in your browser.');
  let stream:MediaStream|undefined;
  try{
   stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:false});
   if(!mounted.current){stream.getTracks().forEach(t=>t.stop());return;}
   streamRef.current=stream;
   const mime=['audio/webm;codecs=opus','audio/webm','audio/mp4','audio/ogg;codecs=opus'].find(t=>MediaRecorder.isTypeSupported(t));
   const rec=mime?new MediaRecorder(stream,{mimeType:mime}):new MediaRecorder(stream);
   recorder.current=rec;const chunks:Blob[]=[];let failed=false;let started=0;
   rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
   rec.onerror=()=>{failed=true;clearRecordingTimers();stream?.getTracks().forEach(t=>t.stop());setRecording(false);setNotice('The browser could not record audio. Reconnect your microphone or upload a recording.');};
   rec.onstop=async()=>{
    clearRecordingTimers();stream?.getTracks().forEach(t=>t.stop());streamRef.current=null;recorder.current=null;
    if(!mounted.current)return;setRecording(false);
    const duration=(performance.now()-started)/1000;const type=rec.mimeType||chunks[0]?.type||'audio/webm';
    const extension=type.includes('mp4')?'m4a':type.includes('ogg')?'ogg':'webm';
    const f=new File(chunks,'recording-'+Date.now()+'.'+extension,{type});
    if(failed)return;
    if(!f.size||duration<1){setNotice('Recording is empty or shorter than one second. Try again.');return;}
    if(previewRef.current)URL.revokeObjectURL(previewRef.current);previewRef.current=URL.createObjectURL(f);setPreview(previewRef.current);setPendingAudio(f);
    if(quickCapture&&promptMode!=='custom'&&duration<23.8){if(await addFiles([f],'speech')){discardRecording();advancePrompt(transcript.trim());return;}}
    setNotice('Recording ready. Listen to it, check the exact transcript, then click Save & next.');
   };
   started=performance.now();rec.start(250);setElapsed(0);setRecording(true);setNotice('Recording… speak clearly, then stop.');
   recordTimer.current=setInterval(()=>setElapsed(Math.min(24,Math.floor((performance.now()-started)/1000))),250);
   recordLimit.current=setTimeout(()=>{if(rec.state!=='inactive')rec.stop();},24000);
  }catch(e){stream?.getTracks().forEach(t=>t.stop());clearRecordingTimers();setRecording(false);
   const error=e instanceof DOMException?e.name:'';
   setNotice(error==='NotAllowedError'?'Microphone permission denied. Click the site controls beside the address bar, allow Microphone, then retry.':error==='NotFoundError'?'No microphone detected. Connect or enable a microphone.':error==='NotReadableError'?'Microphone is busy or unavailable. Close other recording apps and retry.':'Microphone could not start. Try Chrome or Edge, or upload audio.');
  }finally{micPending.current=false;setRequestingMic(false);}
 }
 async function importMetrics(f?:File){if(!f)return;try{if(f.size>1024*1024)throw Error('Report exceeds 1 MB');const x=JSON.parse(await f.text());if(!x||typeof x!=='object')throw Error('Expected a JSON report');setReport(x);setNotice('Imported report is displayed locally, not verified live telemetry.');}catch(e){setNotice(e instanceof Error?e.message:'Invalid report');}}
 const connections=[{name:'Bwenge account',icon:ShieldCheck,state:'Admin workspace',detail:'Authenticated access',link:'/'},{name:'GitHub',icon:Github,state:'Pinned training source',detail:'Bwenge.IFA / main',link:'https://github.com/niyibizisteven13-ux/Bwenge.IFA'},{name:'Google Colab',icon:Cpu,state:running.length?'Notebook reporting':'Awaiting notebook',detail:running[0]?.gpu?.name??'GPU is verified inside Colab',link:'https://colab.research.google.com/'},{name:'Google Drive',icon:Database,state:running.length?'Notebook reported after Drive mount':'Authorize in notebook',detail:'IFA-native/bwenge-runs',link:'https://drive.google.com/'}];
 const training=<section className={panel}><div className="flex items-center justify-between"><h2 className="font-semibold">Create training run</h2><span className="text-xs text-slate-500">Kinyarwanda · RW</span></div>
 <div className="mt-4 grid min-w-0 grid-cols-1 gap-2 min-[380px]:grid-cols-3">{kinds.map(k=><button key={k.id} onClick={()=>pick(k.id)} className={'min-w-0 rounded-xl border p-2.5 text-left break-words '+(recipe===k.id?'border-teal-600 bg-teal-50':'border-slate-200 hover:bg-slate-50')}><k.icon size={19}/><span className="mt-2 block text-sm font-semibold">{k.title}</span><span className="text-xs text-slate-500">{k.sub}</span></button>)}</div>
 <label className="mt-4 block text-sm font-medium">Run name<input className={input} value={name} maxLength={80} onChange={e=>setName(e.target.value)}/></label>
 <label className="mt-3 block text-sm font-medium">Dataset<select className={input} value={source} onChange={e=>setSource(e.target.value)}>{recipe==='text'&&<option value="wiki">Collect Kinyarwanda Wikipedia</option>}{recipe==='speech'&&<option value="drive">Existing Drive Voice Studio corpus</option>}<option value="bundle">Upload Studio dataset bundle</option>{recipe==='vision'&&<option value="kaggle">Kaggle image manifest</option>}</select></label>
 {recipe==='text'?<><label className="mt-3 block text-sm font-medium">Architecture<select className={input} value={profile} onChange={e=>setProfile(e.target.value)}><option value="5m">Native Transformer ~5M</option><option value="25m">Native Transformer ~25M</option><option value="100m">Native Transformer ~100M (memory intensive)</option></select></label><div className="mt-3 grid grid-cols-1 gap-3 min-[360px]:grid-cols-2"><label className="text-sm">Optimizer steps<input className={input} type="number" min={100} max={3000} value={steps} onChange={e=>setSteps(Number(e.target.value))}/></label>{source==='wiki'&&<label className="text-sm">Article target<input className={input} type="number" min={100} max={5000} value={articles} onChange={e=>setArticles(Number(e.target.value))}/></label>}<label className="text-sm">Batch size<input className={input} type="number" min={1} max={8} value={batch} onChange={e=>setBatch(Number(e.target.value))}/></label><label className="text-sm">Gradient accumulation<input className={input} type="number" min={1} max={32} value={accum} onChange={e=>setAccum(Number(e.target.value))}/></label></div></>:<label className="mt-3 block text-sm">Epochs<input className={input} type="number" min={1} max={50} value={epochs} onChange={e=>setEpochs(Number(e.target.value))}/></label>}
 {source==='kaggle'&&<div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm">{kaggleManifest?<><p className="break-all font-medium">{kaggleManifest.dataset}</p><p>{Object.keys(kaggleManifest.classes).length} mapped folders · {kaggleManifest.max_per_class??500} images per folder maximum</p></>:<p>Upload the Kaggle manifest in Vision Lab first.</p>}</div>}
 {source==='bundle'&&<p className="mt-3 text-xs text-slate-500">{samples[recipe].length} saved samples. Up to 4 MiB of dataset data is included in the private notebook; larger bundles transfer by file upload.</p>}
 <label className="mt-4 block text-sm font-medium">Compute mode<select className={input} value={computeMode} onChange={e=>setComputeMode(e.target.value as 'colab'|'dedicated')}><option value="colab">Google Colab · interactive notebook</option><option value="dedicated">Dedicated GPU · dashboard training</option></select></label>
 {computeMode==='dedicated'&&<><label className="mt-3 block text-sm">GPU worker<select className={input} value={workerId} onChange={e=>setWorkerId(e.target.value)}><option value="">Select GPU worker</option>{workers.filter(w=>!w.revoked).map(w=><option key={w.id} value={w.id} disabled={!online(w)}>{w.name} · {online(w)?w.gpu?.name??'Online':'Offline'}</option>)}</select></label><p className="mt-2 text-xs text-slate-500">Dedicated mode starts a new native text experiment on a connected machine. Existing Colab weights require a separate compatible import.</p><button className={secondary+' mt-2 w-full'} onClick={()=>changeTab('Compute')}>Manage GPU connections</button></>}
 <button className={primary+' mt-5 w-full'} disabled={busy||(source==='kaggle'&&!kaggleManifest)||(computeMode==='dedicated'&&(!chosenWorker||!online(chosenWorker)||recipe!=='text'||source!=='wiki'))} onClick={()=>void (computeMode==='dedicated'?queueTraining():exportNotebook())}><Play size={17}/>{busy?'Preparing run…':computeMode==='dedicated'?'Start Training':'Create GPU training run'}</button><button className={secondary+' mt-2 w-full'} disabled={busy} onClick={()=>void connectExisting()}><Cpu size={16}/>Connect existing Colab notebook</button><p className="mt-2 text-xs text-slate-500">Registers a report-only experiment and downloads a private scoped credential. Does not grant account access or launch a remote worker.</p>
 <a className={secondary+' mt-2 w-full'} href="https://colab.research.google.com/" target="_blank" rel="noreferrer">Open Colab <ExternalLink size={15}/></a><p className="mt-3 text-xs text-slate-500">Run the generated notebook to start compute. Pause/stop in Colab. Dedicated mode queues supported jobs on an authorized GPU.</p></section>;
 const monitor=<section className={panel}><div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold">Training monitor</h2><p className="text-xs text-slate-500">Notebook reports · refresh every 10 seconds</p></div>{active&&<RunStatus run={active}/>}</div>
 {active?<><select className={input} value={active.id} onChange={e=>setSelected(e.target.value)}>{runs.map(r=><option key={r.id} value={r.id}>{r.name} · {r.id.slice(0,8)}</option>)}</select><div className="mt-4 grid min-w-0 grid-cols-2 gap-2 lg:grid-cols-4">{[['Train loss',latest.loss??latest.train_loss],['Validation loss',latest.eval_loss],['Perplexity',latest.perplexity],['Epoch',latest.epoch],['Parameters',latest.parameters],['Last checkpoint step',latest.checkpoint_step],['Word error rate',latest.wer],['Character error rate',latest.cer],['Kinyarwanda validation loss',latest.eval_rw_loss],['Kinyarwanda baseline loss',latest.base_rw_loss],['Pilot baseline exact match',latest.base_accuracy],['Pilot adapter exact match',latest.adapter_accuracy],['Trainable parameters',latest.trainable_parameters],...(active.profile==='4b-qlora'?[]:[['Image accuracy',latest.accuracy]])].filter(([k,v])=>v!==undefined||k==='Train loss'||k==='Validation loss').map(([k,v])=><div key={String(k)} className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">{k}</p><p className="mt-1 break-words text-base font-semibold tabular-nums sm:text-lg">{typeof v==='number'?(String(k).includes('rate')||k==='Image accuracy'||String(k).includes('exact match')?(v*100).toFixed(1)+'%':String(k)==='Parameters'||String(k)==='Trainable parameters'||String(k)==='Last checkpoint step'?v.toLocaleString():v.toFixed(3)):'—'}</p></div>)}</div>
 {latest.max_steps>0&&<div className="mt-4"><div className="flex justify-between text-xs text-slate-600"><span>Optimizer steps</span><span>{latest.global_step??0} / {latest.max_steps}</span></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-teal-600" style={{width:Math.min(100,100*(latest.global_step??0)/latest.max_steps)+'%'}}/></div></div>}<div className="mt-4 h-56">{points.length?<MetricsChart points={points}/>:<div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 text-sm text-slate-500"><Activity size={25}/><p className="mt-2">Waiting for measured training data</p></div>}</div>
 {active.gpu&&<div className="mt-2 rounded-xl bg-slate-50 p-3"><div className="flex flex-wrap justify-between gap-1 text-xs"><span>{active.gpu.name} · last report</span><span>{active.gpu.memoryUsed.toFixed(2)} / {active.gpu.memoryTotal.toFixed(2)} GiB</span></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full bg-teal-600" style={{width:Math.min(100,Math.max(0,100*active.gpu.memoryUsed/Math.max(1,active.gpu.memoryTotal)))+'%'}}/></div></div>}
 {!active.workerId&&active.recipe==='text'&&active.config&&active.status!=='succeeded'&&(!['running','preparing'].includes(active.status)||Date.now()-Date.parse(active.updatedAt)>180000)&&<button className={secondary+' mt-3'} disabled={busy} onClick={()=>void resumeRun(active)}><Download size={16}/>Recover training notebook</button>}{active.workerId&&active.status==='queued'&&<button className={secondary+' mt-3'} disabled={busy} onClick={()=>void cancelQueued(active)}>Cancel queued job</button>}{!active.workerId&&!active.reportingRevoked&&<button className={secondary+' mt-3'} disabled={busy} onClick={()=>void revokeReporting(active)}>Disconnect reporting</button>}{active.external&&<p className="mt-2 text-xs text-slate-500">External notebook · reported metrics, source and checkpoint location not independently verified.</p>}<p className="mt-3 text-xs text-slate-500">Updated {new Date(active.updatedAt).toLocaleString()} · code {active.codeCommit.slice(0,8)}</p>
 <div className="mt-3 max-h-36 overflow-auto break-words rounded-xl bg-slate-950 p-3 font-mono text-xs text-slate-200">{active.history.slice(-12).map((p,i)=><p key={i}>{new Date(p.at).toLocaleTimeString()} {p.message}</p>)}{!active.history.length&&'No reports yet.'}</div></>:<div className="flex min-h-64 flex-col items-center justify-center text-slate-500"><Cpu size={36}/><p className="mt-3 font-medium">No training runs yet</p><p className="text-sm">Create a run and execute the notebook.</p></div>}</section>;
 const registry=<section className={panel}><div className="flex items-center justify-between"><h2 className="font-semibold">Experiment registry</h2><span className="text-xs text-slate-500">{runs.length} registered · {completed.length} reported complete</span></div><div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs text-slate-500"><tr>{['Run','Modality','Status','Last update','Artifact location'].map(x=><th key={x} className="p-2 font-medium">{x}</th>)}</tr></thead><tbody>{runs.map(r=><tr key={r.id} className="border-t border-slate-100"><td className="p-2"><button className="font-medium text-teal-800 hover:underline" onClick={()=>{setSelected(r.id);setTab('Training');}}>{r.name}</button></td><td className="p-2">{r.recipe==='text'?r.profile:r.recipe}</td><td className="p-2"><RunStatus run={r}/></td><td className="p-2 whitespace-nowrap">{new Date(r.updatedAt).toLocaleString()}</td><td className="p-2 max-w-48 truncate" title={r.drivePath}>{r.drivePath}</td></tr>)}</tbody></table>{!runs.length&&<p className="p-4 text-sm text-slate-500">Your actual runs will appear here.</p>}</div></section>;
 const afriqueNotebook='https://colab.research.google.com/github/niyibizisteven13-ux/Bwenge.IFA/blob/062f09d8adbc98d2c97e02c7cdcfc21d6b228765/notebooks/ifa_afrique_real_training.ipynb';
 const connectedNotebook='https://colab.research.google.com/github/niyibizisteven13-ux/Bwenge.IFA/blob/7ec00f5c2442f2834abc04bd23c53f655d589928/notebooks/ifa_studio_connected.ipynb';
 const colabLoop=<section className={panel}><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-semibold tracking-wider text-teal-700">CONNECTED TRAINING</p><h2 className="mt-1 font-semibold">Studio → Colab → Drive → IFA</h2></div><a className={secondary} href={connectedNotebook} target="_blank" rel="noreferrer">Open connected Colab <ExternalLink size={15}/></a></div><p className="mt-3 text-sm text-slate-600">Download one private connection JSON, upload it in the notebook, and run on a free GPU. Actual reports return here. The candidate stays in Drive until reviewed; the live model is not replaced automatically.</p><div className="mt-4 grid gap-2 sm:grid-cols-3"><button className={primary} disabled={busy||speechLocked||!storageReady} onClick={()=>void connectColabLoop('asr')}>Connect speech recognition · {samples.speech.length} clips</button><button className={secondary} disabled={busy||speechLocked||!storageReady} onClick={()=>void connectColabLoop('tts')}>Connect Mugisha & Gasaro</button><button className={secondary} disabled={busy||speechLocked} onClick={()=>void connectColabLoop('afrique')}>Connect Afrique 4B</button></div><p className="mt-2 text-xs text-slate-500">For the first Afrique run, open the dedicated notebook below. Its default 20-step arithmetic pilot automatically creates a separate train/evaluation split and caches the original weights in your Drive. Switch to reviewed data for grammar and conversation. Audio transcripts are not question-answer data. Voice models require listening tests.</p><a className={primary+" mt-3 inline-flex"} href={afriqueNotebook} target="_blank" rel="noreferrer">Open Afrique GPU trainer <ExternalLink size={15}/></a><a className="mt-3 ml-3 inline-flex text-sm font-medium text-teal-700 underline" href="/IFA">Test currently deployed IFA →</a></section>;
 const dataset=<section className={panel}><div className="flex flex-wrap justify-between gap-2"><div><h2 className="font-semibold">Dataset workspace</h2><p className="text-xs text-slate-500">Private account dataset · automatic saving · import in Colab</p></div><button className={secondary} disabled={!samples[kind].length||adding} onClick={()=>downloadBundle(kind)}><Download size={16}/>Export bundle</button></div>
 <div role="status" className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">{!storageReady?'Storage unavailable / loading':syncing?'Synchronizing…':pendingSaves?'Changes awaiting server confirmation':'Account storage connected'}</p><div className="flex flex-wrap gap-2"><button className={secondary} disabled={syncing||adding||recording||requestingMic||!!pendingAudio} onClick={()=>void (storageReady?syncSavedSamples(storageScope):initializeStorage())}>{storageReady?'Sync now':'Retry loading'}</button><button className={secondary} disabled={!storageReady||syncing||adding||recording||requestingMic||!!pendingAudio||pendingSaves>0} onClick={()=>void initializeStorage()}>Reload saved data</button></div></div><p className="mt-2 text-xs text-slate-600">{storageMessage}</p><p className="mt-1 text-xs text-slate-500">{pendingSaves} pending changes · Confirmed data is stored in your Bwenge account, not Google Drive. Local recovery is device-specific.</p></div>
 <div className="my-4 flex flex-wrap gap-2">{kinds.map(k=><button key={k.id} disabled={speechLocked} onClick={()=>setKind(k.id)} className={secondary+(kind===k.id?' !border-teal-600 !bg-teal-50':'')}>{k.title} · {samples[k.id].length}</button>)}</div>
 {kind==='speech'&&<><div className="grid gap-3 sm:grid-cols-2"><label className="text-sm">Anonymous speaker code<input className={input} disabled={speechLocked} value={speaker} onChange={e=>changeSpeaker(e.target.value)} placeholder="speaker-001"/></label><label className="text-sm">Recording mode<select className={input} disabled={speechLocked} value={promptMode} onChange={e=>changePromptMode(e.target.value as PromptMode)}><option value="foundations">Foundations · vowels and syllables</option><option value="words">Guided Kinyarwanda words</option><option value="sentences">Guided Kinyarwanda sentences</option><option value="custom">Custom transcript</option></select></label></div>
 <div className="mt-3 rounded-xl border border-slate-200 p-3"><label className="block text-sm font-medium">Voice training purpose<select className={input} disabled={speechLocked} value={voiceId} onChange={e=>{setVoiceId(e.target.value as 'asr'|'mugisha'|'gasaro');setTtsConsent(false);}}><option value="asr">Speech recognition only</option><option value="mugisha">Mugisha — designated speaker</option><option value="gasaro">Gasaro — designated speaker</option></select></label><label className="mt-2 flex items-start gap-2 text-sm"><input type="checkbox" disabled={speechLocked} checked={ttsConsent} onChange={e=>setTtsConsent(e.target.checked)}/>I have the speaker's explicit permission to train and generate a synthetic voice.</label><p className="mt-2 text-xs text-slate-500">Use one stable, consenting speaker for each voice. Export the speech bundle and use the multimodal notebook in Playground to train synthesis.</p></div>
 {promptMode==='custom'?<label className="mt-3 block text-sm">Exact transcript<textarea className={input} disabled={recording||requestingMic||adding} value={transcript} onChange={e=>setTranscript(e.target.value)} rows={2}/></label>:<div className="mt-4 rounded-2xl border border-teal-100 bg-teal-50 p-4 sm:p-6"><div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-teal-800"><span>IFA · Kinyarwanda voice collection</span><span>{doneCount} / {bank.length} recorded</span></div><div className="mt-3 h-1.5 overflow-hidden rounded-full bg-teal-100"><div className="h-full rounded-full bg-teal-600" style={{width:100*doneCount/Math.max(1,bank.length)+'%'}}/></div><div aria-live="polite" className="my-5 text-center"><p className="text-sm text-teal-800">{transcript?'Soma iri jambo cyangwa iyi nteruro':'Byarangiye!'}</p><p lang="rw" className="mt-2 break-words text-3xl font-bold text-slate-900 sm:text-4xl">{transcript||'All prompts recorded'}</p><p className="mt-2 text-xs text-slate-600">Read exactly what is shown. The transcript is assigned automatically.</p></div><div className="flex flex-wrap items-center justify-between gap-2"><button className={secondary} disabled={speechLocked||!transcript} onClick={()=>advancePrompt()}>Skip prompt <ChevronRight size={16}/></button><label className="flex items-center gap-2 text-sm text-teal-900"><input type="checkbox" disabled={speechLocked} checked={quickCapture} onChange={e=>setQuickCapture(e.target.checked)}/>Quick save & next</label></div><p className="mt-2 text-xs text-slate-600">Quick mode saves when you stop a valid recording; otherwise review playback and save before continuing. Skip does not count as recorded.</p></div>}</>}
 {kind==='vision'&&<div className="mb-4 rounded-xl border border-slate-200 p-4"><h3 className="font-semibold">Kaggle image dataset</h3><p className="mt-1 text-xs text-slate-500">Upload a small JSON manifest; Colab downloads the actual image dataset using KaggleHub. No Kaggle credentials should appear in this file.</p><input aria-label="Kaggle image manifest" type="file" accept=".json,application/json" className="mt-3 block w-full text-sm" disabled={adding} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void importKaggleManifest(f);}}/><button className={secondary+' mt-3'} onClick={()=>saveFile({kind:'kaggle-vision',dataset:'owner/dataset/versions/1',rights_confirmed:false,license_note:'Replace with reviewed license and usage permissions',classes:{'train/cows':'inka','train/books':'igitabo'},max_per_class:500},'IFA-kaggle-manifest-template.json')}>Download JSON template</button>{kaggleManifest&&<div className="mt-3"><p className="break-all text-sm font-semibold">{kaggleManifest.dataset}</p><div className="mt-2 max-h-44 overflow-auto text-xs">{Object.entries(kaggleManifest.classes).map(([f,l])=><p key={f}>{f} → {l}</p>)}</div><button className={primary+' mt-3'} onClick={()=>{pick('vision');setSource('kaggle');setTab('Training');}}>Train Kaggle dataset <ChevronRight size={16}/></button></div>}<p className="mt-2 text-xs text-slate-500">Keep a copy of the manifest; this selector is local until the training notebook is generated. Folder mapping is required; generic Kaggle API credential JSON is not a dataset manifest.</p></div>}
 {kind==='vision'&&<><div className="rounded-xl border border-teal-100 bg-teal-50 p-4"><h3 className="font-semibold text-teal-900">Import labeled images</h3><p className="mt-1 text-xs text-teal-800">Select a whole folder or individual images. Folder and file names are used as proposed class labels, not AI translations.</p><label className="mt-3 block text-sm">Label source<select className={input} disabled={adding} value={imageLabelMode} onChange={e=>setImageLabelMode(e.target.value as ImageLabelMode)}><option value="folder">Parent folder name (recommended)</option><option value="filename">Image filename without extension</option><option value="manual">One class label for all selected images</option></select></label><label className="mt-3 block text-sm">Class label in Kinyarwanda {imageLabelMode==='folder'?'(fallback for individual files)':imageLabelMode==='filename'?'(not used in filename mode)':''}<input className={input} disabled={adding||imageLabelMode==='filename'} value={label} onChange={e=>setLabel(e.target.value)} placeholder="e.g. igitabo"/></label><p className="mt-2 text-xs text-slate-600">Example: dataset/inka/cow-01.jpg → inka. dataset/igitabo/book-01.jpg → igitabo. For a flat folder, the selected folder name becomes the class. Review all labels before training.</p></div><div className="mt-3 flex flex-wrap gap-2">{Array.from(new Set(samples.vision.map(s=>s.label))).map(l=><button key={l} disabled={adding} className={secondary} onClick={()=>{setLabel(l??'');setImageLabelMode('manual');}}>{l} · {samples.vision.filter(s=>s.label===l).length}</button>)}</div></>}
 <label className="my-4 flex items-start gap-2 text-sm"><input type="checkbox" checked={consent} disabled={adding||(kind==='speech'&&speechLocked)} onChange={e=>setConsent(e.target.checked)} className="mt-1"/>I have the rights and speaker permission to use these samples for model training.</label>
 <div className="mb-4 rounded-xl border border-slate-200 p-3"><label className="block text-sm font-semibold">Restore a previously exported {kind==='speech'?'voice':kind==='vision'?'image':'text'} bundle<input type="file" accept=".json,application/json" className="mt-2 block w-full min-w-0 text-sm" disabled={!storageReady||speechLocked||!consent} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void restoreBundle(file);}}/></label><p className="mt-2 text-xs text-slate-500">Imports an IFA dataset backup without overwriting your saved samples. Confirm permission above first.</p></div>
 <div className="rounded-xl border border-dashed border-slate-300 p-5"><label className="block text-sm font-semibold">{kind==='text'?'Upload .txt or JSONL documents':kind==='speech'?'Upload audio with its transcript':'Upload labeled images'}<input className="mt-3 block w-full min-w-0 max-w-full text-sm" type="file" disabled={!storageReady||recording||requestingMic||adding||(kind==='speech'&&!!pendingAudio)} multiple={kind!=='speech'} accept={kind==='text'?'.txt,.jsonl':kind==='speech'?'audio/*,video/webm':'image/*'} onChange={e=>{if(e.target.files){const selected=Array.from(e.target.files);void addFiles(selected,kind,kind==='vision'?imageLabelMode:'manual').then(ok=>{if(ok&&kind==='speech')advancePrompt(transcript.trim());});}e.target.value='';}}/></label>{kind==='vision'&&<><div className="mt-4 border-t border-slate-200 pt-4"><label className="block text-sm font-semibold">Upload an entire image folder<input type="file" multiple ref={node=>{if(node)node.setAttribute('webkitdirectory','');}} className="mt-3 block w-full min-w-0 max-w-full text-sm" disabled={!storageReady||adding||!consent} onChange={e=>{const selected=Array.from(e.target.files??[]);e.target.value='';if(selected.length)void addFiles(selected,'vision',imageLabelMode);}}/></label><p className="mt-2 text-xs text-slate-500">Includes subfolders; non-image files are skipped. If your browser does not offer folder selection, use the individual image picker above. Images are resized to 512 px locally.</p></div>{imageProgress&&<p role="status" className="mt-3 text-sm font-medium text-teal-800">{imageProgress}</p>}</>}{kind==='speech'&&<><p className="mt-3 text-xs text-slate-600">Allow browser microphone access. Record 1–24 seconds, then preview and save.</p><button className={primary+' mt-4'} disabled={!storageReady||requestingMic||adding||!!pendingAudio||!transcript.trim()||!consent||!/^[A-Za-z0-9_-]{3,40}$/.test(speaker.trim())} onClick={()=>void record()}>{recording?<Square size={16}/>:<Mic size={16}/>} {requestingMic?'Waiting for microphone…':recording?(quickCapture&&promptMode!=='custom'?'Stop & save · ':'Stop recording · ')+elapsed+'s':'Record voice'}</button>{preview&&<><audio className="mt-3 w-full" controls src={preview}/><div className="mt-3 flex flex-wrap gap-2"><button className={primary} disabled={!storageReady||adding||!consent} onClick={()=>void saveRecording()}>{promptMode==='custom'?'Add recording to dataset':'Save & next'}</button><button className={secondary} disabled={adding} onClick={discardRecording}>Discard / record again</button></div></>}</>}</div>
 <p className="mt-3 text-xs text-slate-500">{kind==='text'?'Minimum 20 distinct documents, each at least 80 characters.':kind==='speech'?'Smoke test: 30 unique recordings from at least 3 speakers; 1–25 seconds each.':'Smoke test: at least 2 labels, 5 distinct images each. This trains a classifier, not a general multimodal model.'}</p>
 {kind==='vision'&&samples.vision.length>0&&<div className="mt-4 flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Review {samples.vision.length} images · {new Set(samples.vision.map(s=>s.label)).size} classes</h3><button className={secondary} disabled={!storageReady||adding} onClick={()=>void clearImages()}>Delete saved images</button></div>}<div className="mt-4 max-h-96 overflow-auto">{samples[kind].map(s=><div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 py-2" key={s.id}>{kind==='vision'&&s.data&&<img className="h-14 w-14 shrink-0 rounded-md object-cover" alt={s.label??'Staged image'} src={'data:image/jpeg;base64,'+s.data}/>}<div className="min-w-0 flex-1"><p className="truncate text-sm font-medium" title={s.sourcePath??s.name}>{s.name}</p><p className="truncate text-xs text-slate-500">{s.label??s.text}</p>{kind==='vision'&&s.sourcePath&&<p className="truncate text-xs text-slate-400" title={s.sourcePath}>{s.sourcePath}</p>}</div>{kind==='vision'&&<button className={secondary} disabled={!storageReady||adding} onClick={()=>void editImageLabel(s)}>Edit label</button>}<button aria-label={'Remove '+s.name} disabled={!storageReady||speechLocked} className="min-h-11 min-w-11 shrink-0 p-2 text-slate-500 hover:text-red-600" onClick={()=>void removeSample(kind,s.id)}><Trash2 size={16}/></button></div>)}</div>
 <button className={secondary+' mt-3'} disabled={adding||recording||requestingMic||!!pendingAudio} onClick={()=>{pick(kind);setSource('bundle');setTab('Training');}}>Use in training <ChevronRight size={16}/></button></section>;
 return <main className="flex h-[var(--app-h,100dvh)] min-h-0 w-full flex-col overflow-hidden bg-[#f4f7fb] text-slate-900 lg:flex-row"><aside className="shrink-0 bg-[#101c31] text-slate-200 lg:h-full lg:w-60 lg:overflow-y-auto"><div className="flex min-w-0 items-center gap-2 px-3 py-2 sm:gap-3 sm:px-5 lg:py-5"><div className="shrink-0 rounded-xl bg-teal-600 p-2 text-white"><Brain size={23}/></div><div className="min-w-0 flex-1"><p className="font-semibold text-white">IFA Studio</p><p className="hidden text-xs text-slate-400 sm:block">Bwenge · AI research</p></div><label className="min-w-0 max-w-[55%] lg:hidden"><span className="sr-only">Navigate IFA Studio</span><select aria-label="Navigate IFA Studio" className="min-h-11 w-full min-w-0 rounded-lg border border-slate-500 bg-[#101c31] px-2 text-sm text-white" value={tab} onChange={e=>changeTab(e.target.value)}>{nav.map(n=><option key={n.id} value={n.id}>{n.id}</option>)}</select></label></div><nav aria-label="IFA Studio navigation" className="hidden px-3 pb-3 lg:block lg:space-y-1">{nav.map(n=><button key={n.id} aria-current={tab===n.id?'page':undefined} onClick={()=>changeTab(n.id)} className={'flex shrink-0 items-center gap-3 rounded-lg px-3 py-2.5 text-sm lg:w-full '+(tab===n.id?'bg-teal-700 text-white':'hover:bg-white/10')}><n.icon size={18}/>{n.id}</button>)}</nav><div className="hidden px-5 py-8 text-xs text-slate-400 lg:block"><p className="font-semibold text-slate-200">IFA / Rwanda</p><p className="mt-2">Kinyarwanda-first research</p><a className="mt-4 block underline" href="/">Back to Bwenge.space</a></div></aside>
 <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"><header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2 sm:px-5 sm:py-3"><div className="min-w-0"><p className="hidden text-xs text-slate-500 sm:block">Research workspace / {tab}</p><h1 className="text-lg font-semibold sm:text-xl">{tab}</h1><a href="/IFA" className="mt-1 inline-flex text-sm font-medium text-teal-700 underline">Open IFA chat →</a></div><div className="flex min-w-0 flex-wrap items-center gap-2"><button className={secondary} aria-label="Connect existing Colab notebook" title="Connect existing Colab notebook" disabled={busy} onClick={()=>void connectExisting()}><Cpu size={16} className="shrink-0"/><span className="sm:hidden">Connect</span><span className="hidden sm:inline">Connect existing Colab notebook</span></button><span title="Administrator" aria-label="Administrator" className="flex shrink-0 items-center gap-2 rounded-full bg-teal-50 p-2 text-xs font-semibold text-teal-800 sm:px-3"><ShieldCheck size={16}/><span className="hidden sm:inline">Administrator</span></span></div></header>
 <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain" tabIndex={0} role="region" aria-label="IFA Studio workspace"><div className="mx-auto min-w-0 w-full max-w-[1600px] space-y-4 p-3 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:space-y-5 sm:p-4 sm:pb-12 lg:p-6 lg:pb-12">
 {(tab==='Overview'||tab==='Compute'||tab==='Integrations')&&<><section className="rounded-2xl bg-gradient-to-r from-[#112341] via-[#134765] to-teal-700 p-4 text-white sm:p-6"><p className="text-xs font-medium tracking-widest text-teal-200">NATIVE INTELLIGENCE / RW</p><h2 className="mt-2 text-2xl font-semibold sm:text-3xl">Build intelligence in Kinyarwanda.</h2><div className="mt-5 grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:gap-8">{[['Active reports',running.length],['Registered runs',runs.length],['Reported complete',completed.length],['Saved samples',Object.values(samples).reduce((n,s)=>n+s.length,0)]].map(([k,v])=><div key={k}><p className="break-words text-xl font-semibold sm:text-2xl">{v}</p><p className="text-xs text-slate-200">{k}</p></div>)}</div></section><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{connections.map(c=><a key={c.name} href={c.link} target={c.link==='/'?undefined:'_blank'} rel="noreferrer" className={panel+' hover:border-teal-400'}><div className="flex items-center justify-between"><c.icon size={22}/><ExternalLink size={14} className="text-slate-400"/></div><p className="mt-3 font-semibold">{c.name}</p><p className="mt-1 text-xs font-medium text-teal-800">{c.state}</p><p className="mt-2 text-xs text-slate-500">{c.detail}</p></a>)}</div></>}
 {fetchError&&<p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{fetchError}. Showing last received data.</p>}
 {notice&&<div role="status" className="flex min-w-0 items-start justify-between gap-2 break-words rounded-xl border border-teal-200 bg-teal-50 p-3 text-sm text-teal-900">{notice}<button onClick={()=>setNotice('')} aria-label="Dismiss">×</button></div>}
 {(tab==='Overview'||tab==='Training')&&<><div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-[360px_minmax(0,1fr)]">{training}{monitor}</div>{registry}</>}
 {tab==='Datasets'&&<IfaPublicDataset/>}
 {(tab==='Training'||tab==='Voice Lab'||tab==='Models'||tab==='Overview')&&colabLoop}
 {(tab==='Datasets'||tab==='Voice Lab'||tab==='Vision Lab')&&dataset}
 {tab==='Playground'&&<IfaPlayground/>}
 {tab==='Models'&&<>{registry}<section className={panel}><h2 className="font-semibold">Import existing evaluation</h2><p className="mt-2 text-sm text-slate-500">Read a saved metrics JSON locally, including previous IFA experiments.</p><input className="mt-4 block max-w-full text-sm" type="file" accept=".json" onChange={e=>void importMetrics(e.target.files?.[0])}/>{report!==null&&<pre className="mt-3 max-h-80 overflow-auto rounded-lg bg-slate-950 p-4 text-xs text-white">{JSON.stringify(report,null,2)}</pre>}</section></>}
 {(tab==='Compute'||tab==='Integrations')&&<section className={panel}><h2 className="font-semibold">Compute connection</h2><p className="mt-2 text-sm text-slate-600">Free Colab runs from its notebook. Drive access is granted there by the Google account owner. The notebook posts scoped progress reports; it cannot receive arbitrary commands from this website. Dedicated GPU workers can be paired below. Direct Drive OAuth is not configured.</p><button className={primary+' mt-4'} onClick={()=>setTab('Training')}>Configure a run</button></section>}
 {(tab==='Compute'||tab==='Integrations')&&<section className={panel}><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold">Dedicated GPU workers</h2><p className="text-xs text-slate-500">Authorize once; launch supported jobs from the dashboard.</p></div><button className={primary} disabled={busy} onClick={()=>void pairWorker()}><Cpu size={16}/>Register GPU worker</button></div>
 {workerError&&<p className="mt-3 text-sm text-amber-700">{workerError}</p>}
 <p className="mt-4 text-sm text-slate-600">Run the dedicated worker script on a machine you control with CUDA and persistent storage. Not for free managed Colab. A mounted Drive or other storage must be separately configured.</p>
 <a href="https://github.com/niyibizisteven13-ux/Bwenge.IFA/blob/main/scripts/studio_dedicated_worker.py" target="_blank" rel="noreferrer" className="mt-3 inline-flex text-sm text-teal-800 underline">Worker source and setup <ExternalLink size={14}/></a>
 {workers.map(w=><div key={w.id} className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3"><div><p className="font-semibold">{w.name}</p><p className="text-xs text-slate-500">{w.revoked?'Revoked':online(w)?'Online · '+w.gpu?.name:'Offline'} · {w.lastSeen?new Date(w.lastSeen).toLocaleString():'No heartbeat yet'}</p></div><div className="flex gap-2"><button className={secondary} disabled={!online(w)} onClick={()=>{setWorkerId(w.id);setComputeMode('dedicated');setTab('Training');}}>Use GPU</button><button className={secondary} disabled={busy||w.revoked} onClick={()=>void revokeWorker(w)}>Revoke</button></div></div>)}
 {!workers.length&&<p className="mt-4 text-sm text-slate-500">No dedicated workers registered.</p>}</section>}
 </div></div></div></main>;
}
