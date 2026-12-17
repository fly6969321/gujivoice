// Optional offline Web Audio regression with real MP3 decoding.
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Player} from '../player.js';
import {measure} from '../library.js';
const {OfflineAudioContext}=createRequire(import.meta.url)('node-web-audio-api');
const rate=44100;
function rms(a,start=0,end=a.length/rate){
 const chunk=a.slice(Math.round(start*rate),Math.round(end*rate));
 return Math.sqrt(chunk.reduce((sum,v)=>sum+v*v,0)/chunk.length);
}
async function render(id,params,seconds){
 const ac=new OfflineAudioContext(2,rate*seconds,rate);
 const bytes=readFileSync(new URL('../audio/'+id+'.mp3',import.meta.url));
 const decoded=await ac.decodeAudioData(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
 const player=new Player({master:85,fx:70,wait:65},null,()=>{});
 player.ac=ac;player.buses.fx=player.buses.wait=ac.destination;
 player.source({id,kind:'fx',gain:.8,...params},{...measure(decoded,'fx'),item:{id}},false);
 const out=await ac.startRendering();
 const a=[out.getChannelData(0),out.getChannelData(1)];
 for(const channel of a){assert.ok(channel.every(Number.isFinite));assert.ok(rms(channel)>.0001)}
 return a;
}
test('真实脚步音频经 HRTF 从左至右，两个声道先后变强',async()=>{
 const [left,right]=await render('walk',{spatial:'ltr'},4);
 assert.ok(rms(left,0,.65)>rms(right,0,.65));assert.ok(rms(left,2,2.8)<rms(right,2,2.8));
});
test('延迟、滤镜和混响产生可测量的变化，延迟段无信号',async()=>{
 const [dry]=await render('knock',{delay:.4,wait:true,seconds:.3},3);
 const [wet]=await render('knock',{delay:.4,wait:true,seconds:.3,room:'church',filter:'phone'},3);
 assert.equal(rms(wet,0,.3),0);
 assert.ok(rms(wet,.8,1.8)>rms(dry,.8,1.8));assert.notEqual(rms(dry),rms(wet));
});
