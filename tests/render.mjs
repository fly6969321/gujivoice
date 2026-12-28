// Optional offline Web Audio regression with generated signals.
import {createRequire} from 'node:module';

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Player} from '../player.js';
import {Narration} from '../narration.js';
import {measure} from '../library.js';
import {cueEnvelope,mixOutput} from '../acoustics.js';
import {story} from '../score.js';
const {OfflineAudioContext}=createRequire(import.meta.url)('node-web-audio-api');
const rate=44100;
function rms(a,start=0,end=a.length/rate){
 const chunk=a.slice(Math.round(start*rate),Math.round(end*rate));
 return Math.sqrt(chunk.reduce((sum,v)=>sum+v*v,0)/chunk.length);
}
async function render(id,params,seconds){
 const ac=new OfflineAudioContext(2,rate*seconds,rate);
 const decoded=ac.createBuffer(1,rate*3,rate);
 const data=decoded.getChannelData(0);
 for(let i=0;i<data.length;i++)data[i]=.35*Math.sin(i*.081)+.17*Math.sin(i*.16);
 const player=new Player({master:85,fx:70},null,()=>{});
 player.ac=ac;player.buses.fx=ac.destination;
 player.source({id,kind:'fx',gain:.8,...params},{...measure(decoded,'fx'),item:{id}},false);
 const out=await ac.startRendering();
 const a=[out.getChannelData(0),out.getChannelData(1)];
 for(const channel of a){assert.ok(channel.every(Number.isFinite));assert.ok(rms(channel)>.0001)}
 return a;
}
test('测试波形经 HRTF 从左至右，两个声道先后变强',async()=>{
 const [left,right]=await render('walk',{spatial:'ltr'},4);
 assert.ok(rms(left,0,.65)>rms(right,0,.65));assert.ok(rms(left,2,2.8)<rms(right,2,2.8));
});
test('延迟、滤镜和混响产生可测量的变化，延迟段无信号',async()=>{
 const [dry]=await render('knock',{delay:.4,wait:true,seconds:.3},3);
 const [wet]=await render('knock',{delay:.4,wait:true,seconds:.3,room:'church',filter:'phone'},3);
 assert.equal(rms(wet,0,.3),0);
 assert.ok(rms(wet,.8,1.8)>rms(dry,.8,1.8));assert.notEqual(rms(dry),rms(wet));
});

test('短环境音试听的尾端平滑归零，淡出为零时保持原音到末尾',async()=>{
 for(const ambientOut of [0,2.5]){
   const ac=new OfflineAudioContext(1,rate,rate);
   const source=ac.createConstantSource(),vol=ac.createGain();
   source.connect(vol).connect(ac.destination);
   cueEnvelope(vol.gain,1,{ambientIn:1,ambientOut},'ambient',0,1);
   source.start();source.stop(1);
   const samples=(await ac.startRendering()).getChannelData(0);
   assert.ok(samples[Math.round(rate*.5)]>.99);
   assert.ok(ambientOut?samples.at(-2)<.001:samples.at(-2)>.99);
 }
});

test('只有台词压低底声，连读不回弹，结束后恢复当前设置，旁白与台词独立',async()=>{
 const ac=new OfflineAudioContext(3,rate*4,rate);
 const out=ac.createChannelMerger(3);
 out.connect(ac.destination);
 const bed=ac.createGain(),music=ac.createGain();
 const narrator=ac.createGain(),dialogue=ac.createGain();
 narrator.connect(out,0,0);dialogue.connect(out,0,1);bed.connect(out,0,2);
 narrator.gain.value=.3;dialogue.gain.value=.7;
 const source=ac.createConstantSource();
 source.connect(music).connect(bed);source.start();
 music.gain.setValueAtTime(.8,0);
 music.gain.setValueAtTime(.5,1.75);
 const track=new Narration({rows:[]},{bed:bed.gain,buses:{narrator,dialogue},mix:{dialogueVolume:70}},
    ac,new AbortController().signal,0,assert.fail);
 const buffer=ac.createBuffer(1,rate,rate);buffer.getChannelData(0).fill(1);
 for(const [i,role] of ['narrator','dialogue','dialogue','narrator'].entries())track.schedule({role,buffer},i);
 const result=await ac.startRendering();
 const sample=(ch,t)=>result.getChannelData(ch)[Math.round(t*rate)];
 const check=(channel,time,expected)=>assert.ok(Math.abs(sample(channel,time)-expected)<.008,
   'channel '+channel+' at '+time+'s got '+sample(channel,time)+' expected '+expected);
 check(0,.5,.3);check(2,.5,.8);check(2,.99,.8);
 check(1,1.35,.7);check(2,1.35,.8*.35);
 check(2,1.96,.5*.35);check(2,2.01,.5*.35);check(2,2.99,.5*.35);
 check(0,3.6,.3);check(2,3.6,.5);
});

// Decode a known fixture through the same preparation path as a TTS response.
// Render one channel at a time so dialogue ducking is never mixed into the comparison.
async function channelLevel(kind,input,channels=1,volume=100,legacyGain=1,master=100){
 const ac=new OfflineAudioContext(2,rate,rate),buffer=ac.createBuffer(channels,rate,rate);
 for(let i=0;i<channels;i++){
   const data=buffer.getChannelData(i);
   for(let k=0;k<data.length;k++)data[k]=input*Math.SQRT2*Math.sin(2*Math.PI*440*k/rate);
 }
 const speech=['narrator','dialogue'].includes(kind);
 const cfg={master,[speech?kind+'Volume':kind]:volume,[kind+'In']:.05,[kind+'Out']:.05};
 const player=new Player(cfg,null,()=>{});
 const bus=ac.createGain();
 player.ac=ac;player.buses[kind]=bus;
 bus.gain.value=player.level(kind);bus.connect(mixOutput(ac));
 if(speech){
   const book=story([kind==='dialogue'?'“嗨。”':'嗨。']);
   ac.decodeAudioData=async()=>buffer;
   const track=new Narration(book,{[kind]:{},buses:player.buses,mix:cfg,byParagraph:true,
     first:{start:0,text:'嗨。',ready:Promise.resolve({bytes:new ArrayBuffer(1)})}},ac,new AbortController().signal,0,assert.fail);
   await track.prepareRange(0,book.total,()=>{});
   track.schedule(track.pending.get(0),0);
 }else{
   player.source({kind,gain:legacyGain},{...measure(buffer,kind),item:{preset:true,volume:20}},kind!=='fx');
 }
 return rms((await ac.startRendering()).getChannelData(0),.3,.8);
}
test('弱人声与三路素材沿用同一校准目标，素材不受录音电平和声道数影响',async t=>{
 const kinds=['music','ambient','fx'];
 let reference;
 for(const input of [.04,.2]){
   const levels=[];
   const tracks=input===.04?[...kinds,'narrator','dialogue']:kinds;
   for(const kind of tracks)for(const n of [1,2])levels.push(await channelLevel(kind,input,n));
   t.diagnostic('input '+input+' '+levels.map(x=>x.toFixed(5)).join(' '));
   assert.ok(levels[0]>.05);
   assert.ok(Math.max(...levels)-Math.min(...levels)<.0001);
   if(input===.04)reference=levels[0];
   else assert.ok(Math.abs(reference-levels[0])<.0001);
 }
});
test('正常人声在满格时不被拉低，旁白台词都跟随各自滑杆和总音量',async()=>{
 for(const role of ['narrator','dialogue']){
   const full=await channelLevel(role,.2);
   assert.ok(full>=.2&&full<.26);
   assert.ok(Math.abs(full-await channelLevel(role,.2,2))<.0001);
   const half=await channelLevel(role,.2,1,50);
   assert.ok(Math.abs(half/full-.5)<.001);
   assert.ok(Math.abs(await channelLevel(role,.2,1,50,1,50)/full-.25)<.001);
   assert.equal(await channelLevel(role,.2,1,100,1,0),0);
   assert.equal(await channelLevel(role,.2,1,0),0);
 }
});
test('旧方案单条音量不再影响输出，校准后只跟随混音滑杆',async()=>{
 for(const kind of ['music','ambient','fx']){
   const reference=await channelLevel(kind,.2,2);
   assert.ok(reference>.05);
   for(const gain of [0,.6,.78]){
     const full=await channelLevel(kind,.04,1,100,gain);
     assert.ok(Math.abs(full-reference)<.0001);
   }
   const half=await channelLevel(kind,.2,2,50,.15);
   assert.ok(Math.abs(half/reference-.5)<.001);
   assert.equal(await channelLevel(kind,.2,1,0),0);
 }
 assert.equal(await channelLevel('dialogue',.2,1,0),0);
});
