import {groupOf,groupLabel,groupKey,normalize,fetchAudio,combinedGroup,assetPace,assetLoop,durationSeconds} from './assets.js';
import {channels} from './score.js';
import {prepare,checkLength} from './importer.js';

export function bindMaterials({$,bank,ready,guard,say,row,listen,endPreview,reference,redraw,decoder,measure,change}){
 let pending=[],busy=false;
 const openGroups=new Set();
 const lengthLabels=new Map(),failed=new Map();
 const scanButton=$('scanDurations'),status=$('durationStatus');
 const unknown=item=>item.url&&!durationSeconds(item.duration);
 let scan;
 function scanState(){
   scanButton.hidden=!scan&&!bank.visible.some(unknown);
   scanButton.textContent=scan?'停止检测':'批量检测时长';
 }
 function showLength(item){
   const label=lengthLabels.get(item.id);
   if(!label)return;
   const seconds=durationSeconds(item.duration);
   label.textContent=seconds?seconds+' 秒':!item.url?'时长未知':failed.get(item.id)===item.url?'检测失败':'时长待测';
   label.classList.toggle('unknown',!seconds);
 }
 function facts(item){
   const line=document.createElement('div'),length=document.createElement('span');
   line.className='sound-facts';
   lengthLabels.set(item.id,length);showLength(item);line.append(length);
   const loop=assetLoop(item),pace=assetPace(item);
   for(const text of [loop==null?'循环未标':loop?'可循环':'单次',
     ({slow:'慢速',normal:'常速',fast:'快速'})[pace]||'速度未标']){
     const tag=document.createElement('span');
     tag.textContent=text;tag.classList.toggle('unknown',text.endsWith('未标'));line.append(tag);
   }
   return line;
 }
 // Refresh only the changed label. Full library changes stop playback and close editors.
 bank.onDuration=item=>{
   failed.delete(item.id);showLength(item);
   if(!scan){scanState();status.hidden=true}
 };
 const stopScan=()=>scan?.abort();
 scanButton.onclick=guard(async()=>{
   if(scan){stopScan();return}
   if(!await ready)throw Error('本地存储不可用');
   const links=bank.visible.filter(unknown);
   if(!links.length){scanState();return}
   // Low-rate decoding keeps the temporary PCM buffers small on phones.
   const ac=typeof OfflineAudioContext==='function'?new OfflineAudioContext(1,1,8000):decoder();
   const ctl=new AbortController();
   scan=ctl;
   let next=0,done=0,saved=0,errors=0;
   const progress=()=>{status.textContent='检测时长 · '+done+' / '+links.length+(errors?' · 失败 '+errors+' 条':'')};
   status.hidden=false;scanState();progress();
   async function worker(){
     while(!ctl.signal.aborted&&next<links.length){
       const item=links[next++];
       try{
         if(await bank.probeDuration(item,ac,ctl.signal))saved++;
       }catch{
         if(ctl.signal.aborted)return;
         errors++;failed.set(item.id,item.url);showLength(item);
       }
       done++;progress();
     }
   }
   try{await Promise.all([worker(),worker()])}
   finally{
     scan=null;scanState();
     status.textContent=(ctl.signal.aborted?'已停止':'检测完成')+' · 已补齐 '+saved+' 条'+(errors?' · 失败 '+errors+' 条，可重试':'');
   }
 });
 function setGroup(group,enabled){
   const disabled=new Set(bank.cfg.disabledGroups||[]);
   if(enabled)disabled.delete(group);else disabled.add(group);
   bank.cfg.disabledGroups=[...disabled];
 }
 function defaults(item){
   if(item.enabled===false&&!bank.info.some(i=>!i.temporary&&groupOf(i)===groupOf(item)))setGroup(groupOf(item),false);
 }
 function report(s,errors=[]){
   $('importNotes').hidden=false;
   $('importNotes').textContent=[s,...errors].join('\n');
   say(s);
 }
 function lock(on){
   busy=on;
   for(const id of ['folderFiles','packInput','commitImport','cancelImport','fromST','packLoad','packSelect'])$(id).disabled=on;
   $('pending').inert=on;$('packReview').inert=on;
 }
 function button(label,action){
   const el=document.createElement('button');el.type='button';el.textContent=label;el.onclick=guard(action);
   return el;
 }
 function editor(item,stored){
   const div=document.createElement('div'),fields=document.createElement('div'),ops=document.createElement('div');
   div.className='sound-editor';fields.className=ops.className='row';
   const group=document.createElement('input'),url=document.createElement('input');
   const name=document.createElement('input'),kind=document.createElement('select'),meta=document.createElement('small');
   name.value=item.name;name.maxLength=90;name.setAttribute('aria-label','素材名称');
   kind.setAttribute('aria-label','素材分类');
   for(const [key,label] of Object.entries(channels)){
     const option=document.createElement('option');option.textContent=label;option.value=key;kind.append(option);
   }
   kind.value=item.kind;
   const original=item.group||item.metadata?.group||'';
   group.value=groupLabel(original);group.placeholder='分组名，留空按分类';group.maxLength=48;
   const selectedGroup=()=>group.value.trim()===groupLabel(original)?original:groupKey(group.value.trim());
   group.setAttribute('aria-label','素材分组');
   group.oninput=()=>{item.metadata={...item.metadata,group:selectedGroup()}};
   url.type='url';url.value=item.url||'';url.setAttribute('aria-label','音源链接');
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
       if(stored.kind!==item.kind&&!stored.url){
         const duration=stored.duration??(await bank.read(stored,decoder(),new AbortController().signal)).buffer.duration;
         checkLength(item.kind,duration);
       }
       const saved=await bank.edit(stored.id,text,item.kind,selectedGroup(),url.value);openGroups.add(groupOf(saved));change();say('已更新，下次提取会使用新的素材信息');
     }));
   }
   div.append(fields,group);if(stored?.url)div.append(url);div.append(ops);return div;
 }
 const soundType=(item,group)=>item.kind==='fx'&&group===combinedGroup?'亲密音效':channels[item.kind];
 function groupMover(source,groups,count){
   const row=document.createElement('div'),select=document.createElement('select');
   row.className='row group-move';
   select.setAttribute('aria-label',groupLabel(source)+'移至分类');
   for(const group of ['',...groups]){
     if(group===source)continue;
     const option=document.createElement('option');
     option.value=group;option.textContent=group?groupLabel(group):'选择已有分类';
     select.append(option);
   }
   const move=button('整组移动 · '+count,async()=>{
     const target=select.value;
     if(!target||busy)return;
     if($('packInput').disabled)throw Error('请等素材导入完成');
     const mine=$('mine');
     lock(true);mine.inert=true;
     try{
       const moved=await bank.moveGroup(source,target);
       openGroups.delete(source);
       $('localQuery').value='';
       change();
       say('已移动 '+moved+' 条至「'+groupLabel(target)+'」');
     }finally{mine.inert=false;lock(false)}
   });
   move.disabled=true;
   select.onchange=()=>{move.disabled=!select.value};
   row.append(select,move);
   return row;
 }
 function render(){
   const mine=$('mine'),q=$('localQuery').value.trim().toLowerCase();
   const groups=new Map(),counts=new Map(),all=bank.visible,disabled=new Set(bank.cfg.disabledGroups||[]);
   for(const item of all){
     const group=groupOf(item);
     counts.set(group,(counts.get(group)||0)+1);
     if(q&&!(item.kind==='ambient'&&q==='环境声')){
       const label=groupLabel(group);
       if(![group,label,label.replace(/[ ·]/g,''),channels[item.kind],soundType(item,group),item.name,...(item.keys||[])].some(x=>x.toLowerCase().includes(q)))continue;
     }
     if(!groups.has(group))groups.set(group,[]);
     groups.get(group).push(item);
   }
   $('libraryCount').textContent='共 '+all.length+' 条 · 启用 '+bank.assets.length+' 条';
   lengthLabels.clear();scanState();mine.replaceChildren();
   if(!scan&&!all.length){status.hidden=true;failed.clear()}
   if(!groups.size){mine.textContent=q?'没有匹配的素材':'暂无素材，点上方「导入素材」开始';return}
   const choices=[...counts.keys()].sort((a,b)=>Number(a.startsWith('其他'))-Number(b.startsWith('其他'))||a.localeCompare(b,'zh-Hans-CN'));
   for(const group of choices){
     const items=groups.get(group);
     if(!items)continue;
     const block=document.createElement('section'),head=document.createElement('div'),body=document.createElement('div');
     const toggle=document.createElement('input'),title=document.createElement('button');
     block.className='sound-group';head.className='row group-head';body.className='group-body';
     const label=groupLabel(group);
     toggle.type='checkbox';toggle.checked=!disabled.has(group);toggle.setAttribute('aria-label','启用分类 '+label);
     title.textContent=label+' · '+items.length;title.type='button';
     const expand=on=>{
       body.hidden=!on;title.setAttribute('aria-expanded',String(on));
       if(on&&!body.childElementCount)fill();
     };
     title.onclick=()=>{
       if(body.hidden)openGroups.add(group);else openGroups.delete(group);
       expand(body.hidden);
     };
     toggle.onchange=()=>{setGroup(group,toggle.checked);change();say(label+(toggle.checked?' 已启用':' 已关闭，仍可试听'))};
     function fill(){
       if(choices.length>1)body.append(groupMover(group,choices,counts.get(group)));
       for(const item of items.sort((a,b)=>a.name.localeCompare(b.name,'zh-Hans-CN',{numeric:true}))){
         const line=document.createElement('div'),name=document.createElement('strong'),meta=document.createElement('small');
         const ops=document.createElement('div'),use=document.createElement('input');
         line.className='sound library-item';ops.className='row clip-ops';
         name.textContent=item.name;
         meta.textContent=[soundType(item,group),reference(item),item.manual?'仅手动':''].filter(Boolean).join(' · ');
         use.type='checkbox';use.checked=!item.muted;use.setAttribute('aria-label','启用素材 '+item.name);
         use.onchange=guard(async()=>{try{await bank.mute(item.id,!use.checked);change();say(use.checked?'素材已开启':'素材已停用')}catch(e){use.checked=!use.checked;throw e}});
         ops.append(use,button('试听',()=>listen(item)),button('编辑',()=>line.replaceWith(editor({...item},item))),
           button('删除',async()=>{
             if(!confirm('从素材库删除「'+item.name+'」？'))return;
             await bank.remove(item.id);change();say('已从素材库删除');
           }));
         line.append(name,facts(item),meta,ops);body.append(line);
       }
     }
     head.append(title,toggle);block.append(head,body);mine.append(block);
     expand(!!q||openGroups.has(group)||groups.size===1);
   }
 }
 function count(){
   $('stageCount').textContent='待确认 · '+pending.length+' 条';
   $('staging').hidden=!pending.length;
 }
 function show(){
   $('pending').replaceChildren(...pending.map(item=>editor(item)));
   count();
 }
 $('localQuery').oninput=render;
 $('cancelImport').onclick=()=>{
   if(busy)return;
   pending=[];endPreview();show();$('importNotes').hidden=true;say('已取消本次导入');
 };
 async function stage(files){
   if(busy||!files.length)return;
   endPreview();lock(true);
   try{
     if(!await ready)throw Error('本地存储不可用，请检查浏览器权限');
     const known=[...bank.info,...pending].map(i=>i.digest);
     const batch=await prepare(files,decoder(),known,name=>say('正在识别 · '+name),measure);
     for(const item of batch.items){
       const original=item.name,clean=normalize(item);
       const group=clean.group||item.folder||'';
       item.name=clean.name;
       item.metadata={group,explicit:clean.explicit,keys:clean.keys||[original]};
     }
     pending.push(...batch.items);show();
     report('新增 '+batch.items.length+' 条待确认，跳过重复 '+batch.duplicates+' 条，失败 '+batch.errors.length+' 条',batch.errors);
   }finally{lock(false)}
 }
 $('folderFiles').onchange=guard(async()=>{
   const input=$('folderFiles');
   try{await stage(Array.from(input.files))}finally{input.value=''}
 });
 $('folder').hidden=!('webkitdirectory' in $('folderFiles'));
 $('commitImport').onclick=guard(async()=>{
   if(busy||!pending.length)return;
   const errors=[],left=[],totals={music:0,ambient:0,fx:0};
   lock(true);endPreview();
   try{
     for(const item of pending){
       const {kind,digest,duration,read}=item,name=item.name.trim();
       try{
         if(!name)throw Error('请补全素材名');
         checkLength(kind,duration);
         say('正在入库 · '+name);
         if(item.metadata?.explicit&&kind!=='fx')throw Error('请保留动作音分类');
         const data={name,kind,duration,digest,...item.metadata};
         defaults(data);await bank.add(data,await read());totals[kind]++;
       }catch(e){errors.push(name+' · '+e.message);left.push(item)}
     }
     pending=left;show();$('localQuery').value='';change();
     report('已入库 · 纯音乐 '+totals.music+'，环境音 '+totals.ambient+'，动作音 '+totals.fx+(left.length?'，失败 '+left.length:''),errors);
   }finally{lock(false)}
 });
 async function addLinks(items,signal,offline,progress){
   if(!await ready)throw Error('本地存储不可用');
   const errors=[];let count=0,existing=0;
   try{
     for(const [idx,item] of items.entries()){
       if(signal.aborted)break;
       progress(idx+1,items.length);
       try{
         defaults(item);
         const prior=bank.info.find(i=>!i.temporary&&((item.sourceDigest&&i.digest===item.sourceDigest)||i.originUrl===item.url));
         if(prior){
           // Retain the user's local audio, name and edits. Add only missing source metadata.
           if(!prior.originUrl||(!prior.edited&&item.group&&prior.group!==item.group)){
             const merged={...item,...prior,explicit:!!(prior.explicit||item.explicit),originUrl:item.url,
               group:prior.edited?prior.group:item.group||prior.group,keys:[...new Set([...(prior.keys||[]),...(item.keys||[])])]};
             delete merged.url;
             await bank.db('info','put',merged,prior.id);
             Object.assign(prior,merged);
           }
           existing++;continue;
         }
         if(!offline){
           if(await bank.link(item))count++;else existing++;
           continue;
         }
         const bytes=await fetchAudio(item.url,signal);
         const file=new File([bytes],item.name+'.mp3',{type:'audio/mpeg'});
         const result=await prepare([file],decoder(),bank.info.map(i=>i.digest),()=>{},measure);
         signal.throwIfAborted();
         if(result.duplicates){existing++;continue}
         if(!result.items.length)throw Error(result.errors[0]||'读取失败');
         const {digest,duration}=result.items[0],{url,...entry}=item;
         checkLength(entry.kind,duration);
         const link=bank.info.find(i=>i.url===url);
         await bank.add({...entry,...(link?.edited?{name:link.name,group:link.group,kind:link.kind,edited:true}:{}),
           muted:link?.muted??entry.muted,originUrl:url,digest,duration},bytes,link?.id);
         count++;
       }catch(e){if(!signal.aborted)errors.push(item.name+' · '+e.message)}
     }
   }finally{
     $('localQuery').value='';change();
   }
   return {count,existing,errors};
 }
 async function regroup(labels){
   if(!await ready)throw Error('本地存储不可用');
   const result=await bank.regroup(labels);
   if(result.count)change();
   return result;
 }
 return {render,regroup,addLinks,stage,stopScan,get busy(){return busy}};
}
