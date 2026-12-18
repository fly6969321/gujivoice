import {test} from 'node:test';
import assert from 'node:assert/strict';
import {story} from '../score.js';
import {soundPlan,timingPlan,rolePlan} from '../timeline.js';
import {clipReport} from '../player.js';

test('配乐、承接上楼和两层环境声独立截在本楼的换曲、淡出或指定末字',()=>{
 const book=story(['🌸细雨落下。','推开门。']);
 const cues=[
  {kind:'music',line:1,at:1,id:'piano',anchorLength:2},
  {kind:'ambient',line:1,at:1,id:'rain',until:6},
  {kind:'ambient',line:1,at:1,id:'wind',layer:2},
  {kind:'music',line:1,at:4,id:'guitar'},
  {kind:'ambient',line:2,at:7,id:'stop',layer:2},
 ];
 const sounds=soundPlan(book,cues,{music:{kind:'music',at:300,line:27,id:'prior'}});
 assert.equal(sounds[1].anchor,'细雨');
 assert.deepEqual(sounds.map(({cue,end})=>[cue.id,cue.at,end]),[
  ['prior',0,1],['piano',1,4],['rain',1,6],['wind',1,7],['guitar',4,10]]);
 const times=timingPlan(10,60,[],null,sounds,()=>({}));
 assert.equal(times.at(-1).range,'第 5–10 字');
 assert.equal(times.at(-1).duration,'约 6 秒');
});
test('按合成后的句长更新动作音范围，采用解码和裁剪后的时长，不保留密钥',()=>{
 const book=story(['他敲门。“请进。”']);
 const voice={narrator:{key:'private',name:'甲'},dialogue:{key:'private',name:'乙'}};
 const lines=rolePlan(book,voice);
 assert.doesNotMatch(JSON.stringify(lines),/private/);
 const c={kind:'fx',id:'knock',at:1,line:1,seconds:2,anchorLength:2};
 const sounds=soundPlan(book,[c]);
 const before=timingPlan(9,60,lines,null,sounds,()=>({}))[0];
 assert.equal(before.duration,'预计 2 秒');assert.equal(before.range,'约第 2–3 字');
 const report=clipReport(c,{buffer:{duration:1.25},offset:.5});
 const after=timingPlan(9,60,lines,new Map([[0,1]]),sounds,()=>({report}))[0];
 assert.equal(after.duration,'0.75 秒');assert.equal(after.range,'约第 2–4 字');
 const wait=timingPlan(9,60,[],null,soundPlan(book,[{...c,wait:true}]),()=>({}))[0];
 assert.equal(wait.range,'第 2 字');
});
