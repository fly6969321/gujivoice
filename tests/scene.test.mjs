import {test} from 'node:test';
import assert from 'node:assert/strict';
import {search,Bank,measure} from '../library.js';
import {story,parsePlan,completePlan} from '../score.js';
import {excerpt} from '../excerpt.js';
import {keyOf} from '../player.js';
const signal=new AbortController().signal;
const sound={name:'Group of children talking in a school',duration:65,license:'https://creativecommons.org/licenses/by/4.0/',
 id:17,previews:{'preview-hq-mp3':'https://cdn.freesound.org/previews/sample.mp3'}};
test('长录音、交谈人群和不同许可的检索不再被误过滤',async t=>{
 const hits=[];
 t.mock.method(globalThis,'fetch',async url=>{
   hits.push(url);
   return Response.json({results:[sound,{...sound,id:21,name:'narration with lyrics'}]});
 });
 const out=await search('fx','children talking',{useOv:false,fs:'example'},signal);
 assert.equal(hits[0].searchParams.has('filter'),false);
 assert.deepEqual(out.map(i=>i.license),['CC BY 4.0']);
 assert.equal(out[0].duration,65);
 assert.equal((await search('fx','door knock',{useOv:false,fs:'example'},signal)).length,0);
});
test('只执行副模型列出的声音，保留拟声词与推门的定位，空计划不填钢琴或动作',()=>{
 const text='🌱木门“吱呀”一声推开。孩子们欢呼，随后跑了出去。';
 const book=story([text]);
 const plan=word=>parsePlan({cues:[{line:1,word,id:'net',query:'door creak',kind:'fx',seconds:2}]},book,[],true);
 assert.equal(plan('吱呀')[0].at,4);
 const local=[{id:'still',name:'安静钢琴',kind:'music'},{id:'f1',name:'欢呼',kind:'fx'}];
 for(const p of [plan('推开'),plan('吱呀')]){
   for(const assets of [[],local]){
     const cues=completePlan(book,{},assets,true,p);
     assert.deepEqual(cues.map(c=>c.q),['door creak']);
     assert.equal(cues[0].at,p[0].at);
   }
 }
 for(const online of [true,false]){
   assert.deepEqual(completePlan(book,{},local,online,[]),[]);
   assert.deepEqual(completePlan(book,{},[],online),[]);
 }
 assert.ok(completePlan(book,{},local,false).some(c=>c.id==='still'));
 for(const text of ['“快拍手，快开门！”','他没拍手。','她想起孩子们的欢呼声。','她说：“吱呀”。']){
   assert.deepEqual(completePlan(story([text]),{music:{}},[{kind:'fx',name:'拍手',id:'ap'},{kind:'fx',name:'欢呼',id:'ch'},{kind:'fx',name:'门轴',id:'door'}],false),[]);
 }
});
test('第四条候选能播时，不因前面三条损坏放弃',async t=>{
 const b=Object.assign(Object.create(Bank.prototype),{info:[],cfg:{useOv:false,fs:'test',net:true,mb:0,hidden:[]},pace:async()=>{}});
 t.mock.method(globalThis,'fetch',async()=>Response.json({results:Array.from({length:5},(_,i)=>({...sound,id:i,previews:{'preview-hq-mp3':'https://cdn.freesound.org/sample'+i+'.mp3'}}))}));
 let tries=0;b.read=async item=>{if(++tries<4)throw Error('404');return {item,buffer:{}}};
 const best=await b.resolve({id:'net',kind:'fx',q:'children talking'},null,signal);
 assert.equal(tries,4);assert.equal(best.item.ref,'Freesound/3');
});
test('自动选段落在有声区，手动截取互相隔离，不改原始录音',()=>{
 const ac={createBuffer(n,length,rate){const a=new Float32Array(length);return {getChannelData:()=>a,length,numberOfChannels:n,duration:length/rate,sampleRate:rate}}};
 const buffer=ac.createBuffer(1,40000,1000);buffer.getChannelData(0).fill(.15,30000,30800);
 const source={...measure(buffer,'fx'),item:{name:'hand clap'}};
 const cue={kind:'fx',id:'net',q:'clap',seconds:1};
 const clip=excerpt(cue,source,ac);
 assert.ok(clip.startSec>29&&clip.startSec<=30);assert.equal(clip.buffer.duration,1);
 const manual={...cue,startSec:30.1,seconds:.4};
 assert.notEqual(keyOf(cue),keyOf(manual));assert.equal(excerpt(manual,source,ac).buffer.duration,.4);
 assert.equal(buffer.duration,40);assert.throws(()=>excerpt({...cue,startSec:42},source,ac),/超过/);
});
