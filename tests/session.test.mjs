import {catalogue} from './fixtures.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {Player} from '../player.js';
import {Bank} from '../library.js';
import {finalBeds} from '../score.js';
// A minimal adapter for the ST event contract. No external data or real API.
test('只提取一次完整正文，翻页静默，编辑、重摇、切卡时清理旧分支',async()=>{
 const fields=new Map(),hooks={},records=new Map(),payloads=[],played=[];
 const c={extensionSettings:{gujiGramophone:{ai:true,model:'check',base:'https://example.org/v1',auto:true}},
   eventSource:{on:(e,fn)=>hooks[e]=fn},eventTypes:new Proxy({},{get:(_,k)=>k}),
   chatId:'一个故事',characterId:0,characters:[{avatar:'a.png'},{avatar:'b.png'}],
   chat:[{mes:'雨夜。'}],saveSettingsDebounced(){}};
 globalThis.SillyTavern={getContext:()=>c};
 const stub=()=>({value:'',style:{setProperty(){}},setAttribute(){},toggleAttribute(){},append(){},addEventListener(){},replaceChildren(){},classList:{toggle(){}}});
 const root={...stub(),querySelectorAll:()=>[],querySelector:stub,getElementById:k=>fields.get(k)};
 let html='';
 Object.defineProperty(root,'innerHTML',{set:s=>{html=s;for(const m of s.matchAll(/id="([^"]+)"/g))fields.set(m[1],stub())}});
 globalThis.document={...stub(),createElement:()=>({...stub(),attachShadow:()=>root}),getElementById:()=>null,body:stub(),
   querySelector:sel=>{
    const id=sel.match(/mesid="(\d+)"/)?.[1];
    if(!id)return stub();
    return {isConnected:true,closest:()=>null,childNodes:[{nodeType:3,data:c.chat[id]?.mes}]};
   }};
 globalThis.getComputedStyle=()=>({});
 globalThis.sessionStorage={getItem(){return null},setItem(){}};
 globalThis.indexedDB={open(){const request={};queueMicrotask(()=>request.onsuccess());return request}};
 Bank.prototype.init=async function(){this.info=[...catalogue];return this};
 Bank.prototype.getScore=async key=>records.get(key);
 Bank.prototype.saveScore=async(key,cues)=>records.set(key,cues);
 Player.prototype.unlock=async()=>{};
 Player.prototype.load=async function(book,cues,beds,hold,signal){
   signal.throwIfAborted();this.book=book;this.state='playing';this.hold=hold;this.cues=cues;
   played.push(book.rows[0].text);
 };
 let late;
 globalThis.fetch=async(url,opts)=>{
   const input=JSON.parse(JSON.parse(opts.body).messages[1].content);
   const text=input.paragraphs[0].text;
   payloads.push(text);
   if(text==='过时的请求')await new Promise(r=>late=r);
   return Response.json({choices:[{message:{content:JSON.stringify({cues:[{line:1,id:'still',kind:'music'}]})}}]});
 };
 await import('../index.js');
 const el=k=>fields.get(k);
 assert.match(html,/咕叽电台/);
 await el('play').onclick();assert.deepEqual(played,['雨夜。']);
 await el('redo').onclick();assert.deepEqual(payloads,['雨夜。']);
 hooks.GENERATION_STARTED('normal');c.chat.push({mes:'未完成'});
 hooks.MESSAGE_RECEIVED(1);hooks.CHARACTER_MESSAGE_RENDERED(1);
 await wait(380);assert.equal(payloads.length,1);
 c.chat[1].mes='听见门铃';hooks.GENERATION_ENDED();hooks.CHARACTER_MESSAGE_RENDERED(1);
 await wait(425);assert.deepEqual(payloads,['雨夜。','听见门铃']);
 c.chat[1].mes='改过的门铃';hooks.MESSAGE_EDITED(1);hooks.MESSAGE_UPDATED(1);
 await wait(425);assert.equal(played.at(-1),'改过的门铃');
 c.chat[1]={mes:'已有的另一版',swipe_id:1};hooks.MESSAGE_SWIPED(1);
 await wait(415);assert.ok(!payloads.includes('已有的另一版'));
 assert.equal(GujiGramophone.getProgress().state,'idle');
 const generateSwipe=(swipe_id,text)=>{
   c.chat[1].swipe_id=swipe_id;hooks.MESSAGE_SWIPED(1);
   hooks.GENERATION_STARTED('swipe');c.chat[1].mes=text;
   hooks.MESSAGE_RECEIVED(1,'swipe');hooks.CHARACTER_MESSAGE_RENDERED(1,'swipe');hooks.GENERATION_ENDED();
 };
 generateSwipe(2,'过时的请求');
 await wait(415);assert.equal(payloads.at(-1),'过时的请求');
 generateSwipe(3,'真正的回复');late();
 await wait(440);assert.ok(!played.includes('过时的请求'));assert.equal(played.at(-1),'真正的回复');
 c.characterId=1;hooks.CHAT_CHANGED();assert.equal(GujiGramophone.getProgress().state,'idle');
 await el('play').onclick();assert.equal(payloads.filter(t=>t==='真正的回复').length,2);
 GujiGramophone.stop();
});
