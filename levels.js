// One gain per recording or selected range. The filters are measurement only:
// never colour the samples or ride the gain between syllables.
const peakLimit=.87;
const target=.086; // per output channel, with mono played through both speakers

// K-weighting. Calculate both stages at the actual decode rate (long music
// and effects may be decoded at a lower rate than speech).
function weighting(rate){
 const k=Math.tan(Math.PI*1681.97445/rate),q=k/.70717524;
 const high=10**(3.99984385/20),mid=high**.49966677,a=1+q+k*k;
 const h=Math.tan(Math.PI*38.13547/rate),r=h/.50032704,b=1+r+h*h;
 return [(high+mid*q+k*k)/a,2*(k*k-high)/a,(high-mid*q+k*k)/a,
   2*(k*k-1)/a,(1-q+k*k)/a,2*(h*h-1)/b,(1-r+h*h)/b];
}

// Overlapping 400 ms blocks, 100 ms apart. Very short cues use their actual
// duration. Ignore silence, then gate again 10 dB below the programme mean.
function gatedLevel(power,raw,count,hop,channels){
 // Padding outside the take must not make an identical line louder.
 let first=0,last=raw.length;
 const floor=1e-9*hop*channels;
 while(first<last&&raw[first]<floor)first++;
 while(last>first&&raw[last-1]<floor)last--;
 const width=Math.min(last-first,8);
 if(!width)return 0;
 let total=0,used=0;
 const windows=[];
 for(let i=first;i+width<=last;i+=2){
   let sum=0;
   for(let j=i;j<i+width;j++)sum+=power[j];
   const energy=sum/(Math.min(width*hop,count-i*hop)*channels);
   if(energy>6e-8){windows.push(energy);total+=energy}
 }
 if(!windows.length)return 0;
 const gate=total/windows.length*.1;
 total=0;
 for(const energy of windows)if(energy>=gate){total+=energy;used++}
 return Math.sqrt(total/used);
}
export function analyzeLevel(buffer,range){
 const channels=buffer.numberOfChannels||1,rate=buffer.sampleRate;
 const from=range?.from??0,to=range?.to??buffer.length??buffer.getChannelData(0).length;
 const count=to-from,hop=Math.max(1,Math.round(rate*.05));
 const energy=new Float64Array(Math.ceil(count/hop));
 const weighted=new Float64Array(energy.length);
 // For low-rate data outside the filters' passband keep the unweighted meter.
 const [b0,b1,b2,a1,a2,c1,c2]=rate>=8000?weighting(rate):[];
 let first=to,peak=0,clipped=0;
 for(let ch=0;ch<channels;ch++){
   const data=buffer.getChannelData(ch);
   let s1=0,s2=0,t1=0,t2=0;
   for(let block=0,start=from;start<to;block++,start+=hop){
     const end=Math.min(start+hop,to);
     let sum=0,power=0;
     for(let i=start;i<end;i++){
       const x=data[i],a=Math.abs(x);
       sum+=x*x;
       if(b0){
         const y=b0*x+s1,z=y+t1;
         s1=b1*x-a1*y+s2;s2=b2*x-a2*y;
         t1=-2*y-c1*z+t2;t2=y-c2*z;
         power+=z*z;
       }
       if(a>peak)peak=a;
       if(a>=.9999)clipped++;
       if(a>.005&&i<first)first=i;
     }
     energy[block]+=sum;
     weighted[block]+=power;
   }
 }
 // Raw RMS and clipping are still used by the import and silence checks.
 let strongest=0;
 for(let i=0;i<energy.length;i++){
   const n=Math.min(hop,count-i*hop)*channels;
   strongest=Math.max(strongest,energy[i]/n);
 }
 let sum=0,samples=0;
 for(let i=0;i<energy.length;i++){
   const n=Math.min(hop,count-i*hop)*channels;
   if(energy[i]>strongest*.01*n){sum+=energy[i];samples+=n}
 }
 const rms=samples?Math.sqrt(sum/samples):0;
 const level=b0&&count?gatedLevel(weighted,energy,count,hop,channels):0;
 const gain=level?Math.min(12,target/level):Math.min(6,.12/rms);
 const scale=rms>0&&peak>=.002?Math.min(peakLimit/peak,gain):1;
 return {scale,rms,peak,clipped:clipped/(count*channels),first:first===to?0:first};
}

// Phone plays the provider's audio at unity. Only lift quiet speech toward
// the mix target. Decoding and pitch shifts can produce peaks above full scale.
export function speechScale(buffer){
 const {scale,peak}=analyzeLevel(buffer);
 return Math.max(scale,1/Math.max(1,peak));
}
