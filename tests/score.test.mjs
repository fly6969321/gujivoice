import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {catalogue,story,offline,parsePlan,endpoint,clean,finalBeds,demo,auditionPlan} from '../score.js';
import {measure} from '../library.js';
test('内置素材完整，关书不触发关门',()=>{
 for(const i of catalogue)assert.ok(readFileSync(new URL('../audio/'+i.id+'.mp3',import.meta.url)).length>1000);
 const cues=auditionPlan(story(demo));assert.deepEqual(cues.map(c=>c.id),['letter','window','thunder','knock','doorOpen_1','doorClose_1','walk','cup','bookFlip1']);
 assert.equal(offline(story(['没有敲门。他站着。']),{music:{}}).length,0);
});
test('表情按一个字符计数，原文锚点修正段号，重复项只放一次',()=>{
 const cue={line:1,word:'叩门',kind:'fx',id:'knock'};
 const arr=parsePlan({cues:[cue,cue,{...cue,id:'../secret'},{...cue,word:'假设'}]},story(['🌙夜。','突然叩门']),catalogue,false);
 assert.equal(arr.length,1);assert.equal(arr[0].at,5);assert.equal(arr[0].line,2);
});
test('网络只查缺少的非配乐，禁止模型提供音频 URL',()=>{
 const cue={line:1,kind:'ambient',id:'net',query:'rain window'};
 const arr=parsePlan({cues:[cue,{...cue,kind:'music'},{...cue,query:'https://invalid.example/'}]},story(['雨']),catalogue,true);
 assert.equal(arr.length,1);assert.equal(arr[0].q,'rain window');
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
