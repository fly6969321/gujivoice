import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeLevel} from '../levels.js';
import {measure} from '../library.js';
import {excerpt} from '../excerpt.js';

function buffer(numberOfChannels,length,sampleRate=1000){
 const data=Array.from({length:numberOfChannels},()=>new Float32Array(length));
 return {numberOfChannels,length,sampleRate,duration:length/sampleRate,getChannelData:i=>data[i]};
}
const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-6,x+' vs '+y);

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
