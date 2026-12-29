import {catalogue} from './fixtures.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readPlan,normalizeCue} from '../arrange.js';
import {extras,portable,readPrefs} from '../preferences.js';
import {packLines,profilesFrom} from '../packs.js';
import {maskStory,positionAt} from '../reader.js';
import {parsePlan,story,finalBeds} from '../score.js';
const b=story(['雨下起来了。','他推开门。','雷声响起。']);
test('标签解析绑定本地素材、等待动作和指定字区间，不执行外部正则',()=>{
 const tags='<Music>[src=白茶, volume=30, loop=true, regex_start=/^雨下/, regex_end=/雷声/, ir_description=教堂]</Music>'+
 '<SFX_WAIT>[src=开门, regex=/推开门/, spatial:左侧]</SFX_WAIT>';
 const plan=readPlan(tags,b,catalogue,false);
 assert.equal(plan[0].gain,undefined);
 const [old]=readPlan('[{"kind":"music","at":0,"id":"dusk","gain":0,"volume":60}]',b,catalogue,false);
 assert.equal(old.gain,undefined);assert.equal(old.volume,undefined);
 assert.equal(plan[0].until,b.rows[2].start);assert.equal(plan[0].room,'church');
 assert.equal(plan[1].wait,true);assert.equal(plan[1].spatial,'left');assert.equal(plan[1].at,b.rows[1].start+1);
 assert.equal(finalBeds(plan,{},plan[0].until).music,undefined);
 assert.throws(()=>readPlan(tags.replace('推开门','(.*)+'),b,catalogue,false));
 assert.throws(()=>readPlan('<SFX>[src=敲门, regex=/敲门/]</SFX>',b,catalogue,false),/找不到/);
 assert.throws(()=>normalizeCue({at:9,id:'dusk',kind:'music',until:5},b,catalogue,false));
 assert.equal(normalizeCue({at:5,id:'net',kind:'music',q:'soft piano'},b,catalogue,true).q,'soft piano');
 assert.throws(()=>normalizeCue({at:5,id:'net',kind:'music',q:'soft piano'},b,catalogue,false));
});
test('两条环境音独立起止，停读安排、延迟和空间参数可保存再播放',()=>{
 const cues=parsePlan({cues:[
    {kind:'ambient',id:'rain',line:1,endLine:2},
    {kind:'ambient',id:'fire',line:1,layer:2,spatial:'left',room:'hall'},
    {kind:'fx',id:'thunder',line:3,word:'雷声',wait:true,delay:99,filter:'wall',spatial:'far'}
 ]},b,catalogue,false);
 assert.equal(cues.length,3);
 const start=finalBeds(cues,{},0);assert.equal(start.ambient.id,'rain');assert.equal(start.ambient2.id,'fire');
 assert.equal(finalBeds(cues,{},b.rows[2].start).ambient,undefined);
 assert.equal(finalBeds(cues).ambient2.room,'hall');assert.equal(cues[2].delay,99);
 assert.equal(cues[2].wait,true);assert.equal(cues[2].filter,'wall');
 assert.deepEqual(readPlan(JSON.stringify({cues}),b,catalogue,false),cues);
});
test('音效预设只取选中列表，保留带等号的 URL，过滤本机和非 HTTPS',()=>{
 const list='SFX_脚步=https://example.org/01.wav?t=abc==小明=55=[0,80,100]\nSFX_脚步=https://example.org/b.wav\n近端=https://127.0.0.1/x.mp3\n错=http://test.test/a';
 const profiles=profilesFrom(JSON.stringify({api_key:'never',audio_asset_profiles:{音效:{content:list}}}));
 assert.equal(profiles.length,1);
 const {items,errors}=packLines(profiles[0][1]);
 assert.equal(items.length,1);assert.equal(errors.length,3);
 assert.equal(items[0].url,'https://example.org/01.wav?t=abc=');assert.equal(items[0].author,'小明');
 assert.equal(items[0].volume,55);assert.ok(!Object.hasOwn(items[0],'vibration'));
});
test('过滤前后 UTF-16 字位不变，当前字支持代理对',()=>{
 const input='开场【文】🌸甲【略】标题【完】乙【尾】状态';
 const value=maskStory(input,{readFrom:'【文】',readTo:'【尾】',omitLines:'【略】…【完】'});
 assert.equal(value.length,input.length);assert.equal(value.replaceAll('\0',''),'🌸甲乙');
 assert.equal(value.indexOf('乙'),input.indexOf('乙'));assert.throws(()=>maskStory(input,{readFrom:'不存在'}));
 const node={};const floor={runs:[{node,offsets:[0,2,3,4],start:11,end:14}]};
 assert.equal(positionAt(floor,node,1),11);assert.equal(positionAt(floor,node,2),12);
});
test('导入偏好不修改连接或联网权限，导出排除敏感凭据',()=>{
 const cfg={...extras,model:'myModel',key:'secret',base:'secret',fs:'secret',ai:false,net:false,scope:'secret',speed:60};
 assert.ok(!JSON.stringify(portable(cfg)).includes('secret'));
 for(const key of ['wait','waitIn','waitOut'])assert.equal(key in portable(cfg),false);
 const data=readPrefs({format:'guji-audio-1',settings:{model:'x',key:'x',scope:'x',speed:1,master:101,ai:true,net:true}},cfg);
 assert.equal(data.speed,10);assert.equal(data.master,100);
 for(const key of ['scope','key','fs','model','ai','net'])assert.equal(key in data,false);
});
test('后台播放默认关闭，备份可单独保存，旧备份和非布尔值不改变开关',()=>{
 const prefs={...extras,auto:false};
 const restore=(settings,cfg=prefs)=>readPrefs({format:'guji-audio-1',settings},cfg);
 assert.equal(prefs.backgroundPlay,false);
 const enabled=restore(portable({...prefs,backgroundPlay:true}));
 assert.equal(enabled.backgroundPlay,true);
 assert.equal(enabled.auto,false);
 assert.equal(restore({},enabled).backgroundPlay,true);
 assert.equal(restore({backgroundPlay:'false'}).backgroundPlay,false);
});
test('按行过滤简单正则，拒绝高复杂度表达式，不改变字位坐标',()=>{
 const input='楼层\n状态栏：睡前\n正文';
 const out=maskStory(input,{omitLines:'/^状态栏.*$/gm'});
 assert.equal(input.length,out.length);
 assert.equal(out.replaceAll('\0',''),'楼层\n\n正文');
 assert.throws(()=>maskStory(input,{omitLines:'/(a+)+/'}));
});

test('列表支持原始 HTTPS 链接与带等号的参数，损坏的 JSON 明确报错',()=>{
 const raw='https://example.org/%E9%9B%A8%E5%A3%B0.mp3?value=a=b&part=12';
 const profiles=profilesFrom(JSON.stringify([raw,'敲门=https://example.org/knock.mp3']));
 const {items,errors}=packLines(profiles[0][1]);
 assert.equal(errors.length,0);
 assert.deepEqual(items.map(v=>v.name),['雨声','敲门']);
 assert.equal(items[0].url,raw);
 assert.throws(()=>profilesFrom('{"incomplete":'),/格式不完整/);
 assert.throws(()=>profilesFrom({api_url:'https://backend.example/api',token:'example'}),/音频资源/);
 assert.equal(packLines('https://localhost/test.mp3\nhttp://example.org/hi.mp3').items.length,0);
});

test('旧备份里的动作震动设置不再导入或导出，空间与混响保持独立',()=>{
 const legacy={...extras,vibration:true,buzzMs:185,fxSpace:false,reverb:true};
 const restored=readPrefs({format:'guji-audio-1',settings:legacy},extras);
 for(const settings of [portable(legacy),restored]){
   assert.ok(!Object.hasOwn(settings,'vibration')&&!Object.hasOwn(settings,'buzzMs'));
   assert.equal(settings.fxSpace,false);assert.equal(settings.reverb,true);
 }
});
