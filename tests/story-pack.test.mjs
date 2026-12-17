import test from 'node:test';
import assert from 'node:assert/strict';
import {storyPack,packItem} from '../story-pack.js';
import {story,catalogue,analyze,parsePlan,offline} from '../score.js';
import {normalizeCue,readPlan} from '../arrange.js';
import {packLines} from '../packs.js';
import {Bank} from '../library.js';

const signal=new AbortController().signal;
const all=catalogue.concat(storyPack);
function bank(){
 const b=Object.create(Bank.prototype);
 b.cfg={net:false,packEnabled:true,mb:50};
 b.info=[];
 const saved=new Map();
 b.db=async (store,method,data,key)=>{
   if(method==='put')saved.set(store+key,structuredClone(data));
   if(method==='get')return structuredClone(saved.get(store+data));
   if(method==='delete')saved.delete(store+data);
 };
 return b;
}
test('内置目录按录音去重，保留预设原词、改名和循环标记，音源仅限固定版本',()=>{
 assert.equal(storyPack.length,236);
 assert.equal(storyPack.flatMap(i=>i.keys).length,265);
 assert.equal(new Set(storyPack.map(i=>i.id)).size,236);
 assert.equal(new Set(storyPack.map(i=>i.url)).size,236);
 assert.deepEqual(['music','ambient','fx'].map(k=>storyPack.filter(i=>i.kind===k).length),[73,42,121]);
 assert.equal(storyPack.filter(i=>i.explicit).length,63);
 for(const item of storyPack){
   assert.equal(packItem(item.id),item);
   assert.match(item.url,/^https:\/\/raw\.githubusercontent\.com\/(?:damoshen123\/ziyuan|DiavoloSvia\/ziyuan|20050719wys\/yp)\/[a-f0-9]{40}\/[^?#=]+\.(?:mp3|aac|wav)$/i);
   assert.doesNotMatch(item.name,/^(Music|Ambiance|SFX)_|_[LO]$/);
   assert.equal(item.loop,item.keys[0].endsWith('_L'));
   for(const id of item.keys)assert.equal(normalizeCue({id,kind:item.kind,at:0},story(['他。']),all,false).id,item.id);
 }
 const book=story(['他敲击键盘。']);
 const raw='<SFX>[src=SFX_键盘打字_L, regex=敲击键盘]</SFX>';
 const cue=readPlan(raw,book,all,false)[0];
 assert.equal(cue.id,'p206');assert.equal(cue.at,1);
 const parsed=parsePlan({cues:[{word:'敲击键盘',kind:'fx',id:'SFX_键盘打字_L',seconds:6,line:1}]},book,all,false);
 assert.equal(parsed[0].id,cue.id);assert.equal(parsed[0].seconds,6);
});
test('不填 Key 就能匹配、解码并缓存长素材，关闭剧情库和亲密分组后拒绝旧引用',async t=>{
 const b=bank(),calls=[];
 const ac={async decodeAudioData(){return {duration:390,sampleRate:24000,getChannelData:()=>new Float32Array(8000).fill(.2)}}};
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
   calls.push(url);
   assert.equal(opts.credentials,'omit');assert.equal(opts.referrerPolicy,'no-referrer');assert.equal(opts.headers,undefined);
   return new Response(Uint8Array.of(1,2,3));
 });
 const book=story(['他走进办公室，敲击键盘。她没有按下快门。']);
 assert.deepEqual(offline(book,{},b.assets).map(c=>c.id),['still','p151','p206']);
 assert.equal(calls.length,0);
 const p=packItem('p206');
 const cue={id:p.id,kind:p.kind};
 assert.equal((await b.resolve(cue,ac,signal)).item,p);
 await b.read({...p,url:'https://example.invalid/evil'},ac,signal);
 assert.deepEqual(calls,[p.url]);assert.equal(b.size,3);
 await b.prune(true);assert.equal(b.size,0);
 assert.equal((await b.resolve({id:'p039',kind:'music'},ac,signal)).buffer.duration,390);
 const privateItem=storyPack.find(i=>i.explicit);
 assert.ok(!b.assets.includes(privateItem));
 await assert.rejects(b.read(privateItem,ac,signal),/未启用/);
 b.cfg.intimate=true;assert.ok(b.assets.includes(privateItem));
 b.cfg.packEnabled=false;assert.ok(!b.assets.some(i=>i.pack));
 await assert.rejects(b.resolve(cue,ac,signal),/素材已移除/);
 assert.equal(calls.length,2);
});
test('提取只发可选名称和 ID，关闭亲密后不泄露组名、路径、其他手动曲目',async t=>{
 let request;
 t.mock.method(globalThis,'fetch',async(url,params)=>{
   request=JSON.parse(JSON.parse(params.body).messages[1].content);
   return Response.json({choices:[{message:{content:'{"cues":[{"line":1,"kind":"fx","id":"p206","word":"键盘"}]}'}}]});
 });
 const cues=await analyze({rules:'',base:'https://example.org/v1',intimate:false},story(['他敲着键盘。']),all,{},signal);
 assert.equal(cues[0].id,'p206');
 assert.ok(request.available.some(i=>i.id==='p206'));
 assert.doesNotMatch(JSON.stringify(request),/githubusercontent|亲密音效|女声哼唱|喜欢你|letter/);
 assert.ok(request.available.every(i=>!packItem(i.id)?.manual));
});
test('预设震动列的 N/A、na 和 auto 不能变成下载地址的一部分',()=>{
 const raw=['N/A','na','auto-30-[10,50]-70-20'].map((v,i)=>'SFX_铃'+i+'_L=https://example.org/'+i+'.mp3=作者=70='+v).join('\n');
 const out=packLines(raw);
 assert.deepEqual(out.errors,[]);
 out.items.forEach((item,i)=>{
   assert.equal(item.url,'https://example.org/'+i+'.mp3');assert.equal(item.volume,70);assert.equal(item.author,'作者');
 });
});
