import assert from 'node:assert/strict';
import {test} from 'node:test';
import {narratorTuning,tuneNarrator} from '../prosody.js';

const ac={createBuffer(numberOfChannels,length,sampleRate){
 const channels=Array.from({length:numberOfChannels},()=>new Float32Array(length));
 return {numberOfChannels,length,sampleRate,duration:length/sampleRate,getChannelData:c=>channels[c]};
}};
function tone(rate,hz){
 const buffer=ac.createBuffer(2,rate,rate);
 for(let i=0;i<rate;i++){
   buffer.getChannelData(0)[i]=.5*Math.sin(2*Math.PI*hz*i/rate);
   buffer.getChannelData(1)[i]=-buffer.getChannelData(0)[i];
 }
 return buffer;
}
test('旁白默认不处理，异常或越界的卡片配置恢复到有效范围',()=>{
 const original=tone(16000,200);
 for(const tuning of [undefined,null,{}, {speed:1,pitch:0},{speed:NaN,pitch:Infinity}]){
   assert.equal(tuneNarrator(ac,original,tuning),original);
 }
 assert.deepEqual(narratorTuning({speed:10,pitch:-20}),{speed:1.5,pitch:-6});
 assert.deepEqual(narratorTuning({speed:-1,pitch:10}),{speed:.75,pitch:6});
});
test('旁白独立变速、移调，保持声道相位、原始波形和指定时长',()=>{
 for(const [rate,hz] of [[8000,127],[24000,219],[44100,172],[48000,105]]){
   const original=tone(rate,hz),raw=original.getChannelData(0).slice();
   for(const [speed,pitch] of [[.75,0],[1.5,0],[1,-4],[1,3],[1.25,2],[.75,6],[1.5,-6]]){
     const buffer=tuneNarrator(ac,original,{speed,pitch});
     assert.equal(buffer.length,Math.round(rate/speed));
     assert.equal(buffer.sampleRate,rate);
     const left=buffer.getChannelData(0),right=buffer.getChannelData(1);
     let cycles=0,power=0;
     for(let i=1;i<left.length;i++){
       if(left[i-1]<=0&&left[i]>0)cycles++;
       power+=left[i]**2;
       assert.ok(Math.abs(left[i]+right[i])<1e-6);
     }
     const expected=hz*2**(pitch/12),got=cycles/buffer.duration;
     assert.ok(Math.abs(got-expected)<2.5,JSON.stringify({rate,hz,speed,pitch,expected,got}));
     assert.ok(power/buffer.length>.10&&power/buffer.length<.14);
   }
   assert.deepEqual(original.getChannelData(0),raw);
 }
});
test('短音、静音及末尾辅音不越界，不丢失句尾',()=>{
 for(const size of [1,15,60,625,5120,44117]){
   const original=ac.createBuffer(1,size,44100);
   for(const pitch of [-6,0,6]){
     const tuned=tuneNarrator(ac,original,{speed:1.35,pitch});
     assert.ok(tuned.getChannelData(0).every(v=>v===0));
   }
   original.getChannelData(0)[size-1]=.4;
   for(const speed of [.75,1.5]){
     const data=tuneNarrator(ac,original,{speed,pitch:0}).getChannelData(0);
     assert.ok(data.at(-1)>.39);
   }
 }
});
