import test from 'node:test';
import assert from 'node:assert/strict';
import {readPresets,packLines} from '../packs.js';
import {Bank} from '../library.js';
import {story,offline,analyze} from '../score.js';
import {normalizeCue} from '../arrange.js';

test('旧预设的震动列被丢弃，不影响下载地址、作者和音量',()=>{
 const raw=['N/A','na','auto-30-[10,50]-70-20','0','[0,80]','80'].map((v,i)=>'SFX_铃'+i+'_L=https://example.org/'+i+'.mp3=作者=70='+v).join('\n');
 const out=packLines(raw);
 assert.deepEqual(out.errors,[]);assert.equal(out.items.length,6);
 out.items.forEach((item,i)=>{
   assert.ok(!Object.hasOwn(item,'vibration'));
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

test('合并旧分类，保留单条开关、分组开关和原有索引，刷新后不重复迁移',async()=>{
 const {groupOf,combinedGroup}=await import('../assets.js');
 const a='前戏 · 音效列表',b='性爱 · 音效列表';
 for(const [switchOn,disabled,expected] of [
   [true,[],['a','b']],[true,[a],['b']],[true,[b],['a']],[true,[a,b],[]],[false,[],[]]
 ]){
   const rows=[{id:'a',group:a},{id:'b',group:b},{id:'c',group:b,muted:true}].map(v=>({...v,name:v.id,kind:'fx',explicit:true}));
   const bank=Object.assign(Object.create(Bank.prototype),{cfg:{disabledGroups:disabled},db:async(store,op,value,key)=>{
      assert.equal(store,'info');
      if(op==='getAll')return rows;
      assert.equal(op,'put');
      rows[rows.findIndex(v=>v.id===key)]=value;
   }});
   await bank.init(switchOn);
   await bank.init();
   assert.deepEqual(bank.visible.map(groupOf),Array(3).fill(combinedGroup));
   assert.deepEqual(bank.assets.map(v=>v.id),expected);
   assert.deepEqual(bank.cfg.disabledGroups,expected.length?[]:[combinedGroup]);
   bank.cfg.disabledGroups=[];
   assert.equal(bank.assets.some(v=>v.id==='c'),false);
   if(!expected.length)assert.equal(bank.assets.length,2);
 }
});

test('旧列表、双文件以及单独应用设定都使用合并分类，保留手动分组',async()=>{
 const {groupOf,combinedGroup}=await import('../assets.js');
 const names=['前戏','性爱'];
 const list=['列表',{content:names.map((n,i)=>'SFX_'+n+'_测试_L=https://example.org/'+i+'.mp3').join('\n')}];
 const settings=['设定',{entries:names.map(n=>({name:n+'_音效列表',content:'SFX_'+n+'_测试_L'}))}];
 for(const files of [[list],[settings,list]]){
   const bank=Object.assign(Object.create(Bank.prototype),{cfg:{disabledGroups:[]},info:[],db:async()=>{}});
   const items=readPresets(files).profiles[0][1];
   assert.deepEqual(items.map(groupOf),[combinedGroup,combinedGroup]);
   for(const it of items)await bank.link(it);
   const labels=readPresets([settings]).labels;
   await bank.regroup(labels);
   assert.deepEqual(bank.assets.map(i=>i.group),[combinedGroup,combinedGroup]);
   await bank.edit(bank.assets[0].id,'自定义','fx','另存分组');
   await bank.regroup(labels);
   bank.cfg.disabledGroups=[combinedGroup];
   assert.deepEqual(bank.assets.map(groupOf),['另存分组']);
 }
});

test('新预设两个开关不同，顺序不影响合并后的单条状态',async()=>{
 const {combinedGroup}=await import('../assets.js');
 const entries=['前戏','性爱'].map((name,i)=>({name:name+'_音效列表',enabled:i===1,content:'SFX_测试'+i}));
 for(const order of [entries,[...entries].reverse()]){
   const list=['列表',{content:order.map(e=>e.content+'=https://example.org/'+Number(e.enabled)+'.mp3').join('\n')}];
   const items=readPresets([['分组',{entries:order}],list]).profiles[0][1];
   assert.ok(items.every(i=>i.group===combinedGroup&&i.enabled));
   assert.deepEqual(items.filter(i=>!i.muted).map(i=>i.name),['测试1']);
 }
});

test('旧环境声分组和关闭状态随名称迁移，素材名保持原样',async()=>{
 const {groupOf}=await import('../assets.js');
 const rows=[{id:'a',name:'窗外环境声',kind:'ambient',group:'环境声'},
   {id:'b',name:'雨声',kind:'ambient'},{id:'c',name:'门铃',kind:'fx'}];
 const bank=Object.assign(Object.create(Bank.prototype),{cfg:{disabledGroups:['环境声']},db:async()=>rows});
 for(let n=0;n<2;n++){
   await bank.init();
   assert.deepEqual(bank.visible.map(groupOf),['环境音','日常环境音','日常 · 音效列表']);
   assert.equal(bank.visible[0].name,'窗外环境声');
   assert.deepEqual(bank.cfg.disabledGroups,['环境音','日常环境音']);
   assert.deepEqual(bank.assets.map(x=>x.id),['c']);
 }
});
