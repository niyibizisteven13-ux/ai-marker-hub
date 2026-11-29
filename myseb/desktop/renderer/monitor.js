'use strict';
// Own renderer only; no credentials or media access is injected into external forms.
window.setupMonitor = (() => {
  let req={}, camera=null, screen=null, mic=null, idStatus='none', missing=[], interval, cursor=0, busy=false, active=false, peers=new Map(), videos=new Map();
  const live=(s,kind)=>!!s?.getTracks().some(t=>t.kind===kind&&t.readyState==='live');
  const needCamera=()=>req.mode!=='off'&&req.source!=='screen';
  const needScreen=()=>req.mode!=='off'&&req.source!=='camera';
  const needMic=()=>req.mode==='live'&&req.sound&&req.source!=='screen';
  function stop(s){s?.getTracks().forEach(t=>t.stop());if(videos.has(s)){videos.get(s).srcObject=null;videos.delete(s);}}
  async function picture(s,w,h,quality){
    if(!live(s,'video'))return null;
    let v=videos.get(s);
    if(!v){v=document.createElement('video');v.muted=true;v.playsInline=true;v.srcObject=s;videos.set(s,v);await v.play().catch(()=>{});}
    if(!v.videoWidth)return null;
    const c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').drawImage(v,0,0,w,h);return c.toDataURL('image/jpeg',quality);
  }
  async function signal(msg){return window.myseb.monitorSignal({msg});}
  function close(viewer){peers.get(viewer)?.close();peers.delete(viewer);}
  async function signals(){
    if(req.mode!=='live')return;
    const r=await window.myseb.monitorSignal({after:cursor});
    for(const m of r.msgs||[]){
      cursor=Math.max(cursor,m.n||0);
      try {
        if(m.type==='watch'){
          close(m.viewer);if(peers.size>=2)continue;
          const pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});peers.set(m.viewer,pc);
          for(const stream of [camera,screen,mic])for(const track of stream?.getTracks()||[])if(track.readyState==='live')pc.addTrack(track,stream);
          pc.onicecandidate=e=>{if(e.candidate)void signal({type:'ice',viewer:m.viewer,candidate:e.candidate.toJSON()});};
          await pc.setLocalDescription(await pc.createOffer());await signal({type:'offer',viewer:m.viewer,sdp:pc.localDescription.sdp,...(screen?{screenStream:screen.id}:{})});
        }else if(m.type==='answer'){const pc=peers.get(m.viewer);if(pc?.signalingState==='have-local-offer')await pc.setRemoteDescription({type:'answer',sdp:m.sdp});}
        else if(m.type==='ice'){await peers.get(m.viewer)?.addIceCandidate(m.candidate);}
        else if(m.type==='unwatch')close(m.viewer);
        else if(m.type==='listen'){for(const t of mic?.getAudioTracks()||[])t.enabled=m.on===true;}
      }catch{/* lecturer may reconnect */}
    }
  }
  async function report(){
    if(busy)return;busy=true;
    try{
      const r=await window.myseb.monitorReport({camera:live(camera,'video')?'on':'off',screenState:live(screen,'video')?'on':'off',audioReady:live(mic,'audio'),frame:await picture(camera,160,120,.5),screen:await picture(screen,320,180,.5)});
      if(r.error){missing=['connection'];return;}
      req=r.requirements||req;idStatus=r.idStatus||idStatus;missing=r.missing||[];
      if(!needCamera()){stop(camera);camera=null;}if(!needScreen()){stop(screen);screen=null;}if(!needMic()){stop(mic);mic=null;}
      await signals();
    }finally{busy=false;}
  }
  async function setup(kind){
    if(kind==='camera'){stop(camera);camera=await navigator.mediaDevices.getUserMedia({video:true});}
    if(kind==='screen'){stop(screen);screen=await navigator.mediaDevices.getDisplayMedia({video:true,audio:false});const t=screen.getVideoTracks()[0];if(t.getSettings().displaySurface&&t.getSettings().displaySurface!=='monitor'){stop(screen);screen=null;throw Error('Share the entire screen.');}}
    if(kind==='mic'){stop(mic);mic=await navigator.mediaDevices.getUserMedia({audio:true});mic.getAudioTracks().forEach(t=>t.enabled=false);}
    if(kind==='id'){const own=!live(camera,'video');const source=own?await navigator.mediaDevices.getUserMedia({video:true}):camera;try{const image=await picture(source,640,480,.6);if(!image)throw Error('Camera not ready. Try again.');const r=await window.myseb.monitorId({image});if(r.error)throw Error(r.error);idStatus=r.idStatus;}finally{if(own)stop(source);}}
    await report();
  }
  function configure(r,status){req=r||req;idStatus=status||idStatus;if(!interval){interval=setInterval(()=>void report(),4000);void report();}}
  function items(){return [...(needCamera()?[['camera','Camera',live(camera,'video')&&!missing.includes('camera')]]:[]),...(needScreen()?[['screen','Entire screen',live(screen,'video')&&!missing.includes('screen sharing')]]:[]),...(needMic()?[['mic','Microphone',live(mic,'audio')&&!missing.includes('microphone')]]:[]),...(req.idCheck?[['id',idStatus==='pending'?'Waiting for lecturer approval':'Student ID card',idStatus==='approved']]:[])];}
  function end(){clearInterval(interval);interval=null;for(const s of [camera,screen,mic])stop(s);for(const viewer of peers.keys())close(viewer);}
  return {configure,items,setup,report,end,ready:()=>items().every(x=>x[2])&&!missing.includes('connection')};
})();
