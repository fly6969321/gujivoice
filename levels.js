// Use one gain for the whole recording (or selected range). A quiet pause
// must not cause a jump in level when the next word or note starts.
const targetRms=.12,peakLimit=.87,maxBoost=6;
export function analyzeLevel(buffer,range){
 const channels=buffer.numberOfChannels||1;
 const from=range?.from??0,to=range?.to??buffer.length??buffer.getChannelData(0).length;
 const hop=Math.max(1,Math.round(buffer.sampleRate*.05));
 const energy=new Float64Array(Math.ceil((to-from)/hop));
 let first=to,peak=0,clipped=0;
 for(let ch=0;ch<channels;ch++){
   const data=buffer.getChannelData(ch);
   for(let block=0,start=from;start<to;block++,start+=hop){
     const end=Math.min(start+hop,to);
     let sum=0;
     for(let i=start;i<end;i++){
       const x=data[i],a=Math.abs(x);
       sum+=x*x;
       if(a>peak)peak=a;
       if(a>=.9999)clipped++;
       if(a>.005&&i<first)first=i;
     }
     energy[block]+=sum;
   }
 }
 // Compare mean power over 50 ms windows. Ignore silence and very quiet
 // tails, but retain quiet passages in the audio itself. Link both channels.
 let strongest=0;
 for(let i=0;i<energy.length;i++){
   const count=Math.min(hop,to-from-i*hop)*channels;
   strongest=Math.max(strongest,energy[i]/count);
 }
 let sum=0,samples=0;
 for(let i=0;i<energy.length;i++){
   const count=Math.min(hop,to-from-i*hop)*channels;
   if(energy[i]>strongest*.01*count){sum+=energy[i];samples+=count}
 }
 const rms=samples?Math.sqrt(sum/samples):0;
 const scale=rms>0&&peak>=.002?Math.min(maxBoost,peakLimit/peak,targetRms/rms):1;
 return {scale,rms,peak,clipped:clipped/((to-from)*channels),first:first===to?0:first};
}
