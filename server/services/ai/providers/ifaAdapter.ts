import { OpenAICompatibleAdapter } from './openaiCompatible.js';
import { ProviderError,type ProviderAdapter,type ProviderRequest,type ProviderChunk } from './types.js';
import { ifaModelId,isIfaModel,IFA_LOCAL_TOOLS } from '../router/ifaPolicy.js';
import { acquireIfa } from './ifaCapacity.js';
import { recordIfaFastMetric } from './ifaMetrics.js';
import { recallIfaHistory } from './ifaRecall.js';
import { isAiPaused,AiPausedError } from '../../billing/aiKillSwitch.js';
const ORIGIN='http://127.0.0.1:18080';
function fail(message:string,status=400){const e=new ProviderError(message,status,false);e.exhausted=true;e.category=status===429?'PROVIDER_BUSY':status===503?'MODEL_UNAVAILABLE':'INVALID_REQUEST';return e;}
export function prepareIfaRequest(req:ProviderRequest,context=4096):ProviderRequest {
 if(!isIfaModel(req.model)||req.model!==ifaModelId())throw fail('IFA model configuration mismatch',503);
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
 const historyLimit=Math.min(2400,Math.floor(budget/3));
 const removable=()=>messages.length>4&&messages[1]?.role==='user'&&messages[2]?.role==='assistant'&&!messages[2].tool_calls?.length;
 if(plain&&process.env.IFA_FAST_ENGINE==='on')messages=recallIfaHistory(messages,historyLimit);
 while(plain&&historyBytes()>historyLimit&&removable())messages.splice(1,2);
 while(bytes()>budget&&removable())messages.splice(1,2);
 if(bytes()>budget)throw Object.assign(fail('IFA context is full. Shorten the request or start a new conversation.'),{code:'IFA_CONTEXT_FULL'});
 return {...req,messages,maxTokens,fallbackModel:null};
}
export class IfaAdapter implements ProviderAdapter {
 readonly name='IFA';
 private upstream=new OpenAICompatibleAdapter({name:'IFA',baseUrl:ORIGIN+'/v1',connectTimeoutMs:90000,idleTimeoutMs:120000,requestTimeoutMs:240000,redirect:'error',transformBody:body=>({...body,cache_prompt:true})});
 async *stream(req:ProviderRequest):AsyncGenerator<ProviderChunk>{
  if(isAiPaused())throw new AiPausedError();
  if(process.env.IFA_LOCAL_CHAT_ENABLED!=='1')throw fail('IFA inference is not enabled',503);
  const started=Date.now();
  const release=await acquireIfa(req.signal);
  const queueMs=Date.now()-started;
  if(!release){recordIfaFastMetric({path:'model',queueMs,totalMs:queueMs,ok:false});throw fail('IFA is busy; retry shortly',429);}
  let firstAt:number|undefined,inputTokens:number|undefined,outputTokens:number|undefined,cachedInput:number|undefined,ok=false;
  try{
   if(isAiPaused())throw new AiPausedError();
   const signal=req.signal?AbortSignal.any([req.signal,AbortSignal.timeout(5000)]):AbortSignal.timeout(5000);
   const response=await fetch(ORIGIN+'/v1/models',{signal,redirect:'error'});
   if(!response.ok)throw fail('IFA is offline',503);
   const json=await response.json() as {data?:Array<{id:string;meta?:{n_ctx?:number}}>};
   const model=json.data?.find(m=>m.id===req.model);
   if(!model)throw fail('Expected IFA model is not loaded',503);
   const context=Number.isInteger(model.meta?.n_ctx)&&model.meta!.n_ctx!>=1024?Math.min(model.meta!.n_ctx!,16384):4096;
   const prepared=prepareIfaRequest(req,context);
   let finished=false;
   for await(const chunk of this.upstream.stream(prepared)){
    // A no-tool turn must never trigger a second generation via a hallucinated tool call.
    if(chunk.type==='tool_call'&&!prepared.tools?.length)throw fail('IFA returned an unexpected tool call',503);
    if(chunk.type==='text'&&chunk.text.trim()&&firstAt===undefined)firstAt=Date.now();
    if(chunk.type==='usage'){inputTokens=chunk.input;outputTokens=chunk.output;cachedInput=chunk.cachedInput;}
    if(chunk.type==='finish')finished=true;
    yield chunk;
   }
   if(!finished)throw fail('IFA returned an incomplete response',503);
   ok=true;
  }finally{const end=Date.now();recordIfaFastMetric({path:'model',queueMs,firstMs:firstAt===undefined?undefined:firstAt-started,totalMs:end-started,inputTokens,outputTokens,cachedInput,generationMs:firstAt===undefined?undefined:end-firstAt,ok});release();}
 }
}
