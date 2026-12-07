import type { PlanId } from '../../billing/plans.js';
import type { TaskClass } from './taskClassifier.js';
/**
 * The local IFA model (AfriqueQwen 4B) is BLOCKED. Chat is answered by the Claude API. Nothing the settings AI_IFA_ROUTING or
 * IFA_LOCAL_CHAT_ENABLED say can start it: only the separate, deliberate IFA_ALLOW_LOCAL_MODEL=on lifts the block.
 */
export const ifaBlocked=(env=process.env)=>env.IFA_ALLOW_LOCAL_MODEL!=='on';
export const ifaLocalEnabled=(env=process.env)=>!ifaBlocked(env)&&env.IFA_LOCAL_CHAT_ENABLED==='1';
export const ifaRoutingEnabled=(env=process.env)=>!ifaBlocked(env)&&env.AI_IFA_ROUTING==='on';
/** Optional server-side account allowlist. Empty configured list denies everyone; unset preserves the existing global rollout. */
export function ifaRoutingForUser(userId: string | undefined, env = process.env): boolean {
  if (!ifaRoutingEnabled(env)) return false;
  const configured = env.AI_IFA_CANARY_USER_IDS;
  if (configured === undefined) return true;
  return !!userId && configured.split(',').map(id => id.trim()).filter(Boolean).includes(userId);
}
export const ifaToolsEnabled=(env=process.env)=>env.AI_IFA_TOOL_CALLS==='on';
/** Both local lanes are reserved ids: no external token invoice, so no credits are charged for either. */
export const isIfaModel=(id:string|null|undefined)=>typeof id==='string'&&/^(?:ifa-afrique-4b|ifa-fast)(?:-[a-z0-9-]{1,48})?$/.test(id);
export const ifaModelId=()=>process.env.IFA_LOCAL_MODEL_ID||'ifa-afrique-4b';
/** Optional second, smaller local model for greetings and short questions. Off unless IFA_FAST_MODEL_ID names a reserved `ifa-fast…` alias. */
export const ifaFastModelId=(env=process.env):string|null=>{const id=env.IFA_FAST_MODEL_ID?.trim();return id&&/^ifa-fast(?:-[a-z0-9-]{1,48})?$/.test(id)?id:null;};
export type IfaLane='main'|'fast';
/** Light requests go to the fast model when it is configured; everything else, and every tool or file turn, stays on the main model. Never a paid model. */
export function ifaLaneFor(task:TaskClass,opts:{hasTools?:boolean;hasFiles?:boolean;hasImages?:boolean},env=process.env):{lane:IfaLane;model:string}{
 const fast=ifaFastModelId(env);
 if(fast&&task==='SIMPLE'&&!opts.hasTools&&!opts.hasFiles&&!opts.hasImages)return{lane:'fast',model:fast};
 return{lane:'main',model:env.IFA_LOCAL_MODEL_ID||'ifa-afrique-4b'};
}
/** Where each local model is served. Loopback only, so a bad setting cannot point the server at another host. */
export function ifaOrigin(lane:IfaLane,env=process.env):string{
 const fallback=lane==='fast'?'http://127.0.0.1:18082':'http://127.0.0.1:18080';
 const raw=lane==='fast'?env.IFA_FAST_ORIGIN:env.IFA_LOCAL_ORIGIN;
 if(!raw)return fallback;
 try{const u=new URL(raw);return u.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)&&!u.username&&!u.pathname.replace(/\/$/,'')?u.origin:fallback;}catch{return fallback;}
}
export type IfaDecision='legacy'|'local'|'premium_required'|'external';
/** Enabled Auto routes supported text locally for every plan. */
export function selectIfaRoute(_plan:PlanId,_task:TaskClass,opts:{hasFiles?:boolean;hasImages?:boolean;requiresPremium?:boolean;hasTools?:boolean;localSafeTools?:boolean;promptLength?:number},enabled=ifaRoutingEnabled()):IfaDecision {
 if(!enabled)return 'legacy';
 const advanced=!!(opts.hasFiles||opts.hasImages||opts.requiresPremium);
 // Auto never invokes a paid model. Explicit Haiku is resolved before this policy.
 return advanced||(opts.hasTools&&!opts.localSafeTools)?'premium_required':'local';
}
export const IFA_LOCAL_TOOLS=['create_text_file','calculate_arithmetic'] as const;
/** This small allowlist is independent of model instructions. No network, admin, billing or marking tools. */
export function localToolNames(requested:boolean,enabled=ifaToolsEnabled(),arithmeticRequested=false):string[]{return enabled?[...(requested?['create_text_file']:[]),...(arithmeticRequested?['calculate_arithmetic']:[])]:[];}
export const IFA_SYSTEM='You are Bwenge IFA, adapted from McGill NLP AfriqueQwen. Uri IFA, umufasha wakozwe na Bwenge. Be concise and accurate; admit uncertainty.';
