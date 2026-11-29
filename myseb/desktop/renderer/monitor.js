'use strict';
// Own renderer only; no credentials or media access is injected into external forms.
window.setupMonitor = (() => {
  let req={}, camera=null, screen=null, mic=null, idStatus='none', missing=[], interval, cursor=0, busy=false, active=false, iceConfig=null, iceExpiry=0, signalBusy=false, signalTimer=null, peers=new Map(), levels=new Map(), queuedIce=new Map(), videos=new Map();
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
    const c=document.createElement('canvas');const scale=Math.min(1,w/v.videoWidth,h/v.videoHeight);c.width=Math.max(1,Math.round(v.videoWidth*scale));c.height=Math.max(1,Math.round(v.videoHeight*scale));c.getContext('2d').drawImage(v,0,0,c.width,c.height);
    const limit=s===screen?30000:s===camera&&w<=320?16000:140000;
    for(let q=quality;q>=.25;q-=.1){const data=c.toDataURL('image/jpeg',q);if(data.length<=limit)return data;}
    while(c.width>160){const next=document.createElement('canvas');next.width=Math.round(c.width*.75);next.height=Math.round(c.height*.75);next.getContext('2d').drawImage(c,0,0,next.width,next.height);c.width=next.width;c.height=next.height;c.getContext('2d').drawImage(next,0,0);const data=c.toDataURL('image/jpeg',.45);if(data.length<=limit)return data;}return null;
  }
  async function signal(msg){return window.myseb.monitorSignal({msg});}
  function close(viewer){peers.get(viewer)?.close();peers.delete(viewer);levels.delete(viewer);queuedIce.delete(viewer);}
  async function quality(pc,viewer,level){
    levels.set(viewer,level);
    for(const sender of pc.getSenders()){
      const t=sender.track;if(!t||t.kind!=='video')continue;
      const isScreen=screen?.getVideoTracks().includes(t);
      const [bitrate,fps,scale]=({high:[1000000,24,1],mid:[350000,12,1],low:[120000,8,2],tiny:[40000,4,4]}[level]||[120000,8,2]);
      const p=sender.getParameters();if(!p.encodings?.length)continue;
      const settings=t.getSettings();
      Object.assign(p.encodings[0],isScreen?window.mysebScreenEncoding(level,settings.width,settings.height):{maxBitrate:bitrate,maxFramerate:fps,scaleResolutionDownBy:scale});
      if(isScreen)p.degradationPreference='maintain-resolution';
      await sender.setParameters(p).catch(()=>{});
    }
  }
  async function signals(){
    if(req.mode!=='live'||signalBusy||!interval)return;
    signalBusy=true;
    try {
    const r=await window.myseb.monitorSignal({after:cursor});
    if(r.error)return;
    if(Number.isSafeInteger(r.next)&&r.next<cursor)cursor=0;
    for(const m of r.msgs||[]){
      cursor=Math.max(cursor,m.n||0);
      try {
        if(m.type==='watch'){
          close(m.viewer);if(peers.size>=2)continue;
          if(!iceConfig||Date.now()>=iceExpiry){const cfg=await window.myseb.monitorIce();if(cfg.error)continue;iceConfig=cfg.iceServers||[];iceExpiry=Date.now()+3600000;}
          const pc=new RTCPeerConnection({iceServers:iceConfig});peers.set(m.viewer,pc);
          pc.onconnectionstatechange=()=>{if(pc.connectionState==='failed'&&peers.get(m.viewer)===pc)close(m.viewer);};
          for(const stream of [camera,screen,mic])for(const track of stream?.getTracks()||[])if(track.readyState==='live')pc.addTrack(track,stream);
          pc.onicecandidate=e=>{if(e.candidate)void signal({type:'ice',viewer:m.viewer,candidate:e.candidate.toJSON()});};
          await pc.setLocalDescription(await pc.createOffer());await quality(pc,m.viewer,'low');await signal({type:'offer',viewer:m.viewer,sdp:pc.localDescription.sdp,...(screen?{screenStream:screen.id}:{})});
        }else if(m.type==='answer'){const pc=peers.get(m.viewer);if(pc?.signalingState==='have-local-offer'){await pc.setRemoteDescription({type:'answer',sdp:m.sdp});for(const c of queuedIce.get(m.viewer)||[])await pc.addIceCandidate(c).catch(()=>{});queuedIce.delete(m.viewer);await quality(pc,m.viewer,levels.get(m.viewer)||'low');}}
        else if(m.type==='ice'){const pc=peers.get(m.viewer);if(pc?.remoteDescription)await pc.addIceCandidate(m.candidate);else if(pc)queuedIce.set(m.viewer,[...(queuedIce.get(m.viewer)||[]),m.candidate].slice(-64));}
        else if(m.type==='quality'){const pc=peers.get(m.viewer);if(pc)await quality(pc,m.viewer,m.level);}
        else if(m.type==='unwatch')close(m.viewer);
        else if(m.type==='listen'){for(const t of mic?.getAudioTracks()||[])t.enabled=m.on===true;}
      }catch{/* lecturer may reconnect */}
    }
    if(Number.isSafeInteger(r.next))cursor=r.next;
    }finally{signalBusy=false;}
  }
  async function report(){
    if(busy)return;busy=true;
    try{
      const r=await window.myseb.monitorReport({camera:live(camera,'video')?'on':'off',screenState:live(screen,'video')?'on':'off',audioReady:live(mic,'audio'),frame:await picture(camera,160,120,.5),screen:await picture(screen,960,540,.72)});
      if(r.error){missing=['connection'];return;}
      req=r.requirements||req;idStatus=r.idStatus||idStatus;missing=r.missing||[];
      if(!needCamera()){stop(camera);camera=null;}if(!needScreen()){stop(screen);screen=null;}if(!needMic()){stop(mic);mic=null;}
      if(req.mode!=='live')for(const viewer of peers.keys())close(viewer);
    }finally{busy=false;}
  }
  async function setup(kind){
    if(kind==='camera'){stop(camera);camera=await navigator.mediaDevices.getUserMedia({video:true});}
    if(kind==='screen'){stop(screen);screen=await navigator.mediaDevices.getDisplayMedia({video:{width:{ideal:3840},height:{ideal:2160},frameRate:{ideal:15,max:15}},audio:false});const t=screen.getVideoTracks()[0];t.contentHint='detail';if(t.getSettings().displaySurface&&t.getSettings().displaySurface!=='monitor'){stop(screen);screen=null;throw Error('Share the entire screen.');}}
    if(kind==='mic'){stop(mic);mic=await navigator.mediaDevices.getUserMedia({audio:true});mic.getAudioTracks().forEach(t=>t.enabled=false);}
    if(kind==='id'){const own=!live(camera,'video');const source=own?await navigator.mediaDevices.getUserMedia({video:true}):camera;try{const image=await picture(source,640,480,.6);if(!image)throw Error('Camera not ready. Try again.');const r=await window.myseb.monitorId({image});if(r.error)throw Error(r.error);idStatus=r.idStatus;}finally{if(own)stop(source);}}
    await report();
  }
  function configure(r,status){req=r||req;idStatus=status||idStatus;if(!interval){interval=setInterval(()=>void report().catch(()=>{}),4000);signalTimer=setInterval(()=>void signals().catch(()=>{}),1000);void report().catch(()=>{});}}
  function items(){return [...(needCamera()?[['camera','Camera',live(camera,'video')&&!missing.includes('camera')]]:[]),...(needScreen()?[['screen','Entire screen',live(screen,'video')&&!missing.includes('screen sharing')]]:[]),...(needMic()?[['mic','Microphone',live(mic,'audio')&&!missing.includes('microphone')]]:[]),...(req.idCheck?[['id',idStatus==='pending'?'Waiting for lecturer approval':'Student ID card',idStatus==='approved']]:[])];}
  function end(){clearInterval(interval);clearInterval(signalTimer);interval=null;signalTimer=null;iceConfig=null;iceExpiry=0;cursor=0;for(const s of [camera,screen,mic])stop(s);for(const viewer of peers.keys())close(viewer);}
  return {configure,items,setup,report,end,ready:()=>items().every(x=>x[2])&&!missing.includes('connection')};
})();
