export type IfaOutcome='ok'|'error'|'cancelled'|'busy'|'unavailable';
type Sample={outcome?:IfaOutcome;lane?:'main'|'fast';path:'instant'|'model';firstMs?:number;totalMs:number;ok:boolean;queueMs?:number;inputTokens?:number;outputTokens?:number;cachedInput?:number;generationMs?:number};
const recent:Sample[]=[];
const startedAt=new Date().toISOString();
export function recordIfaFastMetric(sample:Sample){
 recent.push({...sample});
 if(recent.length>200)recent.shift();
}
function percentile(values:number[],p:number):number|null{
 if(!values.length)return null;
 const sorted=[...values].sort((a,b)=>a-b);
 return Math.round(sorted[Math.max(0,Math.ceil(sorted.length*p)-1)]);
}
export function ifaMetricsSnapshot(){
 const successful=recent.filter(s=>s.ok);
 const model=successful.filter(s=>s.path==='model');
 const first=model.flatMap(s=>s.firstMs===undefined?[]:[s.firstMs]);
 const queue=recent.flatMap(s=>s.queueMs===undefined?[]:[s.queueMs]);
 const speeds=model.flatMap(s=>s.outputTokens&&s.generationMs&&s.generationMs>0?[Math.max(0,s.outputTokens-1)*1000/s.generationMs]:[]);
 const measuredCache=model.filter(s=>typeof s.cachedInput==='number'&&typeof s.inputTokens==='number'&&s.inputTokens>0&&s.cachedInput>=0&&s.cachedInput<=s.inputTokens);
 const cacheInput=measuredCache.reduce((n,s)=>n+s.inputTokens!,0);
 const cacheSaved=measuredCache.reduce((n,s)=>n+s.cachedInput!,0);
 const count=(o:IfaOutcome)=>recent.filter(s=>s.outcome===o).length;
 return {outcomes:{ok:count('ok'),error:count('error'),cancelled:count('cancelled'),busy:count('busy'),unavailable:count('unavailable')},lanes:{main:model.filter(s=>(s.lane??'main')==='main').length,fast:model.filter(s=>s.lane==='fast').length},firstTokenP99Ms:percentile(first,.99),queueP95Ms:percentile(queue,.95),cacheSamples:measuredCache.length,cachedInputPercent:cacheInput?Math.round(100*cacheSaved/cacheInput):null,startedAt,samples:recent.length,successful:successful.length,failed:recent.length-successful.length,instant:successful.filter(s=>s.path==='instant').length,model:model.length,firstTokenP50Ms:percentile(first,.5),firstTokenP95Ms:percentile(first,.95),queueP50Ms:percentile(queue,.5),totalP50Ms:percentile(model.map(s=>s.totalMs),.5),generationTokensPerSecondP50:speeds.length?Math.round(percentile(speeds.map(n=>n*100),.5)!)/100:null};
}
