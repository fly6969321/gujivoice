import {oneClap} from './fit.js';

// Per-event edit decisions never modify a recording in the library.
// Use 20 ms energy frames for activity, with a quieter lead-in for transients.
function activeStart(buffer,seconds,single,background){
 const left=buffer.getChannelData(0),right=buffer.numberOfChannels>1?buffer.getChannelData(1):left;
 const hop=Math.max(1,Math.round(buffer.sampleRate*.02));
 const power=new Float32Array(Math.ceil(left.length/hop));
 let peak=0,peakAt=0;
 for(let i=0;i<power.length;i++){
   let e=0;
   const end=Math.min(left.length,(i+1)*hop);
   for(let j=i*hop;j<end;j+=3)e+=left[j]*left[j]+right[j]*right[j];
   power[i]=Math.sqrt(e/hop);
   if(power[i]>peak){peak=power[i];peakAt=i}
 }
 const width=Math.max(1,Math.round(seconds*buffer.sampleRate/hop));
 let best=0,sum=0,index=0;
 if(single){
   index=peakAt;
   while(index>0&&power[index-1]>peak*.08&&peakAt-index<width*.45)index--;
 }else{
   // Favor sustained activity over a single unrelated bump in a long take.
   // For distant voices, prefer a steady bed to a foreground shout.
   if(background){
     const sorted=power.slice().sort();
     const middle=Math.max(peak*.04,sorted[Math.floor(sorted.length*.55)]);
     for(let i=0;i<power.length;i++){
       const ratio=power[i]/middle;
       power[i]=Math.min(1,ratio)-Math.max(0,ratio-1.7)*.65;
     }
   }
   const cap=background?1:peak*.4;
   for(let i=0;i<power.length;i++){
     sum+=Math.min(power[i],cap);
     if(i>=width)sum-=Math.min(power[i-width],cap);
     if(i>=width-1&&sum>best){best=sum;index=Math.max(0,i+1-width)}
   }
   if(background)return index*hop/buffer.sampleRate;
   while(index<power.length&&power[index]<peak*.035)index++;
   const cut=index;
   while(index>0&&power[index-1]>peak*.04&&cut-index<width*.25)index--;
 }
 return Math.max(0,(index-2)*hop/buffer.sampleRate);
}

// A single hit can be part of a whole take. Find an attack with a quiet
// lead and a decay, then stop before the next attack. Cache offsets only.
const hits=new WeakMap();
function isolatedHit(buffer){
 if(hits.has(buffer))return hits.get(buffer);
 const hop=Math.max(1,Math.round(buffer.sampleRate*.01));
 const a=buffer.getChannelData(0),b=buffer.numberOfChannels>1?buffer.getChannelData(1):a;
 const frames=new Float32Array(Math.ceil(a.length/hop));
 let peak=0;
 for(let i=0;i<frames.length;i++){
   let energy=0;
   for(let j=i*hop;j<Math.min((i+1)*hop,a.length);j+=2)energy+=a[j]*a[j]+b[j]*b[j];
   frames[i]=Math.sqrt(energy/hop);peak=Math.max(peak,frames[i]);
 }
 let best=null,score=0;
 for(let i=0;i<frames.length;i++){
   const level=frames[i];
   if(!level||level<peak*.28||level<frames[i-1]||level<frames[i+1])continue;
   let onset=i;
   while(onset>0&&frames[onset-1]>level*.07&&i-onset<4)onset--;
   let lead=0;
   for(let k=Math.max(0,onset-5);k<onset;k++)lead=Math.max(lead,frames[k]);
   if(lead>level*.1)continue;
   let quiet=0,end=i+1;
   for(;end<frames.length&&end-i<55;end++){
     quiet=frames[end]<level*.055?quiet+1:0;
     if(quiet>=4){
       end++;
       while(end<frames.length&&quiet<9&&frames[end]<level*.055){quiet++;end++}
       break;
     }
     if(end-i>=6&&frames[end]>level*.5)break;
   }
   if(quiet<4&&!(end===frames.length&&quiet>=1))continue;
   const quality=(level-2*lead)*Math.min(1,(end-i)/10);
   if(quality<=score)continue;
   score=quality;
   const start=Math.max(0,onset-3);
   best={start:start*hop/buffer.sampleRate,seconds:(end-start)*hop/buffer.sampleRate};
 }
 hits.set(buffer,best);
 return best;
}
const automatic=cue=>cue.id==='net'&&cue.kind==='fx'&&cue.startSec==null;
export function checkTransient(cue,clip){
 return !automatic(cue)||!oneClap(cue.q)||!clip.buffer?.getChannelData||!!isolatedHit(clip.buffer);
}

export function excerpt(cue,clip,ac){
 if(cue.kind!=='fx'||!clip.buffer?.getChannelData)return clip;
 const {buffer,item}=clip,full=buffer.duration;
 if(item.trim&&cue.startSec==null)return clip;
 const single=/clap\b|single knock|snap|click|slam|拍手|击掌|单次/i.test(cue.q||item.name);
 let seconds=cue.seconds||(item.preset?(cue.wait?18:12):item.source||full>18?(single?1.1:5):full);
 const explicit=Number.isFinite(cue.startSec)&&cue.startSec>=0;
 if(explicit&&cue.startSec>=full)throw Error('截取起点超过声音时长');
 const hit=automatic(cue)&&(oneClap(cue.q)||cue.traits?.split(' ').includes('single'))?isolatedHit(buffer):null;
 if(hit)seconds=Math.min(seconds,hit.seconds);
 if(!hit&&!explicit&&full<=seconds+.04)return clip;
 const background=/murmur|chatter|walla|babble/.test(cue.q||'');
 const start=explicit?cue.startSec:hit?.start??activeStart(buffer,seconds,single,background);
 const rate=buffer.sampleRate,from=Math.floor(start*rate);
 const length=Math.min(buffer.length-from,Math.ceil(seconds*rate));
 if(!ac.createBuffer||!(length>0))return clip;
 const slice=ac.createBuffer(buffer.numberOfChannels,length,rate);
 let peak=0,sq=0;
 for(let ch=0;ch<buffer.numberOfChannels;ch++){
   const samples=buffer.getChannelData(ch).subarray(from,from+length);
   slice.getChannelData(ch).set(samples);
   for(let k=0;k<length;k++){const n=samples[k];peak=Math.max(peak,Math.abs(n));sq+=n*n}
 }
 if(peak<.0002&&!explicit)throw Error('片段接近静音');
 const rms=Math.sqrt(sq/(buffer.numberOfChannels*length));
 return {...clip,buffer:slice,scale:Math.min(3,.87/peak,.12/rms),offset:0,startSec:from/rate};
}
