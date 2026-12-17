// Optional browser-DOM suite: install jsdom@26 and fake-indexeddb@6 in the test environment.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setImmediate as flush} from 'node:timers/promises';
import {Reader,readFloor} from '../reader.js';
import {Bank} from '../library.js';
import {Player} from '../player.js';
const {JSDOM}=createRequire(import.meta.url)('jsdom');
globalThis.indexedDB=createRequire(import.meta.url)('fake-indexeddb').indexedDB;
const article='<p>风<em>起🌸</em>。<br>她看向了窗外。</p><p><strong>敲门</strong>声响起。</p><details>隐私</details><span class="statusbar">心情</span><span style="display:none">不许上传</span>';
const mes=(id,text)=>'<div class="mes" mesid="'+id+'"><div class="mes_buttons"></div><div class="mes_text">'+text+'</div></div>';
const dom=new JSDOM('<div id="extensions_settings2"></div><div id="chat">'+mes(0,'问他')+mes(1,article)+mes(2,'另一个故事')+'</div>',{url:'https://test.invalid/'});
const w=dom.window;
for(const name of ['document','MutationObserver','sessionStorage','getComputedStyle','getSelection'])globalThis[name]=w[name];
const node=document.querySelector('[mesid="1"] .mes_text');
const original=node.innerHTML;
const main=document.getElementById('chat');
function native(){
 globalThis.CSS={highlights:new Map()};globalThis.Highlight=class extends Set{};
}
function current(){return Array.from(CSS.highlights.get('guji-current')||[]).join('')}
test('嵌套正文与表情按字定位，跳段、回退与停止均保留原节点',()=>{
 native();
 const floor=readFloor(node),reader=new Reader();
 assert.deepEqual(floor.book.rows.map(r=>r.text),['风起🌸。','她看向了窗外。','敲门声响起。']);
 const saved=node.querySelector('em').firstChild;
 reader.attach(floor,{readMode:'highlight'});
 reader.draw(0);assert.equal(current(),'风');
 reader.draw(2);assert.equal(current(),'🌸');
 assert.equal([...CSS.highlights.get('guji-done')].join(''),'风起');
 reader.draw(floor.book.rows[2].start);assert.equal(current(),'敲');
 reader.draw(1);assert.equal(current(),'起');
 assert.equal([...CSS.highlights.get('guji-done')].join(''),'风');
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
   }
   reader.clear();assert.equal(container.innerHTML,saved);
 }
});
test('模拟酒馆实际面板，拉取竞态、独立副模型、调速和楼层音效联动',async()=>{
 native();
 const hooks={},profiles=['a','b'].map(id=>({mode:'cc',id,name:'站点'+id,api:'custom',model:id+'1','secret-id':id,'api-url':'https://'+id+'.example/v1'}));
 const ctx={extensionSettings:{connectionManager:{profiles},gujiGramophone:{speed:360}},
   getRequestHeaders:()=>({}),chatCompletionSettings:{chat_completion_source:'custom',custom_model:'主模型',custom_url:'https://main.example/v1'},
   eventSource:{on:(k,cb)=>hooks[k]=cb},eventTypes:new Proxy({},{get:(_,k)=>k}),chatId:'A',characterId:0,
   chat:[{is_user:true,mes:'问他'},{mes:article},{mes:'另一个故事'}],saveSettingsDebounced(){}};
 globalThis.SillyTavern={getContext:()=>ctx};
 let release,generated,player;
 globalThis.fetch=async(_,options)=>{
   const body=JSON.parse(options.body);
   if(body.secret_id==='a')await new Promise(resolve=>{release=resolve});
   return Response.json({data:[body.secret_id+'1',body.secret_id+'2']});
 };
 ctx.ChatCompletionService={sendRequest:async data=>{
   generated=data;return {content:'{"cues":[{"line":3,"word":"敲门","kind":"fx","id":"knock"}]}'};
 }};
 Bank.prototype.init=async()=>{};
 Bank.prototype.getScore=async()=>null;
 Bank.prototype.saveScore=async()=>{};
 Bank.prototype.resolve=async cue=>({item:cue,buffer:{},scale:1,offset:0});
 const fired=[];
 Player.prototype.unlock=async function(){
   player=this;this.ac??={currentTime:0,suspend:async()=>{}};
 };
 Player.prototype.source=c=>{fired.push(c.id);return {}};
 Player.prototype.stopItem=()=>{};
 await import('../index.js');
 const root=document.getElementById('guji-gramophone').shadowRoot;
 const el=id=>root.getElementById(id);
 const change=(id,value)=>{el(id).value=value;el(id).dispatchEvent(new w.Event('change'))};
 assert.equal(el('mini'),null);assert.equal(el('progress'),null);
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
   assert.equal(current(),'敲');assert.deepEqual(fired,['knock']);
   assert.equal(ctx.chat[1].mes,article);
   stop.click();assert.equal(CSS.highlights.size,0);assert.equal(node.innerHTML,original);
   assert.equal(stop.hidden,true);
   play.click();await flush();assert.equal(current(),'风');
   ctx.chat[1].mes='改过的剧情';hooks.MESSAGE_EDITED(1);assert.equal(CSS.highlights.size,0);
   ctx.chat.push({mes:'新楼'});main.insertAdjacentHTML('beforeend',mes(3,'新楼'));await flush();
   assert.equal(main.querySelectorAll('.guji-floor').length,3);
 }finally{globalThis.GujiGramophone.stop()}
});
