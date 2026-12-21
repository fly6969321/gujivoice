// Playback effects for narration and dialogue. Keep the provider's original bytes in the floor cache.
export function voiceTuning(value){
 const speed=Number.isFinite(value?.speed)?Math.round(value.speed*20)/20:1;
 const pitch=Number.isFinite(value?.pitch)?Math.round(value.pitch):0;
 return {speed:Math.min(1.5,Math.max(.75,speed)),pitch:Math.min(6,Math.max(-6,pitch))};
}

// Band-limited resampling shifts pitch. Cache the fractional-delay filters for
// this sentence so the inner loop is just a weighted sum, also on mobile.
function shift(channels,ratio){
 if(ratio===1)return channels;
 const size=channels[0].length,length=Math.max(1,Math.round(size/ratio));
 const radius=8,phases=128,cutoff=Math.min(1,1/ratio);
 const kernel=new Float32Array(phases*radius*2);
 for(let p=0;p<phases;p++){
   const start=p*radius*2;
   let sum=0;
   for(let j=0;j<radius*2;j++){
     const x=(j-radius+1-p/phases)*Math.PI;
     const weight=(x?Math.sin(x*cutoff)/x:cutoff)*(.5+.5*Math.cos(x/radius));
     kernel[start+j]=weight;sum+=weight;
   }
   for(let j=0;j<radius*2;j++)kernel[start+j]/=sum;
 }
 return channels.map(input=>{
   const output=new Float32Array(length);
   for(let i=0;i<length;i++){
     const pos=i*ratio,base=Math.floor(pos),offset=base-radius+1;
     const k=Math.floor((pos-base)*phases)*radius*2;
     let sum=0;
     for(let j=Math.max(0,-offset),end=Math.min(radius*2,size-offset);j<end;j++)sum+=kernel[k+j]*input[offset+j];
     output[i]=sum;
   }
   return output;
 });
}

// Find a phase-aligned overlap near the intended time (WSOLA). Compare at
// roughly 8 kHz first, then refine the best splice at single-sample precision.
function spliceAt(input,output,pos,center,hop,radius,step){
 let power=0;
 for(let i=0;i<hop;i+=step)power+=output[pos+i]**2;
 if(power<1e-10)return center;
 const lo=Math.max(0,center-radius),hi=Math.min(input.length-hop*2,center+radius);
 let best=center,score=-Infinity;
 function check(start){
   let overlap=0,energy=0;
   for(let i=0;i<hop;i+=step){
     const sample=input[start+i];
     overlap+=sample*output[pos+i];energy+=sample*sample;
   }
   const quality=2*overlap/(power+energy)-.025*Math.abs(start-center)/radius;
   if(quality>score){score=quality;best=start}
 }
 check(center);
 for(let start=lo;start<=hi;start+=step)check(start);
 if(step>1){
   const end=Math.min(hi,best+step);
   for(let start=Math.max(lo,best-step);start<=end;start++)check(start);
 }
 return best;
}

export function tuneVoice(ac,buffer,tuning){
 const {speed,pitch}=voiceTuning(tuning);
 if(speed===1&&!pitch)return buffer;
 const rate=buffer.sampleRate,length=Math.max(1,Math.round(buffer.length/speed));
 const channels=Array.from({length:buffer.numberOfChannels},(_,c)=>buffer.getChannelData(c));
 const inputs=shift(channels,2**(pitch/12)),size=inputs[0].length;
 const result=ac.createBuffer(inputs.length,length,rate);
 const outputs=inputs.map((_,c)=>result.getChannelData(c));
 // Restore the requested duration independently of pitch. Use the same
 // splice points for both channels to preserve the stereo image.
 const hop=Math.min(Math.round(rate*.02),Math.floor(Math.min(size,length)/4));
 if(size===length||hop<2){
   for(const [c,out] of outputs.entries())out.set(inputs[c].subarray(0,length));
   return result;
 }
 const radius=Math.min(Math.round(rate*.012),hop),step=Math.max(1,Math.round(rate/8000));
 const fade=Float32Array.from({length:hop},(_,i)=>.5-.5*Math.cos(Math.PI*i/(hop-1)));
 for(const [c,out] of outputs.entries())out.set(inputs[c].subarray(0,hop*2));
 for(let pos=hop;pos<length;pos+=hop){
   const remaining=length-pos,chunk=Math.min(remaining,hop*2);
   const center=Math.min(size-chunk,Math.round(pos*size/length));
   let guide=0;
   for(let c=1;c<inputs.length;c++){
     if(Math.abs(outputs[c][pos])>Math.abs(outputs[guide][pos]))guide=c;
   }
   // Anchor both ends to the recording so quiet final consonants survive.
   const start=remaining<=hop*2?size-remaining:spliceAt(inputs[guide],outputs[guide],pos,center,hop,radius,step);
   for(let c=0;c<inputs.length;c++){
     const input=inputs[c],out=outputs[c];
     for(let i=0;i<hop;i++)out[pos+i]+=(input[start+i]-out[pos+i])*fade[i];
     out.set(input.subarray(start+hop,start+chunk),pos+hop);
   }
   if(remaining<=hop*2)break;
 }
 return result;
}
