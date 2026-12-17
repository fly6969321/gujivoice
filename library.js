import {storyPack,packItem} from './story-pack.js';
import {checkLength} from './importer.js';
import {catalogue,auditionTrack,hash,queryText} from './score.js';
function database(name){
 const ready=new Promise((resolve,reject)=>{
   const db=indexedDB.open(name,1);
   db.onupgradeneeded=()=>['clips','info','plans'].forEach(k=>db.result.createObjectStore(k));
   db.onsuccess=()=>resolve(db.result);
   db.onerror=()=>reject(db.error);
 });
 return async (store,method,...args)=>{
   const db=await ready;
   return new Promise((resolve,reject)=>{
     const tx=db.transaction(store,method.startsWith('get')?'readonly':'readwrite');
     const req=tx.objectStore(store)[method](...args);
     tx.oncomplete=()=>resolve(req.result);
     tx.onabort=()=>reject(tx.error);
   });
 };
}
const mb=1024*1024;
const opt={redirect:'error',credentials:'omit',referrerPolicy:'no-referrer'};
function safeClip(url){
 try{
  const u=new URL(url);
  return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&
   /(^|\.)(freesound\.org|wikimedia\.org|jamendo\.com|openverse\.org|archive\.org|ccmixter\.org)$/.test(u.hostname)?u.href:'';
 }catch{return ''}
}
// Freesound requires every term by default. Keep the exact query first, then
// remove nonessential descriptors or try a conservative synonym on a miss.
const aliases=[
 [/\bdoor ?bell\b/,'doorbell','door bell'],[/\bknock(?:ing)?\b/,'door knock','knock'],
 [/\bfootsteps?\b/,'footsteps','walking'],[/\bheartbeat\b/,'heartbeat','heart beat'],
 [/\bkiss(?:ing|es)?\b/,'kiss','kissing'],[/\bbreath(?:e|ing|s)?\b/,'breathing','breath'],
 [/\bsigh(?:ing)?\b/,'sigh','sighing'],[/\blaugh(?:ing|ter)?\b/,'laugh','laughter'],
 [/\bnotification\b/,'notification','message alert'],[/\bzipper\b/,'zipper','clothes zip'],
 [/\b(?:keyboard|typing)\b/,'keyboard typing','typing'],[/\bpage(?:s)?\b.*\b(?:flip|turn|turning|flipping)\b/,'page turn','page flip'],
 [/\b(?:glass|cup)s?\b.*\b(?:clink|clinking)\b/,'glass clink','clink'],
 [/\b(?:pouring|pour)\b/,'pouring','liquid pour'],[/\b(?:bedsheets?|bedding)\b/,'sheets rustle','bed sheets'],
 [/\b(?:unlock|locking|door lock)\b/,'door lock','unlock'],
 [/\bdoor\b.*\b(?:open|opening)\b/,'door open','door opening'],
 [/\bdoor\b.*\b(?:close|closing|shut)\b/,'door close','door closing'],
 [/\b(?:fabric|cloth(?:es|ing)?)\b/,'cloth rustle','fabric'],
 [/\brain(?:fall)?\b/,'rain','rainfall'],[/\bthunder\b/,'thunder','thunderstorm'],
 [/\b(?:ocean|waves)\b/,'ocean waves','waves'],[/\bfireplace\b/,'fireplace','fire crackle']
];
export function searchTerms(query){
 const q=queryText(query).toLowerCase().replace(/[ -]+/g,' ').trim();
 if(!q)return [];
 const core=q.split(' ').filter(t=>!/^(?:a|the|of|in|on|with|and|sound|sounds|effect|effects|sfx|foley|recording|realistic|single|short|soft|gently|gentle|quiet|distant|loud|slow|fast|ambient|ambience|background|loop|indoor|outdoor|human)$/.test(t)).join(' ');
 const alt=aliases.find(([re])=>re.test(q))?.slice(1)||[];
 return [...new Set([q,core,...alt].filter(Boolean))].slice(0,3);
}
// A failed web cue can only be replaced by the same event, never by
// arbitrary audio from the same channel. Prefer a user's matching recording.
const replacements={
 fx:[
   ['knock',/\bknock(?:ing)?\b.*\bdoor\b|\bdoor\b.*\bknock(?:ing)?\b|^knock$/,/敲门|叩门/],
   ['doorOpen_1',/\bdoor\b.*\bopen(?:ing)?\b|\bopen(?:ing)?\b.*\bdoor\b/,/开门|推门/],
   ['doorClose_1',/\bdoor\b.*\b(?:close|closing|shut)\b|\b(?:close|closing|shut)\b.*\bdoor\b/,/关门/],
   ['lock',/\b(?:door lock|unlock door|unlocking door)\b/,/门锁|上锁/],
   ['walk',/\bfootsteps?\b/,/脚步/],['thunder',/\bthunder\b/,/雷声|打雷/],
   ['ping',/\b(?:notification|message alert)\b/,/提示音|消息/],
   ['bookFlip1',/\b(?:page turn|page flip|turning pages?|flipping pages?)\b/,/翻页|翻书/],
   ['cloth2',/\b(?:bedding|bed sheets?|bedsheets?)\b/,/被褥|被子|床单/],
   ['cloth1',/\b(?:cloth|clothes|fabric|clothing)\b.*\brustl|\brustl\w*.*\b(?:cloth|fabric)\b/,/衣料|布料/],
   [null,/\bkiss(?:ing|es)?\b/,/亲吻|接吻|吻声/],[null,/\b(?:breathing|breath)\b/,/呼吸声|呼吸/],
   [null,/\bheartbeat\b/,/心跳/],[null,/\bdoor ?bell\b/,/门铃/],[null,/\bzipper\b/,/拉链/],
   [null,/\b(?:keyboard|typing)\b/,/键盘|打字/],[null,/\bsigh(?:ing)?\b/,/叹气|叹息/]
 ],
 ambient:[
   ['window',/\brain(?:fall)?\b.*\bwindow\b|\bwindow\b.*\brain\b/,/窗.*雨|雨.*窗/],
   ['rain',/\brain(?:fall)?\b/,/雨声|下雨/],['waves',/\b(?:ocean waves|sea waves|waves)\b/,/海浪|浪声/],
   ['forest',/\bforest\b/,/森林|树林/],['wind',/\bwind\b/,/风声/],
   ['birds',/\b(?:birds?|birdsong)\b/,/鸟叫|鸟鸣/],['crickets',/\bcrickets?\b/,/虫鸣|蟋蟀/],
   ['fire',/\b(?:fireplace|campfire)\b/,/篝火|壁炉/],['town',/\b(?:cafe|coffee shop)\b/,/咖啡/]
 ]
};
export function matchingClip(c,assets){
 const q=searchTerms(c.q)[0];
 if(!q||!replacements[c.kind])return null;
 const user=assets.filter(a=>a.kind===c.kind&&!a.builtin);
 const exact=user.find(a=>a.name.toLowerCase().replace(/^(sfx|fx|ambiance|ambient)[ _-]+/,'').replace(/[_-]+/g,' ')===q);
 if(exact)return exact;
 const match=replacements[c.kind].find(([,pattern])=>pattern.test(q));
 if(!match)return null;
 const [id,pattern,cn]=match;
 return user.find(a=>cn.test(a.name)||pattern.test(a.name.toLowerCase().replace(/[_-]+/g,' ')))||
   assets.find(a=>a.builtin&&a.kind===c.kind&&a.id===id)||
   // A generic search must not choose a gendered breath, a scream, or an intimate recording.
   assets.find(a=>a.pack&&!a.manual&&!a.explicit&&a.kind===c.kind&&cn.test(a.name)&&
     /^(键盘打字|平稳的心跳声|接吻声)$/.test(a.name))||null;
}
// Strictly equivalent offline backups for unreachable pack URLs. Direct auditions still report the error.
function packBackup(item){
 if(!item.pack||item.manual||item.explicit)return;
 const {kind,name}=item;
 const alternatives=kind==='music'?[
    [/悲伤|忧伤|伤感/,'dusk'],[/浪漫|温柔|爱恋|恋爱/,'lilac'],[/轻快|欢快|愉悦|阳光|活泼/,'sunday'],[/轻音乐|宁静|放松|舒缓/,'still']
 ]:kind==='ambient'?[
    [/雨声 · (窗户|室内)/,'window'],[/^雨声 · (大雨|小雨)$/,'rain'],[/海浪/,'waves'],[/咖啡馆/,'town'],
    [/森林/,'forest'],[/鸟鸣/,'birds'],[/蟋蟀/,'crickets']
 ]:[
    [/敲门声/,'knock'],[/纯雷声|惊雷/,'thunder'],[/^脚步/,'walk'],[/^翻书$/,'bookFlip1']
 ];
 const id=alternatives.find(([re])=>re.test(name))?.[1];
 return catalogue.find(v=>v.id===id&&v.kind===kind);
}
const badTag=/\b(speech|talking|narration|voiceover|voice-over|dialogue|spoken|lyrics|vocal|choir|singing|humming|rapper)\b/;
export async function search(kind,query,cfg,signal,manual=false){
 const q=queryText(query);
 if(!q)throw Error('请输入简短的英文搜索词');
 const fs=!!cfg.fs;
 const [lo,hi]=kind==='fx'?[.08,18]:kind==='music'?[12,240]:[3,150];
 const url=new URL(fs?'https://freesound.org/apiv2/search/':'https://api.openverse.org/v1/audio/');
 const sensitive=!!cfg.intimate&&kind==='fx';
 const term=kind==='music'&&!/instrumental/i.test(q)?q+' instrumental':q;
 url.search=new URLSearchParams(fs?{query:term,filter:'license:"Creative Commons 0" duration:['+lo+' TO '+hi+']',
   fields:'id,name,username,duration,license,previews,tags,description,url,avg_rating,num_ratings,is_explicit',page_size:'30'}
  :{q:term,license:'cc0',...(sensitive?{mature:'true'}:{}),category:kind==='music'?'music':'sound_effect',page_size:'30'});
 const provider=fs?'Freesound':'Openverse';
 let rsp;
 try{
   rsp=await fetch(url,{...opt,signal:AbortSignal.any([signal,AbortSignal.timeout(11000)]),headers:fs?{Authorization:'Token '+cfg.fs}:{}});
 }catch(e){
   signal.throwIfAborted();
   throw Error(provider+(e.name==='TimeoutError'?' 搜索超时':' 无法连接，请检查网络或跨域限制'));
 }
 if(fs&&[401,403].includes(rsp.status))throw Error('Freesound 密钥无效或无权限，请填写 Client secret/Api key');
 if(rsp.status===429)throw Error(provider+' 请求过于频繁，请稍后再试');
 if(!rsp.ok)throw Error(provider+' 返回 HTTP '+rsp.status);
 const list=(await rsp.json()).results||[];
 return list.flatMap(v=>{
   if(fs?!/^(?:https?:\/\/(?:www\.)?creativecommons\.org\/publicdomain\/zero\/1\.0(?:\/.*)?|Creative Commons 0|CC0)$/i.test(v.license):v.license!=='cc0')return [];
   const name=String(v.name||v.title||q).slice(0,120);
   const links=fs?['preview-hq-mp3','preview-hq-ogg','preview-lq-mp3'].map(k=>safeClip(v.previews?.[k])).filter(Boolean):[safeClip(v.url)];
   const [link,alternate]=links;
   const duration=Number(v.duration)/(fs?1:1000);
   const words=(name+' '+(v.tags||[]).map(t=>t.name||t).join(' ')+' '+(v.description||'')).toLowerCase();
   const source=provider;
   const ref=source+'/'+v.id;
   if(!link||!Number.isFinite(duration)||duration<lo||duration>hi||cfg.hidden?.includes(ref))return [];
   const explicit=!!(v.is_explicit||v.mature||/\b(nsfw|erotic|sexual|moaning)\b/.test(words));
   if(explicit&&!sensitive)return [];
   if(!manual&&(badTag.test(words)||v.num_ratings>=3&&v.avg_rating<2.5))return [];
   const match=q.toLowerCase().split(' ').filter(t=>words.includes(t)).length;
   return [{kind,name,link,alternate,source,ref,explicit,duration,credit:String(v.username||v.creator||''),
     homepage:safeClip(v.url&&fs?v.url:v.foreign_landing_url),score:match*3+(Number(v.avg_rating)||0)*.22+(kind!=='fx'&&words.includes('loop')?1:0)}];
 }).sort((a,b)=>b.score-a.score);
}
export function measure(buffer,kind) {
 const data=buffer.getChannelData(0);
 let sq=0,count=0,clip=0,peak=0,first=-1;
 const stride=Math.max(1,Math.floor(data.length/450000));
 for(let k=0;k<data.length;k+=stride){
  const a=Math.abs(data[k]);
  peak=Math.max(peak,a);sq+=a*a;count++;
  if(a>=.9999)clip++;
  if(first===-1&&a>.005)first=k;
 }
 const rms=Math.sqrt(sq/count);
 if(!Number.isFinite(rms)||rms<.00012||peak<.002)throw Error('接近静音');
 if(clip/count>.012)throw Error('削波过多');
 return {buffer,scale:Math.min(3,.87/peak,(kind==='fx'?.12:.093)/rms),offset:kind==='fx'?Math.max(0,first/buffer.sampleRate-.025):0};
}
export class Bank{
 constructor(cfg){
   this.cfg=cfg;this.db=database('gujiAudio-'+cfg.scope);this.info=[];
   this.queue=Promise.resolve();
 }
 async init(){this.info=await this.db('info','getAll');await this.prune();return this}
 get assets(){
   const allowed=i=>this.cfg.intimate||!(i.explicit||/^SFX_(?:性爱|前戏)_/i.test(i.name));
   const pack=this.cfg.packEnabled===false?[]:storyPack.filter(allowed);
   return catalogue.concat(pack,this.info.filter(i=>!i.temporary&&allowed(i)));
 }
 get size(){return this.info.reduce((s,i)=>s+(i.temporary?i.bytes:0),0)}
 async remove(id){
   await Promise.all(['clips','info'].map(k=>this.db(k,'delete',id)));
   this.info=this.info.filter(i=>i.id!==id);
 }
 async prune(all=false){
   const old=this.info.filter(i=>i.temporary).sort((a,b)=>a.used-b.used);
   const cutoff=Date.now()-7*86400000;
   for(const i of old){
    if(!all&&this.size<=this.cfg.mb*mb&&i.used>=cutoff)break;
    await this.remove(i.id);
   }
 }
 async add(item,bytes,id='u'+hash(item.name+Date.now()+Math.random()),temporary=false){
   const meta={...item,id,temporary,bytes:bytes.byteLength,used:Date.now()};
   await this.db('clips','put',bytes,id);
   try{await this.db('info','put',meta,id)}catch(e){await this.db('clips','delete',id);throw e}
   this.info=this.info.filter(i=>i.id!==id).concat(meta);
   if(temporary)await this.prune();
   return meta;
 }
 async edit(id,name,kind){
   const old=this.info.find(v=>v.id===id&&!v.temporary);
   if(!old||!name.trim())throw Error('请填写素材名称');
   if(!['music','ambient','fx'].includes(kind))throw Error('请选择素材分类');
   if(old.explicit&&kind!=='fx')throw Error('带成人标记的动作音不能改为配乐或环境声');
   const item={...old,name:name.trim().slice(0,90),kind};
   await this.db('info','put',item,id);
   this.info=this.info.map(v=>v.id===id?item:v);
   return item;
 }
 async getScore(id){
   return (await this.db('plans','get',id))?.cues;
 }
 async saveScore(id,cues){
   await this.db('plans','put',{id,cues,when:Date.now()},id);
   const rows=(await this.db('plans','getAll')).filter(r=>!r.id.startsWith('edit:'));
   if(rows.length>240)for(const rec of rows.sort((a,b)=>a.when-b.when).slice(0,-200))await this.db('plans','delete',rec.id);
 }
 async planKeys(){return this.db('plans','getAllKeys')}
 async removePlan(id){return this.db('plans','delete',id)}
 async clearPlans(prefix=''){
   const keys=await this.planKeys();
   for(const key of keys)if(prefix?key.startsWith(prefix):!key.startsWith('edit:'))await this.removePlan(key);
 }
 // Only the fixed catalogue supplies URLs. A saved plan can only refer to a known ID.
 async readPack(id,ac,signal){
   const item=packItem(id);
   if(!item||this.cfg.packEnabled===false||item.explicit&&!this.cfg.intimate)throw Error('未启用这组剧情素材');
   signal.throwIfAborted();
   const key='pack-'+hash(item.url),cached=this.info.find(v=>v.id===key);
   let bytes=cached&&await this.db('clips','get',key).catch(()=>null);
   const decode=async data=>{
     // Decode long recordings at a bounded rate on mobile. Keep a single compressed copy in the cache.
     const decoder=typeof OfflineAudioContext==='function'?new OfflineAudioContext(2,1,24000):ac;
     const buffer=await decoder.decodeAudioData(data);
     signal.throwIfAborted();
     if(!(buffer.duration>0&&buffer.duration<=600))throw Error('剧情音频时长异常');
     return {...measure(buffer,item.kind),item,source:'内置剧情库'};
   };
   if(bytes){
     try{
       const clip=await decode(bytes);
       cached.used=Date.now();this.db('info','put',cached,key).catch(()=>{});
       return clip;
     }catch{signal.throwIfAborted();await this.remove(key).catch(()=>{})}
   }
   signal.throwIfAborted();
   try{
     const res=await fetch(item.url,{...opt,signal:AbortSignal.any([signal,AbortSignal.timeout(24000)])});
     if(!res.ok)throw Error('剧情音源 HTTP '+res.status);
     if(Number(res.headers.get('Content-Length'))>24*mb)throw Error('音频过大');
     bytes=await res.arrayBuffer();
   }catch(e){
     signal.throwIfAborted();
     if(e.name==='TypeError')throw Error('无法访问 GitHub 剧情音源，请检查网络');
     if(e.name==='TimeoutError')throw Error('剧情音频加载超时，请重试');
     throw e;
   }
   signal.throwIfAborted();
   if(!bytes.byteLength||bytes.byteLength>24*mb)throw Error('剧情音频大小异常');
   const keep=bytes.byteLength<=this.cfg.mb*mb;
   const clip=await decode(keep?bytes.slice(0):bytes);
   if(keep)await this.add({pack:true,explicit:item.explicit},bytes,key,true).catch(()=>{});
   signal.throwIfAborted();
   return clip;
 }
 async read(item,ac,signal,keep=false){
   if(item.pack)return this.readPack(item.id,ac,signal);
   let bytes;
   if(typeof item.read==='function')bytes=await item.read();
   else if(item.builtin||(!item.id&&item.link)){
    const builtin=new URL('./audio/'+item.id+'.mp3',import.meta.url);
    const url=item.builtin?builtin:safeClip(item.link);
    if(!url)throw Error('音源不可用');
    const r=await fetch(url,{...opt,credentials:item.builtin?'same-origin':'omit',signal:AbortSignal.any([signal,AbortSignal.timeout(16500)])});
    if(!r.ok)throw Error('音频请求失败 '+r.status);
    if(Number(r.headers.get('Content-Length'))>24*mb)throw Error('音频过大');
    bytes=await r.arrayBuffer();
   }else bytes=await this.db('clips','get',item.id);
   if(!bytes||bytes.byteLength>24*mb)throw Error('请选择 24 MB 以内的音频');
   signal.throwIfAborted();
   const buffer=await ac.decodeAudioData(keep?bytes.slice(0):bytes);
   signal.throwIfAborted();
   checkLength(item.kind,buffer.duration);
   return {...measure(buffer,item.kind),item,...(keep?{bytes}:{})};
 }
 // Canceled stories must not use up future request slots.
 async pace(signal){
   const slot=this.queue.then(async()=>{
     signal.throwIfAborted();
     const delay=(this.nextSearch||0)-Date.now();
     if(delay>0)await new Promise(done=>{
       const finish=()=>{clearTimeout(timer);signal.removeEventListener('abort',finish);done()};
       const timer=setTimeout(finish,delay);
       signal.addEventListener('abort',finish,{once:true});
     });
     signal.throwIfAborted();
     this.nextSearch=Date.now()+(this.cfg.fs?1060:1750);
   });
   this.queue=slot.catch(()=>{});
   return slot;
 }
 async resolve(c,ac,signal,urgent=false){
   if(c.id!=='net'){
    const item=c.id===auditionTrack.id&&c.kind==='music'?auditionTrack:this.assets.find(v=>v.id===c.id&&v.kind===c.kind);
    if(!item)throw Error('素材已移除');
    const backup=packBackup(item);
    if(!backup)return this.read(item,ac,signal);
    try{return await this.read(item,ac,signal)}
    catch(e){
      signal.throwIfAborted();
      const clip=await this.read(backup,ac,signal);
      return {...clip,fallback:e.message};
    }
   }
   if(!this.cfg.net||!c.q||c.kind==='music')throw Error('在线选音已关闭');
   const local=matchingClip(c,this.assets);
   if(local&&(!local.builtin||local.pack)){
     try{return await this.read(local,ac,signal)}catch{signal.throwIfAborted()}
   }
   // Leave time to decode a matching built-in before the opening cue.
   const budget=urgent&&local?.builtin&&!local.pack?AbortSignal.timeout(3800):null;
   try{return await this.remote(c,ac,budget?AbortSignal.any([signal,budget]):signal)}
   catch(e){
     signal.throwIfAborted();
     if(!local?.builtin||local.pack)throw e;
     const clip=await this.read(local,ac,signal);
     return {...clip,fallback:budget?.aborted?'在线加载较慢':e.message};
   }
 }
 async remote(c,ac,signal){
   const id='temp-'+hash(c.kind+'|'+c.q+'|'+!!this.cfg.fs+'|'+!!this.cfg.intimate);
   const cached=this.info.find(v=>v.id===id);
   if(cached&&!this.cfg.hidden.includes(cached.ref)){
     try{
       const clip=await this.read(cached,ac,signal);
       cached.used=Date.now();this.db('info','put',cached,id).catch(()=>{});
       return clip;
     }catch{signal.throwIfAborted();await this.remove(id)}
   }
   const tried=new Set();
   let failure='';
   for(const q of searchTerms(c.q)){
     await this.pace(signal);
     const options=await search(c.kind,q,this.cfg,signal);
     for(const item of options){
       if(tried.has(item.ref))continue;
       tried.add(item.ref);
       for(const link of new Set([item.link,item.alternate].filter(Boolean))){
         try{
           const clip=await this.read({...item,link},ac,signal,true);
           if(this.cfg.mb>0)await this.add(clip.item,clip.bytes,id,true).catch(()=>{});
           delete clip.bytes;
           return clip;
         }catch(e){
           signal.throwIfAborted();
           failure=e.name==='TypeError'?'音源无法访问或跨域受限':e.name==='EncodingError'?'浏览器无法解码':e.name==='TimeoutError'?'音频加载超时':e.message;
         }
       }
       if(tried.size>=3)break;
     }
     if(tried.size>=3)break;
   }
   throw Error(failure||'没有匹配的 CC0 音效');
 }
}
