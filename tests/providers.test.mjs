import test from 'node:test';
import assert from 'node:assert/strict';
import {search,providers,Bank} from '../library.js';

const signal=new AbortController().signal;
const cfg={net:true,fs:'demo',mb:0,hidden:[]};
const link=n=>'https://cdn.freesound.org/previews/1/'+n+'_234-hq.mp3';
const fs=(...ids)=>Response.json({results:ids.map(id=>({
  id,name:'knock '+id,duration:1,previews:{'preview-hq-mp3':link(id)}
}))});
const ov=(...ids)=>Response.json({results:ids.map(id=>({
  id:'ov'+id,title:'knock '+id,duration:1000,url:link(id).replace('hq','lq')
}))});
test('两库并发，合并不同编码，同条屏蔽跨站生效，密钥只发给 Freesound',async t=>{
 const calls=[];
 let release;
 const delayed=new Promise(done=>release=done);
 t.mock.method(globalThis,'fetch',async (url,opts)=>{
   calls.push([url.hostname,opts.headers.Authorization]);
   if(url.hostname==='freesound.org'){await delayed;return fs(101,102)}
   return ov(101,103);
 });
 const states=[];
 const job=search('fx','knock',cfg,signal,true,(msg,list)=>states.push(list.length));
 await new Promise(r=>setImmediate(r));
 assert.deepEqual(calls,[['freesound.org','Token demo'],['api.openverse.org',undefined]]);
 assert.deepEqual(states,[2]);release();
 const items=await job;
 assert.equal(items.length,3);
 assert.deepEqual(new Set(items.map(i=>i.source)),new Set(['Freesound','Openverse']));
 assert.equal((await search('fx','knock',{...cfg,hidden:['Freesound/101']},signal)).length,2);
});
test('两个开关独立，关掉一个不必改 Key，全部关闭不请求',async t=>{
 const calls=[];
 t.mock.method(globalThis,'fetch',async url=>{calls.push(url.hostname);return url.hostname==='freesound.org'?fs(1):ov(2)});
 assert.deepEqual(providers({fs:''}),['Openverse']);
 assert.deepEqual(providers({useOv:false,fs:''}),[]);
 await search('fx','knock',{...cfg,useFs:false},signal);
 await search('fx','knock',{...cfg,useOv:false},signal);
 await assert.rejects(search('fx','knock',{...cfg,useFs:false,useOv:false},signal),/关闭/);
 assert.deepEqual(calls,['api.openverse.org','freesound.org']);
});
test('Freesound 认证失败不阻止另一站返回结果',async t=>{
 t.mock.method(globalThis,'fetch',async url=>url.hostname==='freesound.org'?new Response('',{status:401}):ov(7));
 const states=[];
 const items=await search('fx','knock',cfg,signal,true,msg=>states.push(msg));
 assert.equal(items[0].source,'Openverse');
 assert.match(states.at(-1),/密钥无效.*Openverse 1 条/);
});
test('自动随读首站音源解码失败后改用另一站',async t=>{
 const calls=[];
 t.mock.method(globalThis,'fetch',async url=>url.hostname==='freesound.org'?fs(1):ov(2));
 const bank=Object.assign(Object.create(Bank.prototype),{cfg,info:[],pace:async()=>{},read:async item=>{
   calls.push(item.source);
   if(item.source==='Freesound')throw Error('bad audio');
   return {item,buffer:{duration:1}};
 }});
 const clip=await bank.resolve({kind:'fx',id:'net',q:'knock'},null,signal);
 assert.deepEqual(calls,['Freesound','Openverse']);assert.equal(clip.item.source,'Openverse');
});
test('Openverse 限流期间继续用 Freesound，跳过重复请求',async t=>{
 const calls=[];
 t.mock.method(globalThis,'fetch',async url=>{
   calls.push(url.hostname);return url.hostname==='freesound.org'?fs(1):new Response('',{status:429,headers:{'Retry-After':'30'}});
 });
 for(const q of ['knock','click']){
   const items=await search('fx',q,cfg,signal);
   assert.equal(items[0].source,'Freesound');
 }
 assert.deepEqual(calls,['freesound.org','api.openverse.org','freesound.org']);
});
