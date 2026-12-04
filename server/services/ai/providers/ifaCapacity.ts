/** One process-wide generation slot shared with the private IFA chat. Nexus uses llama.cpp -np 1. */
let occupied=false;
export function tryAcquireIfa(): (()=>void)|null {
 if(occupied)return null;occupied=true;let released=false;
 return ()=>{if(!released){released=true;occupied=false;}};
}
let waiting=0;
export async function acquireIfa(signal?:AbortSignal,waitMs=15000):Promise<(()=>void)|null>{
 if(signal?.aborted)throw signal.reason;
 const immediate=tryAcquireIfa();if(immediate)return immediate;
 if(waiting>=2)return null;
 waiting++;
 try{
  const deadline=Date.now()+waitMs;
  while(Date.now()<deadline){
   if(signal?.aborted)throw signal.reason;
   await new Promise<void>(resolve=>setTimeout(resolve,200));
   if(signal?.aborted)throw signal.reason;
   const slot=tryAcquireIfa();if(slot)return slot;
  }
  return null;
 }finally{waiting--;}
}
