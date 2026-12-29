import {catalogue} from './fixtures.mjs';
// Optional browser-DOM suite: install jsdom@26 and fake-indexeddb@6 in the test environment.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setImmediate as flush} from 'node:timers/promises';
import {Reader,readFloor} from '../reader.js';
import {storySource} from '../score.js';
import {Bank} from '../library.js';
import {Player} from '../player.js';
const {JSDOM}=createRequire(import.meta.url)('jsdom');
globalThis.indexedDB=createRequire(import.meta.url)('fake-indexeddb').indexedDB;
const article='<p>风<em>起🌸</em>。<br>她看向了窗外。</p><p><strong>敲门</strong>声响起。</p><details>隐私</details><span class="statusbar">心情</span><span style="display:none">不许上传</span>';
const mes=(id,text)=>'<div class="mes" mesid="'+id+'"><div class="mes_buttons"></div><div class="mes_text">'+text+'</div></div>';
const dom=new JSDOM('<div id="extensions_settings2"></div><div id="chat">'+mes(0,'问他')+mes(1,article)+mes(2,'另一个故事')+'</div>',{url:'https://test.invalid/',pretendToBeVisual:true});
const w=dom.window;
for(const name of ['document','MutationObserver','localStorage','sessionStorage','getComputedStyle','getSelection'])globalThis[name]=w[name];
const node=document.querySelector('[mesid="1"] .mes_text');
const original=node.innerHTML;
const main=document.getElementById('chat');
function native(){
 globalThis.CSS={highlights:new Map()};globalThis.Highlight=class extends Set{};
}
function current(){return Array.from(CSS.highlights.get('guji-current')||[]).join('')}
test('画室标记、模板和图片槽不计入正文版本，斜体心声与真实改字仍可区分',()=>{
 const base='她说：“好。”\n*不行。*';
 const samples=[
   ['image###画面###'],['IMAGE＃＃全角＃＃'],['<draw>画面</draw>'],
   ['【画面】自定义模板',{sdg_tag:'【画面】自定义模板'}],
   ['<scene>画面</scene>',{sdg_env:'scene',sdg_desc:'画面'}],
 ];
 for(const [tag,extra] of samples){
   const mes=base+'\n\n'+tag;
   assert.equal(storySource({mes,extra}),base);
   assert.notEqual(storySource({mes:mes.replace('好','走'),extra}),base);
   assert.notEqual(storySource({mes:mes.replaceAll('*',''),extra}),base);
   const box=document.createElement('div');
   box.innerHTML='<p>她说：“好。”</p><em>不行。</em><p>'+tag+'</p><div class="sdg-slot">重画</div>';
   const {book}=readFloor(box,{},extra);
   assert.deepEqual(book.rows.map(r=>r.text),['她说：“好。”','不行。']);
   assert.equal(book.rows[1].italics.length,1);
 }
 assert.equal(storySource({mes:'甲image###一###乙image###二###丙'}),'甲乙丙');
 assert.equal(storySource({mes:'甲image###未闭合乙'}),'甲image###未闭合乙');
});
test('保留字位的正文过滤先匹配可见标记，仍然保护内置隐藏块',()=>{
 const box=document.createElement('div');
 box.textContent='前<正文>甲🌸<状态>隐藏一</状态>乙【状态_始】隐藏二【状态_终】<think>隐藏三</think>丙</正文>后';
 const cfg={readFrom:'<正文>',readTo:'</正文>',omitLines:'<状态>…</状态>\n【状态_始】…【状态_终】\n<think>'};
 const floor=readFloor(box,cfg);
 assert.deepEqual(floor.book.rows.map(r=>r.text),['甲🌸乙丙']);
 assert.equal(floor.runs.at(-1).offsets[0],box.textContent.indexOf('丙'));
 assert.throws(()=>readFloor(box,{readFrom:'<缺失>'}),/未找到正文开始标记/);
});
test('嵌套正文与表情按字定位，跳段、回退与停止均保留原节点',()=>{
 native();
 const floor=readFloor(node),reader=new Reader();
 assert.deepEqual(floor.book.rows.map(r=>r.text),['风起🌸。','她看向了窗外。','敲门声响起。']);
 const saved=node.querySelector('em').firstChild;
 reader.attach(floor,{readMode:'highlight'});
 reader.draw(0);assert.equal(current(),'风');
 reader.draw(2);assert.equal(current(),'🌸');
 assert.deepEqual([...CSS.highlights.keys()],['guji-current']);
 reader.draw(floor.book.rows[2].start);assert.equal(current(),'敲');
 reader.draw(1);assert.equal(current(),'起');
 assert.deepEqual([...CSS.highlights.keys()],['guji-current']);
 assert.equal(node.innerHTML,original);
 reader.clear();assert.equal(CSS.highlights.size,0);
 reader.attach(floor,{readMode:'reveal'});reader.draw(2);
 assert.equal([...CSS.highlights.get('guji-unread')].join(''),'。她看向了窗外。敲门声响起。');
 reader.clear();
 assert.equal(node.querySelector('em').firstChild,saved);
});
test('旧版浏览器逐字显示及正文过滤，重复字、占位符和混排不会错位',()=>{
 delete globalThis.CSS;
 const container=document.createElement('section');
 container.innerHTML='<p> 门image###门###<b>门</b>🌸<i>  入*夜  </i></p><p>门</p>';
 const saved=container.innerHTML,txt=container.textContent;
 const reader=new Reader(),floor=readFloor(container);
 assert.equal(floor.book.rows[0].text,'门门🌸  入夜');
 for(const readMode of ['highlight','reveal']){
   reader.attach(floor,{readMode});
   for(const at of [0,1,3,6,7,2]){
     reader.draw(at);
     assert.equal(container.querySelector('b').textContent,'门');
     assert.equal([...container.querySelectorAll('.guji-now')].map(e=>e.textContent).join(''),Array.from('门门🌸  入夜门')[at]);
     assert.equal(container.textContent,txt);
     assert.equal(container.querySelector('[class*=guji-done]'),null);
   }
   reader.clear();assert.equal(container.innerHTML,saved);
 }
});
test('模拟酒馆实际面板，拉取竞态、独立副模型、调速和楼层音效联动',async()=>{
 native();
 const hooks={},profiles=['a','b'].map(id=>({mode:'cc',id,name:'站点'+id,api:'custom',model:id+'1','secret-id':id,'api-url':'https://'+id+'.example/v1'}));
 const ctx={extensionSettings:{connectionManager:{profiles},gujiGramophone:{speed:360,controlsVersion:1,orbEnabled:false}},
   getRequestHeaders:()=>({}),chatCompletionSettings:{chat_completion_source:'custom',custom_model:'主模型',custom_url:'https://main.example/v1'},
   eventSource:{on:(k,cb)=>hooks[k]=cb},eventTypes:new Proxy({},{get:(_,k)=>k}),chatId:'A',characterId:0,
   chat:[{is_user:true,mes:'问他'},{mes:article},{mes:'另一个故事'}],saveSettingsDebounced(){}};
 globalThis.SillyTavern={getContext:()=>ctx};
 let release,generated,player,requests=0;
 globalThis.fetch=async(_,options)=>{
   const body=JSON.parse(options.body);
   if(body.messages)return Response.json(await ctx.ChatCompletionService.sendRequest(body));
   if(body.secret_id==='a')await new Promise(resolve=>{release=resolve});
   return Response.json({data:[body.secret_id+'1',body.secret_id+'2']});
 };
 ctx.ChatCompletionService={sendRequest:async data=>{
   requests++;generated=data;return {content:'{"cues":[{"line":3,"word":"敲门","kind":"fx","id":"knock"}]}'};
 }};
 Bank.prototype.init=async function(){this.info=[...catalogue]};
 Bank.prototype.getScore=async()=>null;
 Bank.prototype.saveScore=async()=>{};
 Bank.prototype.resolve=async cue=>({item:cue,buffer:{},scale:1,offset:0});
 const fired=[];
 Player.prototype.unlock=async function(){
   player=this;this.ac??={currentTime:0,suspend:async()=>{}};
 };
 Player.prototype.source=c=>{fired.push(c.id);return {c}};
 Player.prototype.stopItem=()=>{};
 await import('../index.js');
 const root=document.getElementById('guji-gramophone').shadowRoot;
 const el=id=>root.getElementById(id);
 const change=(id,value)=>{el(id).value=value;el(id).dispatchEvent(new w.Event('change'))};
 assert.equal(el('mini'),null);assert.equal(el('progress'),null);
 assert.equal(root.querySelector('[data-speed],.presets,#intimate'),null);
 assert.doesNotMatch(el('settings').textContent,/重发激活邮件|申请 Freesound|两站可以同时搜索|未勾选记住时|剧情声音/);
 assert.ok(el('testSound')&&el('fs'));
 assert.equal(el('keepFs'),null);assert.equal(el('voiceKeep'),null);
 assert.equal(el('master').closest('.card').nextElementSibling,el('queue'));
 assert.equal(el('fresh').closest('.card'),el('queue'));
 assert.equal(el('planSource').hidden,true);
 assert.equal(root.querySelector('#wait,#fadewaitIn,#fadewaitOut'),null);
 assert.doesNotMatch(el('player').textContent,/环境声|停读音效|等待音/);
 assert.match(el('player').textContent,/环境音/);
 assert.equal(el('planSource').nextElementSibling,el('floorPlan'));
 assert.equal(el('speed').value,'60');assert.equal(el('readMode').value,'highlight');
 assert.equal(main.querySelectorAll('.guji-floor').length,2);
 assert.equal(el('site').value,'profile:a');
 const delayed=el('fetchModels').onclick();await flush();
 change('site','profile:b');await el('fetchModels').onclick();
 release();await delayed;
 assert.deepEqual(Array.from(el('modelList').options).map(o=>o.value),['b1','b2','__custom__']);
 change('modelList','b2');change('site','profile:a');change('site','profile:b');
 assert.equal(el('modelList').value,'b2');
 el('ai').checked=true;await el('save').onclick();
 const settings=()=>ctx.extensionSettings.gujiGramophone;
 assert.equal(settings().site,'profile:b');assert.equal(settings().model,'b2');
 assert.equal(ctx.chatCompletionSettings.custom_model,'主模型');
 change('speed','2');assert.equal(settings().speed,10);
 const [play,stop]=main.querySelector('[mesid="1"] .guji-floor').children;
 try{
   play.click();await flush();
   assert.equal(generated.model,'b2');assert.equal(generated.secret_id,'b');
   assert.doesNotMatch(generated.messages[1].content,/隐私|心情|不许上传/);
   assert.equal(current(),'风');assert.equal(stop.hidden,false);
   player.ac.currentTime=6.01;player.tick();assert.equal(current(),'起');
   el('faster').click();assert.equal(settings().speed,20);
   player.ac.currentTime+=3;player.tick();assert.equal(current(),'🌸');
   play.click();await flush();assert.equal(player.state,'paused');assert.equal(current(),'🌸');
   play.click();await flush();assert.equal(player.state,'playing');
   assert.equal(fired.length,0);
   node.querySelector('strong').click();
   assert.equal(current(),'🌸');assert.deepEqual(fired,[]);
   node.querySelector('strong').click();
   assert.equal(el('readMenu').hidden,false);assert.deepEqual(fired,[]);
   el('menuHere').click();await flush();
   assert.equal(current(),'敲');assert.deepEqual(fired,['knock']);
   assert.equal(ctx.chat[1].mes,article);
   stop.click();assert.equal(CSS.highlights.size,0);assert.equal(node.innerHTML,original);
   assert.equal(stop.hidden,true);
   play.click();await flush();assert.equal(current(),'风');
   const before=requests;
   assert.equal(el('demo'),null);
   assert.equal(requests,before);
   await el('fresh').onclick();
   assert.equal(requests,before+1);
   assert.equal(GujiGramophone.getProgress().messageId,1);
   assert.equal(current(),'风');assert.equal(player.loops.music,undefined);
   assert.doesNotMatch(JSON.stringify(generated.messages),/窗边来信|雨夜来信|letter/);
   assert.equal(el('planSource').textContent,'');
   assert.equal(el('planSource').hidden,true);
   assert.doesNotMatch(el('notice').textContent,/b2/);
   assert.match(el('list').textContent,/敲门/);
   // The local catalogue contains both music and a knock. Neither should
   // be loaded on a failed relay request, even with network search off.
   for(const [reply,expected] of [
     [async()=>{throw Error('模拟断线')},/副 API 提取失败.*模拟断线/],
     [async()=>{throw Error('Too Many Requests')},/副 API 限流.*429/],
     [async()=>({error:{code:429}}),/副 API 限流.*429/],
     [async()=>({content:'bad JSON'}),/副 API 提取失败.*返回格式/],
     [async()=>({content:'{}'}),/副 API 提取失败.*未返回音效列表/],
   ]){
     ctx.ChatCompletionService.sendRequest=reply;
     await el('fresh').onclick();
     assert.equal(player.state,'idle');assert.equal(player.loops.music,undefined);
     assert.equal(player.cues.length,0);assert.equal(current(),'');
     assert.equal(el('play').disabled,false);assert.equal(el('fresh').disabled,false);
     assert.match(el('notice').textContent,expected);
     assert.equal(el('planSource').hidden,true);
   }
   ctx.chat[1].mes='改过的剧情';hooks.MESSAGE_EDITED(1);assert.equal(CSS.highlights.size,0);
   ctx.chat.push({mes:'新楼'});main.insertAdjacentHTML('beforeend',mes(3,'新楼'));await flush();
   assert.equal(main.querySelectorAll('.guji-floor').length,3);
   ctx.chat=[];hooks.CHAT_CHANGED();
   await el('fresh').onclick();
   assert.equal(player.state,'idle');assert.equal(player.loops.music,undefined);
   globalThis.AudioContext=class {
     async decodeAudioData(buf){return {duration:new Uint8Array(buf)[0],sampleRate:1000,getChannelData:()=>new Float32Array(1000).fill(.2)}}
   };
   globalThis.confirm=()=>true;
   const input=el('packInput');
   Object.defineProperty(input,'files',{configurable:true,value:[
     new File([Uint8Array.of(2)],'敲门.wav'),new File([Uint8Array.of(20)],'海浪.wav'),
     new File([Uint8Array.of(120)],'温柔钢琴.mp3')
   ]});
   await input.onchange();
   assert.equal(el('pending').childElementCount,3);
   const name=el('pending').querySelector('input');
   name.value='敲门声';name.dispatchEvent(new w.Event('input'));
   await el('commitImport').onclick();
   assert.equal(el('mine').childElementCount,3);

   el('localQuery').value='敲门';el('localQuery').oninput();assert.equal(el('mine').childElementCount,1);
   assert.match(el('mine').textContent,/敲门声/);
   Array.from(el('mine').querySelectorAll('button')).find(b=>b.textContent==='编辑'&&b.closest('.library-item').textContent.includes('敲门声')).click();
   const type=el('mine').querySelector('.sound-editor select');type.value='ambient';type.dispatchEvent(new w.Event('change'));
   await Array.from(el('mine').querySelectorAll('button')).find(b=>b.textContent==='保存').onclick();
   el('localQuery').value='环境声';el('localQuery').oninput();assert.equal(el('mine').childElementCount,1);assert.match(el('mine').textContent,/敲门声/);
   await input.onchange();assert.match(el('importNotes').textContent,/跳过重复 3/);
   // A long effect used to abort confirmation of the whole queue.
   const preset=el('packInput'),orig=globalThis.fetch;
   try{
     const lines='SFX_过长_L=https://example.org/long.mp3=作者=60=N/A\nSFX_快门_O=https://example.org/short.mp3=作者=80=na';
     Object.defineProperty(preset,'files',{value:[new File([lines],'素材.txt')]});
     globalThis.fetch=async url=>new Response(Uint8Array.of(String(url).includes('long')?30:3,9));
     await preset.onchange();await el('packFetch').onclick();
     assert.match(el('packStatus').textContent,/新增 2 条，已有 0 条，失败 0/);
     el('localQuery').value='动作音';el('localQuery').oninput();assert.match(el('mine').textContent,/快门/);
     assert.match(el('mine').textContent,/30 秒/);
   }finally{globalThis.fetch=orig}
 }finally{globalThis.GujiGramophone.stop()}
});

test('读取心声保留斜体的实际字位，嵌套标签、过滤片段与表情不破坏正文或高亮',()=>{
 native();
 const box=document.createElement('div');
 box.innerHTML='<p>🙂他愣住了。<em>怎<strong>么</strong>🌙<span hidden>私密</span>会？</em>他没动。</p>'+
   '<p><i>别来。</i>他抬头。<span style="font-style:italic">不要。</span></p><p>*原来如此。* **加粗**</p>';
 const saved=box.innerHTML,floor=readFloor(box);
 const {rows}=floor.book;
 assert.deepEqual(rows.map(r=>r.text),['🙂他愣住了。怎么🌙会？他没动。','别来。他抬头。不要。','原来如此。 加粗']);
 assert.deepEqual(rows.map(r=>r.italics?.map(({start,end})=>Array.from(r.text).slice(start-r.start,end-r.start).join(''))),[
   ['怎么🌙会？'],['别来。','不要。'],['原来如此。']
 ]);
 const reader=new Reader();
 reader.attach(floor,{readMode:'highlight'});
 reader.draw(rows[0].italics[0].start+2);assert.equal(current(),'🌙');
 reader.clear();assert.equal(box.innerHTML,saved);
});
