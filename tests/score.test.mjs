import {catalogue} from './fixtures.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {story,offline,parsePlan,completePlan,requestPlan,endpoint,clean,finalBeds} from '../score.js';
import {measure} from '../library.js';
test('没有素材时不生成任何假引用',()=>{
 assert.deepEqual(offline(story(['雨夜。他敲门。'])),[]);
 assert.deepEqual(offline(story(['他没有敲门。']),{music:{}},catalogue),[]);
});

test('副 API 大清单按组缩写，跨楼状态和重名素材可还原，保留节奏、联网与停止',async t=>{
 const assets=Array.from({length:60},(_,i)=>({
   id:'ref-long-recording-'+i,name:'木门轻叩 '+(i+1),kind:'fx',group:'日常 · 音效列表'
 }));
 assets.push({id:'m1',kind:'music',name:'清晨'},{id:'old',kind:'ambient',name:'细雨'},
   {id:'other',kind:'fx',name:'木门轻叩 1',group:'恐怖 · 音效列表',loop:true,keys:['急促 敲门']},
   {id:'private',kind:'fx',name:'仅手动播放',manual:true});
 const previous={ambient:{kind:'ambient',id:'old',layer:1},music:{kind:'music',id:'net',q:'soft piano'}};
 const book=story(['细雨中有人敲门。音乐消失了。']);
 const notes=[],prompt='保留我的提示词';
 const cfg={rules:prompt,model:'test',base:'https://relay.test',net:true,onInput:s=>notes.push(s)};
 let sent;
 t.mock.method(globalThis,'fetch',async(url,options)=>{
   const [system,user]=JSON.parse(options.body).messages;
   assert.equal(system.content.split(prompt).length,2);
   sent=JSON.parse(user.content);
   const items=Object.assign({},...sent.available.map(g=>g.items));
   const code=Object.keys(sent.available.find(g=>g.group.startsWith('恐怖')).items)[0];
   assert.deepEqual(items[code],{name:'木门轻叩 1',pace:'fast',loop:true});
   assert.equal(items[sent.playing.ambient.id],'细雨');
   assert.deepEqual(sent.playing.music,previous.music);
   assert.equal(Object.keys(items).length,assets.length-1);
   assert.doesNotMatch(user.content,/仅手动播放|ref-long-recording/);
   assert.ok(JSON.stringify(sent.available).length<JSON.stringify(assets).length/2);
   return Response.json({usage:{prompt_tokens:2103},content:JSON.stringify({cues:[
     {line:1,kind:'ambient',id:sent.playing.ambient.id},
     {line:1,word:'敲门',kind:'fx',id:code,seconds:1.2},
     {line:1,word:'敲门',kind:'fx',id:'net',query:'metal rattle'},
     {line:1,word:'音乐',kind:'music',id:'stop'}
   ]})});
 });
 const reply=await requestPlan(cfg,book,assets,previous,new AbortController().signal);
 assert.equal(previous.ambient.id,'old');
 assert.deepEqual(parsePlan(reply,book,assets,true).map(c=>c.id),['old','other','net','stop']);
 assert.match(notes[0],/2103 tokens.*分项字符数.*素材.*63 条/);
 assert.doesNotMatch(notes[0],/保留我的提示词|敲门|细雨/);
});

test('短编号避开已有 ID，跨音轨或不存在的编号不会被当作有效素材',async t=>{
 const book=story(['窗外有人敲门。']);
 const assets=catalogue.map(a=>({...a}));
 assets[1].id='m1';
 let first;
 t.mock.method(globalThis,'fetch',async(url,options)=>{
   const {available}=JSON.parse(JSON.parse(options.body).messages[1].content);
   first=Object.keys(available[0].items)[0];
   return Response.json({content:JSON.stringify({cues:[
     {line:1,kind:'fx',word:'敲门',id:first},
     {line:1,kind:'ambient',id:'a9999'},
     {line:1,kind:'music',id:'m1'},
     {line:1,kind:'fx',word:'敲门',id:'敲门'}
   ]})});
 });
 const reply=await requestPlan({model:'test',base:'https://relay.test'},book,assets,{},new AbortController().signal);
 assert.notEqual(first,'m1');
 assert.deepEqual(parsePlan(reply,book,assets,false).map(c=>c.id),['m1','knock']);
});

test('副 API 精简未绑定的大音色库，保留所有候选、分角规则和 NPC 绑定',async t=>{
 const cast={speakers:Array.from({length:24},(_,i)=>({id:'v'+i,name:'音色'+i,description:'沉稳'})),
   character:'小林',rules:'由规则分角',previous:[{character:'李伯',speaker:'v2'}]};
 const cfg={rules:'',model:'test',base:'https://relay.test'};
 const notes=[],sent=[];
 t.mock.method(globalThis,'fetch',async(url,options)=>{
   sent.push(JSON.parse(JSON.parse(options.body).messages[1].content).cast);
   return Response.json({content:'{"cues":[],"voices":[]}'});
 });
 const run=()=>requestPlan({...cfg,onInput:s=>notes.push(s)},story(['“回来啦？”']),catalogue,{},new AbortController().signal,cast);
 await run();
 assert.deepEqual(sent[0],{...cast,speakers:Object.fromEntries(cast.speakers.map(v=>[v.id,[v.name,v.description]]))});
 assert.doesNotMatch(notes[0],/tokens|由规则分角|李伯/);
 cast.speakers[2].npcTypes=['年长男NPC'];
 await run();
 assert.deepEqual(sent[1],cast);
});
test('表情按一个字符计数，锚点不跨段挪动，重复项只放一次',()=>{
 const cue={line:2,word:'叩门',kind:'fx',id:'knock'};
 assert.throws(()=>parsePlan({cues:[{...cue,line:1}]},story(['🌙夜。','突然叩门']),catalogue,false),/没有匹配/);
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
   assert.ok(plan.every(c=>!('gain' in c||'volume' in c)));
 }
 const effect=cues.find(c=>c.kind==='fx');
 assert.deepEqual([effect.at,effect.pan,effect.seconds,effect.spatial],[2,-.4,1.5,'far']);
});

test('本轮声音使用本地和联网动作音，均忽略模型的单条音量',()=>{
 const book=story(['孩子们散了架，欢呼着冲向门口。']);
 const assets=[{kind:'fx',name:'多人脚步声',id:'steps'}];
 const plan=parsePlan({cues:[
   {kind:'fx',id:'steps',line:1,word:'散了架',gain:.78,seconds:2},
   {kind:'fx',id:'net',line:1,word:'欢呼着',query:'children cheering inside school',seconds:2.8},
   {kind:'fx',id:'net',line:1,word:'冲向门口',query:'running footsteps wood',volume:60,gain:.6,seconds:2.2}
 ]},book,assets,true);
 const result=completePlan(book,{},assets,true,plan);
 assert.ok(result.every(c=>!('gain' in c||'volume' in c)));
 assert.deepEqual(result.map(c=>[c.id,c.seconds]),[['steps',2],['net',2.8],['net',2.2]]);
});

test('本地手机震动音与提示铃声分开，否定和普通来电不匹配震动音',()=>{
 const assets=[{name:'SFX_手机振动_O',kind:'fx',id:'ref-a'},{name:'消息提示',kind:'fx',id:'ref-b'}];
 const actions=text=>offline(story([text]),{},assets).map(c=>c.id);
 assert.deepEqual(actions('口袋里的手机突然震了两下。'),['ref-a']);
 assert.deepEqual(actions('手机嗡嗡振动。'),['ref-a']);
 assert.deepEqual(actions('手机没有震动。'),[]);
 assert.deepEqual(actions('手机响了。'),['ref-b']);
 assert.deepEqual(actions('消息提示音响了。'),['ref-b']);
});

test('两种副 API 素材清单均按秒发送已知时长，不把未知时长当成零或传送原链接',async t=>{
 const assets=[
   {id:'clip',kind:'fx',name:'脚步',duration:1.23456,keys:['SFX_脚步_快速_L'],url:'https://guji.test/a.wav'},
   {id:'bg',kind:'music',name:'清晨',duration:98},
   {id:'room',kind:'ambient',name:'雨声',duration:.07},
   {id:'bad',kind:'fx',name:'落笔',duration:0},
   {id:'broken',kind:'fx',name:'收笔',duration:Infinity},
   {id:'manual',kind:'fx',name:'隐藏项',manual:true,duration:12}
 ];
 const sent=[];
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
   const [system,user]=JSON.parse(opts.body).messages;
   assert.match(system.content,/duration.*秒/);
   assert.doesNotMatch(user.content,/guji\.test|隐藏项/);
   sent.push(JSON.parse(user.content).available);
   return Response.json({content:JSON.stringify({cues:[]})});
 });
 const extract=list=>requestPlan({model:'test',base:'https://relay.test',rules:'保留原文'},story(['清晨。']),list,{},new AbortController().signal);
 await extract(assets);
 await extract(assets.concat(Array.from({length:3},(_,i)=>({id:'pad'+i,kind:'fx',name:'音效'+i}))));
 assert.deepEqual(sent[0].map(i=>i.duration),[1.235,98,.07,undefined,undefined]);
 const items=Object.assign({},...sent[1].map(g=>g.items));
 assert.deepEqual(items.f1,{name:'脚步',pace:'fast',loop:true,duration:1.235});
 assert.deepEqual(items.m2,{name:'清晨',duration:98});
 assert.deepEqual(items.a3,{name:'雨声',duration:.07});
 assert.equal(items.f4,'落笔');assert.equal(items.f5,'收笔');
});
