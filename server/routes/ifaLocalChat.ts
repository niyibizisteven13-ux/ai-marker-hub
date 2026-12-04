import { Router } from 'express';

// The worker must be on this host or reached through a loopback-only SSH tunnel.
// No user-provided URL, external inference fallback, or production GPU allocation.
const origin = 'http://127.0.0.1:18080';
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
const enabled=()=>process.env.IFA_LOCAL_CHAT_ENABLED==='1';
let generating=false;
ifaLocalChatRouter.get('/status',async(_req,res)=>{
 if(!enabled()){res.json({state:'disabled',trained:false});return;}
 let ready=false;let contextSize:number|undefined;
 try{
  const r=await fetch(origin+'/health',{redirect:'error',signal:AbortSignal.timeout(4000)});
  ready=r.ok&&(await r.json()).status==='ok';
  if(ready){
   const p=await fetch(origin+'/props',{redirect:'error',signal:AbortSignal.timeout(3000)});
   if(p.ok){const n=(await p.json()).default_generation_settings?.n_ctx;if(Number.isSafeInteger(n)&&n>0)contextSize=n;}
  }
 }catch{/* missing health/context is not a synthetic result */}
 res.json({state:ready?'baseline_ready':'baseline_offline',trained:false,run:'qwen-base',device:'CPU / GGUF',context_size:contextSize});
});
ifaLocalChatRouter.post('/chat',async(req,res)=>{
 if(!enabled()){res.status(503).json({error:'Private IFA inference is not enabled.'});return;}
 const question=req.body?.question;
 if(typeof question!=='string'||!question.trim()||Buffer.byteLength(question)>1400){res.status(400).json({error:'Enter a question of at most 1,400 UTF-8 bytes.'});return;}
 if(generating){res.status(429).json({error:'The local model is busy. Try again when the current reply finishes.'});return;}
 const history=boundedIfaHistory(req.body?.history);
 const system={role:'system',content:'You are IFA Mini, an experimental assistant developed by Bwenge, based on Qwen2.5-1.5B. Answer in the user’s language. Be accurate and acknowledge uncertainty.'};
 const user={role:'user',content:question.trim()};
 generating=true;
 try{
  const attempts=[{messages:[system,...history,user],max_tokens:256,trimmed:history.length!==(Array.isArray(req.body?.history)?req.body.history.length:0)},{messages:[system,user],max_tokens:128,trimmed:true}];
  for(const attempt of attempts){
   const r=await fetch(origin+'/v1/chat/completions',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({messages:attempt.messages,max_tokens:attempt.max_tokens,temperature:0.2,stream:false}),signal:AbortSignal.timeout(95000)});
   const data=await r.json();
   if(!r.ok){const err=typeof data.error==='string'?data.error:data.error?.message||'';if((r.status===400||r.status===413)&&/context|token|prompt.*(long|large)/i.test(err))continue;throw Error('Inference unavailable');}
   const answer=data.choices?.[0]?.message?.content;
   if(typeof answer!=='string'||!answer.trim())throw Error('No generated response');
   res.json({response:answer,run:'qwen-base',trained:false,context_trimmed:attempt.trimmed,usage:data.usage,finish_reason:data.choices?.[0]?.finish_reason});return;
  }
  res.status(400).json({error:'The context window is full. Start a new chat or shorten the question.'});
 }catch{res.status(502).json({error:'Local IFA server is unavailable. Check the private inference tunnel. No external provider was used.'});}
 finally{generating=false;}
});
