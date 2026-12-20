import test from 'node:test';
import assert from 'node:assert/strict';
import {completePlan,parsePlan,story} from '../score.js';
import {bestLocal,fitScore,sceneCue} from '../fit.js';
import {normalizeCue} from '../arrange.js';
import {keyOf} from '../player.js';
import {Bank,matchingClip,search,searchTerms} from '../library.js';
import {checkTransient,excerpt} from '../excerpt.js';

const signal=new AbortController().signal;
const cfg={net:true,fs:'test',useOv:false,hidden:[],mb:0};
const make=q=>({q,id:'net',kind:'fx',at:0,line:1});
const sound=(id,name,tags=[])=>({id,name,tags,duration:3,previews:{'preview-hq-mp3':'https://cdn.freesound.org/previews/'+id+'.mp3'}});
const bank=()=>Object.assign(Object.create(Bank.prototype),{info:[],cfg,pace:async()=>{}});
const plan=(text,word,q)=>{
 const book=story([text]);
 const raw=parsePlan({cues:[{id:'net',kind:'fx',word,query:q,line:1,gain:.6}]},book,[],true);
 return completePlan(book,{},[],true,raw).filter(c=>c.kind==='fx');
};
const ac={createBuffer(n,length,sampleRate){
 const channels=Array.from({length:n},()=>new Float32Array(length));
 return {getChannelData:i=>channels[i],length,sampleRate,numberOfChannels:n,duration:length/sampleRate};
}};
test('副模型使用同一泛词时仍区分个体、重复和全场，保留原文锚点',()=>{
 const [one,...extra]=plan('🌿她拍手一声，观众安静下来。','拍手','hand clap');
 assert.equal(one.at,2);assert.equal(one.q,'single clap');assert.equal(one.gain,undefined);assert.equal(extra.length,0);
 assert.equal(plan('大家纷纷拍手。','拍手','hand clap')[0].q,'applause');
 assert.equal(plan('她拍了两下手。','拍了两下手','hand clap')[0].q,'hand claps');
 assert.equal(plan('全场响起热烈的掌声。','掌声','single clap')[0].q,'applause');
 assert.deepEqual(searchTerms('single clap'),['single clap','solo clap','hand clap']);
});
test('自动匹配不把群众鼓掌、合成鼓点当单次拍手，手动搜索不收窄',async t=>{
 const list=[sound(1,'Crowd Applause - Clapping Hands',['single','clap','hand']),sound(2,'Single clap 808 drum'),sound(3,'Solo Clap')];
 t.mock.method(globalThis,'fetch',async()=>Response.json({results:list}));
 const auto=await search('fx','single clap',cfg,signal);
 assert.deepEqual(auto.map(v=>v.name),['Solo Clap']);
 assert.equal((await search('fx','single clap',cfg,signal,true)).length,3);
 assert.equal((await search('fx','applause',cfg,signal))[0].name,list[0].name);
});
test('搜索回退仍保留原场景意图，不向音源发送姓名和原文',async t=>{
 const cue=plan('在教室里，小吴重重地拍手。','拍手','hand clap')[0];
 const terms=[];
 t.mock.method(globalThis,'fetch',async url=>{
   terms.push(url.searchParams.get('query'));
   return Response.json({results:terms.length<3?[]:[sound(1,'Hand clap crowd applause'),sound(2,'Solo Clap')]});
 });
 const b=bank();b.read=async item=>({item,buffer:{}});
 assert.equal((await b.resolve(cue,ac,signal)).item.name,'Solo Clap');
 assert.deepEqual(terms,['single clap','solo clap','hand clap']);
});
test('人声选择考虑说话者、环境和前景语音',()=>{
 const [cue]=plan('教室里孩子们叽叽喳喳。','叽叽喳喳','crowd chatter');
 assert.equal(cue.q,'children chatter');
 const names=['Children chatter in English outside','Adults talking','Children screaming at sports stadium','School kids murmur'];
 assert.equal(bestLocal(cue,names.map(name=>({name}))).name,names.at(-1));
 const [cheer]=plan('小朋友在教室里欢呼。','欢呼','crowd cheering');
 assert.equal(cheer.q,'children cheering');
 assert.ok(fitScore(cheer,{name:'children cheer school'})>fitScore(cheer,{name:'children cheer sports fans'}));
});
test('相同搜索词按材质、步态和空间区分，播放与下载缓存都隔离',async t=>{
 const hard=plan('他们跑了出去，鞋底踏在水泥走廊上。','跑了出去','footsteps')[0];
 const wood=plan('他在木地板上跑了起来。','跑了起来','footsteps')[0];
 assert.equal(hard.q,wood.q);assert.match(hard.traits,/hard/);assert.match(wood.traits,/wood/);
 assert.notEqual(keyOf(hard),keyOf(wood));
 assert.equal(normalizeCue(wood,story(['他在木地板上跑了起来。']),[],true).traits,wood.traits);
 const b=bank(),cached=[];
 b.cfg={...cfg,mb:1};b.add=async(item,data,key)=>cached.push(key);
 b.read=async item=>({item,buffer:{},bytes:new ArrayBuffer(1)});
 t.mock.method(globalThis,'fetch',async()=>Response.json({results:[
   sound(1,'Running footsteps snow'),sound(2,'Running footsteps wood'),sound(3,'Running footsteps concrete hallway')
 ]}));
 assert.match((await b.resolve(hard,ac,signal)).item.name,/concrete/);
 assert.match((await b.resolve(wood,ac,signal)).item.name,/wood/);
 assert.equal(new Set(cached).size,2);
 assert.equal(matchingClip(hard,[{kind:'fx',name:'雪地脚步'}]),null);
});
test('门、衣物、脚步与日常器物不因名称有同一物体就混用',()=>{
 const choose=(q,...names)=>bestLocal(make(q),names.map(name=>({name})))?.name;
 assert.equal(choose('door open','Car door open','Door closing','Kitchen door opening'),'Kitchen door opening');
 assert.equal(choose('door close','Door opening','Door closing'),'Door closing');
 assert.equal(choose('shoe scuff','sneaker skid','shoe friction'),'shoe friction');
 assert.equal(choose('glass clink','glass shattering','clink glasses'),'clink glasses');
 assert.equal(choose('coat rustle','zipper jacket','heavy coat clothing'),'heavy coat clothing');
 assert.equal(choose('notification','emergency alarm','SMS message'),'SMS message');
 const choice=bestLocal({...make('soft piano'),kind:'music'},[{name:'Soft piano and guitar'},{name:'Gentle solo piano'}]);
 assert.equal(choice.name,'Gentle solo piano');
});
test('没有拍打就不补拍肩，跑动的带风不单独补一阵天气声',()=>{
 const assets=['拍肩','跑步声','穿堂风'].map(name=>({kind:'fx',name,id:name}));
 const cues=text=>completePlan(story([text]),{music:{}},assets,false).map(c=>c.id);
 assert.deepEqual(cues('她扶住我的肩膀。'),[]);
 assert.ok(cues('她拍了拍我的肩膀。').includes('拍肩'));
 assert.deepEqual(cues('他们带着风声跑了出去。'),['跑步声']);
 assert.ok(cues('窗外一阵风声。').includes('穿堂风'));
});
test('录音名不可信时先检查瞬态，再缓存。只播放一击，手动截取保持原样',async t=>{
 const b=bank(),cached=[],tried=[];
 const cue=make('single clap');
 const bad=ac.createBuffer(1,3000,1000),good=ac.createBuffer(2,3000,1000);
 bad.getChannelData(0).fill(.12);
 good.getChannelData(1).fill(.7,440,464);good.getChannelData(1).fill(.55,700,720);
 assert.equal(checkTransient(cue,{buffer:bad}),false);
 b.cfg={...cfg,mb:1};b.add=async item=>cached.push(item.ref);
 b.read=async item=>{
   tried.push(item.ref);
   return {item,buffer:item.ref.endsWith('/1')?bad:good,offset:0};
 };
 t.mock.method(globalThis,'fetch',async()=>Response.json({results:[sound(1,'Single Clap 1'),sound(2,'Single Clap 2')]}));
 const out=await b.resolve(cue,ac,signal);
 assert.deepEqual(tried,['Freesound/1','Freesound/2']);assert.deepEqual(cached,['Freesound/2']);
 assert.ok(out.startSec<=.44&&out.startSec+out.buffer.duration<.7);
 assert.ok(out.buffer.getChannelData(1).some(v=>v>.5));
 assert.equal(good.duration,3);
 const manual=excerpt({...cue,startSec:.7,seconds:.5},{buffer:good,item:{name:'original'}},ac);
 assert.equal(manual.startSec,.7);assert.equal(manual.buffer.duration,.5);
});
test('背景声优先取稳定底声，避免突出喊声。手动指定的本地素材不重写',()=>{
 const cue={...make('children chatter'),seconds:2},buffer=ac.createBuffer(1,6000,1000);
 buffer.getChannelData(0).fill(.08);buffer.getChannelData(0).fill(.9,200,500);
 const out=excerpt(cue,{buffer,item:{name:'chatter'}},ac);
 assert.ok(out.startSec>=.5);
 const local={...cue,id:'user'};
 assert.equal(sceneCue(local,story(['孩子们欢呼。']).rows[0]),local);
});
test('同一段落里个人拍手和后续的集体鼓掌都能保留',()=>{
 const book=story(['她拍手，众人鼓掌。']);
 const plans=parsePlan({cues:['拍手','鼓掌'].map(word=>({kind:'fx',line:1,id:'net',word,query:'hand clap'}))},book,[],true);
 const cues=completePlan(book,{},[],true,plans);
 assert.deepEqual(cues.map(c=>c.q),['single clap','applause']);
});
test('有更准确的本地材质时，不被同名泛用脚步抢先',()=>{
 const cue={...make('footsteps'),traits:'wood'};
 const items=['footsteps','水泥地脚步','木地板脚步'].map((name,id)=>({kind:'fx',name,id}));
 assert.equal(matchingClip(cue,items).name,'木地板脚步');
});
test('先返回的站点只有弱匹配时，采用第二站更合适的候选',async t=>{
 const b=bank();b.cfg={...cfg,useOv:true};b.read=async item=>({item,buffer:{}});
 t.mock.method(globalThis,'fetch',async url=>{
   if(url.hostname==='freesound.org')return Response.json({results:[sound(11,'Children cheering stadium sports')]});
   await new Promise(r=>setTimeout(r,310));
   return Response.json({results:[{id:30,title:'School kids cheering',duration:1200,url:'https://cdn.freesound.org/test.mp3'}]});
 });
 const clip=await b.resolve(make('children cheering'),ac,signal);
 assert.equal(clip.item.source,'Openverse');
});

test('同段重复的脚步分配不同快慢素材，循环标记独立，模糊搜音也能分速',async t=>{
 const {readPresets}=await import('../packs.js');
 const {requestPlan}=await import('../score.js');
 const list={content:'SFX_脚步_慢速_L=https://example.org/a.wav\nSFX_脚步_快速_L=https://example.org/b.wav\nSFX_脚步_中速_O=https://example.org/c.wav'};
 const items=readPresets([['脚步',list]]).profiles[0][1].map((v,i)=>({...v,id:'clip'+i}));
 const book=story(['脚步缓慢靠近。脚步突然变得急促。']);
 const cues=[1,2].map((occurrence,i)=>({line:1,word:'脚步',occurrence,kind:'fx',id:'clip'+i}));
 let sent;
 t.mock.method(globalThis,'fetch',async(url,opt)=>{
   sent=JSON.parse(JSON.parse(opt.body).messages[1].content);
   return Response.json({content:JSON.stringify({cues})});
 });
 const reply=await requestPlan({model:'test',base:'https://relay.test',rules:''},book,items,{},signal);
 assert.deepEqual(sent.available.map(v=>[v.pace,!!v.loop]),[['slow',true],['fast',true],['normal',false]]);
 assert.doesNotMatch(JSON.stringify(sent),/example.org/);
 assert.deepEqual(parsePlan(reply,book,items,false).map(c=>[c.id,c.at]),[['clip0',0],['clip1',7]]);
 const requests=parsePlan({cues:cues.map((c,i)=>({...c,id:'net',query:'footsteps',pace:i?'fast':'slow'}))},book,[],true);
 const [slow,fast]=completePlan(book,{},[],true,requests);
 assert.notEqual(keyOf(slow),keyOf(fast));
 assert.equal(matchingClip(slow,items)?.id,'clip0');
 assert.equal(matchingClip(fast,items)?.id,'clip1');
});
