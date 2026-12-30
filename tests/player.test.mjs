import {catalogue} from './fixtures.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Player} from '../player.js';
import {analyze,story,offline,finalBeds,request} from '../score.js';
import {search} from '../library.js';

class Node {
 constructor(){
   this.gain=this.pan={cancelScheduledValues(){},setValueAtTime(v){this.value=v},cancelAndHoldAtTime(){},linearRampToValueAtTime(v){this.value=v},setTargetAtTime(v){this.value=v}};
   this.threshold={};this.knee={};this.ratio={};
 }
 connect(n){this.output=n;return n}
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
   n.start=at=>{n.when=at;this.log.push(n)};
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
test('等下一楼时只保留配乐的原音源，继续同一首不从头播，环境音在新楼开始时才接回',async()=>{
 const p=harness();
 try{
   await p.unlock();
   const b=story(['窗上的雨。']),s=new AbortController().signal;
   await p.load(b,offline(b,{},catalogue),{},true,s);
   const {music,ambient}=p.loops;
   p.ac.currentTime=3;p.tick();assert.equal(p.state,'ended');
   assert.deepEqual(Object.keys(p.loops),['music']);
   assert.ok(ambient.src.until>3&&Number.isFinite(ambient.src.until));
   const prev=finalBeds(p.cues,p.startState,p.position);
   p.ac.currentTime=300;p.tick();
   assert.equal(music.src.until,undefined);assert.equal(p.ac.log.length,2);
   await p.load(story(['他们坐在窗边。']),[],prev,true,s);
   assert.equal(p.loops.music,music);assert.equal(music.src.until,undefined);
   assert.equal(p.ac.log.length,3);assert.equal(p.loops.ambient.src.when,300);
   p.ac.currentTime=303;p.tick();assert.equal(p.state,'ended');
   assert.equal(p.loops.music,music);
   p.interrupt();assert.ok(music.src.until>=303);assert.deepEqual(p.loops,{});
 }finally{p.interrupt()}
});
test('配乐指定楼末结束、主动停曲或关闭自动接播时都能收尾',async()=>{
 const p=harness(),b=story(['门开了。']),s=new AbortController().signal;
 const music={kind:'music',id:'dusk',at:0};
 try{
   await p.unlock();
   for(const [hold,cues] of [[true,[{...music,until:b.total}]],
     [true,[music,{kind:'music',at:2,id:'stop'}]],[false,[music]]]){
     await p.load(b,cues,{},hold,s);
     const current=p.loops.music;
     p.ac.currentTime+=3;p.tick();
     assert.equal(p.state,'ended');assert.deepEqual(p.loops,{});
     assert.ok(current.src.until>=p.ac.currentTime);
   }
 }finally{p.interrupt()}
});
test('下一楼在指定字位换曲，等候与开场期间沿用原配乐',async()=>{
 const p=harness(),s=new AbortController().signal;
 try{
   await p.unlock();p.cfg.speed=60;
   await p.load(story(['等。']),[{kind:'music',id:'still',at:0}],{},true,s);
   const first=p.loops.music;
   p.ac.currentTime=3;p.tick();
   const prev=finalBeds(p.cues,p.startState,p.position);
   p.ac.currentTime=12;
   await p.load(story(['此时门开了。']),[{kind:'music',id:'dusk',at:2}],prev,true,s);
   assert.equal(p.loops.music,first);assert.equal(first.src.until,undefined);
   p.ac.currentTime=14;p.tick();
   assert.ok(first.src.until>=14);assert.equal(p.loops.music.c.id,'dusk');
   assert.equal(p.ac.log.length,2);
 }finally{p.interrupt()}
});
test('同一首音乐和双层环境音延续时，旧音量不能覆盖校准或中断淡入',async()=>{
 const p=harness();
 try{
   await p.unlock();
   const beds=[{id:'dusk',kind:'music'},{id:'rain',kind:'ambient'},{id:'fire',kind:'ambient',layer:2}];
   const first=beds.map(c=>({...c,at:0,gain:.6}));
   const next=beds.map(c=>({...c,at:2,gain:0}));
   await p.load(story(['雨声渐近。']),[...first,...next],{},true,new AbortController().signal);
   assert.equal(p.ac.log.length,3);
   const previous={...p.loops};
   for(const item of Object.values(previous)){
     assert.equal(item.vol.gain.value,item.clip.scale);
     item.vol.gain.value=.08;
   }
   p.syncLoops(3);
   for(const [kind,item] of Object.entries(previous)){
     assert.equal(p.loops[kind],item);
     assert.equal(item.vol.gain.value,.08);
     assert.equal(item.c.at,2);
   }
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
test('动作音统一混音，需播放完的动作可停读，跳读取消等待',async()=>{
 const p=harness();
 p.cfg.speed=60;p.cfg.wait=70;p.cfg.fx=42;p.cfg.master=50;
 p.bank.resolve=async item=>({item,buffer:{id:item.id,duration:2},offset:0,scale:.5});
 const plan=[{id:'rain',kind:'ambient',gain:.4,at:0,until:4},{id:'fire',kind:'ambient',layer:2,gain:.3,at:0},
   {id:'knock',kind:'fx',at:1,wait:true,delay:.3,gain:.7}];
 try{
   await p.unlock();await p.load(story(['甲乙丙丁戊己庚辛']),plan,{},false,new AbortController().signal);
   assert.equal(p.buses.wait,undefined);assert.equal(p.buses.fx.gain.value,.21);assert.equal(p.loops.ambient2.c.id,'fire');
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
test('素材晚到时按触发原词判断，慢读超过旧时限仍在原词就播，离开原词不补播',async()=>{
 for(const [lag,anchorLength,plays] of [[.25,1,true],[2,1,false],[2,3,true]]){
   const p=harness();p.cfg.speed=60;let done;
   const c={id:'net',q:'bell',kind:'fx',at:4,anchorLength,gain:.8};
   p.bank.resolve=async()=>new Promise(r=>done=()=>r({item:{name:'bell'},buffer:{id:'bell'},scale:.6,offset:0}));
   try{
     await p.unlock();await p.load(story(['一二三四五六七八九十']),[c],{},false,new AbortController().signal);
     p.ac.currentTime=4.01;p.tick();p.ac.currentTime+=lag;p.tick();done();await new Promise(r=>setImmediate(r));
     assert.equal(p.ac.log.length,plays?1:0);
     assert.equal(!!c.skipped,!plays);
   }finally{p.interrupt()}
 }
});

test('瞬时动作没有结束字位时，预设循环标记和秒数不会单独触发重复',async()=>{
 const p=harness();
 try{
   await p.unlock();
   const play=(length,loop,params={})=>p.source({kind:'fx',id:'p206',gain:.8,...params},
     {item:{preset:true,loop},buffer:{duration:length},scale:1,offset:0},false);
   const long=play(63,true);assert.equal(long.ends,63);assert.equal(long.src.loop,false);
   const short=play(1,true,{seconds:4});assert.equal(short.ends,1);assert.equal(short.src.loop,false);
   const span=play(1,true,{wait:true,at:0,until:10});assert.equal(span.ends,Infinity);assert.equal(span.src.loop,true);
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
   const task=p.load(story(['敲门声响起。']),[{kind:'fx',id:'knock',gain:1,at:0}],{},false,new AbortController().signal,0,speech);
   p.ac.currentTime=3;p.tick();
   assert.equal(p.position,0);assert.equal(p.ac.log.length,0);
   assert.equal(p.state,'loading');release();await task;
   p.tick();p.tick();
   assert.deepEqual(p.ac.log.map(n=>n.buffer.id),['narrator','knock']);
   p.ac.currentTime=4;p.tick();
   assert.equal(p.position,3);assert.equal(p.ac.log.length,2);
 }finally{p.interrupt()}
});

const nextTask=()=>new Promise(resolve=>setImmediate(resolve));
const voicePlan={volume:()=>80,narrator:{provider:'mimo',key:'demo',voice:'茉莉'}};
const speechData=()=>new Response(new Uint8Array([1]),{headers:{'content-type':'audio/wav'}});
test('短首句先储备下一句，后句乱序返回不抢跑，配乐迟到独立接入',async t=>{
 const p=harness(),texts=[];
 let release,finish;
 t.mock.method(globalThis,'fetch',async(url,options)=>{
   texts.push(JSON.parse(options.body).messages.at(-1).content);
   if(texts.length===2)await new Promise(done=>release=done);
   return speechData();
 });
 try{
   await p.unlock();p.ac.currentTime=3;
   let i=0;
   p.ac.decodeAudioData=async()=>({id:'voice'+(++i),duration:1.25});
   p.bank.resolve=async item=>{
     await new Promise(done=>finish=done);
     return {item,buffer:{id:item.id,duration:15},scale:1,offset:0};
   };
   const b=story(['起身。出门。','门外有人。','他笑了。']);
   const loading=p.load(b,[{id:'music',kind:'music',at:0,gain:.3}],{},false,new AbortController().signal,0,voicePlan);
   await nextTask();assert.equal(typeof finish,'function');
   assert.deepEqual(texts,['起身。','出门。','门外有人。','他笑了。']);
   assert.equal(p.state,'loading');assert.equal(p.buffering,'已备好 1.3 秒');
   assert.equal(p.ac.log.length,0);
   release();await loading;await nextTask();
   const voices=()=>p.ac.log.filter(n=>!n.loop);
   assert.equal(p.state,'playing');assert.equal(p.buffering,'');
   assert.equal(p.loops.music,undefined);
   finish();await nextTask();assert.ok(p.loops.music);
   assert.deepEqual(voices().map(v=>v.when),[3,4.25,5.5,6.75]);
   p.ac.currentTime=4.27;p.tick();p.tick();
   p.ac.currentTime=5.53;p.tick();await nextTask();
   assert.deepEqual(voices().map(v=>v.when),[3,4.25,5.5,6.75]);
   assert.equal(p.ac.log.filter(v=>v.loop).length,1);
   p.interrupt();assert.ok(Object.hasOwn(voices().at(-1),'until'));
 }finally{p.interrupt()}
});

test('同段连续播放跨过句尾时，上一句末尾和下一句起点的动作各触发一次',async t=>{
 const p=harness(),b=story(['她敲门。门开了。']);
 t.mock.method(globalThis,'fetch',async()=>speechData());
 try{
   await p.unlock();
   p.ac.decodeAudioData=async()=>({id:'voice',duration:1});
   p.bank.resolve=async item=>({item,buffer:{id:item.id,duration:.3},scale:1,offset:0});
   await p.load(b,[{id:'knock',kind:'fx',at:2},{id:'open',kind:'fx',at:4}],{},false,new AbortController().signal,0,voicePlan);
   await nextTask();
   p.ac.currentTime=.45;p.tick();
   p.ac.currentTime=1.01;p.tick();p.tick();
   assert.deepEqual(p.ac.log.map(n=>n.buffer.id).filter(id=>id!=='voice'),['knock','open']);
 }finally{p.interrupt()}
});

for(const late of [false,true]){
 test('同段动作下载慢不挡连续三句，'+(late?'错过原词不补响':'在原词内只播放一次'),async t=>{
   const p=harness(),b=story(['雨停了。她推门。她笑了。']);
   let ready;
   t.mock.method(globalThis,'fetch',async()=>speechData());
   try{
     await p.unlock();
     p.ac.decodeAudioData=async()=>({id:'voice',duration:1});
     p.bank.resolve=item=>new Promise(done=>ready=()=>done({item,buffer:{id:item.id,duration:.3},scale:1,offset:0}));
     await p.load(b,[{id:'door',kind:'fx',at:4,anchorLength:2}],{},false,new AbortController().signal,0,voicePlan);
     await nextTask();
     assert.deepEqual(p.ac.log.map(n=>n.when),[0,1,2]);
     p.ac.currentTime=1.01;p.tick();
     assert.equal(p.entering,false);assert.equal(p.buffering,'');
     // Let the audio clock move without a UI tick, like a busy mobile tab.
     p.ac.currentTime=late?1.7:1.2;
     ready();await nextTask();p.tick();
     assert.equal(p.ac.log.filter(n=>n.buffer.id==='door').length,late?0:1);
     p.ac.currentTime=2.1;p.tick();p.tick();
     assert.equal(p.ac.log.length,late?3:4);
   }finally{p.interrupt()}
 });
}

test('暂停期间动作返回，在原词恢复时只响一次，跳走后不补响',async t=>{
 t.mock.method(globalThis,'fetch',async()=>speechData());
 for(const skip of [false,true]){
   const p=harness();
   let ready;
   try{
     await p.unlock();
     p.ac.decodeAudioData=async()=>({id:'voice',duration:2});
     p.bank.resolve=item=>new Promise(done=>ready=()=>done({item,buffer:{id:item.id,duration:.3},scale:1,offset:0}));
     await p.load(story(['敲门了。']),[{id:'door',kind:'fx',at:0}],{},false,new AbortController().signal,0,voicePlan);
     p.pause();ready();await nextTask();
     assert.equal(p.ac.log.length,1);
     if(skip)p.seek(2);
     await p.resume();p.tick();p.pause();await p.resume();
     assert.equal(p.ac.log.filter(n=>n.buffer.id==='door').length,skip?0:1);
   }finally{p.interrupt()}
 }
});

test('不按倒计时开播，手动提前播放后下一段继续使用原请求',async t=>{
 const p=harness(),b=story(['安静。','敲门。']);
 const first=b.rows[1].start;
 let release,request=0,signal;
 t.mock.method(globalThis,'fetch',async(_,opts)=>{
   if(++request===2){signal=opts.signal;await new Promise(done=>release=done)}
   return speechData();
 });
 try{
   await p.unlock();
   t.mock.timers.enable({apis:['setTimeout']});
   let i=0;p.ac.decodeAudioData=async()=>({id:'voice'+(++i),duration:1});
   const cues=[{kind:'music',id:'music',at:0,gain:.3},{kind:'fx',id:'knock',at:first,gain:.8}];
   const loading=p.load(b,cues,{},false,new AbortController().signal,0,voicePlan);
   await nextTask();assert.equal(request,2);
   assert.equal(p.state,'loading');assert.equal(p.ac.log.length,0);
   t.mock.timers.tick(60000);await nextTask();
   assert.equal(p.state,'loading');assert.equal(p.canStartEarly,true);
   assert.equal(p.startEarly(),true);assert.equal(p.startEarly(),false);await loading;
   assert.equal(p.state,'playing');assert.equal(signal.aborted,false);
   p.ac.currentTime=1.01;p.tick();p.ac.currentTime=6;p.tick();
   assert.equal(p.position,first);
   assert.match(p.buffering,/第 2 段/);
   assert.deepEqual(p.ac.log.map(n=>n.buffer.id),['voice1','music']);
   release();await nextTask();
   assert.deepEqual(p.ac.log.map(n=>n.buffer.id),['voice1','music','voice2','knock']);
   assert.equal(request,2);assert.equal(p.ac.log[2].when,6);assert.equal(p.ac.log[3].when,6);
   p.ac.currentTime=6.5;p.tick();assert.equal(p.position,first+1.5);
   p.ac.currentTime=7.1;p.tick();assert.equal(p.state,'ended');
 }finally{p.interrupt()}
});

test('首句已有十二秒时直接开播，下一句合成好后按语音时钟接续',async t=>{
 const p=harness();
 let n=0,release;
 t.mock.method(globalThis,'fetch',async()=>{
   if(++n===2)await new Promise(done=>release=done);
   return speechData();
 });
 try{
   await p.unlock();
   p.ac.decodeAudioData=async()=>({id:'voice',duration:12});
   const task=p.load(story(['清晨的阳光落在地板上。','她睁开眼睛。']),[],{},false,new AbortController().signal,0,voicePlan);
   await nextTask();
   assert.equal(p.state,'playing');assert.equal(p.ac.log.length,1);
   p.ac.currentTime=3;release();await task;await nextTask();
   assert.deepEqual(p.ac.log.map(n=>n.when),[0,12]);
 }finally{p.interrupt()}
});

test('预缓冲期间停止立即取消，迟来的下一句不触发播放',async t=>{
 const p=harness();
 let release,n=0;
 t.mock.method(globalThis,'fetch',async()=>{
   if(++n===2)await new Promise(done=>release=done);
   return speechData();
 });
 try{
   await p.unlock();
   p.ac.decodeAudioData=async()=>({id:'voice',duration:1});
   const task=p.load(story(['你好。','明天见。']),[],{},false,new AbortController().signal,0,voicePlan);
   await nextTask();assert.equal(p.reserving,true);
   p.interrupt();await assert.rejects(task,{name:'AbortError'});
   release();await nextTask();
   assert.equal(p.reserving,false);assert.equal(p.state,'idle');assert.equal(p.ac.log.length,0);
 }finally{p.interrupt()}
});

test('只有配乐和环境音经过自动压低，旁白与台词有各自实时音量',async()=>{
 const p=harness();
 Object.assign(p.cfg,{master:50,narratorVolume:40,dialogueVolume:80});
 await p.unlock();
 const {music,ambient,narrator,dialogue,fx}=p.buses;
 assert.equal(music.output,p.bed);assert.equal(ambient.output,p.bed);
 for(const bus of [narrator,dialogue,fx])assert.equal(bus.output,p.bed.output);
 assert.equal(narrator.gain.value,.2);assert.equal(dialogue.gain.value,.4);
 p.cfg.dialogueVolume=0;p.levels();
 assert.equal(narrator.gain.value,.2);assert.equal(dialogue.gain.value,0);
 assert.equal(music.gain.value,.15);assert.equal(ambient.gain.value,.22);
});

test('旧设置和缓存的震动指令不会在动作音播放、暂停或定位时操作手机马达',async t=>{
 const saved=Object.getOwnPropertyDescriptor(navigator,'vibrate'),p=harness(),calls=[];
 Object.defineProperty(navigator,'vibrate',{configurable:true,value:ms=>{calls.push(ms);return true}});
 t.after(()=>{
   p.interrupt();
   if(saved)Object.defineProperty(navigator,'vibrate',saved);else delete navigator.vibrate;
 });
 Object.assign(p.cfg,{vibration:true,buzzMs:180});
 await p.unlock();
 const cue={kind:'fx',id:'knock',at:0,line:1,vibrate:true,vibration:80};
 await p.load(story(['有人敲了敲门。']),[cue],{},false,new AbortController().signal);
 assert.equal(p.ac.log.length,1);
 p.pause();await p.resume();p.seek(0,true);p.interrupt();
 assert.deepEqual(calls,[]);
});

test('旁白合成失败保留完整提示，未重试前不会按阅读速度推进',async t=>{
 const p=harness(),notifications=[];
 const line='窗外下起了雨。';
 t.mock.method(globalThis,'fetch',async()=>{throw Error('测试不应请求外部服务')});
 p.onVoiceError=(text,parts)=>notifications.push({text,...parts});
 try{
   await p.unlock();
   const first={start:0,text:line,ready:Promise.reject(Error('合成语音超时'))};
   await p.load(story([line]),[],{},false,new AbortController().signal,0,{...voicePlan,first});
   const detail='合成语音超时，已停在这句，点播放重试';
   assert.deepEqual(notifications,[{text:'旁白 · '+detail,speaker:'旁白',detail}]);
   assert.equal(p.voiceError,'旁白 · '+detail);
   p.ac.currentTime=120;p.tick();
   assert.equal(p.state,'paused');assert.equal(p.position,0);
 }finally{p.interrupt()}
});

test('五条以上单响不互相抢占，独立持续动作跟随变速、暂停、跳读与终止',async()=>{
 const p=harness();
 try{
   await p.unlock();p.cfg.speed=60;
   const book=story(['脚步响起，穿过长廊，停了下来。']);
   const a={kind:'fx',id:'walk',line:1,at:0,until:9};
   const b={...a,at:1,until:6};
   const oneShots=Array.from({length:6},(_,i)=>({kind:'fx',id:'hit'+i,line:1,at:0}));
   await p.load(book,[a,...oneShots,b],{},false,new AbortController().signal);
   const first=p.ranges.get(a);
   assert.ok(first.src.loop);assert.equal(p.fx.size,6);
   assert.ok(p.ac.log.every(src=>src.until===undefined));
   p.ac.currentTime=1;p.tick();
   assert.equal(p.ranges.size,2);
   const second=p.ranges.get(b);assert.notEqual(first.src,second.src);
   p.pause();assert.equal(p.state,'paused');await p.resume();
   p.cfg.speed=120;p.ac.currentTime=3.5;p.tick();
   assert.equal(p.position,6);assert.equal(p.ranges.size,1);
   assert.ok(second.src.until>3.5);assert.equal(first.src.until,undefined);
   p.ac.currentTime=5;p.tick();assert.equal(p.position,9);assert.equal(p.ranges.size,0);
   assert.ok(first.src.until>=5);
   p.seek(4);assert.equal(p.ranges.size,2);assert.equal(p.fx.size,0);
   p.seek(10);assert.equal(p.ranges.size,0);
   p.seek(1,true);await nextTask();assert.equal(p.ranges.size,2);
   p.interrupt();assert.equal(p.ranges.size,0);
   assert.ok(p.ac.log.every(src=>src.until!=null));
 }finally{p.interrupt()}
});

test('中途跳入、延迟加载和楼末接播时只在有效区间内循环，不受瞬时音追播窗口影响',async()=>{
 const p=harness(),book=story(['走了很长一段路，经过街角。']);
 let finish;
 p.bank.resolve=async item=>new Promise(resolve=>finish=()=>resolve({item,buffer:{duration:.5},offset:0,scale:.5}));
 try{
   await p.unlock();p.cfg.speed=60;
   const c={kind:'fx',id:'net',q:'footsteps',at:1,until:book.total};
   await p.load(book,[{...c,at:6}],{},true,new AbortController().signal);
   p.ac.currentTime=8;p.tick();assert.equal(p.ranges.size,0);
   finish();await nextTask();
   assert.equal(p.ranges.size,1);assert.equal(p.ac.log.length,1);
   p.ac.currentTime=book.total;p.tick();
   assert.equal(p.state,'ended');assert.equal(p.ranges.size,0);
   assert.ok(p.ac.log[0].until>=book.total);
   const job=p.load(book,[c],{},false,new AbortController().signal,5);
   finish();await job;assert.equal(p.ranges.size,1);assert.equal(p.position,5);
   p.interrupt();
 }finally{p.interrupt()}
});
test('等片段播完再推进，普通长动作在段尾收声，跨段动作按末字停',async()=>{
 const p=harness();
 try{
   await p.unlock();p.cfg.speed=60;
   const book=story(['甲乙丙','丁戊己']);
   const cues=[{kind:'fx',id:'once',at:0,wait:true},
     {kind:'fx',id:'long',at:1,line:1},{kind:'fx',id:'span',at:1,until:5}];
   p.bank.resolve=async c=>({item:{preset:true,loop:true},buffer:{id:c.id,duration:c.id==='long'?30:.4},scale:1,offset:0});
   await p.load(book,cues,{},true,new AbortController().signal);
   assert.equal(p.waitUntil,.4);assert.equal(p.ac.log[0].loop,false);
   p.ac.currentTime=.2;p.tick();assert.equal(p.position,0);
   p.ac.currentTime=1.5;p.tick();assert.equal(p.ac.log.length,3);
   const long=p.ac.log.find(n=>n.buffer.id==='long'),span=p.ac.log.find(n=>n.buffer.id==='span');
   assert.ok(span.loop);assert.ok(!long.loop);
   p.ac.currentTime=3.5;p.tick();assert.ok(long.until>=3.5);assert.equal(span.until,undefined);
   p.ac.currentTime=5.5;p.tick();assert.ok(span.until>=5.5);
   assert.equal(p.ac.log.length,3);
 }finally{p.interrupt()}
});
test('下一段合成未完成时不反复播放上一段的动作，恢复后只接入仍有效的范围',async t=>{
 const p=harness(),book=story(['甲乙。','丙丁。']);
 let resume,n=0;
 t.mock.method(globalThis,'fetch',async()=>{
   if(++n===2)await new Promise(resolve=>resume=resolve);
   return speechData();
 });
 try{
   await p.unlock();p.ac.decodeAudioData=async()=>({id:'voice',duration:1});
   const fx={id:'fx',kind:'fx',at:0,until:5},room={id:'room',kind:'ambient',at:0,until:3};
   const task=p.load(book,[fx,room,{id:'end',kind:'music',at:0,until:3}],{},true,new AbortController().signal,0,voicePlan);
   await nextTask();assert.ok(p.startEarly());await task;
   await nextTask();
   const first=p.ranges.get(fx),bed=p.loops.ambient,music=p.loops.music;
   p.ac.currentTime=1.1;p.tick();assert.ok(p.entering);
   assert.ok(first.src.until>1);assert.ok(bed.src.until>1);assert.ok(music.src.until>1);
   assert.equal(p.ranges.size,0);assert.deepEqual(p.loops,{});
   p.ac.currentTime=100;p.tick();assert.equal(p.ranges.size,0);
   resume();await nextTask();p.tick();
   const second=p.ranges.get(fx);assert.ok(second);assert.notEqual(first,second);
   p.ac.currentTime=100.8;p.tick();assert.ok(second.src.until>100);assert.equal(p.ranges.size,0);
 }finally{p.interrupt()}
});

for(const slow of ['配音','素材']){
 test(slow==='素材'?'跨段素材延迟不阻塞配音，环境音和持续动作按原范围收声':'等下一段配音时只保留未到终点的配乐，延迟动作、两层环境和等待标记都不能串入',async t=>{
   const p=harness(),book=story(['起步。','走到窗边。']);
   let finish,n=0;
   const pending=new Promise(resolve=>finish=resolve);
   t.mock.method(globalThis,'fetch',async()=>{
     if(++n===2&&slow==='配音')await pending;
     return speechData();
   });
   try{
     await p.unlock();
     p.ac.decodeAudioData=async()=>({id:'voice',duration:1});
     p.bank.resolve=async item=>{
       if(item.id==='window'&&slow==='素材')await pending;
       return {item,buffer:{id:item.id,duration:item.kind==='fx'&&!item.until?60:.25},offset:0,scale:1};
     };
     const plan=[{kind:'music',id:'music',at:0},
       {kind:'ambient',id:'street',at:0},{kind:'ambient',id:'rain',at:0,layer:2,until:7},
       {kind:'fx',id:'jingle',at:0,wait:true},{kind:'fx',id:'late',at:0,delay:3},
       {kind:'fx',id:'breath',at:0,until:3},{kind:'fx',id:'steps',at:0,until:6},
       {kind:'fx',id:'window',at:3}];
     const task=p.load(book,plan,{},true,new AbortController().signal,0,voicePlan);
     if(slow==='配音'){await nextTask();assert.ok(p.startEarly())}
     await task;
     await nextTask();
     const music=p.loops.music,old=p.ac.log.filter(s=>!['music','voice'].includes(s.buffer.id));
     assert.equal(old.length,6);
     p.ac.currentTime=1.05;p.tick();
     if(slow==='素材'){
       assert.equal(p.entering,false);assert.equal(p.buffering,'');
       assert.deepEqual(p.ac.log.filter(s=>s.buffer.id==='voice').map(n=>n.when),[0,1]);
       assert.equal(p.loops.music,music);assert.ok(p.loops.ambient);assert.ok(p.loops.ambient2);
       assert.equal(p.ranges.size,1);assert.equal(p.fx.size,0);
       p.ac.currentTime=1.65;p.tick();assert.equal(p.ranges.size,0);
       finish();await nextTask();assert.ok(!p.ac.log.some(s=>s.buffer.id==='window'));
       p.ac.currentTime=2.1;p.tick();assert.equal(p.state,'ended');
       assert.deepEqual(Object.keys(p.loops),['music']);return;
     }
     assert.equal(p.entering,true);
     assert.deepEqual(Object.keys(p.loops),['music']);
     assert.equal(p.fx.size,0);assert.equal(p.ranges.size,0);
     assert.ok(old.every(s=>s.until<2));
     assert.ok(old.find(s=>s.buffer.id==='late').until<=1.05);
     p.ac.currentTime=90;p.tick();p.pause();await p.resume();p.tick();
     assert.equal(p.position,3);assert.equal(p.ac.log.length,8);
     assert.equal(music.src.until,undefined);
     finish();await nextTask();p.tick();p.tick();
     assert.equal(p.loops.music,music);
     assert.deepEqual(p.ac.log.slice(8).map(s=>s.buffer.id).sort(),['rain','steps','street','voice','window']);
     p.ac.currentTime=90.65;p.tick();assert.equal(p.ranges.size,0);
     p.ac.currentTime=91.1;p.tick();assert.equal(p.state,'ended');
     assert.deepEqual(Object.keys(p.loops),['music']);assert.equal(p.fx.size,0);assert.equal(music.src.until,undefined);
   }finally{finish();p.interrupt()}
 });
}

const fishPlan={narrator:{provider:'fish',key:'sample',voice:'demo'}};
test('按顺序填满当前段，第三句卡住时不把后面的五六句计入连续时长',async t=>{
 const p=harness(),sent=[];
 let release;
 t.mock.method(globalThis,'fetch',async(_,opts)=>{
   const id=Number.parseInt(JSON.parse(opts.body).text);
   sent.push(id);
   if(id===2)await new Promise(done=>release=done);
   return new Response(Uint8Array.of(id),{headers:{'content-type':'audio/mpeg'}});
 });
 try{
   await p.unlock();
   p.ac.decodeAudioData=async bytes=>({id:new Uint8Array(bytes)[0],duration:1});
   const task=p.load(story(['0。1。2。3。4。','5。']),[],{},false,new AbortController().signal,0,fishPlan);
   await nextTask();
   assert.deepEqual(sent,[0,1,2,3,4,5]);assert.equal(p.reserveSeconds,2);
   assert.equal(p.reserving,true);assert.equal(p.ac.log.length,0);
   p.ac.currentTime=.5;release();await task;
   assert.deepEqual(p.ac.log.map(n=>[n.buffer.id,n.when]),Array.from({length:6},(_,i)=>[i,i+.5]));
 }finally{p.interrupt()}
});

test('Fish 整楼连续预取，五路并行，慢响应乱序返回时每句仍只播一次且衔接无空隙',async t=>{
 const p=harness(),requests=[],open=[];
 let active=0,peak=0;
 t.mock.method(globalThis,'fetch',async(_,opts)=>{
   const id=parseInt(JSON.parse(opts.body).text);
   requests.push(id);peak=Math.max(peak,++active);
   await new Promise(resolve=>open[id]=resolve);
   active--;
   return new Response(Uint8Array.of(id),{headers:{'content-type':'audio/mpeg'}});
 });
 const release=async id=>{open[id]();await nextTask()};
 try{
   await p.unlock();
   p.ac.decodeAudioData=async bytes=>({id:new Uint8Array(bytes)[0],duration:2});
   const b=story(Array.from({length:4},(_,i)=>[0,1,2].map(j=>(3*i+j)+'。').join('')));
   const started=p.load(b,[],{},false,new AbortController().signal,0,fishPlan);
   assert.deepEqual(requests,[0,1,2,3,4]);
   await release(2);assert.deepEqual(requests,[0,1,2,3,4,5]);assert.equal(p.ac.log.length,0);
   await release(0);assert.equal(p.ac.log.length,0);
   await release(3);await release(4);await release(5);
   assert.equal(p.reserveSeconds,2);assert.equal(p.ac.log.length,0);
   await release(1);await started;
   assert.deepEqual(p.ac.log.map(n=>n.buffer.id),[0,1,2,3,4,5]);
   for(let i=6;i<12;i++)await release(i);
   assert.equal(p.position,0);assert.equal(requests.length,12);assert.equal(peak,5);
   assert.ok(p.speech.pending.size<12);
   assert.ok([...p.speech.queue.jobs.values()].every(j=>!j.track.buffer));
   for(let i=1;i<=240;i++){
     p.ac.currentTime=i/10;p.tick();await nextTask();
     assert.equal(p.entering,false);
   }
   assert.equal(p.state,'ended');
   assert.deepEqual(p.ac.log.map(n=>[n.buffer.id,n.when]),Array.from({length:12},(_,i)=>[i,2*i]));
   assert.equal(requests.length,12);
 }finally{p.interrupt()}
});

test('Fish 跳读复用正在合成和已返回的句子，停止后不续发剩余任务',async t=>{
 const p=harness(),requests=[],finish=[],signals=[];
 t.mock.method(globalThis,'fetch',async(_,opts)=>{
   const id=parseInt(JSON.parse(opts.body).text);
   requests.push(id);signals[id]=opts.signal;
   if(id)await new Promise(resolve=>finish[id]=resolve);
   return new Response(Uint8Array.of(id),{headers:{'content-type':'audio/mpeg'}});
 });
 try{
   await p.unlock();
   p.ac.decodeAudioData=async bytes=>({id:new Uint8Array(bytes)[0],duration:1});
   const b=story(Array.from({length:9},(_,i)=>i+'。'));
   const task=p.load(b,[],{},false,new AbortController().signal,0,fishPlan);
   await nextTask();assert.deepEqual(requests,[0,1,2,3,4,5]);
   assert.ok(p.startEarly());await task;
   p.seek(4,true);await nextTask();
   assert.ok(signals[1].aborted);assert.equal(signals[2].aborted,false);
   finish[2]();await nextTask();p.tick();
   assert.deepEqual(p.ac.log.map(n=>n.buffer.id),[0,2]);
   p.seek(4,true);await nextTask();p.tick();
   assert.equal(requests.filter(i=>i===2).length,1);
   const count=requests.length;
   p.interrupt();
   assert.ok(signals[3].aborted);
   for(const done of finish)done?.();
   await nextTask();
   assert.equal(requests.length,count);assert.equal(p.state,'idle');
   assert.equal(p.ac.log.length,3);
 }finally{p.interrupt()}
});

test('写入缓存慢不阻塞开播，回放同一句时可复用，收到 429 后只补被拒的一句',async t=>{
 const p=harness(),sent=[],writes=[];
 let finish;
 const pending=new Promise(resolve=>finish=resolve);
 const cache={get:async()=>null,put:async key=>{writes.push(key);await pending}};
 t.mock.method(globalThis,'fetch',async(_,opts)=>{
   const text=JSON.parse(opts.body).text;
   sent.push(text);
   return text==='二。'&&sent.filter(v=>v===text).length===1?new Response(null,{status:429}):speechData();
 });
 try{
   await p.unlock();p.ac.decodeAudioData=async()=>({duration:1});
   const b=story(['一。二。三。四。']);
   const task=p.load(b,[],{},false,new AbortController().signal,0,{...fishPlan,cache});
   await nextTask();assert.equal(p.state,'loading');assert.equal(p.ac.log.length,0);
   assert.deepEqual(sent,['一。','二。','三。','四。']);
   await task;await nextTask();assert.equal(p.state,'playing');
   assert.deepEqual(sent,['一。','二。','三。','四。','二。']);
   assert.equal(new Set(writes).size,4);assert.equal(writes.length,4);
   assert.deepEqual(p.ac.log.map(n=>n.when),[0,1,2,3]);
   p.seek(0);await nextTask();p.tick();assert.equal(sent.length,5);
 }finally{finish();p.interrupt()}
});

test('Fish 旁白和对白分别迟到，后句先返回也不跨过缺口或提前响动作',async t=>{
 const p=harness(),sent=[],open=[];
 t.mock.method(globalThis,'fetch',async(_,opts)=>{
   const n=parseInt(JSON.parse(opts.body).text);
   sent.push(n);await new Promise(done=>open[n]=done);
   return new Response(Uint8Array.of(n),{headers:{'content-type':'audio/mpeg'}});
 });
 const release=async n=>{open[n]();await nextTask()};
 try{
   await p.unlock();p.cfg.speed=1500;
   p.ac.decodeAudioData=async bytes=>({id:new Uint8Array(bytes)[0],duration:1});
   const b=story(['0。“1。”2。“3。”4。']);
   const task=p.load(b,[{id:'knock',kind:'fx',at:2}],{},true,new AbortController().signal,0,
     {...fishPlan,dialogue:{...fishPlan.narrator,voice:'other'}});
   await release(3);await release(4);await release(1);
   p.ac.currentTime=60;await nextTask();
   assert.equal(p.canStartEarly,false);assert.equal(p.ac.log.length,0);
   await release(0);assert.equal(p.reserveSeconds,2);assert.ok(p.startEarly());await task;
   const ids=()=>p.ac.log.map(n=>n.buffer.id);
   assert.deepEqual(ids(),[0,1]);
   p.ac.currentTime=61;p.tick();
   assert.deepEqual(ids(),[0,1,'knock']);
   p.ac.currentTime=62;p.tick();p.ac.currentTime=600;p.tick();
   assert.equal(p.position,6);assert.ok(p.entering);
   assert.deepEqual(ids(),[0,1,'knock']);
   await release(2);
   assert.deepEqual(ids(),[0,1,'knock',2,3,4]);
   assert.deepEqual(sent,[0,1,2,3,4]);
   for(let i=601;i<=603;i++){p.ac.currentTime=i;p.tick()}
   assert.equal(p.state,'ended');
 }finally{p.interrupt()}
});

test('Fish 同一音色首句断网，重试复用乱序到达的语音和后面的缓存',async t=>{
 const p=harness(),sent=[];
 const cache={get:async key=>key==='narrator-10-12'?Uint8Array.of(5).buffer:null,put:async()=>{}};
 t.mock.method(globalThis,'fetch',async(_,opts)=>{
   const n=parseInt(JSON.parse(opts.body).text);
   sent.push(n);
   if(sent.length===1)throw TypeError('断网');
   return new Response(Uint8Array.of(n),{headers:{'content-type':'audio/mpeg'}});
 });
 try{
   await p.unlock();
   p.ac.decodeAudioData=async bytes=>({id:new Uint8Array(bytes)[0],duration:1});
   await p.load(story(['0。1。2。3。4。5。6。']),[],{},true,new AbortController().signal,0,{...fishPlan,cache});
   await nextTask();
   assert.equal(p.state,'paused');assert.equal(p.ac.log.length,0);
   assert.match(p.voiceError,/连接失败.*重试/);
   await p.resume();await nextTask();
   for(let i=0;i<=7;i++){p.ac.currentTime=i;p.tick();await nextTask()}
   assert.equal(p.state,'ended');
   assert.deepEqual(p.ac.log.map(n=>n.buffer.id),[0,1,2,3,4,5,6]);
   assert.deepEqual(sent,[0,1,2,3,4,0,6]);
 }finally{p.interrupt()}
});

test('对白间只有空白或标点时沿用原缓存字位，按录音时长连续播放',async t=>{
 const p=harness(),keys=[];
 const cache={get:async key=>{keys.push(key);return new ArrayBuffer(1)}};
 t.mock.method(globalThis,'fetch',async()=>assert.fail('缓存不应重新合成'));
 try{
   await p.unlock();p.cfg.speed=60;
   p.ac.decodeAudioData=async()=>({duration:1});
   await p.load(story(['“你好。”　“你好。”……“走吗？” “好。”']),[],{},false,
     new AbortController().signal,0,{dialogue:fishPlan.narrator,cache});
   assert.deepEqual(keys,['dialogue-0-5','dialogue-6-11','dialogue-13-18','dialogue-19-23']);
   assert.deepEqual(p.ac.log.map(n=>n.when),[0,1,2,3]);
   for(let i=1;i<=4;i++){p.ac.currentTime=i;p.tick()}
   assert.equal(p.state,'ended');
 }finally{p.interrupt()}
});

test('配音解码迟到时停在原字，保留同时到达的后句，不重新请求',async t=>{
 const p=harness();
 let finish,n=0,requests=0;
 t.mock.timers.enable({apis:['setTimeout','Date']});
 t.mock.method(globalThis,'fetch',async()=>{requests++;return speechData()});
 try{
   await p.unlock();
   p.ac.decodeAudioData=async()=>{
     const id=++n;
     if(id===1)await new Promise(done=>finish=done);
     return {id,duration:1};
   };
   const task=p.load(story(['旁白。“对白。”']),[],{},false,new AbortController().signal,0,
     {...fishPlan,dialogue:fishPlan.narrator});
   await nextTask();t.mock.timers.tick(120000);await nextTask();
   assert.equal(p.state,'loading');assert.equal(p.position,0);
   assert.equal(p.ac.log.length,0);assert.equal(p.voiceError,'');
   finish();await task;
   assert.deepEqual(p.ac.log.map(n=>n.buffer.id),[1,2]);assert.equal(requests,2);
 }finally{p.interrupt()}
});

test('混用 Fish 和小米，后者最多占三个位置，不让后句抢先请求',async t=>{
 const p=harness(),calls=[],release=[];
 t.mock.method(globalThis,'fetch',async(_,opts)=>{
   const body=JSON.parse(opts.body);
   const id=parseInt(body.text??body.messages.at(-1).content);
   calls.push(id);await new Promise(done=>release[id]=done);
   return speechData();
 });
 try{
   await p.unlock();p.ac.decodeAudioData=async()=>({duration:1});
   const task=p.load(story(['0。1。“2。”3。4。“5。”']),[],{},false,new AbortController().signal,0,
     {...voicePlan,dialogue:fishPlan.narrator});
   await nextTask();assert.deepEqual(calls,[0,1,2,3]);
   release[0]();await nextTask();assert.deepEqual(calls,[0,1,2,3,4,5]);
   for(const done of release.slice(1))done();
   await task;await nextTask();assert.equal(p.ac.log.length,6);
 }finally{p.interrupt()}
});

test('翻页时已解码录音继续写入当前版本缓存，旧页未返回的请求仍取消',async t=>{
 const p=harness(),saved=new Map();
 let release,writeSignal,second,requests=0;
 const cache={get:async key=>saved.get(key),put:async(key,tag,data,signal)=>{
   writeSignal=signal;
   await new Promise(done=>release=done);
   signal.throwIfAborted();
   saved.set(key,data);
 }};
 t.mock.method(globalThis,'fetch',async(_,opts)=>{
   if(++requests===2){
     second=opts.signal;
     await new Promise(done=>second.addEventListener('abort',done,{once:true}));
   }
   return speechData();
 });
 const b=story(['一句。两句。']);
 try{
   await p.unlock();p.ac.decodeAudioData=async()=>({duration:20});
   await p.load(b,[],{},false,new AbortController().signal,0,{...fishPlan,cache});
   assert.equal(p.ac.log.length,1);
   p.interrupt();
   assert.equal(second.aborted,true);assert.equal(writeSignal.aborted,false);
   release();await nextTask();
   assert.deepEqual([...saved.keys()],['narrator-0-3']);
 }finally{p.interrupt()}
});
