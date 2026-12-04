import {authFetch} from './authFetch';

export type DatasetKind='text'|'speech'|'vision';
export type DatasetSample={id:string;name:string;sourcePath?:string;consent:true;text?:string;speaker?:string;voice_id?:'mugisha'|'gasaro';tts_consent?:true;label?:string;data?:string};
export type DatasetState=Record<DatasetKind,DatasetSample[]>;
export type DatasetChange={kind:DatasetKind;id:string;sample:DatasetSample|null};
type Pending=DatasetChange&{key:string;scope:string;revision:string;created:number};
const kinds:DatasetKind[]=['text','speech','vision'];
export const emptyDataset=():DatasetState=>({text:[],speech:[],vision:[]});
const dbName='bwenge-ifa-private-recovery-v1';
const storeName='outbox';
function openDB():Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{
  const r=indexedDB.open(dbName,1);
  r.onupgradeneeded=()=>r.result.createObjectStore(storeName,{keyPath:'key'});
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error??Error('Local recovery storage unavailable'));r.onblocked=()=>reject(Error('Local recovery database is blocked'));
 });
}
async function transact<T>(mode:IDBTransactionMode,work:(store:IDBObjectStore,set:(v:T)=>void)=>void):Promise<T>{
 const db=await openDB();
 try{return await new Promise<T>((resolve,reject)=>{
  const tx=db.transaction(storeName,mode);let value:T;
  tx.oncomplete=()=>resolve(value);tx.onabort=()=>reject(tx.error??Error('Local recovery write aborted'));tx.onerror=()=>reject(tx.error??Error('Local recovery storage failed'));
  try{work(tx.objectStore(storeName),v=>{value=v;});}catch(e){tx.abort();reject(e);}
 });}finally{db.close();}
}
async function pending(scope:string){
 return transact<Pending[]>('readonly',(store,set)=>{
  const prefix=scope+':';
  const req=store.getAll(IDBKeyRange.bound(prefix,prefix+'\uffff'));
  req.onsuccess=()=>set((req.result as Pending[]).sort((a,b)=>a.created-b.created));
 });
}
export async function getDatasetScope(){
 const r=await authFetch('/api/ifa/dataset-storage');
 if(!r.ok)throw Error('Sign in to load private dataset storage.');
 const b=await r.json();
 if(typeof b.scope!=='string'||!/^[a-f0-9]{64}$/.test(b.scope))throw Error('Invalid dataset storage account');
 return b.scope as string;
}
export async function stageDatasetChanges(scope:string,changes:DatasetChange[]){
 await transact<void>('readwrite',(store,set)=>{
  for(const c of changes)store.put({...c,scope,key:scope+':'+c.kind+':'+c.id,revision:crypto.randomUUID(),created:Date.now()} satisfies Pending);
  set(undefined);
 });
}
export function applyDatasetChanges(state:DatasetState,changes:DatasetChange[]):DatasetState{
 const next={...state};
 for(const kind of kinds){
  const map=new Map(state[kind].map(s=>[s.id,s]));
  for(const c of changes)if(c.kind===kind){if(c.sample)map.set(c.id,c.sample);else map.delete(c.id);}
  next[kind]=Array.from(map.values());
 }
 return next;
}
async function acknowledge(item:Pending){
 await transact<void>('readwrite',(store,set)=>{
  const r=store.get(item.key);
  r.onsuccess=()=>{if(r.result?.revision===item.revision)store.delete(item.key);};
  set(undefined);
 });
}
export async function loadDataset(scope:string){
 const responses=await Promise.all(kinds.map(async kind=>{
  const r=await authFetch('/api/ifa/dataset-storage/'+kind,{headers:{'X-IFA-Dataset-Scope':scope}});
  if(!r.ok)throw Error('Server dataset could not be loaded.');
  const b=await r.json();
  if(!Array.isArray(b.samples))throw Error('Invalid dataset response');
  return [kind,b.samples] as const;
 }));
 const state=Object.fromEntries(responses) as DatasetState;
 const queued=await pending(scope);
 return {samples:applyDatasetChanges(state,queued),pending:queued.length};
}
export async function recoverPendingDataset(scope:string){const queued=await pending(scope);return {changes:queued as DatasetChange[],pending:queued.length};}
export async function syncDataset(scope:string,onProgress?:(count:number)=>void){
 // Same-origin tabs may both retry; each operation is idempotent and acknowledged by revision.
 const queued=await pending(scope);let remaining=queued.length;
 for(const item of queued){
  const r=await authFetch('/api/ifa/dataset-storage/'+item.kind+'/'+encodeURIComponent(item.id),{method:item.sample?'PUT':'DELETE',headers:{'Content-Type':'application/json','X-IFA-Dataset-Scope':scope},...(item.sample?{body:JSON.stringify(item.sample)}:{})});
  if(!r.ok){const b=await r.json().catch(()=>({}));throw Error(b.error??('Server save failed (HTTP '+r.status+'). Your local recovery copy is retained.'));}
  await acknowledge(item);onProgress?.(--remaining);
 }
 return (await pending(scope)).length;
}
