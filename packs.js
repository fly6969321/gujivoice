import {classify} from './importer.js';
// Only parse explicitly selected resource lists, never copy API or voice settings.
export function profilesFrom(value){
 let data=value;
 if(typeof data==='string'){
   const t=data.trim();
   if(!t)throw Error('请选择预设文件或粘贴列表');
   if(!/^[{[]/.test(t))return [['粘贴列表',t]];
   data=JSON.parse(t);
 }
 if(data?.content&&typeof data.content==='string')return [[data.name||'资源列表',data.content]];
 const profiles=data?.audio_asset_profiles||data?.profiles||data;
 const result=Object.entries(profiles||{}).flatMap(([name,item])=>{
   const content=typeof item==='string'?item:item?.content;
   return typeof content==='string'&&/=\s*https:\/\//i.test(content)?[[item?.name||name,content]]:[];
 });
 if(!result.length)throw Error('没有找到带 HTTPS 地址的资源列表');
 return result;
}
function publicLink(text){
 const u=new URL(text);
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.hostname.includes(':')||
   /(^|\.)(localhost|local|internal)$|^(127|0|10|192\.168|169\.254|172\.(1[6-9]|2\d|3[01]))\./i.test(u.hostname))throw Error('仅支持公网 HTTPS 音频');
 return u.href;
}
export function packLines(content){
 const items=[],seen=new Set(),errors=[];
 for(const [i,raw] of content.split(/\r?\n/).entries()){
   const line=raw.trim();
   if(!line||line.startsWith('#')||line.startsWith('//'))continue;
   try{
     const eq=line.indexOf('='),name=line.slice(0,eq).trim();
     if(eq<1||!name||name.length>90)throw Error('资源名称缺失或过长');
     if(seen.has(name))throw Error('重名 · '+name);
     const cols=line.slice(eq+1).split('=').map(v=>v.trim());
     let volume=100,vibration,author='';
     if(cols.length>=4&&/^(?:\d+(?:\.\d+)?|)$/.test(cols.at(-2))){
       const pattern=cols.pop();volume=Math.min(150,Number(cols.pop()||100));author=cols.pop();
       if(/^\d+$/.test(pattern))vibration=Math.min(350,Number(pattern));
       else if(/^\[[01],/.test(pattern))vibration=Math.min(350,Number(pattern.split(',')[1].replace(']',''))||0);
     }else if(!cols[0].includes('?')&&cols.length===3){
       volume=Math.max(0,Math.min(150,Number(cols.pop())||100));author=cols.pop();
     }else if(!cols[0].includes('?')&&cols.length===2)author=cols.pop();
     const url=publicLink(cols.join('='));
     const kind=/^music[_ -]/i.test(name)?'music':/^ambiance[_ -]/i.test(name)?'ambient':/^sfx[_ -]/i.test(name)?'fx':classify(name+'.mp3',4).kind;
     items.push({name,url,author,volume,vibration,kind});seen.add(name);
   }catch(e){errors.push('第 '+(i+1)+' 行 · '+e.message)}
 }
 return {items,errors};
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
 let profiles=[],source=[],controller;
 function inspect(){
   const result=packLines(profiles[Number($('packSelect').value)]?.[1]||'');
   source=result.items;$('packItems').replaceChildren();
   for(const item of source){
     const label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=true;
     item.check=check;label.append(check,item.name+' · '+new URL(item.url).hostname);$('packItems').append(label);
   }
   $('packStatus').textContent='可导入 '+source.length+' 条，跳过 '+result.errors.length+' 条'+(result.errors.length?' · '+result.errors[0]:'');
   $('packFetch').disabled=!source.length;
 }
 function load(value){
   profiles=profilesFrom(value);$('packSelect').replaceChildren();
   profiles.forEach(([title],i)=>{
     const option=document.createElement('option');option.value=i;option.textContent=title;$('packSelect').append(option);
   });
   $('packSelect').value='0';$('packSelect').hidden=profiles.length<2;inspect();
 }
 $('packSelect').onchange=inspect;
 $('packLoad').onclick=guard(()=>load($('packText').value));
 $('packText').oninput=()=>{$('packFetch').disabled=true;$('packItems').replaceChildren();$('packStatus').textContent='请重新检查列表'};
 $('fromST').onclick=guard(()=>load(ctx().extensionSettings?.['st-immersive-sound']?.audio_asset_profiles));
 $('packFile').onclick=()=>$('packInput').click();
 $('packInput').onchange=guard(async()=>{
   const file=$('packInput').files[0];$('packInput').value='';if(!file)return;
   if(file.size>10*1024*1024)throw Error('资源列表超过 10 MB');
   load(await file.text());
 });
 $('packAbort').onclick=()=>controller?.abort();
 $('packFetch').onclick=guard(async()=>{
   if(controller)return;
   const selected=source.filter(item=>item.check.checked);
   if(!selected.length)throw Error('请先选择音频');
   if(!confirm('将向列表中的站点下载 '+selected.length+' 条音频，成功后在本地确认入库。继续吗？'))return;
   controller=new AbortController();
   const {signal}=controller,errors=[];
   let count=0,total=0;
   $('packFetch').disabled=true;$('packAbort').hidden=false;
   try{
     for(const [i,item] of selected.entries()){
       if(signal.aborted)break;
       $('packStatus').textContent=(i+1)+' / '+selected.length+' · '+item.name;
       try{
         const file=await download(item,signal);
         total+=file.size;if(total>256*1024*1024){errors.push('本批超过 256 MB，请分批导入');break}
         if(signal.aborted)break;
         const result=await materials.addResource(file,item);
         if(result){count++;item.check.checked=false}
       }catch(e){if(!signal.aborted)errors.push(item.name+' · '+(e.name==='TypeError'?'下载或跨域失败':e.message))}
     }
   }finally{
     controller=null;$('packAbort').hidden=true;$('packFetch').disabled=false;
     const info=(signal.aborted?'已取消 · ':'')+count+' 条待确认，跳过 '+errors.length+' 条';
     $('packStatus').textContent=info+(errors.length?' · '+errors[0]:'');say(info);
   }
 });
}
