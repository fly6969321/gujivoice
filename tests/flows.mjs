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
const win=new JSDOM(html,{url:'https://test.invalid/',pretendToBeVisual:true}).window;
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
 open();assert.equal($('layer').hidden,false);$('close').click();
 assert.equal($('layer').hidden,true);
});
test('悬浮小鸡开启或电台关闭时停止跟踪楼层，切回楼层按钮后接管新节点',async()=>{
 const chat=document.getElementById('chat'),probe=document.createElement('div');
 let scans=0;
 const find=probe.querySelectorAll.bind(probe);
 probe.querySelectorAll=selector=>{if(selector==='.mes[mesid]')scans++;return find(selector)};
 const insert=async()=>{chat.append(probe);await wait(0);probe.remove()};
 try{
   await insert();assert.equal(scans,0);
   $('orbToggle').click();
   assert.equal(chat.querySelectorAll('.guji-floor').length,1);
   const bar=chat.querySelector('.mes_buttons');
   bar.replaceWith(bar.cloneNode(false));
   await wait(0);
   assert.equal(chat.querySelectorAll('.guji-floor').length,1);
   $('enabled').click();
   assert.equal(chat.querySelectorAll('.guji-floor').length,0);
   await insert();assert.equal(scans,0);
   $('enabled').click();
   assert.equal(chat.querySelectorAll('.guji-floor').length,1);
   $('orbToggle').click();
   assert.equal(chat.querySelectorAll('.guji-floor').length,0);
   await insert();assert.equal(scans,0);
 }finally{
   probe.remove();
   if(!$('enabled').checked)$('enabled').click();
   if($('orb').hidden)$('orbToggle').click();
 }
});
test('配音页替换手动编排，初始关闭，不影响随读与重新提取',async()=>{
 try{
   const ids=Array.from(root.querySelectorAll('[id]'),el=>el.id);
   assert.equal(new Set(ids).size,ids.length);
   open();tab('voices');
   for(const id of ['edit','arranger','openPlan','editCurrent','cueSave','filterKind'])assert.equal($(id),null);
   assert.equal($('voiceOn').checked,false);
   assert.equal($('narratorVoice').value,'茉莉');assert.equal($('dialogueVoice'),null);
   change('dialogueService','doubao');
   assert.ok($('voiceCatalog').options.length>100);
   assert.equal($('narratorService').value,'mimo');
   await $('play').onclick();assert.equal(player.state,'playing');
   await $('fresh').onclick();assert.ok(player.cues.some(c=>c.id==='knock'));stop();
   ctx.chatId='chat-2';hooks.CHAT_CHANGED();await $('play').onclick();
   assert.ok(player.cues.length>1);
 }finally{stop()}
});
test('环境音淡出输入有效秒数时即生效，编辑时清空不意外关掉淡出',async()=>{
 const input=$('fadeambientOut'),old=input.value;
 try{
   await $('play').onclick();
   for(const value of ['2.5','']){
     input.value=value;input.dispatchEvent(new win.Event('input'));
     assert.equal(player.cfg.ambientOut,2.5);
   }
   change('fadeambientOut','2.5');
   assert.equal(ctx.extensionSettings.gujiGramophone.ambientOut,2.5);
 }finally{change('fadeambientOut',old);stop()}
});
test('移动端双击只开菜单，选择指定字播放和继续，关闭总开关停止并移除所有入口',async()=>{
 try{
   const p=document.querySelector('.mes_text p');
   const node=p.firstChild;
   document.caretPositionFromPoint=()=>({offsetNode:node,offset:7});
   const tap=()=>p.dispatchEvent(new win.MouseEvent('click',{bubbles:true,detail:1,clientX:10,clientY:8}));
   tap();tap();assert.equal($('readMenu').hidden,false);assert.equal(player.state,'idle');
   $('menuHere').click();await waitFor(()=>player.state==='playing');assert.equal(current(),'敲');
   player.pause();await wait(210);
   document.caretPositionFromPoint=()=>({offsetNode:node,offset:3});tap();tap();assert.equal(player.state,'paused');$('menuToggle').click();
   await waitFor(()=>player.state==='playing');assert.equal(current(),'敲');
   open();tab('settings');
   $('hiBg').value='#112233';$('orbEnabled').checked=true;await $('save').onclick();
   assert.equal($('orb').hidden,false);assert.equal(document.getElementById('chat').style.getPropertyValue('--guji-hi'),'#112233ff');
   $('enabled').checked=false;await $('save').onclick();
   assert.equal(player.state,'idle');assert.equal(current(),'');
   assert.equal($('orb').hidden,true);assert.equal(document.querySelector('.guji-floor'),null);
   $('enabled').checked=true;await $('save').onclick();
   assert.equal(document.querySelector('.guji-floor'),null);
   $('orbEnabled').checked=false;await $('save').onclick();
   assert.ok(document.querySelector('.guji-floor'));
 }finally{stop()}
});
test('仅有触摸事件的浏览器能双击打开菜单并从选中位置播放，划动、双指和换楼不触发，换聊天容器仍可用',async()=>{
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
   tap();assert.equal(player.state,'idle');$('menuHere').click();await waitFor(()=>player.state==='playing');
   assert.equal(current(),'她');
   const pause=replacement.querySelector('.guji-floor button');
   pause.click();assert.equal(player.state,'paused');
   stop();
   open();tab('settings');$('doubleTap').checked=false;await $('save').onclick();$('close').click();
   tap();tap();await wait(15);assert.equal(player.state,'idle');assert.equal($('readMenu').hidden,true);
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
   $('base').value='https://relay.invalid/v1';$('base').oninput();$('model').value='test-model';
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
   // Leave the shared panel offline before removing the mock relay.
   $('ai').checked=false;await $('save').onclick();
   tab('voices');
   assert.equal(sent.length,1);
   assert.equal($('voiceOn').checked,false);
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
   assert.match($('packStatus').textContent,/新增 1/);$('localQuery').value='铃声';$('localQuery').oninput();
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

test('配音按设备、楼层和字位独立保存，重提取、清空后迟到请求不能写回，超限按整楼清理',async()=>{
 const {SpeechCache}=await import('../speech-cache.js');
 const cache=new SpeechCache('flow-test',7);
 const bytes=(...n)=>Uint8Array.from(n).buffer;
 const a=await cache.begin('A',false);
 await a.put('narrator-0-3','hello',bytes(1,2,3));
 await a.put('dialogue-3-6','hello',bytes(4,5));
 const secondTab=await new SpeechCache('flow-test',7).begin('A',false);
 assert.deepEqual(await secondTab.get('narrator-0-3','hello'),bytes(1,2,3));
 assert.equal(await secondTab.get('narrator-0-3','other'),null);
 assert.deepEqual(await secondTab.get('dialogue-3-6','hello'),bytes(4,5));
 const other=await new SpeechCache('another').begin('A',false);
 assert.equal(await other.get('narrator-0-3','hello'),null);
 const b=await cache.begin('B',false);
 assert.equal(await b.get('narrator-0-3','hello'),null);
 await b.put('narrator-0-3','hello',bytes(6,7));
 assert.equal(await cache.usage(),7);
 await b.put('narrator-0-3','hello',bytes(7,8,9));
 assert.equal(await cache.usage(),3);
 assert.equal(await a.get('dialogue-3-6','hello'),null);
 const newer=await cache.begin('B',true);
 assert.equal(await newer.get('narrator-0-3','hello'),null);
 await newer.put('narrator-0-3','hello',bytes(10));
 await b.put('narrator-0-3','hello',bytes(11));
 assert.deepEqual(await newer.get('narrator-0-3','hello'),bytes(10));
 await assert.rejects(newer.put('narrator-0-3','hello',new ArrayBuffer(8)),/超过缓存上限/);
 await assert.rejects(newer.put('narrator-0-3','hello',bytes(12),AbortSignal.abort()),{name:'AbortError'});
 assert.equal(await cache.usage(),1);
 assert.deepEqual(await newer.get('narrator-0-3','hello'),bytes(10));
 await cache.clear();await newer.put('narrator-0-3','hello',bytes(13));
 assert.equal(await cache.usage(),0);
 assert.equal(await newer.get('narrator-0-3','hello'),null);
});

test('面板外警告共用一张电台提示卡，原文只按纯文本显示，打开面板或切换聊天即收起',async t=>{
 const calls=[];
 globalThis.toastr={warning:text=>calls.push(text)};
 t.after(()=>{delete globalThis.toastr});
 t.mock.method(globalThis,'fetch',async()=>Response.json({content:'{"cues":[]}'}));
 await $('play').onclick();stop();$('close').click();
 const card=$('radioToast'),detail='合成语音超时，本楼这部分继续随读';
 const report=(speaker='旁白',body=detail)=>player.onVoiceError(speaker+' · '+body,{speaker,detail:body});
 report();
 assert.equal(card.hidden,false);
 assert.equal($('toastName').textContent,'旁白');
 assert.equal($('toastText').textContent,detail);
 assert.equal($('notice').textContent,'旁白 · '+detail);
 assert.ok($('logs').textContent.includes('旁白 · '+detail));
 report('甲','<b>网络异常</b>');
 assert.equal(root.querySelectorAll('#radioToast').length,1);
 assert.equal($('toastText').textContent,'<b>网络异常</b>');
 assert.equal($('toastText').childElementCount,0);
 $('toastClose').click();assert.ok(card.hidden);
 report();open();assert.ok(card.hidden);
 report('乙');assert.ok(card.hidden);assert.equal($('notice').textContent,'乙 · '+detail);
 $('close').click();report();hooks.CHAT_CHANGED();
 assert.ok(card.hidden);assert.deepEqual(calls,[]);
});
