// Shared by local files, link lists and imported preset entries.
const prefix=/^(?:SFX|FX|Music|Ambiance|Ambient)[ _-]+/i;
export const privateName=s=>/^SFX_(?:性爱|前戏)_/i.test(s);
export const cleanName=s=>String(s||'').trim().replace(/[（(]成年[）)]/g,'').trim();
export const groupOf=i=>i.group||({music:'纯音乐',ambient:'环境声',fx:'动作音'})[i.kind];
export function labelOf(key){
 return cleanName(key).replace(prefix,'').replace(/_[LO]$/i,'').replace(/^(?:性爱|前戏)_/,'').replace(/_+/g,' · ');
}
export function normalize(item){
 const key=item.name;
 const flagged=item.explicit||privateName(key);
 const grouped=key?.match(/^SFX_(?:性爱|前戏)_([^_]+)_/i);
 const name=privateName(key)?labelOf(key):cleanName(key);
 return {...item,name,explicit:!!flagged,group:item.group||cleanName(grouped?.[1])||'',
    ...(name!==key?{keys:[...new Set([...(item.keys||[]),key])]}:{})};
}
export function matchAsset(assets,kind,id){
 if(!id||typeof id!=='string')return;
 const set=assets.filter(a=>a.kind===kind);
 return set.find(a=>a.id===id)||set.find(a=>a.name===id||a.keys?.includes(id));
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
