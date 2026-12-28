import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeLevel,speechScale} from '../levels.js';
import {measure} from '../library.js';
import {excerpt} from '../excerpt.js';

function buffer(numberOfChannels,length,sampleRate=1000){
 const data=Array.from({length:numberOfChannels},()=>new Float32Array(length));
 return {numberOfChannels,length,sampleRate,duration:length/sampleRate,getChannelData:i=>data[i]};
}
const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-6,x+' vs '+y);
test('多采样率下按频率与持续时间校准，明亮底噪和人声不再只比原始振幅',()=>{
 const tone=(rate,hz,amplitude,seconds=1)=>{
   const wave=buffer(1,rate*seconds,rate),a=wave.getChannelData(0);
   for(let i=0;i<a.length;i++)a[i]=amplitude*Math.sin(2*Math.PI*hz*i/rate);
   return analyzeLevel(wave).scale*amplitude;
 };
 for(const rate of [8000,16000,24000,44100,48000]){
   const mid=tone(rate,440,.1),bright=tone(rate,3500,.1);
   assert.ok(20*Math.log10(mid/bright)>3);
   assert.ok(Math.abs(mid-tone(rate,440,.012))<.0001);
   assert.ok(Math.abs(mid-tone(rate,440,.3,.08))<.003);
 }
});
test('前后静音、低电平和瞬态尖峰不会引发无界放大，校准不改写采样',()=>{
 const wave=buffer(2,96000,48000);
 for(const ch of [0,1]){
   const data=wave.getChannelData(ch);
   for(let i=24000;i<72000;i++)data[i]=.02*Math.sin(2*Math.PI*440*i/48000);
 }
 const before=wave.getChannelData(0).slice();
 const {scale}=analyzeLevel(wave);
 assert.ok(scale>5&&scale<=12);
 assert.deepEqual(wave.getChannelData(0),before);
 assert.ok(Math.abs(analyzeLevel(wave,{from:24000,to:72000}).scale-scale)<.01);
 wave.getChannelData(0)[50000]=.99;
 assert.ok(analyzeLevel(wave).scale*.99<=.871);
});

test('校准忽略前后停顿，左右声道共用一个系数，左声道无声也能测出起音',()=>{
 const wave=buffer(2,4000),right=wave.getChannelData(1);
 right.fill(.24,1000,1500);
 const {scale,offset}=measure(wave,'fx');
 close(offset,.975);
 close(scale*.24/Math.SQRT2,.12);
 close(scale,analyzeLevel(wave,{from:1000,to:1500}).scale);
 close(right[1200],.24);
});
test('峰值和放大倍数有上限，静音不会产生无穷增益',()=>{
 const wave=buffer(2,1000);
 assert.equal(analyzeLevel(wave).scale,1);
 wave.getChannelData(1).fill(.003);
 assert.equal(analyzeLevel(wave).scale,6);
 wave.getChannelData(0)[15]=.98;
 close(analyzeLevel(wave).scale*.98,.87);
});
test('剪辑、选段试听和素材播放按实际片段校准，保留原始动态',()=>{
 const wave=buffer(1,3000);
 wave.getChannelData(0).fill(.4).fill(.05,1000,1500).fill(.1,1500,2000);
 const clip={...measure(wave,'fx'),item:{name:'倒水'}};
 const cut=excerpt({kind:'fx',seconds:1,startSec:1},clip,{createBuffer:buffer});
 close(cut.scale,analyzeLevel(wave,{from:1000,to:2000}).scale);
 close(cut.scale,measure(cut.buffer,'music').scale);
 assert.notEqual(cut.scale,clip.scale);
 close(cut.buffer.getChannelData(0)[725]/cut.buffer.getChannelData(0)[225],2);
});

test('人声仅补轻声，保留正常音量，静音、满幅与变调后的超幅峰值有保护',()=>{
 const wave=buffer(1,24000,24000),data=wave.getChannelData(0);
 assert.equal(speechScale(wave),1);
 for(const amplitude of [.02,.5,1,1.25]){
   for(let i=0;i<data.length;i++)data[i]=amplitude*Math.sin(2*Math.PI*200*i/24000);
   const before=data.slice(),scale=speechScale(wave);
   if(amplitude===.02){
     assert.ok(scale>1&&scale<=12);
     close(scale,analyzeLevel(wave).scale);
   }else close(scale,1/Math.max(1,amplitude));
   assert.deepEqual(data,before);
 }
});
