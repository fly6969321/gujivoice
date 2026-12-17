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
const badTag=/\b(speech|talking|narration|voiceover|voice-over|dialogue|spoken|lyrics|vocal|choir|singing|humming|rapper)\b/;
export async function search(kind,query,cfg,signal,manual=false){
 const q=queryText(query);
 if(!q)throw Error('请输入简短的英文搜索词');
 const fs=!!cfg.fs;
 const [lo,hi]=kind==='fx'?[.10,12]:kind==='music'?[12,240]:[4,90];
 const url=new URL(fs?'https://freesound.org/apiv2/search/':'https://api.openverse.org/v1/audio/');
 const sensitive=!!cfg.intimate&&kind==='fx';
 const term=kind==='music'&&!/instrumental/i.test(q)?q+' instrumental':q;
 url.search=new URLSearchParams(fs?{query:term,filter:'license:"Creative Commons 0" duration:['+lo+' TO '+hi+']',
   fields:'id,name,username,duration,license,previews,tags,description,url,avg_rating,num_ratings,is_explicit',page_size:'18'}
  :{q:term,license:'cc0',...(sensitive?{mature:'true'}:{}),category:kind==='music'?'music':'sound_effect',page_size:'18'});
 const rsp=await fetch(url,{...opt,signal:AbortSignal.any([signal,AbortSignal.timeout(11000)]),headers:fs?{Authorization:'Token '+cfg.fs}:{}});
 if(fs&&[401,403].includes(rsp.status))throw Error('Freesound 密钥无效或无权限，请填写 Client secret/Api key');
 if(rsp.status===429)throw Error((fs?'Freesound':'Openverse')+' 请求过于频繁，请稍后再试');
 if(!rsp.ok)throw Error((fs?'Freesound':'Openverse')+' 返回 HTTP '+rsp.status);
 const list=(await rsp.json()).results||[];
 return list.flatMap(v=>{
   if(fs?!/creativecommons.org\/publicdomain\/zero|Creative Commons 0/i.test(v.license):v.license!=='cc0')return [];
   const name=String(v.name||v.title||q).slice(0,120);
   const link=safeClip(fs?(v.previews?.['preview-hq-mp3']||v.previews?.['preview-lq-mp3']):v.url);
   const duration=Number(v.duration)/(fs?1:1000);
   const words=(name+' '+(v.tags||[]).map(t=>t.name||t).join(' ')+' '+(v.description||'')).toLowerCase();
   const source=fs?'Freesound':'Openverse';
   const ref=source+'/'+v.id;
   if(!link||!Number.isFinite(duration)||duration<lo||duration>hi||cfg.hidden.includes(ref))return [];
   const explicit=!!(v.is_explicit||v.mature||/\b(nsfw|erotic|sexual|moaning)\b/.test(words));
   if(explicit&&!sensitive)return [];
   if(!manual&&(badTag.test(words)||v.num_ratings>=3&&v.avg_rating<2.5))return [];
   const match=q.toLowerCase().split(' ').filter(t=>words.includes(t)).length;
   return [{kind,name,link,source,ref,explicit,duration,credit:String(v.username||v.creator||''),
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
 get assets(){return catalogue.concat(this.info.filter(i=>!i.temporary&&(!i.explicit||this.cfg.intimate)))}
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
 async read(item,ac,signal,keep=false){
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
 async resolve(c,ac,signal){
   if(c.id!=='net'){
    const item=c.id===auditionTrack.id&&c.kind==='music'?auditionTrack:this.assets.find(v=>v.id===c.id&&v.kind===c.kind);
    if(!item)throw Error('素材已移除');
    return this.read(item,ac,signal);
   }
   if(!this.cfg.net||!c.q||c.kind==='music')throw Error('在线选音已关闭');
   const id='temp-'+hash(c.kind+'|'+c.q+'|'+!!this.cfg.fs+'|'+!!this.cfg.intimate);
   const cached=this.info.find(v=>v.id===id);
   if(cached&&!this.cfg.hidden.includes(cached.ref)){
     try{
       const clip=await this.read(cached,ac,signal);
       cached.used=Date.now();this.db('info','put',cached,id).catch(()=>{});
       return clip;
     }catch{signal.throwIfAborted();await this.remove(id)}
   }
   // Pace free API requests independently of the playback clock.
   const gate=this.queue;
   this.queue=gate.then(()=>new Promise(done=>setTimeout(done,this.cfg.fs?1060:1750)));
   await gate;signal.throwIfAborted();
   const options=await search(c.kind,c.q,this.cfg,signal);
   for(const item of options.slice(0,3)){
    try{
      const clip=await this.read(item,ac,signal,true);
      if(this.cfg.mb>0)await this.add(item,clip.bytes,id,true).catch(()=>{});
      delete clip.bytes;
      return clip;
    }catch{signal.throwIfAborted()}
   }
   throw Error(options.length?'音频质量或跨域检查未通过':'没有合适的 CC0 音频');
 }
}
