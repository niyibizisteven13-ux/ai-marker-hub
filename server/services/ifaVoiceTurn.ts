import {spawn} from 'node:child_process';
import {isAbsolute} from 'node:path';

const maxAudio=3*1024*1024;
const envKeys=['IFA_VOICE_SCRIPT','IFA_VOICE_ASR_CHECKPOINT','IFA_VOICE_TEXT_CHECKPOINT','IFA_VOICE_TTS_CHECKPOINT'] as const;
let running=false;
function runtimePort(){
 const p=Number(process.env.IFA_RUNTIME_PORT||8765);if(!Number.isInteger(p)||p<1024||p>65535)throw Error('Invalid runtime port');return p;
}
function persistentConfigured(){return typeof process.env.IFA_RUNTIME_TOKEN==='string'&&process.env.IFA_RUNTIME_TOKEN.length>=32;}
const ggufBridgeConfigured=()=>process.env.IFA_VOICE_GGUF_BRIDGE==='1'&&['IFA_VOICE_SCRIPT','IFA_VOICE_ASR_CHECKPOINT','IFA_VOICE_TTS_CHECKPOINT','IFA_VOICE_CODE_DIR'].every(k=>!!process.env[k]&&isAbsolute(process.env[k]!));
export function voiceConfigured(){return ggufBridgeConfigured()||persistentConfigured()||envKeys.every(k=>!!process.env[k]&&isAbsolute(process.env[k]!));}
export async function runtimeRequest(path:'/health'|'/text'|'/image'|'/voice',body?:unknown){
 if(!persistentConfigured())throw Error('Persistent IFA runtime not configured');
 const r=await fetch('http://127.0.0.1:'+runtimePort()+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+process.env.IFA_RUNTIME_TOKEN,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(90000),redirect:'error'});
 if(!r.ok)throw Error('Native IFA runtime unavailable or request failed ('+r.status+')');
 const raw=await r.text();if(raw.length>5*1024*1024)throw Error('Runtime response too large');
 return JSON.parse(raw);
}
export async function runtimeStatus(){
 if(!persistentConfigured())return {configured:voiceConfigured(),ready:false,mode:'legacy-turn-based'};
 try{const health=await runtimeRequest('/health');return {configured:true,ready:health.ready===true,mode:'persistent-native',version:health.version,device:health.device,vqa:health.vqa===true};}catch{return {configured:false,ready:false,mode:'persistent-native'};}
}
export function validateVoiceTurn(body:unknown){
 const b=body as any;
 if(!b||!['mugisha','gasaro'].includes(b.voice)||typeof b.audio!=='string'||b.audio.length>Math.ceil(maxAudio/3)*4||!b.audio.length||b.audio.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(b.audio))throw Error('Invalid voice or audio');
 const raw=Buffer.from(b.audio,'base64');
 if(!raw.length||raw.length>maxAudio||raw.toString('base64')!==b.audio)throw Error('Invalid audio');
 const history=b.history??[];
 if(!Array.isArray(history)||history.length>4||history.some(t=>!t||typeof t.user!=='string'||typeof t.assistant!=='string'||t.user.length>500||t.assistant.length>500))throw Error('Invalid conversation history');
 return {voice:b.voice,audio:b.audio,history:history.map(t=>({user:t.user,assistant:t.assistant}))};
}
export async function runVoiceTurn(request:ReturnType<typeof validateVoiceTurn>):Promise<unknown>{
 if(!ggufBridgeConfigured()&&persistentConfigured())return runtimeRequest('/voice',request);
 if(!voiceConfigured())throw Error('Voice inference not configured');
 if(running)throw Error('Voice inference is busy');
 running=true;
 try{
  return await new Promise((resolve,reject)=>{
   const child=spawn(process.env.IFA_VOICE_PYTHON||'python3',[process.env.IFA_VOICE_SCRIPT!],{stdio:['pipe','pipe','ignore'],shell:false});
   let output='',settled=false;
   const fail=(message:string)=>{if(settled)return;settled=true;clearTimeout(timer);child.kill('SIGKILL');reject(Error(message));};
   const timer=setTimeout(()=>fail('Voice inference timed out'),90000);
   child.on('error',()=>fail('Voice runtime unavailable'));
   child.stdin.on('error',()=>fail('Voice runtime input failed'));
   child.stdout.setEncoding('utf8');
   child.stdout.on('data',(chunk:string)=>{output+=chunk;if(output.length>5*1024*1024)fail('Voice response too large');});
   child.on('close',code=>{
    if(settled)return;clearTimeout(timer);settled=true;
    try{
     const value=JSON.parse(output.trim());
     if(code!==0||typeof value.transcript!=='string'||typeof value.reply!=='string')throw Error('Model did not complete the voice turn');
     resolve(value);
    }catch{reject(Error('Voice model failed. Check deployed checkpoints.'));}
   });
   child.stdin.end(JSON.stringify(request));
  });
 }finally{running=false;}
}
