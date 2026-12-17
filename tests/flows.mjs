import {catalogue} from './fixtures.mjs';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setTimeout as wait} from 'node:timers/promises';
import {Bank} from '../library.js';
import {Player} from '../player.js';
const require=createRequire(import.meta.url);
const {JSDOM}=require('jsdom');
const {indexedDB}=require('fake-indexeddb');
const html='<div id="extensions_settings2"></div><div id="chat"><div class="mes" mesid="0"><div class="mes_buttons"></div><div class="mes_text"><p>🌙雨夜。有人敲门。</p><p>她走近了。</p></div></div></div>';
const win=new JSDOM(html,{url:'https://test.invalid/'}).window;
const hooks={},ctx={extensionSettings:{gujiGramophone:{
 scope:'old-version',readMode:'highlight',orbEnabled:false,temperature:'1.2',top_p:'0.1',max_tokens:600,
 promptPresets:[{name:'旧版',rules:'待用规则'}],rules:'用户保存的规则'
}},eventTypes:new Proxy({},{get:(_,key)=>key}),eventSource:{on:(event,cb)=>hooks[event]=cb},
 saveSettingsDebounced(){},chatId:'chat-1',characterId:1,chat:[{mes:'🌙雨夜。有人敲门。\n她走近了。'}]};
for(const key of ['document','MutationObserver','sessionStorage','getComputedStyle','getSelection'])globalThis[key]=win[key];
Object.assign(globalThis,{SillyTavern:{getContext:()=>ctx},indexedDB,confirm:()=>true,CSS:{highlights:new Map()},Highlight:class extends Set{}});
let player;
Player.prototype.unlock=async function(){player=this;this.ac??={currentTime:0,suspend:async()=>{}}};
Player.prototype.source=c=>({c,ends:player.ac.currentTime+1});
Player.prototype.stopItem=()=>{};
Bank.prototype.resolve=async item=>({item,buffer:{},scale:.5,offset:0});
const initialize=Bank.prototype.init;
Bank.prototype.init=async function(){await initialize.call(this);this.info.push(...catalogue);return this};
await import('../index.js');
const host=document.getElementById('guji-gramophone'),root=host.shadowRoot,$=id=>root.getElementById(id);
const open=()=>document.getElementById('guji-gramophone-open').click();
const tab=key=>root.querySelector('[data-tab="'+key+'"]').click();
const change=(id,v)=>{$(id).value=v;$(id).dispatchEvent(new win.Event('change'))};
const stop=()=>GujiGramophone.stop();
const current=()=>[...(CSS.highlights.get('guji-current')||[])].join('');
const waitFor=async check=>{for(let i=0;i<100;i++){if(check())return;await wait(10)}throw Error($('notice').textContent)};
test('旧版默认隐藏的小鸡首次升级后可见，保留已生效的规则，移除定时播放和模型选项',async()=>{
 assert.equal($('orb').hidden,false);assert.equal($('orbEnabled').checked,true);
 assert.equal($('orb').style.width,'38px');
 assert.equal($('rules').value,'用户保存的规则');
 assert.equal($('rules').closest('.card').querySelectorAll('textarea').length,1);
 assert.doesNotMatch(root.textContent,/助眠|提取预设|模型参数/);
 for(const id of ['sleepGo','sleepTime','promptList','promptName','savePrompt','dropPrompt','temperature','top_p','max_tokens']){
   assert.equal($(id),null);assert.ok(!(id in ctx.extensionSettings.gujiGramophone));
 }
 $('orb').click();assert.equal($('layer').hidden,false);$('close').click();
 assert.equal($('layer').hidden,true);
});
test('编排页可独立生成、查词、修改并播放，保留手动缓存，重新提取替换',async()=>{
 try{
   const ids=Array.from(root.querySelectorAll('[id]'),el=>el.id);
   assert.equal(new Set(ids).size,ids.length);
   open();tab('edit');
   await $('openPlan').onclick();
   assert.equal($('arranger').hidden,false);assert.ok($('cueList').children.length>=2);
   await $('emptyPlan').onclick();await $('cueNew').onclick();
   change('cueKind','fx');$('cueAsset').value='ping';$('cueQuote').value='敲门';await $('cueFind').onclick();
   assert.equal($('cueAt').value,'7');$('cueWait').checked=true;
   $('cueSpace').value='right';$('cueRoom').value='hall';$('cueGain').value='45';
   await $('cueApply').onclick();assert.equal($('cueList').children.length,1);
   await $('cueSave').onclick();assert.equal(player.state,'playing');
   assert.equal(player.cues[0].id,'ping');assert.equal(player.cues[0].at,6);
   assert.equal(player.cues[0].gain,.45);assert.equal(player.cues[0].room,'hall');
   stop();open();tab('edit');await $('clearPlans').onclick();
   await $('play').onclick();assert.equal(player.cues[0].id,'ping');
   await $('fresh').onclick();assert.ok(player.cues.some(c=>c.id==='knock'));
   assert.ok(!player.cues.some(c=>c.id==='ping'));stop();
   open();tab('edit');await $('emptyPlan').onclick();
   $('cueData').value='<SFX_WAIT>[src=敲门,regex=/敲门/]</SFX_WAIT>';
   await $('cueParse').onclick();await $('cueSave').onclick();
   assert.equal(player.cues.length,1);assert.equal(player.cues[0].wait,true);
   ctx.chatId='chat-2';hooks.CHAT_CHANGED();await $('play').onclick();
   assert.ok(player.cues.length>1);
 }finally{stop()}
});
test('移动端双击准确跳到原文，暂停后双击继续，关闭总开关停止并移除所有入口',async()=>{
 try{
   const p=document.querySelector('.mes_text p');
   const node=p.firstChild;
   document.caretPositionFromPoint=()=>({offsetNode:node,offset:7});
   const tap=()=>p.dispatchEvent(new win.MouseEvent('click',{bubbles:true,detail:1,clientX:10,clientY:8}));
   tap();tap();await waitFor(()=>player.state==='playing');assert.equal(current(),'敲');
   player.pause();await wait(210);
   document.caretPositionFromPoint=()=>({offsetNode:node,offset:3});tap();tap();
   await waitFor(()=>player.state==='playing');assert.equal(current(),'夜');
   open();tab('settings');
   $('hiBg').value='#112233';$('orbEnabled').checked=true;await $('save').onclick();
   assert.equal($('orb').hidden,false);assert.equal(document.getElementById('chat').style.getPropertyValue('--guji-hi'),'#112233ff');
   $('enabled').checked=false;await $('save').onclick();
   assert.equal(player.state,'idle');assert.equal(current(),'');
   assert.equal($('orb').hidden,true);assert.equal(document.querySelector('.guji-floor'),null);
   $('enabled').checked=true;await $('save').onclick();
   assert.ok(document.querySelector('.guji-floor'));
 }finally{stop()}
});
test('仅有触摸事件的浏览器可跳到所点段落，划动、双指和换楼不触发，换聊天容器仍可用',async()=>{
 const original=document.getElementById('chat');
 const replacement=original.cloneNode(true);
 const old=document.caretPositionFromPoint;
 function touch(el,type,x=20,two=false){
   const point={clientX:x,clientY:50,identifier:4},event=new win.Event(type,{bubbles:true,cancelable:true});
   Object.assign(event,{changedTouches:[point],touches:type==='touchend'?[]:two?[point,point]:[point]});
   el.dispatchEvent(event);
 }
 try{
   $('close').click();
   original.replaceWith(replacement);
   const p=replacement.querySelector('.mes_text p:nth-child(2)');
   p.addEventListener('touchend',e=>e.stopPropagation());
   document.caretPositionFromPoint=()=>{throw Error('不支持')};
   const tap=()=>{touch(p,'touchstart');touch(p,'touchend')};
   touch(p,'touchstart');touch(p,'touchmove',61);touch(p,'touchend');
   tap();assert.equal(player.state,'idle');
   touch(p,'touchstart',20,true);touch(p,'touchend');tap();assert.equal(player.state,'idle');
   hooks.CHAT_CHANGED();tap();assert.equal(player.state,'idle');
   tap();await waitFor(()=>player.state==='playing');
   assert.equal(current(),'她');
   const pause=replacement.querySelector('.guji-floor button');
   pause.click();assert.equal(player.state,'paused');
   stop();
   open();tab('settings');$('doubleTap').checked=false;await $('save').onclick();$('close').click();
   tap();tap();await wait(15);assert.equal(player.state,'idle');
   open();$('doubleTap').checked=true;await $('save').onclick();$('close').click();
 }finally{stop();replacement.replaceWith(original);document.caretPositionFromPoint=old;hooks.CHAT_CHANGED()}
});
test('正文过滤不改楼层',async()=>{
 try{
   open();tab('settings');
   const text=document.querySelector('.mes_text').innerHTML;
   $('readFrom').value='雨夜。';$('readTo').value='她';$('omitLines').value='有人';
   await $('testRead').onclick();assert.match($('cleanResult').textContent,/敲门/);
   assert.doesNotMatch($('cleanResult').textContent,/雨夜|有人|走近/);
   assert.equal(document.querySelector('.mes_text').innerHTML,text);
 }finally{stop()}
});
test('单框编辑与清空恢复默认，测试仅发示例且不传模型参数，本地空白编排不调用模型',async()=>{
 const orig=globalThis.fetch,sent=[];
 try{
   open();tab('settings');
   $('site').value='manual';$('site').onchange();
   $('base').value='https://example.org/v1';$('base').oninput();$('model').value='test-model';
   $('rules').value='定制本轮音效';
   globalThis.fetch=async(url,opts)=>{
     sent.push(JSON.parse(opts.body));
     return Response.json({choices:[{message:{content:'{"cues":[]}'}}]});
   };
   await $('apiTest').onclick();
   assert.equal(sent.length,1);assert.deepEqual(Object.keys(sent[0]).sort(),['messages','model','stream']);
   assert.match(sent[0].messages[0].content,/定制本轮音效/);
   assert.doesNotMatch(sent[0].messages[1].content,/🌙|她走近了/);
   $('readFrom').value='';$('readTo').value='';$('omitLines').value='';
   $('ai').checked=true;await $('save').onclick();
   assert.equal(ctx.extensionSettings.gujiGramophone.rules,'定制本轮音效');
   $('rules').value='  ';await $('save').onclick();
   assert.match($('rules').value,/轻音乐/);
   assert.equal(ctx.extensionSettings.gujiGramophone.rules,$('rules').value);
   tab('edit');await $('emptyPlan').onclick();
   assert.equal(sent.length,1);
   assert.equal($('cueLines').children.length,2);
   $('cueLines').children[1].click();assert.equal(Number($('cueAt').value),10);
   await $('cueApply').onclick();await $('cueSave').onclick();
   assert.equal(sent.length,1);assert.equal(player.cues[0].at,9);
 }finally{globalThis.fetch=orig;stop()}
});
test('读取已安装插件的音频预设，检查时不请求音源，确认后才下载',async()=>{
 const orig=globalThis.fetch,urls=[];
 try{
   ctx.extensionSettings['st-immersive-sound']={audio_asset_profiles:{测试:{content:'SFX_铃声=https://audio.example/bell.mp3=小白=60=30'}}};
   globalThis.AudioContext=class {async decodeAudioData(){return {duration:2,sampleRate:8000,getChannelData:()=>new Float32Array(1000).fill(.2)}}};
   globalThis.fetch=async(url,opts)=>{
     urls.push([url,opts.credentials]);return new Response(Uint8Array.of(10,1,5));
   };
   open();tab('sounds');await $('fromST').onclick();
   assert.equal($('packItems').children.length,1);
   assert.equal(urls.length,0);
   await $('packFetch').onclick();
   assert.deepEqual(urls,[['https://audio.example/bell.mp3','omit']]);
   assert.match($('packStatus').textContent,/新增 1/);change('filterKind','fx');$('localQuery').value='铃声';$('localQuery').oninput();
   assert.match($('mine').textContent,/铃声/);assert.match($('mine').textContent,/小白/);
 }finally{globalThis.fetch=orig;stop()}
});

test('预设选取支持中文 GBK、UTF-16 和无扩展名文件，不沿用失败前的下载列表',async()=>{
 const input=$('packInput');
 const files=[
   new File([Uint8Array.of(0xd3,0xea,0xc9,0xf9),'=https://example.org/rain.mp3'],'中文.txt'),
   new File([Buffer.from('\uFEFF敲门=https://example.org/knock.mp3','utf16le')],'其他'),
 ];
 Object.defineProperty(input,'files',{value:files});
 open();tab('sounds');await input.onchange();
 assert.equal($('packSelect').options.length,2);
 assert.match($('packItems').textContent,/雨声/);
 change('packSelect','1');assert.match($('packItems').textContent,/敲门/);
 files.splice(0,2,new File(['{"content":'],'不完整.json'));await input.onchange();
 assert.match($('packStatus').textContent,/格式不完整/);assert.equal($('packFetch').disabled,true);
 assert.equal($('packItems').children.length,0);
});
