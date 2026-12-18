import {catalogue} from './fixtures.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Player} from '../player.js';
import {analyze,story,offline,finalBeds,request} from '../score.js';
import {search} from '../library.js';

class Node {
 constructor(){
   this.gain=this.pan={cancelAndHoldAtTime(){},linearRampToValueAtTime(v){this.value=v},setTargetAtTime(v){this.value=v}};
   this.threshold={};this.ratio={};
 }
 connect(n){return n}
 disconnect(){}
}
class FakeAudio {
 constructor(){this.currentTime=0;this.log=[]}
 async resume(){this.state='running'}
 async suspend(){this.state='suspended'}
 async close(){this.state='closed'}
 createDynamicsCompressor(){return new Node()}
 createStereoPanner(){return new Node()}
 createGain(){return new Node()}
 createBufferSource(){
   const n=new Node();
   n.start=()=>this.log.push(n);
   n.stop=time=>n.until=time;
   return n;
 }
}
globalThis.AudioContext=FakeAudio;
const settings=()=>({speed:360,music:30,ambient:44,fx:67});
function harness(){
 const cfg=settings();
 const bank={async resolve(c){return {item:c,buffer:{id:c.id},scale:.2,offset:0}}};
 const p=new Player(cfg,bank,()=>{});
 return p;
}
test('声部、暂停、变速与跳段不补播',async()=>{
 const p=harness();
 try{
  await p.unlock();
  const book=story(['窗外是雨。','有人敲门，屋里一片寂静。','脚步声远了。']);
  await p.load(book,offline(book,{},catalogue),{},false,new AbortController().signal);
  assert.equal(p.ac.log.length,2);assert.equal(p.loops.ambient.c.id,'window');
  p.ac.currentTime=1.32;p.tick();
  assert.equal(p.ac.log.at(-1).buffer.id,'knock');
  p.pause();assert.equal(p.state,'paused');
  const start=p.position;p.cfg.speed=720;await p.resume();
  p.ac.currentTime+=.25;p.tick();
  assert.ok(Math.abs(p.position-start-3)<.01);
  p.seek(book.total-1);p.ac.currentTime+=1;p.tick();
  assert.equal(p.ac.log.length,3);assert.equal(p.state,'ended');
  assert.equal(Object.keys(p.loops).length,0);
 }finally{p.interrupt()}
});
test('同场续播不重开音轨，停止时清掉两层',async()=>{
 const p=harness();
 try{
   await p.unlock();
   const b=story(['窗上的雨。']);
   const s=new AbortController().signal;
   await p.load(b,offline(b,{},catalogue),{},true,s);
   p.ac.currentTime=3;p.tick();assert.equal(p.state,'ended');
   const prev=finalBeds(p.cues);
   await p.load(story(['他们坐在窗边。']),[],prev,true,s);
   assert.equal(p.ac.log.length,2);
   assert.ok(p.ac.log.every(n=>n.until===undefined));
   p.interrupt();assert.ok(p.ac.log.every(n=>n.until>3));
 }finally{p.interrupt()}
});
test('切歌淡出、环境静音和过期下载',async()=>{
 const p=harness();let complete;
 try{
   await p.unlock();const resolve=p.bank.resolve;
   p.bank.resolve=async c=>c.id==='late'?new Promise(resolve=>complete=resolve):resolve(c);
   const b=story(['窗上的雨。突然停了。']);
   const plan=offline(b,{},catalogue).concat([{id:'dusk',kind:'music',at:3,gain:.8},{id:'stop',kind:'ambient',at:4},{id:'late',at:6,kind:'ambient',gain:.7}]);
   const ctrl=new AbortController();
   const task=p.load(b,plan,{},true,ctrl.signal);
   await new Promise(r=>setImmediate(r));
   ctrl.abort();p.interrupt();complete({buffer:{},scale:.3,offset:0});
   await assert.rejects(task,{name:'AbortError'});assert.equal(p.ac.log.length,0);
   await p.load(b,plan.slice(0,-1),{},true,new AbortController().signal);
   const original=p.loops.music;p.seek(4.5);
   assert.equal(p.loops.music.c.id,'dusk');assert.equal(p.loops.ambient,undefined);
   assert.ok(original.src.until>=1.8);
 }finally{p.interrupt()}
});
test('副 API 和素材搜索的密钥及正文分离，保留授权信息并过滤不适合的自动候选',async()=>{
 const old=globalThis.fetch;const sig=new AbortController().signal;
 const settings={base:'https://example.org/v1',key:'key-a',useOv:false,fs:'key-b',rules:'无歌词',model:'test',net:true,hidden:[]};
 const calls=[];
 try{
   globalThis.fetch=async(url,options)=>{
     calls.push([new URL(url),options]);
     if(String(url).includes('example.org')){
       return Response.json({choices:[{message:{content:'{"cues":[{"line":1,"word":"门铃","kind":"fx","query":"door bell","id":"net"}]}'}}]});
     }
     if(String(url).includes('openverse.org')){
       return Response.json({results:[{id:4,title:'door bell',url:'https://cdn.freesound.org/preview.mp3',duration:3000,license:'cc0'}]});
     }
     const row={id:7,name:'Door bell',duration:3,license:'https://creativecommons.org/publicdomain/zero/1.0/',previews:{'preview-hq-mp3':'https://cdn.freesound.org/ok.mp3'}};
     return Response.json({results:[row,{...row,id:8,license:'by',previews:{'preview-hq-mp3':'https://cdn.freesound.org/by.mp3'}},{...row,name:'lyrics'},{...row,previews:{'preview-hq-mp3':'https://untrusted.example/clip'}}]});
   };
   const a=await analyze(settings,story(['门铃响了。']),[],{},sig);assert.equal(a.length,1);
   const assets=await search('fx',a[0].q,settings,sig);
   assert.equal(assets.length,2);assert.equal(assets[0].name,'Door bell');assert.equal(assets[1].license,'CC BY');
   assert.equal(calls[0][1].headers.Authorization,'Bearer key-a');
   assert.equal(calls[1][1].headers.Authorization,'Token key-b');
   assert.equal(calls[1][0].searchParams.get('query'),'door bell');
   assert.ok(!calls[1][1].body);
   const alt=await search('fx',a[0].q,{...settings,useOv:true,fs:''},sig);assert.equal(alt[0].duration,3);
   assert.equal(calls[2][1].headers.Authorization,undefined);
 }finally{globalThis.fetch=old}
});
test('等待音在字位停留到延迟与音效结束，跳读取消等待，混音独立',async()=>{
 const p=harness();
 p.cfg.speed=60;p.cfg.wait=70;p.cfg.master=50;
 p.bank.resolve=async item=>({item,buffer:{id:item.id,duration:2},offset:0,scale:.5});
 const plan=[{id:'rain',kind:'ambient',gain:.4,at:0,until:4},{id:'fire',kind:'ambient',layer:2,gain:.3,at:0},
   {id:'knock',kind:'fx',at:1,wait:true,delay:.3,gain:.7}];
 try{
   await p.unlock();await p.load(story(['甲乙丙丁戊己庚辛']),plan,{},false,new AbortController().signal);
   assert.equal(p.buses.wait.gain.value,.35);assert.equal(p.loops.ambient2.c.id,'fire');
   p.ac.currentTime=1.1;p.tick();assert.equal(p.position,1);
   p.ac.currentTime=3;p.tick();assert.equal(p.position,1);
   p.ac.currentTime=3.9;p.tick();assert.ok(Math.abs(p.position-1.5)<.001);
   p.seek(1,true);assert.ok(p.waitUntil>4);p.seek(5);assert.equal(p.waitUntil,0);
   assert.ok(!p.loops.ambient);assert.equal(p.loops.ambient2.c.id,'fire');
 }finally{p.interrupt()}
});

test('跨越预加载边界的同一帧先播放后清理，单次动作不会消失',async()=>{
 const p=harness();p.cfg.speed=60;
 const b=story(['甲'.repeat(100)]);
 try{
   await p.unlock();
   await p.load(b,[{kind:'fx',id:'knock',at:12,gain:1}],{},false,new AbortController().signal);
   p.ac.currentTime=12.04;p.tick();
   assert.equal(p.ac.log.length,1);
   assert.equal(p.ac.log[0].buffer.id,'knock');
   assert.equal(p.clips.size,0);assert.ok(p.reports.has('knock'));
 }finally{p.interrupt()}
});
test('跳读到未加载的动作时等待，加载后只响一次，跳离后旧回调不响',async()=>{
 const p=harness();p.cfg.speed=60;let resolve;
 const book=story(['甲'.repeat(400)]),c={id:'net',q:'zipper',kind:'fx',at:200,gain:1};
 p.bank.resolve=async()=>new Promise(done=>resolve=()=>done({item:{name:'zipper',source:'Freesound'},buffer:{id:'zipper'},scale:1,offset:0}));
 try{
   await p.unlock();await p.load(book,[c],{},false,new AbortController().signal);
   p.seek(200,true);p.ac.currentTime=2;p.tick();
   assert.equal(p.position,200);assert.equal(p.ac.log.length,0);
   resolve();await new Promise(r=>setImmediate(r));p.tick();p.tick();
   assert.equal(p.ac.log.length,1);
   p.seek(0);p.seek(200,true);p.seek(0);resolve();await new Promise(r=>setImmediate(r));
   p.ac.currentTime=4;p.tick();assert.equal(p.ac.log.length,1);
 }finally{p.interrupt()}
});
test('正常跟读小幅迟到可播放，超过时限和切换楼层不补播',async()=>{
 for(const lag of [.25,2]){
   const p=harness();p.cfg.speed=60;let done;
   const c={id:'net',q:'bell',kind:'fx',at:4,gain:.8};
   p.bank.resolve=async()=>new Promise(r=>done=()=>r({item:{name:'bell'},buffer:{id:'bell'},scale:.6,offset:0}));
   try{
     await p.unlock();await p.load(story(['一二三四五六七八九十']),[c],{},false,new AbortController().signal);
     p.ac.currentTime=4.01;p.tick();p.ac.currentTime+=lag;done();await new Promise(r=>setImmediate(r));
     assert.equal(p.ac.log.length,lag<1?1:0);
     assert.equal(!!c.skipped,lag>1);
   }finally{p.interrupt()}
 }
});

test('长剧情动作按片段淡出，循环素材只在指定时长内循环，单次素材不重复',async()=>{
 const p=harness();
 try{
   await p.unlock();
   const play=(length,loop,params={})=>p.source({kind:'fx',id:'p206',gain:.8,...params},
     {item:{preset:true,loop},buffer:{duration:length},scale:1,offset:0},false);
   const long=play(63,true);assert.equal(long.ends,12);assert.equal(long.src.loop,false);
   const repeated=play(1,true,{seconds:4});assert.equal(repeated.ends,4);assert.equal(repeated.src.loop,true);
   const once=play(1,false,{seconds:4});assert.equal(once.ends,1);assert.equal(once.src.loop,false);
 }finally{p.interrupt()}
});

test('句首动作等待同字的语音准备，等待期间不提前响、不重复触发',async t=>{
 const p=harness();let release;
 t.mock.method(globalThis,'fetch',()=>new Promise(resolve=>release=()=>resolve(new Response(new Uint8Array([1]),{headers:{'content-type':'audio/wav'}}))));
 const speech={volume:()=>80,narrator:{provider:'mimo',key:'mock',voice:'冰糖'}};
 try{
   await p.unlock();
   p.ac.decodeAudioData=async()=>({id:'narrator',duration:2});
   await p.load(story(['敲门声响起。']),[{kind:'fx',id:'knock',gain:1,at:0}],{},false,new AbortController().signal,0,speech);
   p.ac.currentTime=3;p.tick();
   assert.equal(p.position,0);assert.equal(p.ac.log.length,0);
   release();await p.speech.pending.get(0).ready;
   p.tick();p.tick();
   assert.deepEqual(p.ac.log.map(n=>n.buffer.id),['narrator','knock']);
   p.ac.currentTime=4;p.tick();
   assert.equal(p.position,3);assert.equal(p.ac.log.length,2);
 }finally{p.interrupt()}
});
