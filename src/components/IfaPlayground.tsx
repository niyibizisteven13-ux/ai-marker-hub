import IfaRuntimeLab from './IfaRuntimeLab';
import IfaVoiceConversation from './IfaVoiceConversation';
import React,{useEffect,useRef,useState} from 'react';
import {Activity,AudioLines,Brain,Download,ExternalLink,Image,Mic,Square} from 'lucide-react';
type Mode='Text'|'Speech recognition'|'Image classification'|'Voice synthesis';
type Result={role:'baseline'|'candidate';status:'ok'|'error';answer?:string;error?:string;checkpoint?:string;weight_sha256?:string;latency_ms?:number;score?:Record<string,number>|null;predictions?:{label:string;score:number}[];audio_wav?:string};
type TestReport={schema:1;id:string;mode:Mode;results:Result[]};
const revision='f9e501104b1693114f05a6aee94ed48244d0a9ed';
const notebook=(name:string)=>'https://colab.research.google.com/github/niyibizisteven13-ux/Bwenge.IFA/blob/'+revision+'/notebooks/'+name+'.ipynb';
const field='mt-1 block w-full min-w-0 rounded-xl border border-slate-300 px-3 py-2.5 text-base focus:ring-2 focus:ring-teal-500 sm:text-sm';
const btn='inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-40';
const primary=btn+' !bg-teal-700 !text-white !border-teal-700';
const modes:{id:Mode;label:string;icon:typeof Brain}[]=[{id:'Text',label:'Ask IFA',icon:Brain},{id:'Speech recognition',label:'Voice input',icon:Mic},{id:'Image classification',label:'Image test',icon:Image},{id:'Voice synthesis',label:'Speak',icon:AudioLines}];
function download(value:unknown,name:string){const url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
async function encode(blob:Blob){return new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=()=>reject(Error('Could not read media'));r.readAsDataURL(blob);});}
export default function IfaPlayground(){
 const [workspace,setWorkspace]=useState<'voice'|'live'|'evaluation'>('voice');
 const [mode,setMode]=useState<Mode>('Text'),[question,setQuestion]=useState(''),[expected,setExpected]=useState(''),[baseline,setBaseline]=useState(''),[candidate,setCandidate]=useState(''),[voice,setVoice]=useState('mugisha');
 const [media,setMedia]=useState<Blob|null>(null),[preview,setPreview]=useState(''),[request,setRequest]=useState<{id:string;mode:Mode}|null>(null),[report,setReport]=useState<TestReport|null>(null),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[recording,setRecording]=useState(false);
 const rec=useRef<MediaRecorder|null>(null),stream=useRef<MediaStream|null>(null),timer=useRef<ReturnType<typeof setTimeout>|null>(null);
 useEffect(()=>{if(!media){setPreview('');return;}const url=URL.createObjectURL(media);setPreview(url);return()=>URL.revokeObjectURL(url);},[media]);
 useEffect(()=>()=>{if(timer.current)clearTimeout(timer.current);if(rec.current){rec.current.onstop=null;if(rec.current.state!=='inactive')rec.current.stop();}stream.current?.getTracks().forEach(t=>t.stop());},[]);
 function switchMode(next:Mode){if(recording||busy)return;setMode(next);setMedia(null);setRequest(null);setReport(null);setExpected('');setQuestion('');setNotice('');}
 async function mic(){
  if(rec.current?.state==='recording'){rec.current.stop();return;}
  setBusy(true);
  try{
   stream.current=await navigator.mediaDevices.getUserMedia({audio:true});
   const r=new MediaRecorder(stream.current);rec.current=r;const chunks:Blob[]=[];
   r.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
   r.onstop=()=>{if(timer.current)clearTimeout(timer.current);stream.current?.getTracks().forEach(t=>t.stop());stream.current=null;rec.current=null;setRecording(false);const b=new Blob(chunks,{type:r.mimeType||'audio/webm'});if(b.size&&b.size<=8*1024*1024)setMedia(b);else setNotice('Recording is empty or exceeds 8 MB.');};
   r.start();setRecording(true);timer.current=setTimeout(()=>{if(r.state==='recording')r.stop();},24000);
  }catch{stream.current?.getTracks().forEach(t=>t.stop());setNotice('Microphone unavailable. Allow access or upload an audio file.');}finally{setBusy(false);}
 }
 async function exportTest(){
  setBusy(true);setNotice('');
  try{
   if(!candidate.trim())throw Error('Enter the candidate checkpoint path from your authorized Drive.');
   if((mode==='Text'||mode==='Voice synthesis')&&!question.trim())throw Error('Enter text first.');
   if((mode==='Speech recognition'||mode==='Image classification')&&!media)throw Error('Record or select test media.');
   if(media&&media.size>8*1024*1024)throw Error('Test media exceeds 8 MB.');
   const id=crypto.randomUUID();download({schema:1,id,mode,question,expected,baseline:baseline.trim(),candidate:candidate.trim(),voice,media:media?await encode(media):undefined},'IFA-test-request-'+id+'.json');
   setRequest({id,mode});setReport(null);setNotice('Request exported. Run the Playground notebook and import its result here.');
  }catch(e){setNotice(e instanceof Error?e.message:'Export failed');}finally{setBusy(false);}
 }
 async function importReport(file:File){
  try{
   if(file.size>16*1024*1024)throw Error('Result exceeds 16 MB.');
   const x=JSON.parse(await file.text()) as TestReport;
   if(!request||x.schema!==1||x.id!==request.id||x.mode!==request.mode||!Array.isArray(x.results)||!x.results.length||x.results.length>2)throw Error('Result must match the current exported test request.');
   const roles=new Set<string>();
   for(const r of x.results){
    if(!r||!['baseline','candidate'].includes(r.role)||roles.has(r.role)||!['ok','error'].includes(r.status))throw Error('Invalid result entries');
    roles.add(r.role);
    if(r.status==='ok'&&(typeof r.answer!=='string'||!r.weight_sha256||!/^[a-f0-9]{64}$/.test(r.weight_sha256)))throw Error('Missing checkpoint fingerprint or answer.');
    if(r.status==='error'&&typeof r.error!=='string')throw Error('Invalid error result.');
    if(r.latency_ms!==undefined&&(typeof r.latency_ms!=='number'||!Number.isFinite(r.latency_ms)||r.latency_ms<0))throw Error('Invalid latency.');
    if(r.predictions!==undefined&&(!Array.isArray(r.predictions)||r.predictions.some(p=>!p||typeof p.label!=='string'||typeof p.score!=='number'||!Number.isFinite(p.score)||p.score<0||p.score>1)))throw Error('Invalid image predictions.');
    if(r.audio_wav!==undefined&&(typeof r.audio_wav!=='string'||!/^UklGR[A-Za-z0-9+/=]+$/.test(r.audio_wav)))throw Error('Expected a WAV audio result.');
    if(r.score&&Object.values(r.score).some(v=>typeof v!=='number'||!Number.isFinite(v)||v<0))throw Error('Invalid score.');
   }
   if(!roles.has('candidate'))throw Error('Missing candidate result');
   setReport(x);setNotice('Local notebook result imported. Not independently verified by the website.');
  }catch(e){setNotice(e instanceof Error?e.message:'Invalid test report');}
 }
 const left=report?.results.find(r=>r.role==='baseline'),right=report?.results.find(r=>r.role==='candidate');
 const metric=mode==='Speech recognition'?'wer':mode==='Voice synthesis'?'':'exact_match';
 const a=left?.score?.[metric],b=right?.score?.[metric];
 return <section className="min-w-0 space-y-4">
 <div className="rounded-2xl bg-gradient-to-r from-slate-900 to-teal-800 p-5 text-white sm:p-7"><p className="text-xs font-semibold tracking-widest text-teal-200">IFA / MODEL LAB</p><h2 className="mt-2 text-2xl font-semibold sm:text-3xl">Playground & evaluation</h2><p className="mt-2 max-w-2xl text-sm text-slate-200">Test actual model weights, compare identical held-out inputs and listen to Mugisha or Gasaro. No external AI fallback.</p><div className="mt-4 flex flex-wrap gap-2"><span className="rounded-full bg-white/10 px-3 py-1 text-xs">Colab checkpoint testing</span><span className="rounded-full bg-white/10 px-3 py-1 text-xs">Private test export</span></div></div>
 <nav aria-label="Playground workspace" className="grid grid-cols-1 gap-1 rounded-xl border border-slate-200 bg-slate-100 min-[480px]:grid-cols-3 p-1">{([{id:"voice",title:"Voice conversation",icon:AudioLines},{id:"live",title:"Live text & image",icon:Brain},{id:"evaluation",title:"Model evaluation",icon:Activity}] as const).map(item=><button key={item.id} type="button" disabled={recording||busy} aria-pressed={workspace===item.id} onClick={()=>setWorkspace(item.id)} className={"flex min-h-12 min-w-0 items-center justify-center gap-2 rounded-lg px-2 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-teal-600 "+(workspace===item.id?"bg-white text-teal-800 shadow-sm":"text-slate-600 hover:bg-white/60")}><item.icon size={18} className="shrink-0"/><span>{item.title}</span></button>)}</nav>
 {workspace==="voice"?<IfaVoiceConversation/>:workspace==="live"?<IfaRuntimeLab/>:<>
 <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
 <div className="min-w-0 rounded-2xl border bg-white p-4 sm:p-5">
 <h3 className="font-semibold">Create a test</h3>
 <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">{modes.map(m=><button key={m.id} type="button" onClick={()=>switchMode(m.id)} disabled={recording||busy} className={'rounded-xl border p-3 text-left text-sm '+(mode===m.id?'border-teal-600 bg-teal-50':'border-slate-200')}><m.icon size={20}/><span className="mt-2 block font-medium">{m.label}</span></button>)}</div>
 <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-sm font-medium">Baseline checkpoint (optional)<input className={field} value={baseline} onChange={e=>setBaseline(e.target.value)} placeholder="/content/drive/MyDrive/…"/></label><label className="text-sm font-medium">Candidate checkpoint<input className={field} value={candidate} onChange={e=>setCandidate(e.target.value)} placeholder="/content/drive/MyDrive/…"/></label></div>
 <p className="mt-2 text-xs text-slate-500">Text: final model folder or trusted arithmetic checkpoint.pt. Voice/image: best.pt. Use paths in the Drive account mounted in Colab.</p>
 {(mode==='Text'||mode==='Voice synthesis')&&<label className="mt-4 block text-sm font-medium">{mode==='Text'?'Ask a question':'Text to pronounce'}<textarea className={field} rows={4} maxLength={mode==='Text'?4000:250} value={question} onChange={e=>setQuestion(e.target.value)} placeholder="Muraho, amakuru yawe?"/></label>}
 {mode==='Speech recognition'&&<div className="mt-4 space-y-2"><button type="button" className={primary} disabled={busy} onClick={()=>void mic()}>{recording?<Square size={16}/>:<Mic size={16}/>} {recording?'Stop recording':'Record test voice'}</button><input aria-label="Upload test audio" type="file" accept="audio/*,video/webm" disabled={recording} className="block max-w-full text-sm" onChange={e=>setMedia(e.target.files?.[0]??null)}/>{preview&&<audio controls src={preview} className="w-full"/>}</div>}
 {mode==='Image classification'&&<div className="mt-4"><label className="text-sm font-medium">Upload a held-out image<input className="mt-2 block max-w-full text-sm" type="file" accept="image/*" onChange={e=>setMedia(e.target.files?.[0]??null)}/></label>{preview&&<img src={preview} alt="Test input" className="mt-3 max-h-56 w-full rounded-xl object-contain bg-slate-50"/>}<p className="mt-2 text-xs text-slate-500">This checkpoint predicts known labels; general visual question answering is not implemented yet.</p></div>}
 {mode==='Voice synthesis'&&<div className="mt-4 grid grid-cols-2 gap-2">{['mugisha','gasaro'].map(v=><button key={v} className={btn+(v===voice?' !border-teal-600 !bg-teal-50':'')} onClick={()=>setVoice(v)}>{v==='mugisha'?'Mugisha':'Gasaro'}</button>)}</div>}
 {mode!=='Voice synthesis'&&<label className="mt-4 block text-sm font-medium">Expected answer / transcript / label (optional)<input className={field} value={expected} maxLength={4000} onChange={e=>setExpected(e.target.value)}/></label>}
 <button className={primary+' mt-4 w-full'} disabled={busy||recording} onClick={()=>void exportTest()}><Download size={17}/>Export test request</button>
 <a className={btn+' mt-2 w-full'} href={notebook('IFA_Playground_Test')} target="_blank" rel="noreferrer">Run real test in Colab <ExternalLink size={15}/></a>
 <label className="mt-4 block text-sm font-medium">Import matching test result<input type="file" accept=".json" disabled={!request} className="mt-2 block max-w-full text-sm" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void importReport(f);}}/></label>
 {notice&&<p role="status" className="mt-3 break-words rounded-xl bg-slate-50 p-3 text-sm">{notice}</p>}
 </div>
 <div className="min-w-0 rounded-2xl border bg-white p-4 sm:p-5"><div className="flex items-center gap-2"><Activity size={19}/><h3 className="font-semibold">Measured comparison</h3></div><p className="mt-1 text-xs text-slate-500">Identical input • checkpoint hash • measured latency</p>
 <div className="mt-4 grid gap-3 sm:grid-cols-2">{(['baseline','candidate'] as const).map(role=>{const r=role==='baseline'?left:right;return <div key={role} className="min-w-0 rounded-xl border bg-slate-50 p-3"><p className="font-semibold capitalize">{role}</p>{!r?<p className="mt-4 text-sm text-slate-500">No test result</p>:r.status==='error'?<p className="mt-3 break-words text-sm text-red-700">{r.error}</p>:<><p className="mt-3 whitespace-pre-wrap break-words text-sm">{r.answer||'(Empty model response)'}</p><p className="mt-3 text-xs text-slate-500">Weights: {r.weight_sha256?.slice(0,12)}… · {r.latency_ms??'—'} ms</p>{r.score&&Object.entries(r.score).map(([k,v])=><p key={k} className="mt-1 text-sm">{k}: {(v*100).toFixed(1)}%</p>)}{Array.isArray(r.predictions)&&r.predictions.slice(0,5).map((p,i)=><div key={i} className="mt-2 text-xs"><p>{p.label} · {(p.score*100).toFixed(1)}%</p><div className="h-1 rounded bg-slate-200"><div className="h-1 rounded bg-teal-600" style={{width:Math.min(100,Math.max(0,p.score*100))+'%'}}/></div></div>)}{r.audio_wav&&<audio className="mt-3 w-full" controls src={'data:audio/wav;base64,'+r.audio_wav}/>}</>}</div>;})}</div>
 {typeof a==='number'&&typeof b==='number'&&<div className="mt-4 rounded-xl border p-3 text-sm"><p className="font-medium">Change on this test</p><p className="mt-1">{(metric==='wer'?a-b:b-a)>0?'Candidate improved':a===b?'No change':'Candidate regressed'} · {(Math.abs(a-b)*100).toFixed(1)} percentage points</p></div>}
 {report&&<button className={btn+' mt-4'} onClick={()=>download(report,'IFA-evaluation-'+report.id+'.json')}><Download size={15}/>Save result JSON</button>}
 <p className="mt-4 text-xs text-slate-500">One test is not a general intelligence score. Compare many unseen examples. Imported reports are local evidence, not server-verified live inference. Free Colab cannot serve this dashboard directly.</p>
 </div></div></>}
 <div className="rounded-2xl border bg-white p-4 sm:p-5"><h3 className="font-semibold">Multimodal training notebook</h3><p className="mt-2 text-sm text-slate-600">Use authorized public datasets, Studio JSON bundles or prepared Drive datasets. Train text, speech recognition, image classification and experimental two-voice synthesis. Save artifacts to Drive and optionally register metadata in GitHub.</p><a className={btn+' mt-3'} href={'https://colab.research.google.com/github/niyibizisteven13-ux/Bwenge.IFA/blob/a7129f28c711909248c45e05b5172728bb56b25f/notebooks/IFA_V1_Training.ipynb'} target="_blank" rel="noreferrer">Open training notebook <ExternalLink size={15}/></a></div>
 </section>;
}
