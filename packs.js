import {paceOf,publicLink,privateName,labelOf,cleanName,groupOf,groupLabel,category,combinedGroup} from './assets.js';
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

// A resource list supplies URLs. A settings file only groups names and sets defaults.
const keyOf=s=>String(s).trim().replace(/\s*[(（].*?[)）]\s*$/,'').trim();
const field=(s,n=90)=>typeof s==='string'?s.trim().slice(0,n):'';
export function groupsOf(data){
 const profiles=data?.audio_resources_profiles;
 const active=profiles?.[data.current_audio_resources_profile]??Object.values(profiles||{})[0]??data;
 let entries=active?.entries;
 const content=typeof active==='string'?active:active?.content;
 if(!entries?.length&&typeof content==='string'&&!hasLinks(content)){
   entries=[];
   let current;
   for(const raw of content.split(/\r?\n/)){
     const line=raw.trim(),tag=line.match(/^<([^/<>]+)>\s*(?:\((loop)\))?$/i);
     if(tag){current={name:tag[1],loop:!!tag[2],content:''};entries.push(current)}
     else if(/^<\//.test(line))current=null;
     else if(current)current.content+=line+'\n';
   }
 }
 const labels=new Map();
 if(Array.isArray(entries))for(const e of entries){
   if(typeof e?.content!=='string')continue;
   const group=category(cleanName(field(e.name,48)).replace(/_+/g,' · '));
   if(!group)continue;
   for(const line of e.content.split(/\r?\n/)){
     const key=keyOf(line);
     const pace=paceOf(line);
     if(key&&!key.startsWith('#'))labels.set(key,{group,enabled:e.enabled!==false,loop:e.loop===true,...(pace?{pace}:{})});
   }
 }
 // If the two source switches disagree, only mute entries from the off section.
 const merged=[...labels.values()].filter(tag=>tag.group===combinedGroup);
 if(merged.some(tag=>tag.enabled))for(const tag of merged){
   if(!tag.enabled){tag.enabled=true;tag.muted=true}
 }
 return labels;
}
function entry(raw,groupMap){
 const url=publicLink(raw.url);
 const origin=field(raw.name);
 if(!origin)throw Error('缺少素材名');
 const keys=[...new Set([...(Array.isArray(raw.keys)?raw.keys:[]).slice(0,32).map(k=>field(k,150)),origin].filter(Boolean))];
 const meta=keys.map(k=>groupMap.get(keyOf(k))).find(Boolean);
 const kind=['fx','music','ambient'].includes(raw.kind)?raw.kind:classify(origin+'.mp3',4).kind;
 const explicit=raw.explicit===true||keys.some(privateName);
 const name=labelOf(origin)||origin;
 const pace=paceOf(raw.pace)||meta?.pace;
 const group=category(cleanName(meta?.group||field(raw.group,48)));
 return {name,keys,url,kind,group,explicit,preset:true,...(pace?{pace}:{}),manual:raw.manual===true,
   enabled:meta?meta.enabled:raw.enabled!==false,...(meta?.muted?{muted:true}:{}),
   loop:raw.loop===true||/_L$/i.test(origin)||(!/_O$/i.test(origin)&&!!meta?.loop),
   author:field(raw.author),volume:Number.isFinite(raw.volume)?Math.max(0,Math.min(raw.volume,150)):100,
   ...(Number.isFinite(raw.vibration)?{vibration:Math.max(0,Math.min(350,raw.vibration))}:{}),
   ...(Number.isFinite(raw.duration)&&raw.duration>0?{duration:raw.duration}:{}),
   ...(/^[0-9a-f]{64}$/.test(raw.digest)?{sourceDigest:raw.digest}:{})};
}
export function readPresets(files){
 const list=[],errors=[],labels=new Map();
 for(const [filename,value] of files){
   try{
     let data=value;
     if(typeof value==='string'&&/^[{[]/.test(value.trim())){
       try{data=JSON.parse(value.trim())}catch{throw Error('JSON 格式不完整，请重新导出或粘贴完整内容')}
     }
     const groups=groupsOf(data);
     for(const [key,g] of groups)labels.set(key,g);
     if(data?.format==='guji-library-1'&&Array.isArray(data.items)){
       list.push([field(data.name)||filename,data.items]);continue;
     }
     if(groups.size&&!data?.audio_asset_profiles&&!hasLinks(data.content))continue;
     for(const [title,content] of profilesFrom(data)){
       const batch=packLines(content);
       errors.push(...batch.errors.map(e=>filename+' · '+e));
       if(batch.items.length)list.push([['粘贴列表','链接列表','资源列表'].includes(title)?filename:title,batch.items]);
     }
   }catch(e){errors.push(filename+' · '+e.message)}
 }
 const profiles=[];
 for(const [title,raws] of list){
   const unique=new Map();
   for(const raw of raws)try{
     const item=entry(raw,labels),seen=unique.get(item.url);
     if(!seen)unique.set(item.url,item);
     else{
       seen.keys=[...new Set([...seen.keys,...item.keys])];seen.explicit||=item.explicit;seen.manual||=item.manual;
       if(!seen.group)seen.group=item.group;
     }
   }catch(e){errors.push(title+' · '+e.message)}
   if(unique.size)profiles.push([title,[...unique.values()]]);
 }
 return {profiles,errors,labels};
}

export function bindPacks({$,ctx,guard,say,materials}){
 let profiles=[],source=[],controller,reading=false,skipped=[],labels=new Map();
 function note(message){
   $('packStatus').hidden=false;
   $('packStatus').textContent=message;
 }
 function reset(){
   profiles=[];source=[];skipped=[];labels=new Map();
   $('groupApply').hidden=true;
   $('packLink').hidden=$('packFetch').hidden=false;
   $('packItems').replaceChildren();$('packSelect').replaceChildren();
   $('packReview').hidden=$('packLink').disabled=$('packFetch').disabled=true;
 }
 function inspect(){
   const [name,items]=profiles[Number($('packSelect').value)]||['',[]];
   source=items;
   const grouped=new Map();
   for(const item of source){
     const key=groupOf(item);
     if(!grouped.has(key))grouped.set(key,[]);
     grouped.get(key).push(item.name);
   }
   const rows=Array.from(grouped,([title,names])=>{
     const line=document.createElement('div');
     line.textContent=groupLabel(title)+' · '+names.length+'　'+names.slice(0,2).join('、')+(names.length>2?'…':'');
     return line;
   });
   $('packItems').replaceChildren(...rows);$('packItems').scrollTop=0;
   $('packReview').hidden=!profiles.length;
   $('packLink').disabled=$('packFetch').disabled=!source.length;
   const status=name+' · 可导入 '+source.length+' 条'+(skipped.length?'，跳过 '+skipped.length+' 条':'');
   note([status,...skipped.slice(0,3)].join('\n'));
   say('已识别 '+source.length+' 条，点「按需入库」即可保存');
 }
 function show(list,errors=[],tags=new Map()){
   reset();labels=tags;
   if(!list.length&&tags.size){
     $('packReview').hidden=$('groupApply').hidden=false;
     $('packLink').hidden=$('packFetch').hidden=true;
     note('已识别 '+tags.size+' 个素材名，可将原分组应用到已入库素材。');
     return;
   }
   if(!list.length){const msg=errors[0]||'请导入带音频链接的资源列表';note(msg);say(msg);return}
   profiles=list;skipped=errors;
   for(const [i,[title]] of profiles.entries()){
     const option=document.createElement('option');option.value=i;option.textContent=title;$('packSelect').append(option);
   }
   $('packSelect').value='0';$('packSelect').hidden=profiles.length<2;inspect();
 }
 function load(value){
   if(controller||reading)return;
   const {profiles,errors,labels}=readPresets([['资源列表',value]]);show(profiles,errors,labels);
 }
 function lock(on){
   for(const id of ['packInput','groupApply','folderFiles','fromST','packLoad','packSelect','packText','commitImport','cancelImport'])
     $(id).disabled=on;
   $('packItems').inert=on;$('packLink').disabled=$('packFetch').disabled=on||!source.length;
 }
 async function readFiles(files){
   reading=true;lock(true);reset();
   const list=[],errors=[];
   try{
     for(const file of files){
       note('正在读取 · '+file.name);
       try{
         list.push([file.name,await listContents(file)]);
       }catch(e){errors.push(file.name+' · '+e.message)}
     }
     const parsed=readPresets(list);show(parsed.profiles,errors.concat(parsed.errors),parsed.labels);
   }finally{reading=false;lock(false)}
 }
 // Direct user taps on these native inputs work even when scripted .click()
 // is ignored. Android document providers may not supply the right MIME type.
 {
   const input=$('packInput');
   input.onclick=()=>{if(!profiles.length)note('选择文件后会自动识别。未弹出文件窗口时，可用「粘贴列表」。')};
   input.oncancel=()=>{if(!profiles.length)note('已取消选择，可重新选择文件或粘贴列表。')};
   input.onchange=guard(async()=>{
     const files=Array.from(input.files||[]);
     if(!files.length){note('未读到文件，可重新选择或粘贴列表。');return}
     if(controller||reading||materials.busy){note('请等上一批文件处理完成后再选择。');return}
     const lists=[],local=[];
     for(const f of files)(isList(f,true)?lists:local).push(f);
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
   const st=ctx().extensionSettings['st-immersive-sound'];
   load({audio_asset_profiles:data,audio_resources_profiles:st.audio_resources_profiles,current_audio_resources_profile:st.current_audio_resources_profile});
 };
 $('packAbort').onclick=()=>controller?.abort();
 async function save(offline){
   if(controller||reading||materials.busy)return;
   const selected=source;
   if(!selected.length)return;
   controller=new AbortController();lock(true);$('packAbort').hidden=false;
   try{
     const progress=(i,n)=>note((offline?'正在下载':'正在入库')+' · '+i+' / '+n);
     const {count,existing,errors}=await materials.addLinks(selected,controller.signal,offline,progress);
     const message=(controller.signal.aborted?'已停止 · ':'')+'新增 '+count+' 条，已有 '+existing+' 条，失败 '+errors.length+' 条';
     if(!errors.length&&!controller.signal.aborted){
       if(profiles.length>1){
         profiles.splice(Number($('packSelect').value),1);show(profiles,skipped);
       }else reset();
     }
     note([message,...errors.slice(0,4)].join('\n'));say(message);
   }finally{controller=null;lock(false);$('packAbort').hidden=true}
 }
 $('groupApply').onclick=guard(async()=>{
   if(controller||reading||materials.busy)return;
   reading=true;lock(true);
   try{
     const {matched,count}=await materials.regroup(labels);
     const result=matched?'匹配 '+matched+' 条，更新分组 '+count+' 条':'没有同名素材，请先导入资源列表或与设定一起选择';
     if(matched)reset();
     note(result);say(result);
   }finally{reading=false;lock(false)}
 });
 $('packFetch').onclick=guard(()=>save(true));
 $('packLink').onclick=guard(()=>save(false));
}
