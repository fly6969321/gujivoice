import {catalogue} from './fixtures.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {combinedGroup} from '../assets.js';
import {Bank,searchTerms,matchingClip} from '../library.js';

const signal=new AbortController().signal;
const cue=(q,kind='fx')=>({id:'net',kind,q,at:0});
const src='https://cdn.freesound.org/previews/1/door-hq.mp3';
function harness(){
 const bank=Object.create(Bank.prototype);
 bank.cfg={net:true,useOv:false,fs:'example',hidden:[],mb:0};
 bank.info=[];bank.pace=async()=>{};
 bank.read=async item=>({item,buffer:{duration:3},scale:.7,offset:0});
 return bank;
}
test('先用原搜索词，未命中再精简，只有同类声音才有本地替代',()=>{
 assert.deepEqual(searchTerms('Soft slow footsteps on wood'),['soft slow footsteps on wood','footsteps wood','footsteps']);
 assert.equal(searchTerms('https://private.invalid/sound').length,0);
 assert.equal(matchingClip(cue('soft door knock'),catalogue).id,'knock');
 assert.equal(matchingClip(cue('window rain','ambient'),catalogue).id,'window');
 assert.equal(matchingClip(cue('doorbell'),catalogue),null);
 assert.equal(matchingClip(cue('door knock','ambient'),catalogue),null);
 assert.equal(matchingClip(cue('low heartbeat'),catalogue),null);
});
test('第一次未命中后重搜，首选预览损坏再换格式，不向预览传 Key',async t=>{
 const b=harness(),queries=[],urls=[];
 const ac={async decodeAudioData(bytes){
   assert.equal(bytes.byteLength,2);
   return {duration:2,sampleRate:8000,getChannelData:()=>new Float32Array(8000).fill(.15)};
 }};
 delete b.read;
 const other=src.replace('mp3','ogg');
 t.mock.method(globalThis,'fetch',async(url,opt)=>{
   const u=new URL(url);
   if(u.hostname==='freesound.org'){
     assert.equal(opt.headers.Authorization,'Token example');
     queries.push(u.searchParams.get('query'));
     const row={id:123,name:'wood footsteps',license:'https://creativecommons.org/publicdomain/zero/1.0/',duration:3,
       previews:{'preview-hq-mp3':src,'preview-hq-ogg':other}};
     return Response.json({results:queries.length===1?[]:[row]});
   }
   assert.equal(opt.headers?.Authorization,undefined);
   urls.push(u.href);
   if(u.href===src)return new Response(null,{status:404});
   return new Response(Uint8Array.of(12,20));
 });
 const clip=await b.resolve(cue('soft footsteps on wood'),ac,signal);
 assert.deepEqual(queries,['soft footsteps on wood','footsteps wood']);
 assert.deepEqual(urls,[src,other]);assert.equal(clip.item.link,other);
 assert.equal(clip.item.source,'Freesound');
});
test('失败时优先同类自定义音效，缺少时报告失败，密钥错误不重试或改投别的站',async t=>{
 const b=harness();let sent=0;
 t.mock.method(globalThis,'fetch',async url=>{
   assert.equal(new URL(url).hostname,'freesound.org');sent++;return new Response(null,{status:401});
 });
 b.info.push({id:'u1',name:'SFX_敲门_1',kind:'fx'});
 assert.equal((await b.resolve(cue('door knock'),{},signal)).item.id,'u1');assert.equal(sent,0);
 await assert.rejects(b.resolve(cue('soft footsteps'),{},signal),/密钥/);assert.equal(sent,1);
 await assert.rejects(b.resolve(cue('zipper'),{},signal),/密钥/);assert.equal(sent,2);
});
test('关闭的分类不参与联网补音，重新打开后可选，跳楼后不再搜',async t=>{
 const b=harness();let sent=0;
 b.cfg.disabledGroups=[combinedGroup];
 t.mock.method(globalThis,'fetch',async()=>{
   sent++;
   return Response.json({results:[{id:2,name:'example',is_explicit:true,license:'Creative Commons 0',duration:1,previews:{'preview-hq-mp3':src}}]});
 });
 await assert.rejects(b.resolve(cue('soft slow breathing'),{},signal),/没有匹配/);
 assert.equal(sent,3);
 b.cfg.disabledGroups=[];
 assert.equal((await b.resolve(cue('soft slow breathing'),{},signal)).item.explicit,true);
 delete b.pace;b.queue=Promise.resolve();
 const stopped=new AbortController();stopped.abort();
 await assert.rejects(b.resolve(cue('door knock'),{},stopped.signal),{name:'AbortError'});assert.equal(sent,4);
});
test('关闭的整段录音不可从缓存或另一音源绕回，开启后恢复，独立剪辑互不影响',async t=>{
 const b=harness(),link='https://cdn.freesound.org/previews/2/234_10-hq.mp3';
 const saved={id:'saved',source:'Openverse',ref:'Openverse/17',name:'door knock',kind:'fx',link,group:'敲门'};
 const alt=link.replace('234_','456_');
 const row=(id,url)=>({id,name:'door knock',duration:1,previews:{'preview-hq-mp3':url}});
 t.mock.method(globalThis,'fetch',async()=>Response.json({results:[row(234,link),row(456,alt)]}));
 b.cfg.mb=1;
 b.add=async(item,bytes,id)=>{b.info.push({...item,temporary:true,id})};
 const play=async()=>(await b.resolve(cue('door knock'),{},signal)).item;
 assert.equal((await play()).link,link);
 b.info.push({...saved,muted:true});
 assert.equal((await play()).link,alt);
 b.info=[saved];b.cfg.disabledGroups=['敲门'];
 assert.equal((await play()).link,alt);
 b.cfg.disabledGroups=[];
 assert.equal((await play()).id,'saved');
 b.info=[{...saved,muted:true,trim:{start:0,end:1}}];
 assert.equal((await play()).link,link);
 assert.deepEqual(b.cfg.hidden,[]);
});
test('取消排队中的检索不会拖慢下一楼',async()=>{
 const b=harness();delete b.pace;b.queue=Promise.resolve();
 b.nextSearch=Date.now()+30000;
 const stop=new AbortController(),slot=b.pace(stop.signal);
 await new Promise(r=>setImmediate(r));
 stop.abort();
 await assert.rejects(slot,{name:'AbortError'});
 assert.ok(b.nextSearch-Date.now()>25000);
});

test('本地素材可用时不检索，失效才尝试通用替补词，停用素材或关闭联网时不搜索',async()=>{
 const {parsePlan,story}=await import('../score.js');
 const b=harness(),calls=[];
 const item={kind:'fx',name:'轻敲',group:'室内',id:'ref-1',url:'https://audio.example/1.wav'};
 b.info=[item];const book=story(['有人敲门。']);
 const raw={cues:[{line:1,word:'敲门',kind:'fx',id:'室内 · 轻敲',query:'door knock'}]};
 const [cue]=parsePlan(raw,book,b.assets,true);
 assert.equal(cue.id,item.id);assert.equal(cue.backup,'door knock');
 b.remote=async c=>{calls.push(c.q);return {item:{name:'door knock'},buffer:{duration:1}}};
 assert.equal((await b.resolve(cue,{},signal)).item,item);assert.equal(calls.length,0);
 b.read=async()=>{throw Error('HTTP 404')};
 assert.equal((await b.resolve(cue,{},signal)).fallback,true);
 assert.deepEqual(calls,['door knock']);
 b.cfg.net=false;await assert.rejects(b.resolve(cue,{},signal),/404/);
 b.cfg.net=true;await assert.rejects(b.resolve({...cue,backup:'https://example.org/file'}, {},signal),/404/);
 item.muted=true;await assert.rejects(b.resolve(cue,{},signal),/已移除/);
 assert.equal(calls.length,1);
});
