import {channels} from './score.js';
import {prepare,checkLength} from './importer.js';

export function bindMaterials({$,bank,ready,guard,say,row,listen,endPreview,reference,redraw,decoder,measure}){
 let pending=[],busy=false;
 function musicOK(){
   return confirm('请确认选为「纯音乐」的文件没有歌词、哼唱或其他人声。');
 }
 function report(s,errors=[]){
   $('importNotes').hidden=false;
   $('importNotes').textContent=[s,...errors].join('\n');
   say(s);
 }
 function lock(on){
   busy=on;
   for(const id of ['upload','folder','commitImport','cancelImport'])$(id).disabled=on;
   $('pending').inert=on;
 }
 function button(label,action){
   const el=document.createElement('button');el.type='button';el.textContent=label;el.onclick=guard(action);
   return el;
 }
 function editor(item,stored){
   const div=document.createElement('div'),fields=document.createElement('div'),ops=document.createElement('div');
   div.className='sound-editor';fields.className=ops.className='row';
   const name=document.createElement('input'),kind=document.createElement('select'),meta=document.createElement('small');
   name.value=item.name;name.maxLength=90;name.setAttribute('aria-label','素材名称');
   kind.setAttribute('aria-label','素材分类');
   for(const [key,label] of Object.entries(channels)){
     const option=document.createElement('option');option.textContent=label;option.value=key;kind.append(option);
   }
   kind.value=item.kind;
   function info(){
     meta.textContent=[item.duration&&Number(item.duration.toFixed(2))+' 秒',item.reason].filter(Boolean).join(' · ');
   }
   info();fields.append(name,kind);
   name.oninput=()=>{item.name=name.value};
   kind.onchange=()=>{item.kind=kind.value;item.reason='手动选择';info()};
   ops.append(meta,button('试听',()=>listen(item)));
   if(!stored){
     ops.append(button('移除',()=>{
       if(busy)return;
       endPreview();pending=pending.filter(v=>v!==item);div.remove();count();
     }));
   }else{
     ops.append(button('取消',render),button('保存',async()=>{
       const text=item.name.trim();
       if(!text)throw Error('请填写素材名称');
       if(stored.kind!==item.kind){
         const duration=stored.duration??(await bank.read(stored,decoder(),new AbortController().signal)).buffer.duration;
         checkLength(item.kind,duration);
         if(item.kind==='music'&&!musicOK())return;
       }
       await bank.edit(stored.id,text,item.kind);endPreview();redraw();say('已更新，下次提取会使用新的素材信息');
     }));
   }
   div.append(fields,ops);return div;
 }
 function render(){
   const mine=$('mine'),query=$('localQuery').value?.trim().toLowerCase()||'',filter=$('filterKind').value;
   mine.replaceChildren();
   for(const item of bank.assets){
     if(item.builtin||filter&&filter!==item.kind||!item.name.toLowerCase().includes(query))continue;
     row(mine,item.name,channels[item.kind]+' · '+reference(item),[
       ['试听',()=>listen(item)],
       ['编辑',()=>{line.replaceWith(editor({...item},item))}],
       ['移除',async()=>{if(confirm('移除「'+item.name+'」？')){endPreview();await bank.remove(item.id);redraw()}}],
     ],item.homepage);
     const line=mine.lastElementChild;
   }
   if(!mine.childElementCount&&(filter||query))mine.textContent='没有匹配的素材';
 }
 function count(){
   $('stageCount').textContent='待确认 · '+pending.length+' 条';
   $('staging').hidden=!pending.length;
 }
 function show(){
   $('pending').replaceChildren(...pending.map(item=>editor(item)));
   count();
 }
 $('localQuery').oninput=$('filterKind').onchange=render;
 $('cancelImport').onclick=()=>{
   if(busy)return;
   pending=[];endPreview();show();$('importNotes').hidden=true;say('已取消本次导入');
 };
 async function stage(input){
   const files=Array.from(input.files);input.value='';
   if(busy||!files.length)return;
   endPreview();lock(true);
   try{
     if(!await ready)throw Error('本地存储不可用，请检查浏览器权限');
     const known=[...bank.info,...pending].map(i=>i.digest);
     const batch=await prepare(files,decoder(),known,name=>say('正在识别 · '+name),measure);
     pending.push(...batch.items);show();
     report('新增 '+batch.items.length+' 条待确认，跳过重复 '+batch.duplicates+' 条，失败 '+batch.errors.length+' 条',batch.errors);
   }finally{lock(false)}
 }
 for(const [trigger,id] of [['upload','files'],['folder','folderFiles']]){
   $(trigger).onclick=()=>$(id).click();
   $(id).onchange=guard(()=>stage($(id)));
 }
 $('folder').hidden=!('webkitdirectory' in $('folderFiles'));
 $('commitImport').onclick=guard(async()=>{
   if(busy||!pending.length)return;
   const errors=[],left=[],totals={music:0,ambient:0,fx:0};
   for(const item of pending){
     if(!item.name.trim())throw Error('请补全素材名，再确认入库');
     try{checkLength(item.kind,item.duration)}catch(e){throw Error(item.name+' · '+e.message)}
   }
   if(pending.some(v=>v.kind==='music')&&!musicOK())return;
   lock(true);endPreview();
   try{
     for(const item of pending){
       const {kind,digest,duration,read}=item,name=item.name.trim();
       try{
         say('正在入库 · '+name);
         await bank.add({name,kind,duration,digest,...item.metadata},await read());totals[kind]++;
       }catch(e){errors.push(name+' · '+e.message);left.push(item)}
     }
     pending=left;show();$('filterKind').value='';$('localQuery').value='';redraw();
     report('已入库 · 纯音乐 '+totals.music+'，环境声 '+totals.ambient+'，动作音 '+totals.fx+(left.length?'，失败 '+left.length:''),errors);
   }finally{lock(false)}
 });
 async function addResource(file,source){
   if(busy||!await ready)throw Error('请稍后再导入');
   const batch=await prepare([file],decoder(),[...bank.info,...pending].map(i=>i.digest),()=>{},measure);
   if(!batch.items.length)throw Error(batch.errors[0]||'重复文件');
   const item=batch.items[0];
   if(/^(music|ambiance|sfx)[_ -]/i.test(source.name))item.kind=source.kind;
   item.name=source.name;item.reason='预设 · '+(source.author||'未署名');
   item.metadata={author:source.author,volume:source.volume,vibration:source.vibration};
   pending.push(item);$('pending').append(editor(item));count();return true;
 }
 return {render,addResource};
}
