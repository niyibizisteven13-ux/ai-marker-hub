import type { ChatMessage } from '../types.js';

const size=(messages:ChatMessage[])=>Buffer.byteLength(JSON.stringify(messages));
const terms=(text:string)=>new Set(text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)?.filter(t=>!['the','and','what','about','this','that','with','from','please','explain','tell','how','you','your','les','des','une','est','que','dans','sur','moi','iki','uko','kuri','mu'].includes(t))??[]);

/** Bounded, request-local lexical recall. Preserve exact message roles and chronology.
 * No generated summary, external model, persistent cache or cross-account data.
 * Only handles strictly alternating plain user/assistant history with a final user query.
 */
export function recallIfaHistory(messages:ChatMessage[],budget:number):ChatMessage[]{
 const last=messages[messages.length-1];
 if(messages.length<6||messages[0]?.role!=='system'||last?.role!=='user'||typeof last.content!=='string'||(messages.length-2)%2!==0)return messages;
 const history=messages.slice(1,-1);
 if(history.some((m,i)=>m.role!==(i%2===0?'user':'assistant')||typeof m.content!=='string'||m.tool_calls?.length||m.providerState))return messages;
 if(size(history)<=budget)return messages;
 const pairs=Array.from({length:history.length/2},(_,i)=>history.slice(i*2,i*2+2));
 const latest=pairs.length-1;
 const selected=new Set([latest]);
 const query=terms(last.content);
 // Preserve recent exchange, then prefer older pairs with actual lexical overlap.
 const ranked=pairs.slice(0,-1).map((pair,i)=>{
  const words=terms(pair.map(m=>m.content).join(' '));
  return {i,score:[...query].filter(word=>words.has(word)).length};
 }).sort((a,b)=>b.score-a.score||b.i-a.i);
 for(const {i,score} of ranked){
  if(score===0)continue;
  const candidate=pairs.flatMap((p,j)=>selected.has(j)||i===j?p:[]);
  if(size(candidate)<=budget)selected.add(i);
 }
 return [messages[0],...pairs.flatMap((p,i)=>selected.has(i)?p:[]),last];
}
