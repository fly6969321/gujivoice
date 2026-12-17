import test from 'node:test';
import assert from 'node:assert/strict';
import {readPresets,packLines} from '../packs.js';
import {Bank} from '../library.js';
import {story,offline,analyze} from '../score.js';
import {normalizeCue} from '../arrange.js';

test('预设震动列的 N/A、na 和 auto 不能变成下载地址的一部分',()=>{
 const raw=['N/A','na','auto-30-[10,50]-70-20'].map((v,i)=>'SFX_铃'+i+'_L=https://example.org/'+i+'.mp3=作者=70='+v).join('\n');
 const out=packLines(raw);
 assert.deepEqual(out.errors,[]);
 out.items.forEach((item,i)=>{
   assert.equal(item.url,'https://example.org/'+i+'.mp3');assert.equal(item.volume,70);assert.equal(item.author,'作者');
 });
});

test('空库不会自动补旧素材，分组文件与链接顺序无关，按地址合并别名',async()=>{
 const b=Object.assign(Object.create(Bank.prototype),{cfg:{disabledGroups:[]},info:[],db:async()=>{}});
 const file=['列表',{content:'SFX_叩门_L=https://audio.example/x.wav=作者=70=0\nSFX_敲门_O=https://audio.example/x.wav'}];
 const opts=['设定',{entries:[{name:'室内',enabled:false,content:'SFX_叩门_L'}]}];
 for(const pair of [[file,opts],[opts,file]]){
   const {profiles,errors}=readPresets(pair);
   assert.deepEqual(errors,[]);
   const rows=profiles[0][1];assert.equal(rows.length,1);
   assert.equal(rows[0].group,'室内');assert.equal(rows[0].enabled,false);
   assert.ok(rows[0].keys.includes('SFX_敲门_O'));
   assert.equal(await b.link(rows[0]),pair[0]===file);
 }
 assert.equal(b.visible.length,1);
 const book=story(['他轻轻敲门。']),v=b.visible[0];
 assert.equal(normalizeCue({kind:'fx',at:3,id:'SFX_敲门_O'},book,b.assets,false).id,v.id);
 assert.equal(offline(book,{},b.assets)[0].id,v.id);
 await b.mute(v.id,true);assert.equal(b.assets.length,0);await b.mute(v.id,false);
 b.cfg.disabledGroups.push('室内');
 assert.equal(b.visible.length,1);assert.equal(b.assets.length,0);
 assert.deepEqual(offline(book,{},b.assets),[]);
 await assert.rejects(b.resolve({kind:'fx',id:v.id},{},new AbortController().signal),/移除/);
});
test('按需入库不预取，不向模型提供网址、作者及停用条目，改名保留原始别名',async t=>{
 const b=Object.assign(Object.create(Bank.prototype),{cfg:{disabledGroups:['关闭']},info:[],db:async()=>{}});
 let requests=0;
 t.mock.method(globalThis,'fetch',async(url,params)=>{
   requests++;assert.equal(url,'https://example.org/v1/chat/completions');
   const input=JSON.parse(JSON.parse(params.body).messages[1].content);
   assert.equal(input.available.length,1);
   assert.doesNotMatch(JSON.stringify(input),/audio.example|木板|关闭|仅演示|原作者/);
   return Response.json({choices:[{message:{content:'{"cues":[]}'}}]});
 });
 const raw={format:'guji-library-1',items:[
   {name:'叩门',kind:'fx',url:'https://audio.example/a.wav',author:'原作者',keys:['木板']},
   {name:'仅演示',kind:'fx',url:'https://audio.example/b.wav',group:'关闭'}
 ]};
 for(const item of readPresets([['test',raw]]).profiles[0][1])await b.link(item);
 const first=b.visible[0];
 await b.edit(first.id,'敲门','fx','门口');
 assert.ok(b.assets[0].keys.includes('木板'));
 assert.equal(requests,0);
 await analyze({base:'https://example.org/v1',rules:''},story(['有人敲门。']),b.assets,{},new AbortController().signal);
 assert.equal(requests,1);
 await b.remove(first.id);assert.equal(b.assets.length,0);
});
