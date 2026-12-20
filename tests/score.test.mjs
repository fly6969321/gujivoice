import {catalogue} from './fixtures.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {story,offline,parsePlan,endpoint,clean,finalBeds} from '../score.js';
import {measure} from '../library.js';
test('没有素材时不生成任何假引用',()=>{
 assert.deepEqual(offline(story(['雨夜。他敲门。'])),[]);
 assert.deepEqual(offline(story(['他没有敲门。']),{music:{}},catalogue),[]);
});
test('表情按一个字符计数，原文锚点修正段号，重复项只放一次',()=>{
 const cue={line:1,word:'叩门',kind:'fx',id:'knock'};
 const arr=parsePlan({cues:[cue,cue,{...cue,id:'../secret'},{...cue,word:'假设'}]},story(['🌙夜。','突然叩门']),catalogue,false);
 assert.equal(arr.length,1);assert.equal(arr[0].at,5);assert.equal(arr[0].line,2);
});
test('网络检索包含配乐，禁止模型提供音频 URL',()=>{
 const cue={line:1,kind:'ambient',id:'net',query:'rain window'};
 const arr=parsePlan({cues:[cue,{...cue,kind:'music',query:'soft piano'},{...cue,query:'https://invalid.example/'}]},story(['雨']),catalogue,true);
 assert.equal(arr.length,2);assert.equal(arr[0].q,'rain window');assert.equal(arr[1].q,'soft piano');
 assert.throws(()=>parsePlan({cues:[cue]},story(['雨']),catalogue,false));
});
test('跨楼状态和进度跳转',()=>{
 const prior={music:{id:'letter'},ambient:{id:'rain'}};
 const cues=[{at:4,kind:'music',id:'dusk'},{at:6,kind:'ambient',id:'stop'}];
 assert.equal(finalBeds(cues,prior,5).ambient.id,'rain');
 assert.deepEqual(finalBeds(cues,prior),{music:cues[0]});assert.equal(prior.music.id,'letter');
});
test('正文清洗和接口路径',()=>{
 assert.equal(clean('<think>跳过</think>甲image###a###乙<details>私密</details>'),'甲乙');
 assert.equal(endpoint('https://example.org/v1/chat/completions','models'),'https://example.org/v1/models');
 assert.throws(()=>endpoint('https://name@x.example/','models'));
});
test('拒绝静音或高削波样本',()=>{
 for(const volume of [0,1])assert.throws(()=>measure({getChannelData:()=>new Float32Array(3000).fill(volume),sampleRate:24000},'fx'));
});

test('副 API 和本地安排音轨都不代调音量，保留字位、远近与时长',()=>{
 const book=story(['有人敲门，雨声没停。']);
 const cues=parsePlan({cues:[
   {line:1,kind:'music',id:'still',gain:.11},
   {line:1,kind:'ambient',id:'rain',gain:.35,volume:12},
   {line:1,kind:'fx',word:'敲门',id:'knock',gain:.2,pan:-.4,seconds:1.5,spatial:'far'}
 ]},book,catalogue,false);
 for(const plan of [cues,offline(book,{},catalogue)]){
   assert.equal(plan.length,3);
   assert.ok(plan.every(c=>c.gain===1));
 }
 const effect=cues.find(c=>c.kind==='fx');
 assert.deepEqual([effect.at,effect.pan,effect.seconds,effect.spatial],[2,-.4,1.5,'far']);
});
