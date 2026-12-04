import React,{useEffect,useRef,useState} from 'react';
import {AudioLines,Mic,PhoneOff,Square,Volume2} from 'lucide-react';
import {authFetch} from '../utils/authFetch';
type Voice='mugisha'|'gasaro';
type Turn={transcript:string;reply:string;voice:Voice;audio_wav?:string;voice_error?:string;spoken_text?:string;latency_ms?:number;models?:Record<string,string>};
type Phase='idle'|'ready'|'listening'|'thinking'|'speaking';
const btn='inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium disabled:opacity-40';
function encode(blob:Blob){return new Promise<string>((resolve,reject)=>{const f=new FileReader();f.onload=()=>resolve(String(f.result).split(',')[1]);f.onerror=()=>reject(Error('Recording could not be read'));f.readAsDataURL(blob);});}
export default function IfaVoiceConversation(){
 const [configured,setConfigured]=useState<boolean|null>(null),[voice,setVoice]=useState<Voice>('mugisha'),[phase,setPhase]=useState<Phase>('idle'),[turns,setTurns]=useState<Turn[]>([]),[notice,setNotice]=useState('');
 const rec=useRef<MediaRecorder|null>(null),stream=useRef<MediaStream|null>(null),timer=useRef<ReturnType<typeof setTimeout>|null>(null),abort=useRef<AbortController|null>(null),player=useRef<HTMLAudioElement|null>(null),generation=useRef(0),pending=useRef(false),alive=useRef(true);
 const refresh=async()=>{try{const r=await authFetch('/api/ifa/voice/status');if(!r.ok)throw Error();const s=await r.json();if(alive.current)setConfigured(s.configured===true);}catch{if(alive.current)setConfigured(false);}};
 function releaseMic(){if(timer.current)clearTimeout(timer.current);timer.current=null;stream.current?.getTracks().forEach(t=>t.stop());stream.current=null;}
 function cancel(){generation.current++;abort.current?.abort();abort.current=null;if(rec.current){rec.current.onstop=null;if(rec.current.state!=='inactive')rec.current.stop();}rec.current=null;releaseMic();if(player.current){player.current.pause();player.current.removeAttribute('src');player.current=null;}pending.current=false;}
 useEffect(()=>{alive.current=true;void refresh();return()=>{alive.current=false;cancel();};},[]);
 function end(){cancel();setPhase('idle');setNotice('Voice session ended.');}
 function play(turn:Turn,id:number){
  if(!turn.audio_wav){setPhase('ready');setNotice(turn.voice_error||'No spoken audio was generated.');return;}
  const a=new Audio('data:audio/wav;base64,'+turn.audio_wav);player.current=a;
  a.onended=()=>{if(generation.current===id){player.current=null;setPhase('ready');}};
  a.onerror=()=>{if(generation.current===id){setPhase('ready');setNotice('Audio playback failed.');}};
  setPhase('speaking');void a.play().catch(()=>{if(generation.current===id){setPhase('ready');setNotice('Tap replay to hear the response.');}});
 }
 async function send(blob:Blob,id:number,selected:Voice,history:Turn[]){
  if(generation.current!==id)return;
  if(!blob.size||blob.size>3*1024*1024){setPhase('ready');setNotice('Recording is empty or too large.');return;}
  setPhase('thinking');const controller=new AbortController();abort.current=controller;
  try{
   const audio=await encode(blob);
   if(generation.current!==id)return;
   const res=await authFetch('/api/ifa/voice/turn',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({voice:selected,audio,history:history.slice(-4).map(t=>({user:t.transcript.slice(0,500),assistant:t.reply.slice(0,500)}))}),signal:controller.signal});
   const data=await res.json();
   if(!res.ok)throw Error(data.error||'Voice inference unavailable');
   if(generation.current!==id)return;
   const turn=data as Turn;setTurns(old=>[...old,turn].slice(-20));setNotice(turn.spoken_text&&turn.spoken_text!==turn.reply?'Audio contains the first part of the response.':'');play(turn,id);
  }catch(e){if(generation.current===id){setPhase('ready');setNotice(e instanceof Error?e.message:'Voice turn failed');}}finally{if(abort.current===controller)abort.current=null;}
 }
 async function listen(history=turns){
  if(!configured||pending.current||phase==='thinking'||phase==='speaking')return;
  if(rec.current?.state==='recording'){rec.current.stop();return;}
  pending.current=true;setNotice('');setPhase('listening');const id=generation.current;
  try{
   const s=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}});
   if(generation.current!==id){s.getTracks().forEach(t=>t.stop());return;}
   stream.current=s;const r=new MediaRecorder(s);rec.current=r;const chunks:Blob[]=[];
   r.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
   r.onerror=()=>{if(generation.current===id){releaseMic();rec.current=null;setPhase('ready');setNotice('Recording failed.');}};
   r.onstop=()=>{releaseMic();rec.current=null;void send(new Blob(chunks,{type:r.mimeType||'audio/webm'}),id,voice,history);};
   r.start();setPhase('listening');timer.current=setTimeout(()=>{if(r.state==='recording')r.stop();},20000);
  }catch{if(generation.current===id){releaseMic();setPhase('ready');setNotice('Microphone unavailable. Allow microphone access and try again.');}}finally{if(generation.current===id)pending.current=false;}
 }
 const labels:Record<Phase,string>={idle:'Talk to IFA',ready:'Ready to listen',listening:'Listening…',thinking:'IFA is thinking…',speaking:(voice==='mugisha'?'Mugisha':'Gasaro')+' is speaking…'};
 const active=phase!=='idle';
 return <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
 <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="flex items-center gap-2 text-lg font-semibold"><AudioLines size={21}/> Voice conversation</h3><span className="text-xs text-slate-500">{configured===null?'Checking inference':configured?'Native runtime configured':'Runtime not connected'}</span></div>
 <p className="mt-2 text-sm text-slate-600">Talk to the actual IFA checkpoints. Speech is transcribed, answered by IFA and synthesized with the chosen voice. No outside AI or browser voice fallback.</p>
 <div className="mt-5 grid grid-cols-2 gap-2">{(['mugisha','gasaro'] as const).map(v=><button key={v} disabled={phase==='listening'||phase==='thinking'||phase==='speaking'} className={btn+(voice===v?' border-teal-600 bg-teal-50':'')} onClick={()=>setVoice(v)}>{v==='mugisha'?'Mugisha · male':'Gasaro · female'}</button>)}</div>
 <div className="flex flex-col items-center py-8"><div className={'flex h-28 w-28 items-center justify-center rounded-full bg-teal-700 text-white ring-8 ring-teal-100 '+(['listening','thinking','speaking'].includes(phase)?'animate-pulse':'')}><AudioLines size={49}/></div><p className="mt-5 text-xl font-semibold" aria-live="polite">{labels[phase]}</p><p className="mt-1 text-center text-xs text-slate-500">Turn-based voice · tap to speak, tap again to send</p></div>
 <div className="flex flex-wrap justify-center gap-2">{!active?<button disabled={!configured} className={btn+' bg-teal-700 text-white'} onClick={()=>{setTurns([]);setPhase('ready');setNotice('');void listen([]);}}><Mic size={18}/>Start voice</button>:<><button disabled={phase==='thinking'||phase==='speaking'} className={btn+' bg-teal-700 text-white'} onClick={()=>void listen()}>{phase==='listening'?<Square size={18}/>:<Mic size={18}/>} {phase==='listening'?'Stop & send':'Speak'}</button><button className={btn+' bg-red-600 text-white'} onClick={end}><PhoneOff size={18}/>End</button></>}</div>
 {!configured&&<div className="mt-4 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">A dedicated inference runtime and compatible ASR, text and TTS checkpoints must be configured. Free Colab training alone does not connect a live microphone session. <button className="underline" onClick={()=>void refresh()}>Check connection</button></div>}
 {notice&&<p role="status" className="mt-3 rounded-lg bg-slate-50 p-3 text-sm">{notice}</p>}
 {turns.length>0&&<div className="mt-5 max-h-96 space-y-3 overflow-auto" aria-live="polite">{turns.map((t,i)=><div key={i} className="rounded-xl bg-slate-50 p-3 text-sm"><p className="font-medium">You</p><p className="whitespace-pre-wrap break-words">{t.transcript}</p><p className="mt-3 font-medium capitalize">{t.voice}</p><p className="whitespace-pre-wrap break-words">{t.reply}</p>{t.voice_error&&<p className="mt-2 text-amber-800">{t.voice_error}</p>}{t.audio_wav&&<button className={btn+' mt-2'} disabled={phase!=='ready'} onClick={()=>play(t,generation.current)}><Volume2 size={16}/>Replay</button>}<p className="mt-2 text-xs text-slate-500">{t.latency_ms??'—'} ms · {Object.values(t.models??{}).join(' / ')}</p></div>)}</div>}
 <p className="mt-4 text-xs text-slate-500">Conversation remains in this page session. Test audio is sent to the authorized inference host and is not added to training data.</p>
 </section>;
}
