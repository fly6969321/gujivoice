// Per-event edit decisions never modify a recording in the library.
// Use 20 ms energy frames for activity, with a quieter lead-in for transients.
function activeStart(buffer,seconds,single){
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
   for(let i=0;i<power.length;i++){
     sum+=Math.min(power[i],peak*.4);
     if(i>=width)sum-=Math.min(power[i-width],peak*.4);
     if(sum>best){best=sum;index=Math.max(0,i+1-width)}
   }
   while(index<power.length&&power[index]<peak*.035)index++;
   const cut=index;
   while(index>0&&power[index-1]>peak*.04&&cut-index<width*.25)index--;
 }
 return Math.max(0,(index-2)*hop/buffer.sampleRate);
}

export function excerpt(cue,clip,ac){
 if(cue.kind!=='fx'||!clip.buffer?.getChannelData)return clip;
 const {buffer,item}=clip,full=buffer.duration;
 const single=/clap\b|single knock|snap|click|slam|拍手|击掌|单次/i.test(cue.q||item.name);
 const seconds=cue.seconds||(item.preset?(cue.wait?18:12):item.source||full>18?(single?1.1:5):full);
 const explicit=Number.isFinite(cue.startSec)&&cue.startSec>=0;
 if(explicit&&cue.startSec>=full)throw Error('截取起点超过声音时长');
 if(!explicit&&full<=seconds+.04)return clip;
 const start=explicit?cue.startSec:activeStart(buffer,seconds,single);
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
