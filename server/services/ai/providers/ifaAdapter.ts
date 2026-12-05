import { OpenAICompatibleAdapter } from './openaiCompatible.js';
import { ProviderError,type ProviderAdapter,type ProviderRequest,type ProviderChunk } from './types.js';
import { ifaModelId,ifaFastModelId,ifaOrigin,isIfaModel,IFA_LOCAL_TOOLS,type IfaLane } from '../router/ifaPolicy.js';
import { acquireIfa } from './ifaCapacity.js';
import { recordIfaFastMetric,type IfaOutcome } from './ifaMetrics.js';
import { recallIfaHistory } from './ifaRecall.js';
import { stableHistoryTrim,ifaHistoryBytes,ifaHistoryKeepBytes } from './ifaHistory.js';
import { isAiPaused,AiPausedError } from '../../billing/aiKillSwitch.js';
function fail(message:string,status=400){const e=new ProviderError(message,status,false);e.exhausted=true;e.category=status===429?'PROVIDER_BUSY':status===503?'MODEL_UNAVAILABLE':'INVALID_REQUEST';return e;}
export function prepareIfaRequest(req:ProviderRequest,context=4096):ProviderRequest {
 if(!isIfaModel(req.model)||(req.model!==ifaModelId()&&req.model!==ifaFastModelId()))throw fail('IFA model configuration mismatch',503);
 if(req.messages.some(m=>Array.isArray(m.content)&&m.content.some(p=>p.type!=='text')))throw fail('IFA currently supports text only');
 if(req.tools?.some(t=>!(IFA_LOCAL_TOOLS as readonly string[]).includes(t.name)))throw fail('Unsupported local tool');
 const maxTokens=Math.min(512,Math.max(1,req.maxTokens??512),Math.floor(context/4));
 let messages=[...req.messages];
 // Conservative byte-based bound, not an exact tokenizer count. Never truncate current input, system instructions,
 // tool calls or observations. Only remove intact oldest user/assistant pairs from ordinary chat.
 const bytes=()=>Buffer.byteLength(JSON.stringify({messages,tools:req.tools??[]}));
 const budget=Math.min(12000,Math.max(1024,(context-maxTokens-384)*3));
 // For ordinary text conversations, keep a smaller rolling history budget for CPU latency.
 // Preserve the newest complete pair and the current input. Never summarize with a paid model.
 const plain=messages[0]?.role==='system'&&messages[messages.length-1]?.role==='user'&&!req.tools?.length&&messages.every(m=>typeof m.content==='string'&&!m.tool_calls?.length&&!m.providerState&&(m.role==='system'||m.role==='user'||m.role==='assistant'));
 const historyBytes=()=>Buffer.byteLength(JSON.stringify(messages.slice(1,-1)));
 // Hysteresis, not a sliding window: see ifaHistory.ts. A sliding window moves the start of the prompt every turn, so
 // llama.cpp could never reuse its prompt cache and every turn reprocessed the whole conversation.
 const historyLimit=Math.min(ifaHistoryBytes(),Math.floor(budget*0.85));
 const removable=()=>messages.length>4&&messages[1]?.role==='user'&&messages[2]?.role==='assistant'&&!messages[2].tool_calls?.length;
 // Relevance recall picks different older exchanges for each question, which changes the start of the prompt every turn and so
 // defeats the prompt cache. It therefore needs its own explicit opt-in on top of the fast engine; the default is the stable trim below.
 if(plain&&process.env.IFA_FAST_ENGINE==='on'&&process.env.IFA_LOCAL_RECALL==='on')messages=recallIfaHistory(messages,historyLimit);
 if(plain&&historyBytes()>historyLimit)messages=stableHistoryTrim(messages,historyLimit,Math.min(ifaHistoryKeepBytes(),Math.floor(historyLimit/2))).messages;
 while(plain&&historyBytes()>historyLimit&&removable())messages.splice(1,2);   // safety net: still enforce the hard limit
 while(bytes()>budget&&removable())messages.splice(1,2);
 if(bytes()>budget)throw Object.assign(fail('IFA context is full. Shorten the request or start a new conversation.'),{code:'IFA_CONTEXT_FULL'});
 return {...req,messages,maxTokens,fallbackModel:null};
}
const laneOfModel=(model:string):IfaLane=>model===ifaFastModelId()?'fast':'main';

/** The loaded model and its context size, per model, checked at most every IFA_MODEL_CHECK_MS (default 10 s) instead of before every request. */
const modelChecks=new Map<string,{at:number;context:number}>();
export function resetIfaModelCheck(){modelChecks.clear();}
async function verifiedContext(model:string,signal?:AbortSignal):Promise<number>{
  const ttl=Number(process.env.IFA_MODEL_CHECK_MS);
  const maxAge=Number.isInteger(ttl)&&ttl>=0?ttl:10_000;
  const cached=modelChecks.get(model);
  if(cached&&Date.now()-cached.at<maxAge)return cached.context;
  modelChecks.delete(model);
  const probe=signal?AbortSignal.any([signal,AbortSignal.timeout(5000)]):AbortSignal.timeout(5000);
  let response:Response;
  try{response=await fetch(ifaOrigin(laneOfModel(model))+'/v1/models',{signal:probe,redirect:'error'});}
  catch(error){if(signal?.aborted)throw error;throw fail('IFA is offline',503);} // refused or timed out: the worker is not there
  if(!response.ok)throw fail('IFA is offline',503);
  const json=await response.json() as {data?:Array<{id:string;meta?:{n_ctx?:number}}>};
  const found=json.data?.find(m=>m.id===model);
  if(!found)throw fail('Expected IFA model is not loaded',503);
  const context=Number.isInteger(found.meta?.n_ctx)&&found.meta!.n_ctx!>=1024?Math.min(found.meta!.n_ctx!,16384):4096;
  modelChecks.set(model,{at:Date.now(),context});
  return context;
}

export class IfaAdapter implements ProviderAdapter {
 readonly name='IFA';
 private upstreams=new Map<string,OpenAICompatibleAdapter>();
 private upstreamFor(lane:IfaLane){
  const origin=ifaOrigin(lane);
  let u=this.upstreams.get(origin);
  if(!u){u=new OpenAICompatibleAdapter({name:'IFA',baseUrl:origin+'/v1',connectTimeoutMs:90000,idleTimeoutMs:120000,requestTimeoutMs:240000,redirect:'error',transformBody:body=>({...body,cache_prompt:true})});this.upstreams.set(origin,u);}
  return u;
 }
 /**
  * The fast model is an optimisation, never a requirement: if it is busy, offline or not loaded BEFORE it produced any output,
  * the same request runs on the main local model (still free). It never moves to a paid model, and a failure after output has
  * started is reported as it is.
  */
 async *stream(req:ProviderRequest):AsyncGenerator<ProviderChunk>{
  const fastId=ifaFastModelId();
  if(!fastId||req.model!==fastId){yield*this.run(req);return;}
  let started=false;
  try{
   for await(const chunk of this.run(req)){started=true;yield chunk;}
  }catch(error){
   if(started||req.signal?.aborted||(error instanceof AiPausedError))throw error;
   const category=(error as ProviderError)?.category;
   if(category!=='PROVIDER_BUSY'&&category!=='MODEL_UNAVAILABLE'&&category!=='NETWORK_ERROR'&&category!=='PROVIDER_TIMEOUT')throw error;
   yield*this.run({...req,model:ifaModelId()});
  }
 }
 private async *run(req:ProviderRequest):AsyncGenerator<ProviderChunk>{
  if(isAiPaused())throw new AiPausedError();
  if(process.env.IFA_LOCAL_CHAT_ENABLED!=='1')throw fail('IFA inference is not enabled',503);
  // Reject an unknown or unconfigured alias before taking a slot or touching the network.
  if(!isIfaModel(req.model)||(req.model!==ifaModelId()&&req.model!==ifaFastModelId()))throw fail('IFA model configuration mismatch',503);
  const lane=laneOfModel(req.model);
  const started=Date.now();
  const release=await acquireIfa(req.signal,undefined,req.userId,lane);
  const queueMs=Date.now()-started;
  if(!release){recordIfaFastMetric({path:'model',lane,outcome:'busy',queueMs,totalMs:queueMs,ok:false});throw fail('IFA is busy; retry shortly',429);}
  let firstAt:number|undefined,inputTokens:number|undefined,outputTokens:number|undefined,cachedInput:number|undefined,ok=false;
  let outcome:IfaOutcome='error';
  try{
   if(isAiPaused())throw new AiPausedError();
   const context=await verifiedContext(req.model,req.signal);
   const prepared=prepareIfaRequest(req,context);
   let finished=false;
   for await(const chunk of this.upstreamFor(lane).stream(prepared)){
    // A no-tool turn must never trigger a second generation via a hallucinated tool call.
    if(chunk.type==='tool_call'&&!prepared.tools?.length)throw fail('IFA returned an unexpected tool call',503);
    if(chunk.type==='text'&&chunk.text.trim()&&firstAt===undefined)firstAt=Date.now();
    if(chunk.type==='usage'){inputTokens=chunk.input;outputTokens=chunk.output;cachedInput=chunk.cachedInput;}
    if(chunk.type==='finish')finished=true;
    yield chunk;
   }
   if(!finished)throw fail('IFA returned an incomplete response',503);
   ok=true;outcome='ok';
  }catch(error){
   if(req.signal?.aborted)outcome='cancelled';
   else if((error as ProviderError)?.category==='MODEL_UNAVAILABLE')outcome='unavailable';
   modelChecks.delete(req.model); // re-verify the model on the next request after any failure
   throw error;
  }finally{
   if(!ok&&req.signal?.aborted)outcome='cancelled'; // a consumer that stops reading also lands here without an error
   const end=Date.now();
   recordIfaFastMetric({path:'model',lane,outcome,queueMs,firstMs:firstAt===undefined?undefined:firstAt-started,totalMs:end-started,inputTokens,outputTokens,cachedInput,generationMs:firstAt===undefined?undefined:end-firstAt,ok});
   release();
  }
 }
}
