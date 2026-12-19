import {excerpt,checkTransient} from './excerpt.js';
import {selection,selectedBuffer,waveBytes} from './trim.js';
import {fitScore,bestLocal,soundKey,oneClap} from './fit.js';
import {normalize,groupOf,channelName,fetchAudio,publicLink,category,combinedGroup,legacyGroup,kissSound} from './assets.js';
import {checkLength} from './importer.js';
import {hash,queryText} from './score.js';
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
 [/\bchildren\b.*\b(chatter|talking|murmur)\b/,'children talking','kids classroom'],
 [/\bchildren\b.*\bcheer/,'kids cheering','children cheer'],
 [/\b(single clap|hand clap)\b/,'hand clap','clap'],
 [/\b(door creak|creaking door)\b/,'creaking door','door squeak'],
 [/\b(jacket pat|coat rustle|cloth rustle)\b/,'clothing movement','fabric rustle'],
 [/\bhands? pockets?\b/,'pocket clothing','clothes rustle'],
 [/\b(shoe scuff|shoe skid)\b/,'shoe scrape','footstep'],
 [/\bwinter wind|\bwind gust/,'wind blowing','wind'],
 [/\bpiano\b/,'piano instrumental','piano'],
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
 if(oneClap(q))return [...new Set([q,'single clap','solo clap','hand clap'])];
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
   [null,/\b(?:single|solo|hand) clap\b/,/拍手|击掌/],[null,/\bapplause\b/,/鼓掌|掌声/],
   [null,/\bdoor creak\b/,/门.*(?:吱|嘎|咿|轴)|(?:吱呀|嘎吱).*门/],
   [null,/\b(?:kids|children) cheering\b/,/儿童.*欢呼|孩子.*欢呼/],
   [null,/\b(?:kids|children) chatter\b/,/儿童.*交谈|孩子.*交谈/],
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
 const user=assets.filter(a=>a.kind===c.kind&&!a.manual&&!a.explicit);
 const exact=user.find(a=>a.name.toLowerCase().replace(/^(sfx|fx|ambiance|ambient)[ _-]+/,'').replace(/[_-]+/g,' ')===q);
 const match=replacements[c.kind].find(([,pattern])=>pattern.test(q));
 const options=exact?[exact]:[];
 if(match){
   const [,pattern,cn]=match;
   options.push(...user.filter(a=>a!==exact&&(cn.test(a.name)||pattern.test(a.name.toLowerCase().replace(/[_-]+/g,' ')))));
 }
 return bestLocal(c,options)||null;
}
const translated=[
 [/掌声|鼓掌/,'applause'],[/拍手|击掌/,'single clap'],[/欢呼/,'cheering'],[/交谈|聊天|嘈杂|喧闹|说话/,'chatter'],
 [/小孩|儿童|孩子/,'children'],[/门铃/,'door bell'],[/敲门/,'door knock'],[/门锁/,'door lock'],
 [/吱呀|嘎吱|门轴/,'door creak'],[/开门|推门/,'door open'],[/关门/,'door close'],[/高跟鞋/,'high heels'],
 [/脚步|走路/,'footsteps'],[/奔跑|跑步/,'running footsteps'],[/拉链/,'zipper'],[/衣料|衣服/,'cloth rustle'],
 [/口袋/,'hands pockets'],[/倒水/,'pour water'],[/键盘/,'keyboard typing'],[/翻书|翻页/,'page turn'],
 [/手机|消息提示/,'notification'],[/心跳/,'heartbeat'],[/呼吸/,'breathing'],[/接吻|亲吻/,'kiss'],
 [/窗.*雨|雨.*窗/,'rain window'],[/雨/,'rain'],[/雷/,'thunder'],[/风/,'wind'],[/海浪/,'waves'],
 [/森林/,'forest'],[/鸟叫|鸟鸣/,'birds'],[/咖啡/,'cafe'],[/街道|马路/,'street traffic'],
 [/钢琴/,'piano'],[/吉他/,'guitar'],[/小提琴/,'violin'],[/轻音乐|纯音乐/,'instrumental']
];
function manualQuery(value){
 const term=String(value||'').trim().slice(0,85);
 if(!/[\u3400-\u9fff]/.test(term))return queryText(term);
 const hit=translated.find(([re])=>re.test(term))?.[1]||(kissSound(term)?'kiss':'');
 if(!hit)return term;
 const prefix=/孩子|儿童|小孩/.test(term)&&hit!=='children'?'children ':
   /悲伤|忧伤/.test(term)?'sad ':/温柔|舒缓|轻柔/.test(term)?'soft ':/欢快|轻快/.test(term)?'happy ':'';
 return prefix+hit;
}
const noMusic=/\b(lyrics?|vocals?|choir|singing|humming|rapper|rapping|song|singalong|karaoke)\b/i;
const narration=/\b(narrat\w*|voice[ -]?over|monologue|podcast|audiobook|interview|recitation|dialogue)\b/i;
const chatter=/\b(talk\w*|speech|spoken|chatter\w*|voices?|chatting|conversation)\b/;
const people=/\b(crowd|walla|children|child|kids?|chatter|conversation|talking|murmur|cheer\w*|classroom|cafe|school|babble|people|playground|market|laughter)\b/;
function licenseLabel(v){
 const license=String(v.license||'').trim();
 const code=license.match(/creativecommons\.org\/licenses\/([\w-]+)\/([\d.]+)/i);
 if(code)return 'CC '+code[1].toUpperCase()+' '+code[2];
 if(/publicdomain\/zero|creative commons 0|^cc0$/i.test(license))return 'CC0';
 return [/^by/i.test(license)?'CC '+license.toUpperCase():license,v.license_version].filter(Boolean).join(' ')||'许可见来源';
}
const backoff=new Map();
async function commons(q,signal){
 const url=new URL('https://commons.wikimedia.org/w/api.php');
 url.search=new URLSearchParams({origin:'*',action:'query',format:'json',formatversion:2,generator:'search',
   gsrsearch:'filetype:audio '+q,gsrnamespace:6,gsrlimit:20,prop:'imageinfo',iiprop:'url|mime|size|extmetadata',
   iiextmetadatafilter:'LicenseShortName|Artist'});
 const rsp=await fetch(url,{...opt,signal:AbortSignal.any([signal,AbortSignal.timeout(8500)])});
 if(!rsp.ok)throw Error('Openverse 搜索已限流，Wikimedia HTTP '+rsp.status);
 const data=await rsp.json();
 if(data.error)throw Error('Openverse 搜索已限流，Wikimedia 暂时繁忙');
 return (data.query?.pages||[]).flatMap(page=>{
   const f=page.imageinfo?.[0],name=page.title.replace(/^File:/,'');
   if(!f||!f.mime?.startsWith('audio/')||/^(?:LL-|[a-z]{2,3}[-_](?:[a-z]{2}[-_])?|pronunciation|lingua)/i.test(name))return [];
   if(!q.toLowerCase().split(' ').some(word=>name.toLowerCase().includes(word.replace(/s$/,''))))return [];
   return [{id:page.pageid,title:name,url:f.url,foreign_landing_url:f.descriptionurl,duration:f.duration*1000,
     license:f.extmetadata?.LicenseShortName?.value,creator:f.extmetadata?.Artist?.value?.replace(/<[^>]+>/g,'').slice(0,100)}];
 });
}
export function providers(cfg){
 const list=[];
 if(cfg.useFs!==false&&cfg.fs)list.push('Freesound');
 if(cfg.useOv!==false)list.push('Openverse');
 return list;
}
export function sourceLabel(cfg){
 return providers(cfg).join(' + ')||(cfg.useFs!==false?'Freesound 缺少 Key':'在线音效库已关闭');
}
export function audioKey(item){
 // Openverse also indexes Freesound. Match the recording across encodings.
 const key=item.link?.match(/^https:\/\/cdn\.freesound\.org\/previews\/\d+\/(\d+)_/i)?.[1]
   ||item.homepage?.match(/^https:\/\/(?:www\.)?freesound\.org\/people\/[^/]+\/sounds\/(\d+)/i)?.[1];
 return key?'Freesound/'+key:item.link?'clip-'+hash(item.link):item.ref;
}
export async function searchProvider(provider,kind,query,cfg,signal,manual=false,fallback=false,intent){
 signal.throwIfAborted();
 if(!providers(cfg).includes(provider))throw Error(sourceLabel(cfg));
 // Intimacy is a library group, not a separate playback channel.
 const intimate=kind==='intimate';
 if(intimate)kind='fx';
 const q=manual?manualQuery(query):queryText(query);
 if(!q)throw Error('请输入搜索词');
 const fs=provider==='Freesound';
 const url=new URL(fs?'https://freesound.org/apiv2/search/':'https://api.openverse.org/v1/audio/');
 const sensitive=kind==='fx'&&cfg.includeTagged;
 const term=kind==='music'&&!/instrumental/i.test(q)?q+' instrumental':q;
 url.search=new URLSearchParams(fs?{query:term,
   fields:'id,name,username,duration,license,previews,tags,description,url,avg_rating,num_ratings,is_explicit',page_size:'30'}
  :{q:term,...(sensitive?{mature:'true'}:{}),page_size:'20'});

 let list;
 if((backoff.get(provider)||0)<=Date.now()){
   let rsp;
   try{
     rsp=await fetch(url,{...opt,signal:AbortSignal.any([signal,AbortSignal.timeout(11000)]),headers:fs?{Authorization:'Token '+cfg.fs}:{}});
   }catch(e){
     signal.throwIfAborted();
     throw Error(provider+(e.name==='TimeoutError'?' 搜索超时':' 无法连接，请检查网络或跨域限制'));
   }
   if(fs&&[401,403].includes(rsp.status))throw Error('Freesound 密钥无效或无权限，请填写 Client secret/Api key');
   if(rsp.status===429){
     const retry=Number(rsp.headers?.get('Retry-After'))||(fs?60:600);
     backoff.set(provider,Date.now()+Math.min(86400,retry)*1000);
   }else{
     if(!rsp.ok)throw Error(provider+' 返回 HTTP '+rsp.status);
     list=(await rsp.json()).results||[];
   }
 }
 if(!list){
   if(fs||!fallback)throw Error(provider+' 已限流');
   provider='Wikimedia';list=await commons(term,signal);
 }
 const target=intent||{q,kind};
 const terms=target.q.toLowerCase().split(/[\s-]+/).filter(Boolean);
 const candidates=list.flatMap(v=>{
   const name=String(v.name||v.title||q).slice(0,120);
   const links=fs?['preview-hq-mp3','preview-hq-ogg','preview-lq-mp3'].map(k=>safeClip(v.previews?.[k])).filter(Boolean):[safeClip(v.url)];
   const [link,alternate]=links;
   const duration=Number(v.duration)/(fs?1:1000);
   const tags=(v.tags||[]).map(t=>t.name||t).join(' ');
   const words=(name+' '+tags+' '+(v.description||'')).toLowerCase().replace(/[_-]/g,' ').replace(/\b(?:no|without) (?:lyrics|vocals|singing|speech)\b/g,'');
   const ref=provider+'/'+v.id;
   if(!link||duration>600||cfg.hidden?.includes(ref))return [];
   const explicit=!!(v.is_explicit||v.mature||/\b(nsfw|erotic|sexual|moaning)\b/.test(words));
   if(explicit&&!sensitive)return [];
   if(intimate&&!explicit&&!kissSound(words)&&!/(?:亲密|親密|亲昵|\b(?:intimate|intimacy)\b)/i.test(words))return [];
   const crowd=people.test(target.q.toLowerCase())&&kind!=='music';
   if(!manual){
     if(narration.test(words)||noMusic.test(words)||(!crowd&&chatter.test(words)))return [];
     if(kind==='music'&&((duration>0&&duration<10)||!/\b(piano|instrumental|guitar|violin|orchestral|classical|soundtrack|lofi|music)\b/.test(words)))return [];
     if(kind!=='music'&&/\b(soundtrack|guitar solo|instrumental song|melody|music loop)\b/.test(words))return [];
     if(provider==='Wikimedia'&&/\b(screaming|horror|monster|growl)\b/.test(words)&&!/\b(screaming|horror|monster|growl)\b/.test(q))return [];
   }
   const title=name.toLowerCase().replace(/[_-]/g,' ');
   const fit=manual?0:fitScore(target,{name,tags,duration});
   if(!Number.isFinite(fit))return [];
   const main=new Set(title.split(/[^a-z0-9]+/)),meta=new Set(words.split(/[^a-z0-9]+/));
   const match=terms.reduce((n,t)=>n+(main.has(t)?4:meta.has(t)?2:0),0);
   const score=fit+match+(Number(v.avg_rating)||0)*.22+(kind!=='fx'&&words.includes('loop')?1:0)
      +(title.includes(target.q.toLowerCase())?2:0)+(kind==='music'&&/instrumental|solo piano/.test(words)?2:0)
      -(crowd&&/english|russian|german|french|spanish|intelligible|conversation/.test(words)?2:0)
      -(kind==='fx'&&duration>60?.5:0)-(v.num_ratings>=3&&v.avg_rating<2.5?4:0);
   return [{kind,name,link,alternate,source:provider,ref,explicit,...(intimate?{group:combinedGroup}:{}),
     ...(kind==='fx'&&kissSound(tags)?{kiss:true}:{}),...(intent&&fit<0?{weak:true}:{}),duration:duration>0?duration:0,
     credit:String(v.username||v.creator||''),license:licenseLabel(v),homepage:safeClip(v.url&&fs?v.url:v.foreign_landing_url),score}];
 });
 return candidates.sort((a,b)=>b.score-a.score);
}
function mergeSounds(items,cfg){
 const unique=new Map();
 for(const item of items){
   const key=audioKey(item);
   if(cfg.hidden?.includes(key))continue;
   const prior=unique.get(key);
   if(!prior||item.score>prior.score||(item.score===prior.score&&item.source==='Freesound'))unique.set(key,item);
 }
 return [...unique.values()].sort((a,b)=>b.score-a.score);
}
// Launch both lookups together. A slow provider cannot hold up an early cue.
// Keep the other response available if the first set of recordings fails.
async function* batches(kind,query,cfg,signal,manual=false,onStatus,intent){
 const names=providers(cfg);
 if(!names.length)throw Error(sourceLabel(cfg));
 const ctl=new AbortController(),request=AbortSignal.any([ctl.signal,signal]);
 const pending=new Map(),statuses=new Map();
 for(const name of names){
   const lookup=searchProvider(name,kind,query,cfg,request,manual,names.length===1,intent);
   pending.set(name,lookup.then(items=>({name,items}),error=>({name,error})));
 }
 try{
   let rows=[],succeeded=false;
   while(pending.size){
     const take=({name,items,error})=>{
       signal.throwIfAborted();pending.delete(name);
       const issue=error&&(error.message?.startsWith(name)?error.message:name+' 请求失败');
       statuses.set(name,issue|| (items?.[0]?.source==='Wikimedia'?'Openverse 已限流，Wikimedia '+items.length+' 条':name+' '+items.length+' 条'));
       if(items){succeeded=true;rows.push(...items)}
     };
     take(await Promise.race(pending.values()));
     if(rows.length&&pending.size&&!manual){
       let timer;
       try{
         const second=await Promise.race([...pending.values(),new Promise(done=>timer=setTimeout(done,250))]);
         if(second)take(second);
       }finally{clearTimeout(timer)}
     }
     const label=names.map(k=>statuses.get(k)||k+' 搜索中').join(' · ');
     const group=mergeSounds(rows,cfg);
     onStatus?.(label,group);
     // A weak result from the fastest site should not preempt a precise
     // result still in flight. No extra provider request is made.
     if(intent&&pending.size&&group.length&&group.every(v=>v.weak))continue;
     if(group.length)yield group;
     if(!manual)rows=[];
   }
   if(!succeeded)throw Error([...statuses.values()].join(' · '));
 }finally{ctl.abort()}
}
export async function search(kind,query,cfg,signal,manual=false,onStatus){
 let result=[];
 for await(const items of batches(kind,query,cfg,signal,manual,onStatus)){
   result=mergeSounds(result.concat(items),cfg);
 }
 return result;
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
 async init(previousSwitch){
   const stored=await this.db('info','getAll');
   this.info=stored.map(i=>i.temporary?i:normalize(i));
   const disabled=new Set(this.cfg.disabledGroups||[]);
   // A recording moved out of a muted default group must not turn itself on.
   for(const [i,row] of stored.entries()){
     if(row.temporary||this.info[i].group!==combinedGroup||category(row.group||'')===combinedGroup)continue;
     const old=row.group||'日常 · 音效列表';
     if(disabled.has(old)||(!row.group&&disabled.has(channelName(row))))this.info[i].muted=true;
     await this.db('info','put',this.info[i],row.id);
   }
   if(disabled.delete('环境声'))disabled.add('环境音');
   const aliases=[...disabled].filter(g=>category(g)!==g);
   if(previousSwitch===false||aliases.length){
     const merged=stored.filter(i=>!i.temporary&&category(legacyGroup(i))===combinedGroup);
     const off=merged.filter(i=>previousSwitch===false||disabled.has(legacyGroup(i)));
     // When just one old section was off, preserve that choice per clip.
     if(merged.length&&off.length===merged.length)disabled.add(combinedGroup);
     else for(const item of off)if(!item.muted)await this.mute(item.id,true);
     if(previousSwitch===false)for(const item of this.visible){
       if(item.explicit&&!item.muted&&groupOf(item)!==combinedGroup)await this.mute(item.id,true);
     }
     for(const g of aliases)disabled.delete(g);
   }
   // Carry over switches that used to cover an entire ungrouped channel.
   for(const item of this.info)if(!item.temporary&&!item.group&&disabled.has(channelName(item)))disabled.add(groupOf(item));
   for(const name of ['纯音乐','环境音','动作音']){
     if(!this.info.some(i=>i.group===name))disabled.delete(name);
   }
   this.cfg.disabledGroups=[...disabled];
   for(const row of this.info.filter(i=>i.temporary&&i.pack))await this.remove(row.id);
   await this.prune();return this;
 }
 get visible(){return this.info.filter(i=>!i.temporary)}
 get assets(){return this.visible.filter(i=>!i.muted&&!this.cfg.disabledGroups?.includes(groupOf(i)))}
 get includeTagged(){return !this.cfg.disabledGroups?.includes(combinedGroup)}
 async link(item){
   const url=publicLink(item.url),id='ref-'+hash(url);
   const old=this.info.find(i=>i.url===url)||this.info.find(i=>i.url&&item.sourceDigest&&i.sourceDigest===item.sourceDigest);
   if(!old&&this.info.some(i=>i.id===id))throw Error('链接已编辑，请检查原条目');
   const entry=normalize({...item,id:old?.id||id,url,temporary:false,used:Date.now(),bytes:0});
   if(old){
     entry.keys=[...new Set([...(old.keys||[]),...(entry.keys||[])])];
     if(!entry.group&&old.group)entry.group=old.group;
     if(old.edited)Object.assign(entry,{name:old.name,kind:old.kind,group:old.group,url:old.url,edited:true});
     entry.muted=!!old.muted;entry.explicit=old.explicit||entry.explicit;
   }
   await this.db('info','put',entry,entry.id);
   this.info=this.info.filter(i=>i.id!==entry.id).concat(entry);
   return !old;
 }
 get size(){return this.info.reduce((s,i)=>s+(i.temporary?i.bytes:0),0)}
 async remove(id){
   const item=this.info.find(i=>i.id===id);
   if(item?.url)for(const cache of this.info.filter(i=>i.temporary&&i.forUrl===item.url))await this.remove(cache.id);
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
   const meta={...(temporary?item:normalize(item)),id,temporary,bytes:bytes.byteLength,used:Date.now()};
   await this.db('clips','put',bytes,id);
   try{await this.db('info','put',meta,id)}catch(e){await this.db('clips','delete',id);throw e}
   this.info=this.info.filter(i=>i.id!==id).concat(meta);
   if(temporary)await this.prune();
   return meta;
 }
 async saveSelection(clip,range,name){
   const {item,buffer,bytes}=clip;
   const bounds=selection(buffer,range.start,range.end);
   const {start,end,duration}=bounds;
   const same=this.visible.find(i=>i.trim&&audioKey(i)===audioKey(item)&&i.trim.start===start&&i.trim.end===end);
   if(same)throw Error('已收录相同选段 · '+same.name);
   const wave=waveBytes(buffer,bounds);
   const trim={start,end,fromSource:!wave,scale:clip.scale};
   const keys=[...new Set([...(item.keys||[]),item.name])];
   return this.add({...item,name,keys,duration,trim},wave||bytes);
 }
 async regroup(labels,onlyMissing=false){
   // Only update metadata, never download, replace or remove any recordings.
   let count=0,matched=0;
   const disabled=new Set(this.cfg.disabledGroups||[]);
   const known=new Set(this.info.filter(i=>!i.temporary).map(groupOf));
   for(const item of this.info){
     if(item.temporary||item.edited||onlyMissing&&item.group)continue;
     const tag=[...(item.keys||[]),item.name].map(k=>labels.get(k.trim())).find(Boolean);
     if(!tag)continue;
     matched++;
     if(item.group===tag.group&&(!tag.pace||item.pace===tag.pace))continue;
     const old=groupOf(item);
     const next={...item,group:tag.group,...(tag.pace?{pace:tag.pace}:{}),...(tag.muted&&item.muted==null?{muted:true}:{})};
     await this.db('info','put',next,item.id);
     if(!known.has(tag.group)&&(!tag.enabled||disabled.has(old)))disabled.add(tag.group);
     Object.assign(item,next);count++;
   }
   this.cfg.disabledGroups=[...disabled];
   return {matched,count};
 }
 async mute(id,muted){
   const old=this.info.find(i=>i.id===id&&!i.temporary);
   if(!old)throw Error('素材已移除');
   const next={...old,muted};
   await this.db('info','put',next,id);
   this.info=this.info.map(i=>i.id===id?next:i);
 }
 async edit(id,name,kind,group,url){
   const old=this.info.find(v=>v.id===id&&!v.temporary);
   if(!old||!name.trim())throw Error('请填写素材名称');
   if(!['music','ambient','fx'].includes(kind))throw Error('请选择素材分类');
   if(old.explicit&&kind!=='fx')throw Error('带成人标记的动作音不能改为配乐或环境音');
   const item=normalize({...old,name:name.trim().slice(0,90),kind,group:group?.trim().slice(0,48)??old.group,edited:true});
   if(old.url&&url!==undefined&&publicLink(url)!==old.url){
     const link=publicLink(url);
     if(this.info.some(i=>i.url===link))throw Error('该链接已在素材库里');
     item.url=link;delete item.duration;delete item.sourceDigest;
   }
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
 async readLink(ref,ac,signal){
   const item=this.visible.find(i=>i.id===ref.id&&i.url===ref.url);
   if(!item)throw Error('链接已移除或停用');
   const key='cache-'+hash(item.url),cached=this.info.find(i=>i.id===key&&i.forUrl===item.url);
   let bytes=cached&&await this.db('clips','get',key).catch(()=>null);
   const decode=async data=>{
     const decoder=typeof OfflineAudioContext==='function'?new OfflineAudioContext(2,1,24000):ac;
     const buffer=await decoder.decodeAudioData(data);
     signal.throwIfAborted();checkLength(item.kind,buffer.duration);
     return {...measure(buffer,item.kind),item,source:'导入链接'};
   };
   if(bytes){
     try{return await decode(bytes)}catch{signal.throwIfAborted();await this.remove(key).catch(()=>{})}
   }
   signal.throwIfAborted();
   try{bytes=await fetchAudio(item.url,signal)}
   catch(e){
     signal.throwIfAborted();
     if(e.name==='TypeError')throw Error('音源无法访问或跨域受限，可在编辑里换链接');
     if(e.name==='TimeoutError')throw Error('音频加载超时，请重试');
     throw e;
   }
   const keep=bytes.byteLength<=this.cfg.mb*mb;
   const clip=await decode(keep?bytes.slice(0):bytes);
   if(keep)await this.add({forUrl:item.url,explicit:item.explicit},bytes,key,true).catch(()=>{});
   signal.throwIfAborted();
   return clip;
 }
 async read(item,ac,signal,keep=false,reuse=null){
   if(item.url)return this.readLink(item,ac,signal);
   let bytes;
   if(reuse)bytes=reuse;
   else if(typeof item.read==='function')bytes=await item.read();
   else if(!item.id&&item.link){
    const url=safeClip(item.link);
    if(!url)throw Error('音源不可用');
    const r=await fetch(url,{...opt,signal:AbortSignal.any([signal,AbortSignal.timeout(16500)])});
    if(!r.ok)throw Error('音频请求失败 '+r.status);
    if(Number(r.headers.get('Content-Length'))>24*mb)throw Error('音频过大');
    bytes=await r.arrayBuffer();
   }else bytes=await this.db('clips','get',item.id);
   if(!bytes||bytes.byteLength>24*mb)throw Error('请选择 24 MB 以内的音频');
   signal.throwIfAborted();
   const decoder=(item.duration>30||bytes.byteLength>1000000)&&typeof OfflineAudioContext==='function'?new OfflineAudioContext(2,1,item.kind==='fx'?16000:24000):ac;
   let buffer=await decoder.decodeAudioData(keep?bytes.slice(0):bytes);
   signal.throwIfAborted();
   if(item.trim?.fromSource){
     const {start,end}=item.trim;
     buffer=selectedBuffer(buffer,selection(buffer,start,Math.min(end,buffer.duration)),ac);
   }
   checkLength(item.kind,buffer.duration);
   // A hand-picked quiet passage must retain its preview level and lead-in.
   const clip=item.trim?{buffer,scale:item.trim.scale,offset:0}:measure(buffer,item.kind);
   return {...clip,item,...(keep?{bytes}:{})};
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
     this.nextSearch=Date.now()+(providers(this.cfg).includes('Freesound')?1060:1750);
   });
   this.queue=slot.catch(()=>{});
   return slot;
 }
 async resolve(c,ac,signal,urgent=false){
   const clip=await this.resolveFull(c,ac,signal,urgent);
   signal.throwIfAborted();
   return excerpt(clip.replacement||c,clip,ac);
 }
 async resolveFull(c,ac,signal,urgent=false){
   if(c.id!=='net'){
    const item=this.assets.find(v=>v.id===c.id&&v.kind===c.kind);
    if(!item)throw Error('素材已移除');
    try{return await this.read(item,ac,signal)}
    catch(error){
      signal.throwIfAborted();
      // Only a validated generic query can go to a provider. Never send a
      // filename, URL or text from the story as the replacement query.
      const q=queryText(c.backup);
      if(!this.cfg.net||!q||!providers(this.cfg).length)throw error;
      const replacement={...c,id:'net',q};
      try{return {...await this.remote(replacement,ac,signal),replacement,fallback:true}}
      catch(e){
        signal.throwIfAborted();
        throw Error(error.message+' · 联网替补失败 · '+e.message);
      }
    }
   }
   if(!this.cfg.net||!c.q)throw Error('在线选音已关闭');
   const local=matchingClip(c,this.assets);
   const precise=local&&fitScore(c,local)>=0&&(local.name.toLowerCase()===c.q.toLowerCase()||/^(?:door knock|knock|footsteps|door open|door close|rain|rain window|thunder)$/i.test(c.q));
   if(precise){
     try{return await this.read(local,ac,signal)}catch{signal.throwIfAborted()}
   }
   try{return await this.remote(c,ac,signal)}
   catch(e){
     signal.throwIfAborted();
     if(!local||precise)throw e;
     return {...await this.read(local,ac,signal),fallback:true};
   }
 }
 async remote(c,ac,signal){
   const active=providers(this.cfg);
   if(!active.length)throw Error(sourceLabel(this.cfg));
   const includeTagged=this.includeTagged;
   // A cached or re-indexed copy must respect a whole recording's switch.
   // A trimmed excerpt has its own switch and does not mute the source.
   const blocked=new Set(this.cfg.hidden);
   const disabled=item=>this.cfg.disabledGroups?.includes(groupOf(item));
   for(const item of this.visible){
     if(item.trim||(!item.ref&&!item.link)||(!item.muted&&!disabled(item)))continue;
     if(item.ref)blocked.add(item.ref);
     blocked.add(audioKey(item));
   }
   const allowed=item=>!blocked.has(item.ref)&&!blocked.has(audioKey(item))&&!disabled(item);
   const id='temp-'+hash('fit1|'+soundKey(c)+'|'+active.join('+')+'|'+includeTagged);
   const cached=this.info.find(v=>v.id===id);
   if(cached&&allowed(cached)){
     try{
       const clip=await this.read(cached,ac,signal);
       if(!checkTransient(c,clip))throw Error('未找到清晰的单次声音');
       cached.used=Date.now();this.db('info','put',cached,id).catch(()=>{});
       return clip;
     }catch{signal.throwIfAborted();await this.remove(id)}
   }
   const tried=new Set();
   let failure='';
   for(const q of searchTerms(c.q)){
     await this.pace(signal);
     for await(const options of batches(c.kind,q,{...this.cfg,includeTagged},signal,false,undefined,c)){
       // Preserve original provider order among equally suitable recordings.
       for(const item of options.sort((a,b)=>Number(!!a.weak)-Number(!!b.weak))){
         if(!allowed(item)||tried.has(audioKey(item)))continue;
         tried.add(audioKey(item));
         for(const link of new Set([item.link,item.alternate].filter(Boolean))){
           try{
             const clip=await this.read({...item,link},ac,signal,true);
             if(!checkTransient(c,clip)){failure='未找到清晰的单次声音';break}
             if(this.cfg.mb>0)await this.add(clip.item,clip.bytes,id,true).catch(()=>{});
             delete clip.bytes;
             return clip;
           }catch(e){
             signal.throwIfAborted();
             failure=e.name==='TypeError'?'音源无法访问或跨域受限':e.name==='EncodingError'?'浏览器无法解码':e.name==='TimeoutError'?'音频加载超时':e.message;
           }
         }
         if(tried.size>=10)break;
       }
       if(tried.size>=10)break;
     }
     if(tried.size>=10)break;
   }
   throw Error(failure||'没有匹配的录音');
 }
}
