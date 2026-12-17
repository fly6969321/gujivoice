import {classify,audioExtension} from './importer.js';

// Read resource lists only. In particular, never merge imported connection settings.
const hasLinks=s=>typeof s==='string'&&/(?:^|=)\s*https:\/\//im.test(s);
export function profilesFrom(value){
 let data=value;
 if(typeof data==='string'){
   const t=data.trim();
   if(!t)throw Error('请选择预设文件或粘贴列表');
   if(!/^[{[]/.test(t))return [['粘贴列表',t]];
   try{data=JSON.parse(t)}catch{throw Error('JSON 格式不完整，请重新导出或粘贴完整内容')}
 }
 if(typeof data?.content==='string')return [[data.name||'资源列表',data.content]];
 const profiles=data?.audio_asset_profiles??data?.profiles??data;
 if(Array.isArray(profiles)&&profiles.every(v=>typeof v==='string')&&profiles.some(hasLinks))
   return [['链接列表',profiles.join('\n')]];
 const result=Object.entries(profiles||{}).flatMap(([name,item])=>{
   const content=typeof item==='string'?item:item?.content;
   // Avoid treating unrelated standalone URLs in a full settings file as resources.
   if(typeof item==='string'&&!/=\s*https:\/\//i.test(item))return [];
   return hasLinks(content)?[[item?.name||name,content]]:[];
 });
 if(!result.length)throw Error('没找到带 HTTPS 链接的音频资源，请选择声临其境的音频资源预设');
 return result;
}
function publicLink(text){
 let u;
 try{u=new URL(text)}catch{throw Error('音频链接无效')}
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.hostname.includes(':')||
   /(^|\.)(localhost|local|internal)$|^(127|0|10|192\.168|169\.254|172\.(1[6-9]|2\d|3[01]))\./i.test(u.hostname))throw Error('仅支持公网 HTTPS 音频');
 return u.href;
}
function linkName(url,line){
 let name=new URL(url).pathname.split('/').at(-1);
 try{name=decodeURIComponent(name)}catch{}
 return name.replace(/\.[a-z0-9]{2,5}$/i,'').trim().slice(0,90)||'音频 '+line;
}
export function packLines(content){
 const items=[],seen=new Set(),errors=[];
 for(const [i,raw] of content.split(/\r\n?|\n/).entries()){
   const line=raw.trim();
   if(!line||line.startsWith('#')||line.startsWith('//'))continue;
   try{
     const direct=/^https?:\/\//i.test(line);
     const eq=direct?-1:line.indexOf('=');
     const link=direct?publicLink(line):'';
     const name=direct?linkName(link,i+1):line.slice(0,eq).trim();
     if((!direct&&eq<1)||!name||name.length>90)throw Error('资源名称缺失或过长');
     if(seen.has(name))throw Error('重名 · '+name);
     const cols=direct?[line]:line.slice(eq+1).split('=').map(v=>v.trim());
     let volume=100,vibration,author='';
     if(cols.length>=4&&/^(?:\d+(?:\.\d+)?|)$/.test(cols.at(-2))&&/^(?:\d+|\[[\d,\s]+\]|n\/?a|auto-[\d,\s\[\]-]+|)$/i.test(cols.at(-1))){
       const pattern=cols.pop();volume=Math.min(150,Number(cols.pop()||100));author=cols.pop();
       if(/^\d+$/.test(pattern))vibration=Math.min(350,Number(pattern));
       else if(/^\[[01],/.test(pattern))vibration=Math.min(350,Number(pattern.split(',')[1].replace(']',''))||0);
     }else if(!cols[0].includes('?')&&cols.length===3){
       volume=Math.max(0,Math.min(150,Number(cols.pop())||100));author=cols.pop();
     }else if(!cols[0].includes('?')&&cols.length===2)author=cols.pop();
     const url=link||publicLink(cols.join('='));
     const kind=/^music[_ -]/i.test(name)?'music':/^ambiance[_ -]/i.test(name)?'ambient':/^sfx[_ -]/i.test(name)?'fx':classify(name+'.mp3',4).kind;
     items.push({name,url,author,volume,vibration,kind});seen.add(name);
   }catch(e){errors.push('第 '+(i+1)+' 行 · '+e.message)}
 }
 return {items,errors};
}
function isList(file,preset){
 if(/\.(json|txt)$/i.test(file.name))return true;
 if(audioExtension.test(file.name)||/\.zip$/i.test(file.name))return false;
 if(/^(?:application\/json|text\/plain)(?:;|$)/i.test(file.type))return true;
 return preset&&!file.type?.startsWith('audio/');
}

async function listContents(file){
 if(file.size>10*1024*1024)throw Error('资源列表超过 10 MB');
 if(!file.arrayBuffer&&file.text)return file.text();
 let data;
 try{
   data=file.arrayBuffer?await file.arrayBuffer():await new Promise((resolve,reject)=>{
     const reader=new FileReader();
     reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);
     reader.readAsArrayBuffer(file);
   });
 }catch{throw Error('无法读取，请将文件保存到手机后重新选择')}
 const [a,b]=new Uint8Array(data,0,Math.min(data.byteLength,2));
 const encoding=a===255&&b===254?'utf-16le':a===254&&b===255?'utf-16be':'utf-8';
 try{return new TextDecoder(encoding,{fatal:true}).decode(data)}
 catch{return new TextDecoder('gb18030').decode(data)}
}

async function download(item,signal){
 const res=await fetch(publicLink(item.url),{signal:AbortSignal.any([signal,AbortSignal.timeout(30000)]),redirect:'error',credentials:'omit',referrerPolicy:'no-referrer'});
 if(!res.ok)throw Error('HTTP '+res.status);
 const max=24*1024*1024;
 if(Number(res.headers.get('Content-Length'))>max)throw Error('文件超过 24 MB');
 const chunks=[],reader=res.body.getReader();
 let size=0;
 for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   size+=value.byteLength;
   if(size>max){await reader.cancel();throw Error('文件超过 24 MB')}
   chunks.push(value);
 }
 return new File(chunks,item.name+'.mp3',{type:'audio/mpeg'});
}
export function bindPacks({$,ctx,guard,say,materials}){
 let profiles=[],source=[],controller,reading=false,skipped=[];
 function note(message){
   $('packStatus').hidden=false;
   $('packStatus').textContent=message;
 }
 function reset(){
   profiles=[];source=[];skipped=[];
   $('packItems').replaceChildren();$('packSelect').replaceChildren();
   $('packReview').hidden=$('packFetch').disabled=true;
 }
 function inspect(){
   const [name,content]=profiles[Number($('packSelect').value)]||['',''];
   const {items,errors}=packLines(content);
   source=items;
   const rows=source.map(item=>{
     const label=document.createElement('label'),check=document.createElement('input');
     check.type='checkbox';check.checked=true;item.check=check;
     label.append(check,item.name+' · '+new URL(item.url).hostname);
     return label;
   });
   $('packItems').replaceChildren(...rows);$('packItems').scrollTop=0;
   $('packReview').hidden=!profiles.length;
   $('packFetch').disabled=!source.length;
   const status=name+' · 可下载 '+source.length+' 条'+(errors.length?'，跳过 '+errors.length+' 条':'');
   note([status,...skipped.slice(0,3),errors[0]||(!source.length?'预设中没有可下载的音频':'')].filter(Boolean).join('\n'));
   say(source.length?'已识别 '+source.length+' 条音频，请点「下载所选」':errors[0]||'当前预设没有可下载的音频');
 }
 function show(list,errors=[]){
   reset();
   if(!list.length){note(errors.join('\n'));say(errors[0]);return}
   profiles=list;skipped=errors;
   for(const [i,[title]] of profiles.entries()){
     const option=document.createElement('option');option.value=i;option.textContent=title;$('packSelect').append(option);
   }
   $('packSelect').value='0';$('packSelect').hidden=profiles.length<2;inspect();
 }
 function load(value){
   if(controller||reading)return;
   try{show(profilesFrom(value))}catch(e){show([],[e.message])}
 }
 function lock(on){
   for(const id of ['packInput','files','folderFiles','fromST','packLoad','packSelect','packText','commitImport','cancelImport'])
     $(id).disabled=on;
   $('packItems').inert=on;
 }
 async function readFiles(files){
   reading=true;lock(true);reset();
   const list=[],errors=[];
   try{
     for(const file of files){
       note('正在读取 · '+file.name);
       try{
         const data=profilesFrom(await listContents(file));
         for(const [title,content] of data){
           const generic=['粘贴列表','链接列表','资源列表'].includes(title);
           list.push([generic?file.name:files.length>1?file.name+' · '+title:title,content]);
         }
       }catch(e){errors.push(file.name+' · '+e.message)}
     }
     show(list,errors);
   }finally{reading=false;lock(false)}
 }
 // Direct user taps on these native inputs work even when scripted .click()
 // is ignored. Android document providers may not supply the right MIME type.
 for(const id of ['files','packInput']){
   const input=$(id);
   input.onclick=()=>{if(!profiles.length)note('选择文件后会自动识别。未弹出文件窗口时，可用「粘贴列表」。')};
   input.oncancel=()=>{if(!profiles.length)note('已取消选择，可重新选择文件或粘贴列表。')};
   input.onchange=guard(async()=>{
     const files=Array.from(input.files||[]);
     if(!files.length){note('未读到文件，可重新选择或粘贴列表。');return}
     if(controller||reading||materials.busy){note('请等上一批文件处理完成后再选择。');return}
     const lists=[],local=[];
     for(const f of files)(isList(f,id==='packInput')?lists:local).push(f);
     try{
       if(lists.length)await readFiles(lists);
       else $('packStatus').hidden=!profiles.length;
       if(local.length)await materials.stage(local);
     }finally{input.value=''}
   });
 }
 $('packSelect').onchange=inspect;
 $('pastePack').onclick=()=>{
   const paste=$('packPaste');
   paste.hidden=!paste.hidden;
   $('pastePack').setAttribute('aria-expanded',String(!paste.hidden));
   if(!paste.hidden)$('packText').focus();
 };
 $('packLoad').onclick=()=>load($('packText').value);
 $('packText').oninput=()=>{reset();note('粘贴后点「检查列表」，不会自动下载。')};
 $('fromST').onclick=()=>{
   const data=ctx().extensionSettings?.['st-immersive-sound']?.audio_asset_profiles;
   if(!data){show([],['未找到声临其境的音频资源，请点「导入预设」选择 JSON 或 TXT。']);return}
   load({audio_asset_profiles:data});
 };
 $('packAbort').onclick=()=>controller?.abort();
 $('packFetch').onclick=guard(async()=>{
   if(controller||reading||materials.busy)return;
   const selected=source.filter(item=>item.check.checked);
   if(!selected.length){note('请先勾选要下载的音频');return}
   controller=new AbortController();
   const {signal}=controller,errors=[];
   let count=0,total=0;
   lock(true);$('packFetch').disabled=true;$('packAbort').hidden=false;
   try{
     for(const [i,item] of selected.entries()){
       if(signal.aborted)break;
       note((i+1)+' / '+selected.length+' · '+item.name);
       try{
         const file=await download(item,signal);
         total+=file.size;if(total>256*1024*1024){errors.push('本批超过 256 MB，请分批导入');break}
         if(signal.aborted)break;
         const result=await materials.addResource(file,item);
         if(result){count++;item.check.checked=false}
       }catch(e){if(!signal.aborted)errors.push(item.name+' · '+(e.name==='TypeError'?'下载或跨域失败':e.message))}
     }
   }finally{
     controller=null;lock(false);$('packAbort').hidden=true;$('packFetch').disabled=false;
     const info=(signal.aborted?'已取消 · ':'')+count+' 条待确认，跳过 '+errors.length+' 条'+(count?'。请点下方「确认入库」':'');
     note([info,...errors.slice(0,3)].join('\n'));say(info);
   }
 });
}
