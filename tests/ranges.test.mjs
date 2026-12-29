import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogue} from './fixtures.mjs';
import {story,parsePlan,completePlan,requestPlan} from '../score.js';
import {readPlan} from '../arrange.js';
import {soundPlan,timingPlan} from '../timeline.js';
import {keyOf,clipReport} from '../player.js';
import {excerpt} from '../excerpt.js';

const walk={kind:'fx',id:'walk',line:1,word:'脚步'};
test('副模型用原文标记起止，跨段、对白、重复结尾和非 BMP 字符按阅读位置计数',async t=>{
 const book=story(['🌙脚步响起。','“别停。”','经过窗前，又经过窗前🌸。','最后停了。']);
 const cues=[{...walk,endLine:3,endWord:'窗前',endOccurrence:2,seconds:1,delay:1}];
 t.mock.method(globalThis,'fetch',async(_,options)=>{
   const [system]=JSON.parse(options.body).messages;
   assert.match(system.content,/endLine、endWord/);
   assert.match(system.content,/endOccurrence/);
   assert.doesNotMatch(system.content,/0\.3~8|fx 是一次性声音/);
   return Response.json({content:JSON.stringify({cues})});
 });
 const reply=await requestPlan({base:'https://relay.test',model:'fixture'},book,catalogue,{},new AbortController().signal);
 const plan=parsePlan(reply,book,catalogue,false),[c]=plan;
 assert.equal(c.at,1);assert.equal(c.until,book.rows[2].end-2);
 for(const k of ['seconds','wait','delay'])assert.equal(c[k],undefined);
 assert.deepEqual(readPlan(JSON.stringify(plan),book,catalogue,false),plan);
 const [same]=readPlan(JSON.stringify(cues),book,catalogue,false);
 assert.equal(same.until,c.until);assert.equal(same.wait,undefined);
 const [quoted]=parsePlan({cues:[{...walk,endLine:2,endWord:'别停'}]},book,catalogue,false);
 assert.equal(quoted.until,book.rows[1].start+3);
});
test('起止词重复可独立定位，歧义、缺失、倒序的结束词不会让单声无限循环',()=>{
 const book=story(['先停。脚步远去，脚步靠近，又靠近。']);
 const make=extra=>parsePlan({cues:[{...walk,occurrence:2,seconds:1,...extra}]},book,catalogue,false)[0];
 for(const endWord of ['先停','不存在','靠近']){
   const c=make({endLine:1,endWord});
   assert.equal(c.until,undefined);assert.equal(c.seconds,1);assert.ok(c.endUnresolved);
 }
 assert.equal(make({endWord:'靠近',endOccurrence:2}).until,book.total-1);
 assert.equal(make({endLine:1}).until,undefined);
 assert.equal(make({endLine:1,endWord:'脚步',endOccurrence:2}).until,make({}).at+2);
});
test('在线连续动作按范围估算时长，配音就绪后只更新时长，短素材不缩短字位',()=>{
 const book=story(['脚步响起。','走过木桥。']);
 const raw={...walk,id:'net',query:'footsteps',endLine:2,endWord:'木桥',pace:'slow'};
 const [c]=completePlan(book,{},[],true,parsePlan({cues:[raw]},book,[],true));
 assert.equal(c.until,9);assert.match(c.traits,/slow/);
 const sounds=soundPlan(book,[c]);
 const report=clipReport(c,{buffer:{duration:.3},offset:0});
 assert.equal(report.seconds,undefined);
 const row=durations=>timingPlan(book.total,60,[{start:0,end:5}],durations,sounds,()=>({report}))[0];
 assert.equal(row().range,'第 1–9 字');assert.equal(row().spanSeconds,9);
 const voiced=row(new Map([[0,2]]));
 assert.equal(voiced.range,'第 1–9 字');assert.equal(voiced.spanSeconds,6);
});
test('持续动作与同源单响分开缓存，长录音不被截成短片，保留用户选段',()=>{
 const left=new Float32Array(30000),right=left.slice();
 left.fill(.3,50,28000);right.fill(.25,50,29000);
 const buffer={sampleRate:1000,duration:30,numberOfChannels:2,getChannelData:i=>i?right:left};
 const span={...walk,at:1,until:80};
 assert.notEqual(keyOf(span),keyOf(walk));
 for(const item of [{name:'脚步'},{preset:true,loop:false},{source:'Freesound'}]){
   const clip=excerpt(span,{item,buffer,offset:.025});
   assert.equal(clip.buffer,buffer);assert.equal(clip.loopEnd,29.025);
   assert.equal(clip.offset,.025);
 }
 const trim=excerpt(span,{item:{trim:true},buffer,offset:0});
 assert.equal(trim.loopEnd,undefined);
 assert.equal(excerpt({...span,startSec:10},{item:{},buffer}).offset,10);
});
test('有效起止词决定持续动作，等待标记不冻结字位，缺词或错段不扩大范围',()=>{
 const book=story(['脚步响起。','窗边停了。','后来又走到门口。']);
 const raw={...walk,endLine:2,endWord:'停了',wait:true,seconds:9};
 for(const c of [parsePlan({cues:[raw]},book,catalogue,false)[0],readPlan(JSON.stringify([raw]),book,catalogue,false)[0]]){
   assert.equal(c.wait,undefined);assert.equal(c.until,9);assert.equal(c.seconds,undefined);
   const [line]=timingPlan(book.total,60,[],null,soundPlan(book,[c]),()=>({item:{loop:true,preset:true,duration:.75}}));
   assert.equal(line.spanSeconds,9);
   assert.equal(line.range,'第 1–9 字');
 }
 for(const end of [{endLine:2},{endWord:'门口'},{endLine:2,endWord:'门口'}]){
   const [c]=parsePlan({cues:[{...walk,...end}]},book,catalogue,false);
   assert.equal(c.until,undefined);assert.ok(c.endUnresolved);
 }
 const long={...walk,line:1,at:0,seconds:25};
 const [row]=timingPlan(book.total,60,[],null,soundPlan(book,[long]),()=>({report:{seconds:25}}));
 assert.equal(row.duration,'预计 5 秒');assert.match(row.range,/第 1–5 字/);
 const wait=soundPlan(book,[{...long,wait:true}]);
 const [voiced]=timingPlan(book.total,60,[{start:0,end:5}],new Map([[0,2]]),wait,()=>({report:{seconds:25}}));
 assert.equal(voiced.duration,'预计 2 秒');
 const [blocked]=timingPlan(book.total,60,[],null,wait,()=>({report:{seconds:25}}));
 assert.equal(blocked.duration,'25 秒');
});
