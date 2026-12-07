import { Router } from 'express';
import { tryAcquireIfa } from '../services/ai/providers/ifaCapacity.js';
import { IfaSseParser } from '../../shared/ifaSse.js';
import { ifaLocalEnabled } from '../services/ai/router/ifaPolicy.js';

// The worker must be on this host or reached through a loopback-only SSH tunnel.
// No user-provided URL, external inference fallback, or production GPU allocation.
const origin = 'http://127.0.0.1:18080';
// The baseline ID is a server-admin setting, not supplied by the browser.
const expectedModel = () => process.env.IFA_LOCAL_MODEL_ID || 'ifa-mini-qwen-baseline';
export function ifaProfile(id:string){
 const afrique=id==='ifa-afrique-4b'||/^ifa-afrique-4b-[a-z0-9-]{1,48}$/.test(id);
 return {id,name:afrique?'IFA Afrique 4B':id==='ifa-mini-qwen-baseline'?'IFA Mini 1.5B':'IFA local model',foundation:afrique?'McGill-NLP/AfriqueQwen3.5-4B-50Langs-Instruct-v1':id==='ifa-mini-qwen-baseline'?'Qwen/Qwen2.5-1.5B-Instruct':'Configured local foundation',attribution:afrique?'McGill NLP / AfriqueLLM · CC BY 4.0':'Original model license applies'};
}
export function ifaSystemPrompt(id:string){
 const p=ifaProfile(id);
 return 'Uri IFA, umufasha w’ubwenge buhangano wakozwe na Bwenge. Witwa IFA. You are IFA, a Kinyarwanda-first AI assistant developed by Bwenge, adapted from '+p.foundation+'. Reply naturally in the language the user uses. For Kinyarwanda, use clear correct Kinyarwanda. Never invent personal identity, sources or facts. If uncertain, acknowledge uncertainty. Do not pretend to have browsed or seen files that were not provided.';
}
const activeProfile=()=>ifaProfile(expectedModel());
const verifyModel = async () => {
 const r=await fetch(origin+'/v1/models',{redirect:'error',signal:AbortSignal.timeout(4000)});
 if(!r.ok)return false;
 const body=await r.json();
 return Array.isArray(body.data)&&body.data.some((x:unknown)=>x!==null&&typeof x==='object'&&'id' in x&&x.id===expectedModel());
};
type Turn = {role:'user'|'assistant';content:string};
export function boundedIfaHistory(value:unknown):Turn[] {
 if(!Array.isArray(value))return [];
 const rows=value.slice(-20);const result:Turn[]=[];let bytes=0;
 for(let i=rows.length-2;i>=0;i-=2){
  const a=rows[i],b=rows[i+1];
  if(a?.role!=='user'||b?.role!=='assistant'||typeof a.content!=='string'||typeof b.content!=='string')break;
  const cost=Buffer.byteLength(a.content)+Buffer.byteLength(b.content);
  if(bytes+cost>2000)break;bytes+=cost;
  result.unshift({role:'user',content:a.content},{role:'assistant',content:b.content});
 }
 return result;
}
export const ifaLocalChatRouter=Router();
ifaLocalChatRouter.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
const enabled=ifaLocalEnabled;

ifaLocalChatRouter.get('/status',async(_req,res)=>{
 if(!enabled()){res.json({state:'disabled',trained:false,profile:activeProfile()});return;}
 let ready=false;let mismatch=false;let contextSize:number|undefined;
 try{
  const r=await fetch(origin+'/health',{redirect:'error',signal:AbortSignal.timeout(4000)});
  ready=r.ok&&(await r.json()).status==='ok';
  if(ready){
   const valid=await verifyModel();
   if(!valid){ready=false;mismatch=true;}
  }
  if(ready){
   const p=await fetch(origin+'/props',{redirect:'error',signal:AbortSignal.timeout(3000)});
   if(p.ok){const n=(await p.json()).default_generation_settings?.n_ctx;if(Number.isSafeInteger(n)&&n>0)contextSize=n;}
  }
 }catch{ready=false;/* missing health or identity is not a synthetic result */}
 res.json({state:ready?'baseline_ready':mismatch?'model_mismatch':'baseline_offline',trained:false,run:expectedModel(),profile:activeProfile(),device:'CPU / GGUF',model_id:expectedModel(),context_size:contextSize});
});
ifaLocalChatRouter.post('/chat',async(req,res)=>{
 if(!enabled()){res.status(503).json({error:'Private IFA inference is not enabled.'});return;}
 const question=req.body?.question;
 if(typeof question!=='string'||!question.trim()||Buffer.byteLength(question)>1400){res.status(400).json({error:'Enter a question of at most 1,400 UTF-8 bytes.'});return;}

 const history=boundedIfaHistory(req.body?.history);
 const system={role:'system',content:ifaSystemPrompt(expectedModel())};
 const user={role:'user',content:question.trim()};
 const release=tryAcquireIfa();if(!release){res.status(429).json({error:'The local model is busy. Try again shortly.'});return;}
 try{
  if(!await verifyModel()){res.status(503).json({error:'The expected IFA baseline is not loaded. No alternate model will be used.'});return;}
  const attempts=[{messages:[system,...history,user],max_tokens:256,trimmed:history.length!==(Array.isArray(req.body?.history)?req.body.history.length:0)},{messages:[system,user],max_tokens:128,trimmed:true}];
  for(const attempt of attempts){
   const r=await fetch(origin+'/v1/chat/completions',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:expectedModel(),messages:attempt.messages,max_tokens:attempt.max_tokens,temperature:0.2,stream:false}),signal:AbortSignal.timeout(95000)});
   const data=await r.json();
   if(!r.ok){const err=typeof data.error==='string'?data.error:data.error?.message||'';if((r.status===400||r.status===413)&&/context|token|prompt.*(long|large)/i.test(err))continue;throw Error('Inference unavailable');}
   const answer=data.choices?.[0]?.message?.content;
   if(typeof answer!=='string'||!answer.trim())throw Error('No generated response');
   res.json({response:answer,run:expectedModel(),trained:false,context_trimmed:attempt.trimmed,usage:data.usage,finish_reason:data.choices?.[0]?.finish_reason});return;
  }
  res.status(400).json({error:'The context window is full. Start a new chat or shorten the question.'});
 }catch{res.status(502).json({error:'Local IFA server is unavailable. Check the inference service or private tunnel. No external provider was used.'});}
 finally{release();}
});

/** Streaming UI path. The previous JSON endpoint remains for older clients. */
export function streamIfaHistory(value:unknown):Turn[]{
 if(!Array.isArray(value))return [];
 const result:Turn[]=[];
 for(let i=value.length-2;i>=0;i-=2){
  const a=value[i],b=value[i+1];
  if(a?.role!=='user'||b?.role!=='assistant'||typeof a.content!=='string'||typeof b.content!=='string')break;
  result.unshift({role:'user',content:a.content},{role:'assistant',content:b.content});
 }
 return result;
}
ifaLocalChatRouter.post('/stream',async(req,res)=>{
 if(!enabled()){res.status(503).json({error:'IFA inference is not enabled on the VPS.'});return;}
 const question=req.body?.question;
 if(typeof question!=='string'||!question.trim()){res.status(400).json({error:'Enter a message.'});return;}
 // Transport guard only, not a model token quota. Model context is enforced upstream.
 if(Buffer.byteLength(JSON.stringify(req.body))>256*1024){res.status(413).json({error:'Request exceeds the server transport budget. Split large documents.'});return;}
 const release=tryAcquireIfa();if(!release){res.status(429).json({error:'IFA is answering another request. Try again shortly.'});return;}
 let history=streamIfaHistory(req.body?.history);
 const originalCount=Array.isArray(req.body?.history)?req.body.history.length:0;
 const system={role:'system',content:ifaSystemPrompt(expectedModel())};
 const user={role:'user',content:question.trim()};
 const controller=new AbortController();
 const stop=()=>controller.abort();
 res.once('close',stop);
 const deadline=setTimeout(stop,10*60*1000);
 let heartbeat:ReturnType<typeof setInterval>|undefined;
 let reader:ReadableStreamDefaultReader<Uint8Array>|undefined;
 let ended=false;
 const send=(data:unknown)=>{if(!res.destroyed&&!res.writableEnded)res.write('data: '+JSON.stringify(data)+'\n\n');};
 try{
  if(!await verifyModel()){res.status(503).json({error:'Expected IFA model is not loaded.'});return;}
  let upstream:Response;
  while(true){
   upstream=await fetch(origin+'/v1/chat/completions',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:expectedModel(),messages:[system,...history,user],temperature:0.3,stream:true,stream_options:{include_usage:true}}),signal:controller.signal});
   if(upstream.ok)break;
   const data=await upstream.json().catch(()=>({}));
   const err=typeof data.error==='string'?data.error:data.error?.message||'';
   if((upstream.status===400||upstream.status===413)&&/context|token|prompt.*(long|large)/i.test(err)){
    if(!history.length){res.status(400).json({error:'This message alone exceeds the model context. Split it into smaller parts.'});return;}
    history=history.slice(Math.max(2,Math.ceil(history.length/4)*2));continue;
   }
   throw Error('Local inference unavailable');
  }
  if(!upstream.body||!upstream.headers.get('content-type')?.includes('text/event-stream'))throw Error('Worker did not return a stream');
  res.set({'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache, no-transform','X-Accel-Buffering':'no','Connection':'keep-alive'});
  res.flushHeaders();
  send({type:'meta',context_trimmed:history.length!==originalCount,model:expectedModel(),profile:activeProfile()});
  heartbeat=setInterval(()=>{if(!res.destroyed&&!res.writableEnded)res.write(': heartbeat\n\n');},15000);
  reader=upstream.body.getReader();
  const decoder=new TextDecoder(),parser=new IfaSseParser();
  let finish:string|null=null,usage:unknown,timings:unknown;
  while(!controller.signal.aborted){
   const {done,value}=await reader.read();
   if(done)break;
   for(const event of parser.push(decoder.decode(value,{stream:true}))){
    if(event==='[DONE]'){ended=true;break;}
    const chunk=JSON.parse(event);
    if(chunk.error)throw Error('Model generation failed');
    if(chunk.usage)usage=chunk.usage;
    if(chunk.timings)timings=chunk.timings;
    const choice=chunk.choices?.[0];
    if(typeof choice?.delta?.content==='string'&&choice.delta.content)send({type:'delta',text:choice.delta.content});
    if(typeof choice?.finish_reason==='string')finish=choice.finish_reason;
   }
   if(ended)break;
  }
  if(!ended&&!finish)throw Error('Incomplete model stream');
  send({type:'done',finish_reason:finish,usage,timings});
  res.end();
 }catch{
  if(!res.destroyed&&!res.writableEnded){
   if(res.headersSent){send({type:'error',error:'Generation interrupted. Try again; no external model was used.'});res.end();}
   else res.status(502).json({error:'Local IFA inference unavailable. Check the service or private tunnel.'});
  }
 }finally{
  clearTimeout(deadline);if(heartbeat)clearInterval(heartbeat);
  controller.abort();if(reader)await reader.cancel().catch(()=>{});
  res.removeListener('close',stop);release();
 }
});
