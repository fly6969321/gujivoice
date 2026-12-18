import {kissSound} from './assets.js';
// Metadata and audio stay in the browser. Decode and release one file at a time.
export const limits={music:600,ambient:600,fx:600};
const mb=1024*1024, maxFile=24*mb;
export const audioExtension=/\.(?:mp3|m4a|aac|wav|wave|flac|ogg|oga|opus|webm|aiff?|caf|mp4)$/i;
const clues=[
 ['music',/配乐|背景音乐|纯音乐|轻音乐|钢琴|伴奏|曲目|乐曲|旋律|小提琴|八音盒|古筝|原声带|bgm|piano|instrumental|music|soundtrack|\bost\b|guitar|violin|lofi/i],
 ['fx',/动作音|开门|关门|敲门|叩门|门锁|脚步|翻页|玻璃碎|心跳|消息|提示音|响铃|雷声|打雷|碰撞|摔|杯|衣料|布料|枪声|按键|亲吻|呼吸|笑声|sfx|footstep|knock|door|click|notification|thunder|heartbeat|kiss|breath|impact|bell|chime/i],
 ['ambient',/环境|氛围|白噪|鸟鸣|虫鸣|雨|海浪|溪流|流水|风声|街道|街景|咖啡|森林|树林|人群|篝火|壁炉|河流|ambien|atmosphere|rain|waves?|ocean|birds?|crickets|forest|wind|fireplace|noise|cafe|crowd|traffic|room tone/i],
 ['fx',/音效|特效|动作|\bfx\b/i],
];
export function classify(path,duration){
 const parts=path.replaceAll('\\','/').split('/');
 const base=parts.pop().replace(/\.[^.]+$/,'');
 // An explicit folder such as BGM/雨夜.mp3 is more reliable than a mood noun.
 for(const dir of parts.slice().reverse()){
   const id=/^(bgm|music|纯音乐|配乐|背景音乐)$/i.test(dir)?'music':
     /^(ambien[ct]e?|环境声|环境音|氛围音)$/i.test(dir)?'ambient':
     /^(sfx|fx|动作音|动作音效)$/i.test(dir)?'fx':null;
   if(id&&duration<=limits[id])return {kind:id,reason:'按文件夹'};
 }
 for(const [i,label] of [base,...parts.reverse()].entries()){
   const id=clues.find(([,re])=>re.test(label.replace(/[_-]/g,' ')))?.[0]||(kissSound(label)?'fx':null);
   if(id&&duration<=limits[id])return {kind:id,reason:i?'按文件夹':'按文件名'};
 }
 const kind=duration<=9?'fx':duration<=55?'ambient':'music';
 return {kind,reason:'按时长推测，请核对'};
}
export function checkLength(kind,duration){
 if(!Number.isFinite(duration)||duration<=0)throw Error('无法读取音频时长');
 if(duration>limits[kind])throw Error('此分类最长 '+limits[kind]+' 秒');
}
const crcTable=Uint32Array.from({length:256},(_,i)=>{
 for(let j=0;j<8;j++)i=i&1?(i>>>1)^0xedb88320:i>>>1;
 return i>>>0;
});
function crc(data){
 let c=0xffffffff;
 for(const b of new Uint8Array(data))c=(c>>>8)^crcTable[(c^b)&255];
 return (c^0xffffffff)>>>0;
}
async function fingerprint(bytes){
 if(globalThis.crypto?.subtle){
   const digest=await crypto.subtle.digest('SHA-256',bytes);
   return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
 }
 return 'crc-'+bytes.byteLength+'-'+crc(bytes);
}
function checkSize(n){
 if(!n||n>maxFile)throw Error('单个音频需在 24 MB 以内');
}
async function unpack(blob,method,size,expected){
 checkSize(size);
 let bytes;
 if(method===0)bytes=await blob.arrayBuffer();
 else if(method===8){
   let stream;
   try{stream=blob.stream().pipeThrough(new DecompressionStream('deflate-raw'))}
   catch{throw Error('浏览器无法解压，请解压后选择音频文件')}
   const dest=new Uint8Array(size);
   let offset=0;
   for await(const chunk of stream){
     if(offset+chunk.length>size)throw Error('ZIP 大小异常');
     dest.set(chunk,offset);offset+=chunk.length;
   }
   if(offset!==size)throw Error('ZIP 数据不完整');
   bytes=dest.buffer;
 }else throw Error('请改用标准 ZIP 压缩');
 if(bytes.byteLength!==size||crc(bytes)!==expected)throw Error('ZIP 校验失败');
 return bytes;
}
// Read only the directory and selected audio entries. Never extract paths to disk.
async function* archive(file){
 if(file.size>256*mb)throw Error('请将 ZIP 拆分为 256 MB 以内的包');
 const tail=new DataView(await file.slice(Math.max(0,file.size-65557)).arrayBuffer());
 let end=tail.byteLength-22;
 while(end>=0&&(tail.getUint32(end,true)!==0x06054b50||end+22+tail.getUint16(end+20,true)!==tail.byteLength))end--;
 if(end<0)throw Error('无效 ZIP');
 const count=tail.getUint16(end+10,true),size=tail.getUint32(end+12,true),offset=tail.getUint32(end+16,true);
 if(count>5000||size>8*mb||offset+size>file.size)throw Error('请拆分 ZIP，或先解压再导入');
 const dir=new DataView(await file.slice(offset,offset+size).arrayBuffer());
 let p=0,total=0,found=false;
 for(let j=0;j<count;j++){
   if(p+46>dir.byteLength||dir.getUint32(p,true)!==0x02014b50)throw Error('ZIP 目录异常');
   const u16=k=>dir.getUint16(p+k,true),u32=k=>dir.getUint32(p+k,true);
   const flags=u16(8),method=u16(10),expected=u32(16),packed=u32(20),length=u32(24),start=u32(42);
   const raw=new Uint8Array(dir.buffer,p+46,u16(28));
   let path;
   try{path=new TextDecoder('utf-8',{fatal:true}).decode(raw)}catch{path=new TextDecoder('gb18030').decode(raw)}
   p+=46+u16(28)+u16(30)+u16(32);
   if(!audioExtension.test(path)||/(^|[\\/])(__MACOSX|\.)/.test(path))continue;
   found=true;total+=length;
   if(total>256*mb)throw Error('解压后总音频超过 256 MB，请分包导入');
   yield {path,async read(){
     checkSize(length);
     if(flags&1)throw Error('请先解密 ZIP');
     if(packed>maxFile+65536||start+30>offset)throw Error('ZIP 文件异常');
     const h=new DataView(await file.slice(start,start+30).arrayBuffer());
     if(h.getUint32(0,true)!==0x04034b50||h.getUint16(8,true)!==method)throw Error('ZIP 文件头异常');
     const from=start+30+h.getUint16(26,true)+h.getUint16(28,true);
     if(from+packed>offset)throw Error('ZIP 数据越界');
     return unpack(file.slice(from,from+packed),method,length,expected);
   }};
 }
 if(!found)throw Error('ZIP 中没有可识别的音频');
}
async function* entries(files){
 for(const f of files){
   const path=f.webkitRelativePath||f.name;
   if(/\.zip$/i.test(path)){
     try{yield* archive(f)}catch(e){yield {path,error:e.message}}
   }else if(audioExtension.test(path)||f.type?.startsWith('audio/')){
     yield {path,read(){checkSize(f.size);return f.arrayBuffer()}};
   }else if(!f.webkitRelativePath)yield {path,error:'格式不支持'};
 }
}
export async function prepare(files,ac,known,progress=()=>{},validate=()=>{}){
 const items=[],errors=[],seen=new Set(known.filter(Boolean));
 let duplicates=0;
 for await(const entry of entries(files)){
   const label=entry.path.split(/[\\/]/).at(-1);
   progress(label);
   try{
     if(entry.error)throw Error(entry.error);
     const bytes=await entry.read(),digest=await fingerprint(bytes);
     if(seen.has(digest)){duplicates++;continue}
     const buffer=await ac.decodeAudioData(bytes),duration=buffer.duration;
     const {kind,reason}=classify(entry.path,duration);
     checkLength(kind,duration);validate(buffer,kind);
     const name=label.replace(/\.[^.]+$/,'').trim().slice(0,90)||'未命名音频';
     const folder=entry.path.split(/[\\/]/).at(-2)?.trim().slice(0,48)||'';
     items.push({name,kind,duration,reason,digest,folder:/^(?:fx|sfx|music|bgm|ambient|ambience)$/i.test(folder)?'':folder,read:entry.read});
     seen.add(digest);
   }catch(e){errors.push(label+' · '+(e.name==='EncodingError'?'浏览器无法解码':e.message))}
 }
 return {items,errors,duplicates};
}
