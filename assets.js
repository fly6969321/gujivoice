// Shared by local files, link lists and imported preset entries.
const prefix=/^(?:SFX|FX|Music|Ambiance|Ambient)[ _-]+/i;
export const privateName=s=>/^SFX_(?:性爱|前戏)_/i.test(s);
export const combinedGroup='亲密 · 音效列表';
// Display new titles without changing switches, preset keys or saved sound plans.
const dailyLabels=new Map([
 ['日常 · 音效列表','日常 · 动作音效列表'],
 ['日常环境音','日常 · 环境音列表'],
]);
export const groupLabel=key=>dailyLabels.get(key)||key;
export const groupKey=label=>[...dailyLabels].find(([,value])=>value===label)?.[0]||label;
export const category=name=>name==='环境声'?'环境音':/^(?:前戏|性爱|亲密)\s*[·_]\s*音效列表$/.test(name)?combinedGroup:name;
// Old lists without a settings file derived their group from the original key.
export function legacyGroup(item){
 if(item.group)return item.group;
 const key=[item.name,...(item.keys||[])].find(privateName);
 return key?key.split('_')[1]+' · 音效列表':groupOf(item);
}
export const cleanName=s=>String(s||'').trim().replace(/[（(]成年[）)]/g,'').trim();
export const channelName=i=>({music:'纯音乐',ambient:'环境音',fx:'动作音'})[i.kind];
export const kissSound=text=>/接吻|亲吻|親吻|吻声|吻聲|轻吻|輕吻|深吻|热吻|熱吻|拥吻|擁吻|舌吻|亲嘴|親嘴|亲亲|啵唧|嘴唇亲|(?:^|[^a-z])(?:kiss(?:ing|es|ed)?|smooch(?:ing|es)?)(?![a-z])/i.test(text);
function assignedGroup(i){
 const group=category(i.group||'');
 if(i.kind!=='fx'||(i.edited&&group))return group;
 if(group&&!/^(?:动作音?效?|音效|日常|日常音效|日常\s*[·_]\s*音效列表|sfx|fx)$/i.test(group))return group;
 return i.kiss||kissSound(i.name)||(i.keys||[]).some(kissSound)?combinedGroup:group;
}
// Original preset tags win. With a resource list alone, infer a scene group
// without modifying a user's name, file, URL or manual category.
export function groupOf(i){
 const assigned=assignedGroup(i);
 if(assigned)return assigned;
 const name=[i.name,...(i.keys||[])].join(' ');
 const dark=/恐怖|惊悚|诡异|鬼怪|怪物|丧尸|厉鬼|尖叫|阴森|毛骨悚然|恐惧|邪恶|幽灵|horror|creepy|haunted/i.test(name);
 if(i.explicit)return combinedGroup;
 if(i.kind==='music')return (dark?'恐怖':'日常')+' · 背景音乐列表';
 if(i.kind==='ambient'){
   if(/白噪|white noise/i.test(name))return '白噪音';
   if(dark)return '恐怖 · 环境音效列表';
   return '日常环境音';
 }
 return (dark?'恐怖':'日常')+' · 音效列表';
}
export function labelOf(key){
 return cleanName(key).replace(prefix,'').replace(/_[LO]$/i,'').replace(/^(?:性爱|前戏)_/,'').replace(/_+/g,' · ');
}
export function normalize(item){
 const key=item.name;
 const flagged=item.explicit||privateName(key);
 const name=privateName(key)?labelOf(key):cleanName(key);
 return {...item,name,explicit:!!flagged,group:assignedGroup(item),
    ...(name!==key?{keys:[...new Set([...(item.keys||[]),key])]}:{})};
}
// A preset's _L/_O describes looping, independently of the recorded pace.
export function paceOf(name){
 const text=String(name||'').toLowerCase().replace(/[_-]/g,' ');
 const slow=/慢速|缓慢|慢慢|慢步|慢走|舒缓|(?:^|[ ·（(])慢(?=$|[ ·）)])|\bslow(?:ly)?\b/.test(text);
 const fast=/快速|急促|疾步|快步|飞快|急速|(?:^|[ ·（(])快(?=$|[ ·）)])|\b(?:fast|rapid|quick)(?:ly)?\b/.test(text);
 if(fast!==slow)return fast?'fast':'slow';
 return /中速|常速|正常速度|\b(?:medium|normal)\b/.test(text)?'normal':'';
}
export function assetPace(item){
 return paceOf(item.name)||paceOf(item.pace)||paceOf(item.keys?.join(' '));
}
export function assetLoop(item){
 if(typeof item.loop==='boolean')return item.loop;
 for(const label of [item.name,...(item.keys||[])]){
   const tag=/_([LO])(?:\.[a-z0-9]+)?$/i.exec(label);
   if(tag)return tag[1].toUpperCase()==='L';
 }
}
// Seconds, including sub-second effects. Unknown lengths must not become zero.
export function durationSeconds(value){
 if(Number.isFinite(value)&&value>0)return Math.max(.001,Number(value.toFixed(3)));
}
export function modelLabel(item){
 const group=groupOf(item);
 return group&&!item.name.startsWith(group+' · ')?group+' · '+item.name:item.name;
}
export function matchAsset(assets,kind,id){
 if(!id||typeof id!=='string')return;
 const set=assets.filter(a=>a.kind===kind);
 const exact=set.find(a=>a.id===id);
 if(exact)return exact;
 const hits=set.filter(a=>a.name===id||a.keys?.includes(id)||modelLabel(a)===id);
 if(hits.length===1)return hits[0];
}
export function publicLink(text){
 let u;
 try{u=new URL(text)}catch{throw Error('音频链接无效')}
 const host=u.hostname.replace(/\.$/,'');
 if(u.protocol!=='https:'||u.username||u.password||u.port||host.includes(':')||
   /(^|\.)(localhost|local|internal)$|^(127|0|10|192\.168|169\.254|172\.(1[6-9]|2\d|3[01]))\./i.test(host))throw Error('仅支持公网 HTTPS 音频');
 u.hash='';
 return u.href;
}
export async function fetchAudio(url,signal){
 const res=await fetch(publicLink(url),{signal:AbortSignal.any([signal,AbortSignal.timeout(30000)]),redirect:'error',credentials:'omit',referrerPolicy:'no-referrer'});
 if(!res.ok)throw Error('音源 HTTP '+res.status);
 const max=24*1024*1024;
 if(Number(res.headers.get('Content-Length'))>max)throw Error('文件超过 24 MB');
 const reader=res.body?.getReader();
 if(!reader)throw Error('音频为空');
 const chunks=[];let bytes=0;
 while(true){
   const {done,value}=await reader.read();
   if(done)break;
   bytes+=value.byteLength;
   if(bytes>max){await reader.cancel();throw Error('文件超过 24 MB')}
   chunks.push(value);
 }
 if(!bytes)throw Error('音频为空');
 return new Blob(chunks).arrayBuffer();
}
