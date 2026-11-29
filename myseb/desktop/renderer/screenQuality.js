'use strict';
// Preserve native resolution in the focused view; congestion control may lower the actual rate.
(function(root){
  function screenEncoding(level,width,height){
    const pixels=Math.max(1,Number(width)||1920)*Math.max(1,Number(height)||1080);
    if(level==='high'){
      const bitrate=pixels>=3840*2160?12000000:pixels>=2560*1440?8000000:pixels>=1920*1080?5000000:3000000;
      return {maxBitrate:bitrate,maxFramerate:15,scaleResolutionDownBy:1};
    }
    if(level==='mid')return {maxBitrate:1800000,maxFramerate:8,scaleResolutionDownBy:Math.max(1,Math.ceil(Math.sqrt(pixels/(1280*720))))};
    if(level==='tiny')return {maxBitrate:80000,maxFramerate:2,scaleResolutionDownBy:Math.max(2,Math.ceil(Math.sqrt(pixels/(320*180))))};
    return {maxBitrate:350000,maxFramerate:5,scaleResolutionDownBy:Math.max(1,Math.ceil(Math.sqrt(pixels/(640*360))))};
  }
  if(typeof module!=='undefined'&&module.exports)module.exports={screenEncoding};
  else root.mysebScreenEncoding=screenEncoding;
})(typeof window==='undefined'?null:window);
