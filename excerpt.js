import {analyzeLevel} from './levels.js';
import {sustained} from './score.js';

// Cropping is requested in seconds. Use the decoded onset unless an explicit
// offset was supplied. No filename or search-term dependent cut points.
export function excerpt(cue,clip,ac){
 if(cue.kind!=='fx'||!clip.buffer?.getChannelData)return clip;
 const {buffer,item}=clip,full=buffer.duration;
 // Keep the entire take for a character range, including local and remote
 // recordings without a preset. Never repeat long trailing digital silence.
 if(sustained(cue)){
   const offset=cue.startSec??clip.offset??0;
   if(offset>=full)throw Error('截取起点超过声音时长');
   if(item.trim)return {...clip,offset};
   let last=Math.floor(offset*buffer.sampleRate);
   for(let ch=0;ch<buffer.numberOfChannels;ch++){
     const data=buffer.getChannelData(ch);
     let end=data.length;
     while(end>last&&Math.abs(data[end-1])<.0001)end--;
     last=Math.max(last,end);
   }
   const loopEnd=Math.min(full,last/buffer.sampleRate+.025);
   return {...clip,offset,loopEnd};
 }
 const explicit=Number.isFinite(cue.startSec)&&cue.startSec>=0;
 if(explicit&&cue.startSec>=full)throw Error('截取起点超过声音时长');
 if(!explicit&&(item.trim||!cue.seconds||full<=cue.seconds))return clip;
 const start=explicit?cue.startSec:clip.offset??0;
 if(!cue.seconds)return {...clip,offset:start,startSec:start};
 const seconds=cue.seconds;
 const rate=buffer.sampleRate,from=Math.floor(start*rate);
 const length=Math.min(buffer.length-from,Math.ceil(seconds*rate));
 if(!ac.createBuffer||!(length>0))return clip;
 const slice=ac.createBuffer(buffer.numberOfChannels,length,rate);
 for(let ch=0;ch<buffer.numberOfChannels;ch++){
   slice.getChannelData(ch).set(buffer.getChannelData(ch).subarray(from,from+length));
 }
 const {scale,peak}=analyzeLevel(slice);
 if(peak<.0002&&!explicit)throw Error('片段接近静音');
 return {...clip,buffer:slice,scale,offset:0,startSec:from/rate};
}
