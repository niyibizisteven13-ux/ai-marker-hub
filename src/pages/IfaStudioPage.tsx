import React,{useState,useEffect,useRef} from 'react';
import {authFetch} from '../utils/authFetch';
import {Brain,Cpu,Mic,Image,Database,Github,Download,ExternalLink,ShieldCheck,FileText,LayoutDashboard,Play,Box,Activity,Trash2,Square,ChevronRight} from 'lucide-react';


type Kind='text'|'speech'|'vision';
type Sample={id:string;name:string;consent:true;text?:string;speaker?:string;label?:string;data?:string};
type Point={at:string;message:string;metrics:Record<string,number>};
type Worker={id:string;name:string;lastSeen:string|null;expiresAt:number;revoked:boolean;slot:string|null;gpu?:{name:string;memoryUsed:number;memoryTotal:number}};
type Run={workerId?:string;external?:boolean;reportingRevoked?:boolean;id:string;name:string;recipe:Kind;profile:string;status:string;createdAt:string;updatedAt:string;history:Point[];codeCommit:string;drivePath:string;config?:Record<string,unknown>;gpu?:{name:string;memoryUsed:number;memoryTotal:number}|null};
const kinds=[{id:'text' as const,title:'Language',sub:'Native language model',icon:FileText},{id:'speech' as const,title:'Voice',sub:'Speech recognition',icon:Mic},{id:'vision' as const,title:'Vision',sub:'Image classifier',icon:Image}];
const nav=[{id:'Overview',icon:LayoutDashboard},{id:'Training',icon:Play},{id:'Datasets',icon:Database},{id:'Voice Lab',icon:Mic},{id:'Vision Lab',icon:Image},{id:'Models',icon:Box},{id:'Compute',icon:Cpu},{id:'Integrations',icon:Github}];
const panel='rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm';
const input='mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500';
const secondary='inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-40';
const primary='inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-40';
function saveFile(value:unknown,name:string){const u=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json'}));const a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
function data64(file:Blob){return new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=()=>reject(new Error('Could not read file'));r.readAsDataURL(file);});}
const prompts=['Muraho, amakuru yawe?','Uyu munsi ni umunsi mwiza.','Niga ku ishuri.','Ubuhinzi bufite akamaro mu bukungu.','Twubake igihugu cyacu dufatanyije.'];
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
 const [samples,setSamples]=useState<Record<Kind,Sample[]>>({text:[],speech:[],vision:[]}),[kind,setKind]=useState<Kind>('text'),[transcript,setTranscript]=useState(prompts[0]),[speaker,setSpeaker]=useState(''),[label,setLabel]=useState(''),[consent,setConsent]=useState(false),[recording,setRecording]=useState(false),[preview,setPreview]=useState('');
 const [workers,setWorkers]=useState<Worker[]>([]),[workerId,setWorkerId]=useState(''),[computeMode,setComputeMode]=useState<'colab'|'dedicated'>('colab'),[workerError,setWorkerError]=useState('');
 useEffect(()=>{let alive=true,loading=false;const poll=async()=>{if(loading)return;loading=true;try{const r=await authFetch('/api/ifa/workers');if(!r.ok)throw Error('Dedicated worker registry unavailable');const data=await r.json();if(alive){setWorkers(data);setWorkerError('');}}catch(e){if(alive)setWorkerError(e instanceof Error?e.message:'Worker registry unavailable');}finally{loading=false;}};void poll();const timer=setInterval(poll,10000);return()=>{alive=false;clearInterval(timer);};},[]);
 const online=(w:Worker)=>!w.revoked&&w.expiresAt>Date.now()&&!!w.lastSeen&&Date.now()-Date.parse(w.lastSeen)<60000;
 const chosenWorker=workers.find(w=>w.id===workerId);
 const recorder=useRef<MediaRecorder|null>(null),streamRef=useRef<MediaStream|null>(null),previewRef=useRef('');
 useEffect(()=>{let alive=true;let loading=false;const poll=async()=>{if(loading)return;loading=true;try{const r=await authFetch('/api/ifa/runs');if(!r.ok)throw Error('Run registry unavailable');const data=await r.json();if(alive){setRuns(data);setFetchError('');}}catch(e){if(alive)setFetchError(e instanceof Error?e.message:'Connection unavailable');}finally{loading=false;}};void poll();const timer=setInterval(poll,10000);return()=>{alive=false;clearInterval(timer);};},[]);
 useEffect(()=>()=>{if(recorder.current){recorder.current.onstop=null;if(recorder.current.state!=='inactive')recorder.current.stop();}streamRef.current?.getTracks().forEach(t=>t.stop());if(previewRef.current)URL.revokeObjectURL(previewRef.current);},[]);
 const active=runs.find(r=>r.id===selected)??runs[0];
 const completed=runs.filter(r=>r.status==='succeeded'),running=runs.filter(r=>['running','preparing'].includes(r.status)&&Date.now()-Date.parse(r.updatedAt)<120000);
 const points=(active?.history??[]).filter(p=>Object.keys(p.metrics).length).map((p,i)=>({index:p.metrics.global_step??p.metrics.epoch??i+1,...p.metrics}));
 const latest=Object.assign({},...points) as Record<string,number>;
 function pick(k:Kind){setRecipe(k);setSource(k==='text'?'wiki':k==='speech'?'drive':'bundle');}
 function changeTab(t:string){setTab(t);if(t==='Voice Lab')setKind('speech');if(t==='Vision Lab')setKind('vision');if(t==='Datasets')setKind('text');}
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
  if(!window.confirm('Run this new training experiment on your authorized dedicated GPU? Existing Colab weights are not imported by this recipe.'))return;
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
   const staged=source==='bundle'&&samples[recipe].length?{kind:recipe,samples:samples[recipe].map(({id,name,...sample})=>sample)}:undefined;
   const embedded=staged&&new Blob([JSON.stringify(staged)]).size<=4*1024*1024?staged:undefined;
   if(embedded&&!window.confirm('This private notebook will contain the staged training samples. Keep it private in your Google account. Continue?'))return;
   if(staged&&!embedded)downloadBundle(recipe);
   const r=await authFetch('/api/ifa/notebook',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({recipe,source,profile,name,steps,articles,epochs,batch,accum,bundle:embedded})});
   if(!r.ok){const b=await r.json().catch(()=>({}));throw Error(b.error??'Notebook export failed');}
   const id=r.headers.get('X-IFA-Run');if(id)setSelected(id);
   const u=URL.createObjectURL(await r.blob());const a=document.createElement('a');a.href=u;a.download='IFA-'+(id??'training')+'.ipynb';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);
   setNotice('Training run registered. Open the notebook in Colab, select GPU and Run all. Keep this dashboard open for actual reports. Small staged datasets travel inside the private notebook; larger bundles must be uploaded when prompted. Do not share notebooks: they may contain private samples and a scoped reporting token.');
   setTab('Training');
  }catch(e){setNotice(e instanceof Error?e.message:'Export failed');}finally{setBusy(false);}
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
 function downloadBundle(k:Kind){saveFile({kind:k,samples:samples[k].map(({id,name,...s})=>s)},'IFA-'+k+'-dataset.json');}
 async function addFiles(files:FileList|File[],k:Kind){
  if(!consent){setNotice('Confirm rights and contributor permission before adding data.');return;}
  try{
   if(k==='speech'&&(!transcript.trim()||transcript.length>500||!/^[A-Za-z0-9_-]{3,40}$/.test(speaker.trim())))throw Error('Enter the exact transcript and an anonymous speaker code.');
   if(k==='vision'&&(!label.trim()||label.length>80))throw Error('Enter an image class label.');
   const list=Array.from(files);
   if(k==='speech'&&list.length!==1)throw Error('Add one recording at a time, with its exact transcript.');
   if(list.length>100||list.reduce((n,f)=>n+f.size,0)>16*1024*1024)throw Error('Add at most 100 files / 16 MB at once.');
   const next:Sample[]=[];
   for(const f of list){
    if(!f.size||f.size>8*1024*1024)throw Error('Each file must be 1 byte–8 MB.');
    if(k==='text'){
     const raw=await f.text();const docs=f.name.endsWith('.jsonl')?raw.split(/\r?\n/).filter(Boolean).map(l=>{const x=JSON.parse(l);if(typeof x.text!=='string')throw Error('JSONL rows need a text field');return x.text;}):[raw];
     for(const text of docs){if(text.trim().length<80||text.length>200000)throw Error('Each document must contain 80–200,000 characters.');next.push({id:crypto.randomUUID(),name:f.name,text,consent:true});}
    }else{
     if(k==='vision'&&!f.type.startsWith('image/'))throw Error('Select images.');
     if(k==='speech'&&!f.type.startsWith('audio/')&&!f.type.startsWith('video/webm'))throw Error('Select audio recordings.');
     next.push({id:crypto.randomUUID(),name:f.name,consent:true,data:await data64(f),...(k==='speech'?{text:transcript.trim(),speaker:speaker.trim()}:{label:label.trim()})});
    }
   }
   const merged=[...samples[k],...next];
   if(merged.length>1000||new Blob([JSON.stringify(merged)]).size>30*1024*1024)throw Error('This bundle is limited to 1,000 samples / 30 MB.');
   setSamples(old=>({...old,[k]:merged}));setNotice(next.length+' sample(s) added. Export the bundle to retain them after closing this page.');
  }catch(e){setNotice(e instanceof Error?e.message:'Dataset import failed');}
 }
 async function record(){
  if(recording){recorder.current?.stop();return;}
  if(!consent||!transcript.trim()||!/^[A-Za-z0-9_-]{3,40}$/.test(speaker.trim())){setNotice('Enter speaker code and transcript and confirm consent first.');return;}
  try{
   const stream=await navigator.mediaDevices.getUserMedia({audio:true});streamRef.current=stream;
   const rec=new MediaRecorder(stream);recorder.current=rec;const chunks:Blob[]=[];
   rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
   rec.onstop=()=>{stream.getTracks().forEach(t=>t.stop());setRecording(false);const f=new File(chunks,'recording-'+Date.now()+'.webm',{type:rec.mimeType||'audio/webm'});if(previewRef.current)URL.revokeObjectURL(previewRef.current);previewRef.current=URL.createObjectURL(f);setPreview(previewRef.current);void addFiles([f],'speech');};
   rec.start();setRecording(true);setTimeout(()=>{if(rec.state==='recording')rec.stop();},25000);
  }catch(e){streamRef.current?.getTracks().forEach(t=>t.stop());setNotice('Microphone unavailable or permission denied. You can upload audio instead.');}
 }
 async function importMetrics(f?:File){if(!f)return;try{if(f.size>1024*1024)throw Error('Report exceeds 1 MB');const x=JSON.parse(await f.text());if(!x||typeof x!=='object')throw Error('Expected a JSON report');setReport(x);setNotice('Imported report is displayed locally, not verified live telemetry.');}catch(e){setNotice(e instanceof Error?e.message:'Invalid report');}}
 const connections=[{name:'Bwenge account',icon:ShieldCheck,state:'Admin workspace',detail:'Authenticated access',link:'/'},{name:'GitHub',icon:Github,state:'Pinned training source',detail:'Bwenge.IFA / main',link:'https://github.com/niyibizisteven13-ux/Bwenge.IFA'},{name:'Google Colab',icon:Cpu,state:running.length?'Notebook reporting':'Awaiting notebook',detail:running[0]?.gpu?.name??'GPU is verified inside Colab',link:'https://colab.research.google.com/'},{name:'Google Drive',icon:Database,state:running.length?'Notebook reported after Drive mount':'Authorize in notebook',detail:'IFA-native/bwenge-runs',link:'https://drive.google.com/'}];
 const training=<section className={panel}><div className="flex items-center justify-between"><h2 className="font-semibold">Create training run</h2><span className="text-xs text-slate-500">Kinyarwanda · RW</span></div>
 <div className="mt-4 grid grid-cols-3 gap-2">{kinds.map(k=><button key={k.id} onClick={()=>pick(k.id)} className={'rounded-xl border p-3 text-left '+(recipe===k.id?'border-teal-600 bg-teal-50':'border-slate-200 hover:bg-slate-50')}><k.icon size={19}/><span className="mt-2 block text-sm font-semibold">{k.title}</span><span className="text-xs text-slate-500">{k.sub}</span></button>)}</div>
 <label className="mt-4 block text-sm font-medium">Run name<input className={input} value={name} maxLength={80} onChange={e=>setName(e.target.value)}/></label>
 <label className="mt-3 block text-sm font-medium">Dataset<select className={input} value={source} onChange={e=>setSource(e.target.value)}>{recipe==='text'&&<option value="wiki">Collect Kinyarwanda Wikipedia</option>}{recipe==='speech'&&<option value="drive">Existing Drive Voice Studio corpus</option>}<option value="bundle">Upload Studio dataset bundle</option></select></label>
 {recipe==='text'?<><label className="mt-3 block text-sm font-medium">Architecture<select className={input} value={profile} onChange={e=>setProfile(e.target.value)}><option value="5m">Native Transformer ~5M</option><option value="25m">Native Transformer ~25M</option><option value="100m">Native Transformer ~100M (memory intensive)</option></select></label><div className="mt-3 grid grid-cols-2 gap-3"><label className="text-sm">Optimizer steps<input className={input} type="number" min={100} max={3000} value={steps} onChange={e=>setSteps(Number(e.target.value))}/></label>{source==='wiki'&&<label className="text-sm">Article target<input className={input} type="number" min={100} max={5000} value={articles} onChange={e=>setArticles(Number(e.target.value))}/></label>}<label className="text-sm">Batch size<input className={input} type="number" min={1} max={8} value={batch} onChange={e=>setBatch(Number(e.target.value))}/></label><label className="text-sm">Gradient accumulation<input className={input} type="number" min={1} max={32} value={accum} onChange={e=>setAccum(Number(e.target.value))}/></label></div></>:<label className="mt-3 block text-sm">Epochs<input className={input} type="number" min={1} max={50} value={epochs} onChange={e=>setEpochs(Number(e.target.value))}/></label>}
 {source==='bundle'&&<p className="mt-3 text-xs text-slate-500">{samples[recipe].length} staged samples. Up to 4 MiB of staged data is included in the private notebook; larger bundles transfer by file upload.</p>}
 <label className="mt-4 block text-sm font-medium">Compute mode<select className={input} value={computeMode} onChange={e=>setComputeMode(e.target.value as 'colab'|'dedicated')}><option value="colab">Google Colab · interactive notebook</option><option value="dedicated">Dedicated GPU · dashboard training</option></select></label>
 {computeMode==='dedicated'&&<><label className="mt-3 block text-sm">GPU worker<select className={input} value={workerId} onChange={e=>setWorkerId(e.target.value)}><option value="">Select GPU worker</option>{workers.filter(w=>!w.revoked).map(w=><option key={w.id} value={w.id} disabled={!online(w)}>{w.name} · {online(w)?w.gpu?.name??'Online':'Offline'}</option>)}</select></label><p className="mt-2 text-xs text-slate-500">Dedicated mode starts a new native text experiment on a connected machine. Existing Colab weights require a separate compatible import.</p><button className={secondary+' mt-2 w-full'} onClick={()=>setTab('Compute')}>Manage GPU connections</button></>}
 <button className={primary+' mt-5 w-full'} disabled={busy||(computeMode==='dedicated'&&(!chosenWorker||!online(chosenWorker)||recipe!=='text'||source!=='wiki'))} onClick={()=>void (computeMode==='dedicated'?queueTraining():exportNotebook())}><Play size={17}/>{busy?'Preparing run…':computeMode==='dedicated'?'Start Training':'Create GPU training run'}</button><button className={secondary+' mt-2 w-full'} disabled={busy} onClick={()=>void connectExisting()}><Cpu size={16}/>Connect existing Colab notebook</button><p className="mt-2 text-xs text-slate-500">Registers a report-only experiment and downloads a private scoped credential. Does not grant account access or launch a remote worker.</p>
 <a className={secondary+' mt-2 w-full'} href="https://colab.research.google.com/" target="_blank" rel="noreferrer">Open Colab <ExternalLink size={15}/></a><p className="mt-3 text-xs text-slate-500">Run the generated notebook to start compute. Pause/stop in Colab. Dedicated mode queues supported jobs on an authorized GPU.</p></section>;
 const monitor=<section className={panel}><div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold">Training monitor</h2><p className="text-xs text-slate-500">Notebook reports · refresh every 10 seconds</p></div>{active&&<RunStatus run={active}/>}</div>
 {active?<><select className={input} value={active.id} onChange={e=>setSelected(e.target.value)}>{runs.map(r=><option key={r.id} value={r.id}>{r.name} · {r.id.slice(0,8)}</option>)}</select><div className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-4">{[['Train loss',latest.loss??latest.train_loss],['Validation loss',latest.eval_loss],['Perplexity',latest.perplexity],['Epoch',latest.epoch],['Parameters',latest.parameters],['Last checkpoint step',latest.checkpoint_step],['Word error rate',latest.wer],['Character error rate',latest.cer],['Image accuracy',latest.accuracy]].filter(([k,v])=>v!==undefined||k==='Train loss'||k==='Validation loss').map(([k,v])=><div key={String(k)} className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">{k}</p><p className="mt-1 text-lg font-semibold tabular-nums">{typeof v==='number'?(String(k).includes('rate')||k==='Image accuracy'?(v*100).toFixed(1)+'%':String(k)==='Parameters'||String(k)==='Last checkpoint step'?v.toLocaleString():v.toFixed(3)):'—'}</p></div>)}</div>
 {latest.max_steps>0&&<div className="mt-4"><div className="flex justify-between text-xs text-slate-600"><span>Optimizer steps</span><span>{latest.global_step??0} / {latest.max_steps}</span></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-teal-600" style={{width:Math.min(100,100*(latest.global_step??0)/latest.max_steps)+'%'}}/></div></div>}<div className="mt-4 h-56">{points.length?<MetricsChart points={points}/>:<div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 text-sm text-slate-500"><Activity size={25}/><p className="mt-2">Waiting for measured training data</p></div>}</div>
 {active.gpu&&<div className="mt-2 rounded-xl bg-slate-50 p-3"><div className="flex justify-between text-xs"><span>{active.gpu.name} · last report</span><span>{active.gpu.memoryUsed.toFixed(2)} / {active.gpu.memoryTotal.toFixed(2)} GiB</span></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full bg-teal-600" style={{width:Math.min(100,Math.max(0,100*active.gpu.memoryUsed/Math.max(1,active.gpu.memoryTotal)))+'%'}}/></div></div>}
 {!active.workerId&&active.recipe==='text'&&active.config&&active.status!=='succeeded'&&(!['running','preparing'].includes(active.status)||Date.now()-Date.parse(active.updatedAt)>180000)&&<button className={secondary+' mt-3'} disabled={busy} onClick={()=>void resumeRun(active)}><Download size={16}/>Recover training notebook</button>}{active.workerId&&active.status==='queued'&&<button className={secondary+' mt-3'} disabled={busy} onClick={()=>void cancelQueued(active)}>Cancel queued job</button>}{!active.workerId&&!active.reportingRevoked&&<button className={secondary+' mt-3'} disabled={busy} onClick={()=>void revokeReporting(active)}>Disconnect reporting</button>}{active.external&&<p className="mt-2 text-xs text-slate-500">External notebook · reported metrics, source and checkpoint location not independently verified.</p>}<p className="mt-3 text-xs text-slate-500">Updated {new Date(active.updatedAt).toLocaleString()} · code {active.codeCommit.slice(0,8)}</p>
 <div className="mt-3 max-h-36 overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-xs text-slate-200">{active.history.slice(-12).map((p,i)=><p key={i}>{new Date(p.at).toLocaleTimeString()} {p.message}</p>)}{!active.history.length&&'No reports yet.'}</div></>:<div className="flex min-h-64 flex-col items-center justify-center text-slate-500"><Cpu size={36}/><p className="mt-3 font-medium">No training runs yet</p><p className="text-sm">Create a run and execute the notebook.</p></div>}</section>;
 const registry=<section className={panel}><div className="flex items-center justify-between"><h2 className="font-semibold">Experiment registry</h2><span className="text-xs text-slate-500">{runs.length} registered · {completed.length} reported complete</span></div><div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs text-slate-500"><tr>{['Run','Modality','Status','Last update','Artifact location'].map(x=><th key={x} className="p-2 font-medium">{x}</th>)}</tr></thead><tbody>{runs.map(r=><tr key={r.id} className="border-t border-slate-100"><td className="p-2"><button className="font-medium text-teal-800 hover:underline" onClick={()=>{setSelected(r.id);setTab('Training');}}>{r.name}</button></td><td className="p-2">{r.recipe==='text'?r.profile:r.recipe}</td><td className="p-2"><RunStatus run={r}/></td><td className="p-2 whitespace-nowrap">{new Date(r.updatedAt).toLocaleString()}</td><td className="p-2 max-w-48 truncate" title={r.drivePath}>{r.drivePath}</td></tr>)}</tbody></table>{!runs.length&&<p className="p-4 text-sm text-slate-500">Your actual runs will appear here.</p>}</div></section>;
 const dataset=<section className={panel}><div className="flex flex-wrap justify-between gap-2"><div><h2 className="font-semibold">Dataset workspace</h2><p className="text-xs text-slate-500">Private browser staging · export to retain · import in Colab</p></div><button className={secondary} disabled={!samples[kind].length} onClick={()=>downloadBundle(kind)}><Download size={16}/>Export bundle</button></div>
 <div className="my-4 flex flex-wrap gap-2">{kinds.map(k=><button key={k.id} onClick={()=>setKind(k.id)} className={secondary+(kind===k.id?' !border-teal-600 !bg-teal-50':'')}>{k.title} · {samples[k.id].length}</button>)}</div>
 {kind==='speech'&&<div className="grid gap-3 sm:grid-cols-2"><label className="text-sm">Anonymous speaker code<input className={input} value={speaker} onChange={e=>setSpeaker(e.target.value)} placeholder="speaker-001"/></label><label className="text-sm">Practice prompt<select className={input} value={prompts.includes(transcript)?transcript:''} onChange={e=>setTranscript(e.target.value)}><option value="">Custom transcript</option>{prompts.map(p=><option key={p}>{p}</option>)}</select></label><label className="text-sm sm:col-span-2">Exact transcript<textarea className={input} value={transcript} onChange={e=>setTranscript(e.target.value)} rows={2}/></label></div>}
 {kind==='vision'&&<label className="block text-sm">Class label in Kinyarwanda<input className={input} value={label} onChange={e=>setLabel(e.target.value)} placeholder="e.g. igitabo"/></label>}
 <label className="my-4 flex items-start gap-2 text-sm"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} className="mt-1"/>I have the rights and speaker permission to use these samples for model training.</label>
 <div className="rounded-xl border border-dashed border-slate-300 p-5"><label className="block text-sm font-semibold">{kind==='text'?'Upload .txt or JSONL documents':kind==='speech'?'Upload audio with its transcript':'Upload labeled images'}<input className="mt-3 block w-full text-sm" type="file" disabled={recording} multiple={kind!=='speech'} accept={kind==='text'?'.txt,.jsonl':kind==='speech'?'audio/*,video/webm':'image/*'} onChange={e=>{if(e.target.files)void addFiles(e.target.files,kind);e.target.value='';}}/></label>{kind==='speech'&&<><button className={primary+' mt-4'} onClick={()=>void record()}>{recording?<Square size={16}/>:<Mic size={16}/>} {recording?'Stop recording':'Record voice'}</button>{preview&&<audio className="mt-3 w-full" controls src={preview}/>}</>}</div>
 <p className="mt-3 text-xs text-slate-500">{kind==='text'?'Minimum 20 distinct documents, each at least 80 characters.':kind==='speech'?'Smoke test: 30 unique recordings from at least 3 speakers; 1–25 seconds each.':'Smoke test: at least 2 labels, 5 distinct images each. This trains a classifier, not a general multimodal model.'}</p>
 <div className="mt-4 max-h-56 overflow-auto">{samples[kind].map(s=><div className="flex items-center justify-between gap-3 border-b border-slate-100 py-2" key={s.id}><div className="min-w-0"><p className="truncate text-sm font-medium">{s.name}</p><p className="truncate text-xs text-slate-500">{s.label??s.text}</p></div><button aria-label={'Remove '+s.name} className="p-2 text-slate-500 hover:text-red-600" onClick={()=>setSamples(old=>({...old,[kind]:old[kind].filter(x=>x.id!==s.id)}))}><Trash2 size={16}/></button></div>)}</div>
 <button className={secondary+' mt-3'} onClick={()=>{pick(kind);setSource('bundle');setTab('Training');}}>Use in training <ChevronRight size={16}/></button></section>;
 return <main className="flex h-[var(--app-h,100dvh)] min-h-0 w-full flex-col overflow-hidden bg-[#f4f7fb] text-slate-900 lg:flex-row"><aside className="shrink-0 bg-[#101c31] text-slate-200 lg:h-full lg:w-60 lg:overflow-y-auto"><div className="flex items-center gap-3 px-5 py-5"><div className="rounded-xl bg-teal-600 p-2 text-white"><Brain size={23}/></div><div><p className="font-semibold text-white">IFA Studio</p><p className="text-xs text-slate-400">Bwenge · AI research</p></div></div><nav className="flex gap-1 overflow-x-auto px-3 pb-3 lg:block lg:space-y-1">{nav.map(n=><button key={n.id} onClick={()=>changeTab(n.id)} className={'flex shrink-0 items-center gap-3 rounded-lg px-3 py-2.5 text-sm lg:w-full '+(tab===n.id?'bg-teal-700 text-white':'hover:bg-white/10')}><n.icon size={18}/>{n.id}</button>)}</nav><div className="hidden px-5 py-8 text-xs text-slate-400 lg:block"><p className="font-semibold text-slate-200">IFA / Rwanda</p><p className="mt-2">Kinyarwanda-first research</p><a className="mt-4 block underline" href="/">Back to Bwenge.space</a></div></aside>
 <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"><header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-4"><div><p className="text-xs text-slate-500">Research workspace / {tab}</p><h1 className="text-xl font-semibold">{tab}</h1></div><div className="flex flex-wrap items-center gap-2"><button className={secondary} disabled={busy} onClick={()=>void connectExisting()}><Cpu size={16}/>Connect existing Colab notebook</button><span className="flex items-center gap-2 rounded-full bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800"><ShieldCheck size={16}/> Administrator</span></div></header>
 <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" tabIndex={0} role="region" aria-label="IFA Studio workspace"><div className="mx-auto w-full max-w-[1600px] space-y-5 p-4 pb-12 lg:p-6 lg:pb-12">
 {(tab==='Overview'||tab==='Compute'||tab==='Integrations')&&<><section className="rounded-2xl bg-gradient-to-r from-[#112341] via-[#134765] to-teal-700 p-6 text-white"><p className="text-xs font-medium tracking-widest text-teal-200">NATIVE INTELLIGENCE / RW</p><h2 className="mt-2 text-2xl font-semibold sm:text-3xl">Build intelligence in Kinyarwanda.</h2><div className="mt-5 flex flex-wrap gap-8">{[['Active reports',running.length],['Registered runs',runs.length],['Reported complete',completed.length],['Staged samples',Object.values(samples).reduce((n,s)=>n+s.length,0)]].map(([k,v])=><div key={k}><p className="text-2xl font-semibold">{v}</p><p className="text-xs text-slate-200">{k}</p></div>)}</div></section><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{connections.map(c=><a key={c.name} href={c.link} target={c.link==='/'?undefined:'_blank'} rel="noreferrer" className={panel+' hover:border-teal-400'}><div className="flex items-center justify-between"><c.icon size={22}/><ExternalLink size={14} className="text-slate-400"/></div><p className="mt-3 font-semibold">{c.name}</p><p className="mt-1 text-xs font-medium text-teal-800">{c.state}</p><p className="mt-2 text-xs text-slate-500">{c.detail}</p></a>)}</div></>}
 {fetchError&&<p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{fetchError}. Showing last received data.</p>}
 {notice&&<div role="status" className="flex items-start justify-between gap-4 rounded-xl border border-teal-200 bg-teal-50 p-3 text-sm text-teal-900">{notice}<button onClick={()=>setNotice('')} aria-label="Dismiss">×</button></div>}
 {(tab==='Overview'||tab==='Training')&&<><div className="grid gap-4 xl:grid-cols-[360px_minmax(0,1fr)]">{training}{monitor}</div>{registry}</>}
 {(tab==='Datasets'||tab==='Voice Lab'||tab==='Vision Lab')&&dataset}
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
