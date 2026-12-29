import {catalogue} from './fixtures.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {story,parsePlan,offline,finalBeds,lengthOf} from '../score.js';
const book=str=>story(str.split('\n'));
const list=str=>offline(book(str),{},catalogue).filter(c=>c.kind!=='music');
const cases=[
 ['窗外的雨声渐渐密了。有人敲门，她抬起头。\n他推开门，随手把门带上了。',['window','knock','doorOpen_1','doorClose_1']],
 ['他没有敲门，只在门外站了一会儿。',[]],
 ['他没敲门，拧开把手就进来了。',[]],
 ['午后的阳光照在地板上，她忽然想起了那个雨夜。',[]],
 ['「你要是再敢摔门，我就搬出去。」她没动，他也没动。',[]],
 ['「你怎么又忘了敲门？」她问。房间里静了下来。',[]],
 ['玻璃杯碰上大理石台面，发出一声很轻的脆响。',['cup']],
 ['他屈起食指，在门板上叩了两下。',['knock']],
 ['窗外的雨声还没停。\n他撑开伞走到街上，雨点密密地砸在伞面上。',['window','rain']]
];
for(const [text,ids] of cases)test(text.split('\n')[0],()=>{assert.deepEqual(list(text).map(c=>c.id),ids)});
test('否定和后续真实动作分开，敲门次数跟随正文',()=>{
 const a=list('🌧️她没有开门。他在门上敲了两下，转身走了。');
 assert.equal(a.length,1);assert.equal(a[0].seconds,.67);
 assert.equal(a[0].at,lengthOf('🌧️她没有开门。他在门上'));
 assert.equal(list('他敲了一下门。')[0].seconds,.25);
 assert.equal(list('他敲了三下门。')[0].seconds,undefined);
});
test('同楼先台词再动作，只按 occurrence 计数，否定和对白不改变副 API 的定位',()=>{
 const paired='“我没敲门。”她笑了。此时真有人敲门。';
 const model={kind:'fx',id:'knock',word:'敲门',line:1};
 const plan=(text,occurrence)=>parsePlan({cues:[{...model,occurrence}]},book(text),catalogue,false);
 assert.equal(plan(paired,1)[0].at,paired.indexOf('敲门'));
 assert.equal(plan(paired,2)[0].at,paired.lastIndexOf('敲门'));
 assert.deepEqual(plan(paired),[]);
 for(const t of ['他没敲门。','“敲门！”','他想起那晚的敲门声。'])assert.equal(plan(t)[0].at,t.indexOf('敲门'));
});
test('换楼不重启雨声，进车再切换，雨歇停止',()=>{
 const prev={ambient:{kind:'ambient',id:'rain'},music:{kind:'music',id:'letter'}};
 const cues=offline(book('雨声渐大。她坐进车里。\n雨停了。'),prev,catalogue);
 assert.deepEqual(cues.map(c=>c.id),['window','stop']);
 assert.equal(cues[0].at,lengthOf('雨声渐大。'));
 assert.equal(finalBeds(cues,prev).ambient,undefined);
});
test('开头配乐不因最后一句突然伤心而提前切换',()=>{
 assert.equal(offline(book('阳光正好。\n她突然哽咽了。'),{},catalogue)[0].id,'sunday');
});

test('没等她敲门，门就开了',()=>{
 const cues=list('没等她敲门，门就开了。');
 assert.deepEqual(cues.map(c=>c.id),['doorOpen_1']);
 assert.equal(cues[0].at,6);
});
test('脚步走远，消失和从未响起分别处理',()=>{
 assert.equal(list('脚步声从走廊尽头一点点远去。')[0].away,true);
 assert.equal(list('脚步声越来越近。')[0].away,undefined);
 assert.deepEqual(list('门外的脚步声始终没响起。'),[]);
 assert.deepEqual(list('他没听到敲门声，却听到了脚步声。').map(c=>c.id),['walk']);
});
test('回忆结束前的雨声不播放，之后的动作还要响',()=>{
 assert.deepEqual(list('那天晚上下着大雨，她从回忆里醒了过来。有人敲门。').map(c=>c.id),['knock']);
});
