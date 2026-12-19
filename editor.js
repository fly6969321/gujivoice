import {icon} from './art.js';
import {lineKey} from './casting.js';
import {channels,queryText,rules} from './score.js';
import {rangeLabel,secondsLabel} from './timeline.js';

function element(tag,text,cls){
 const el=document.createElement(tag);
 if(text)el.textContent=text;
 if(cls)el.className=cls;
 return el;
}
function control(tag,label,value){
 const field=element(tag);
 field.setAttribute('aria-label',label);
 if(value!=null)field.value=value;
 return field;
}
function card(parent,name,detail){
 const box=element('div','','card'),head=element('div','','row');
 head.append(element('strong',name),element('small',detail));
 box.append(head);parent.append(box);
 return box;
}
function invalid(field,message){
 field.focus();throw Error(message);
}

// Drafts are detached from the live timeline. Buffering updates may repaint
// the whole queue while the user types, including while the keyboard is open.
function editLine(parent,line){
 const {text,role,character,name,tone,start,end}=line;
 const who=role==='narrator'?'旁白':character||'台词';
 const box=card(parent,who+' · '+name,rangeLabel(start,end));
 if(tone)box.append(element('small','语气 · '+tone));
 const input=control('textarea',who+'配音稿',text);
 input.rows=Math.min(6,Math.max(2,Math.ceil(Array.from(text).length/16)));
 box.append(input);
 const original=line.original??text;
 const reset=element('button','恢复原句');
 reset.hidden=original===text;
 input.oninput=()=>{reset.hidden=input.value.trim()===original};
 reset.onclick=()=>{input.value=original;reset.hidden=true};
 box.append(reset);
 return edits=>{
   const value=input.value.trim();
   if(!/[\p{L}\p{N}]/u.test(value))invalid(input,'配音稿需要包含文字或数字');
   if(value!==original)edits[lineKey(line)]=value;
   else delete edits[lineKey(line)];
 };
}

function editSound(parent,{cue,anchor,end},assets,report){
 const label=channels[cue.kind];
 const detail=cue.continued?'承接上楼':rangeLabel(cue.at,end);
 const box=card(parent,label+(anchor?' · '+anchor:''),detail);
 const name=report?.name||assets.find(a=>a.id===cue.id)?.name||cue.q||label;
 const duration=report?.seconds||cue.seconds;
 if(cue.kind==='fx'&&duration)box.append(element('small','时长 · '+secondsLabel(duration)));
 const source=control('select',label+'素材');
 source.add(new Option((cue.id==='net'?'在线 · ':'')+name,cue.id));
 const matches=item=>item.kind===cue.kind&&!item.manual&&item.id!==cue.id;
 if(assets.some(matches)){
   // A large imported library can contain thousands of clips. Populate only
   // the picker being opened, rather than copying every option for every cue.
   const populate=()=>{
     if(source.options.length>1)return;
     const options=document.createDocumentFragment();
     for(const item of assets)if(matches(item))options.append(new Option(item.name,item.id));
     source.append(options);
   };
   source.onpointerdown=source.onfocus=populate;
   box.append(source);
 }else box.append(element('small',name));
 const query=control('input',label+'英文搜索词',cue.q);
 if(cue.id==='net'){
   query.maxLength=85;query.placeholder='英文搜索词';box.append(query);
   source.onchange=()=>{query.hidden=source.value!=='net'};
 }
 const level=element('label','音量','slider'),out=element('output');
 const gain=control('input',label+'音量');
 gain.type='range';gain.min=0;gain.max=100;
 gain.value=Math.round((cue.gain??.8)*100);
 const initial=gain.value;
 gain.oninput=()=>{out.textContent=gain.value+'%';gain.style.setProperty('--value',out.textContent)};
 gain.oninput();level.append(gain,out);box.append(level);
 return ()=>{
   const next={...cue};
   if(initial!==gain.value)next.gain=Number(gain.value)/100;
   if(source.value!==cue.id){
     next.id=source.value;next.q='';
     delete next.traits;delete next.backup;delete next.matched;delete next.startSec;
   }else if(cue.id==='net'&&query.value.trim()!==cue.q){
     const q=queryText(query.value);
     if(!q||q!==query.value.trim().replace(/\s+/g,' '))invalid(query,'请用英文、数字、空格或短横线填写搜索词');
     next.q=q;delete next.traits;
   }
   return next;
 };
}

export function bindEditors({$,getPlan,assets,savePlan,saveRules,editCastRules}){
 const dialog=$('editor'),body=$('editorBody'),error=$('editorError'),save=$('editorSave');
 const viewport=globalThis.visualViewport;
 function fit(){
   if(!viewport)return;
   dialog.style.setProperty('--edit-height',Math.max(0,viewport.height-14)+'px');
   dialog.style.setProperty('--edit-y',viewport.offsetTop+viewport.height/2+'px');
   dialog.style.setProperty('--edit-x',viewport.offsetLeft+viewport.width/2+'px');
 }
 function open(title,pic,hint,submit){
   $('editorTitle').innerHTML=icon(pic)+title;
   $('editorHint').textContent=hint;
   error.hidden=true;save.disabled=false;save.hidden=!submit;
   save.onclick=async()=>{
     if(!submit||save.disabled)return;
     error.hidden=true;save.disabled=true;
     try{await submit();dialog.close()}
     catch(e){error.textContent=e.message||'保存失败，请重试';error.hidden=false}
     finally{save.disabled=false}
   };
   fit();dialog.showModal();body.scrollTop=0;
   viewport?.addEventListener('resize',fit);
   viewport?.addEventListener('scroll',fit);
 }
 dialog.onclose=()=>{
   if(dialog.open)return;
   viewport?.removeEventListener('resize',fit);
   viewport?.removeEventListener('scroll',fit);
   body.replaceChildren();save.onclick=null;
 };
 dialog.oncancel=e=>{if(save.disabled)e.preventDefault()};
 $('editorClose').onclick=$('editorCancel').onclick=()=>{if(!save.disabled)dialog.close()};
 function openText(field,title,hint,value,submit){
   const draft=control('textarea',title+'草稿',value);
   draft.id=field+'Draft';draft.className='rule-draft';draft.placeholder=$(field).placeholder;
   body.replaceChildren(draft);
   open(title,'marker',hint,()=>submit(draft.value));
 }
 $('expandRules').onclick=()=>openText('rules','提取提示词','下次提取生效。留空保存可恢复默认提示词。',
   $('rules').value,value=>saveRules(value.trim()||rules));
 $('expandCastRules').onclick=()=>{
   const {value,save}=editCastRules();
   openText('castRules','角色匹配规则','规则仅用于当前角色卡或群聊。留空保存可清除规则。',value,save);
 };
 $('expandQueue').onclick=()=>{
   const view=getPlan();
   body.replaceChildren();
   if(!view||!view.lines.length&&!view.sounds.length){
     open('本轮声音','music',view?'本楼没有可编辑的配音、配乐或音效。':'提取后可在这里修改配音稿、配乐和音效。');
     return;
   }
   const entries=assets();
   const lines=view.lines.map(s=>editLine(body,s));
   const sounds=new Map(view.sounds.map(s=>[s.cue,editSound(body,s,entries,s.report)]));
   open('本轮声音 · '+view.id+' 楼','music','只改本楼的声音，保留聊天原文。下次播放生效，重新提取会覆盖修改。',()=>{
     if(!view.current())throw Error('楼层或声音已变化，请重新打开放大框');
     const speechEdits={...view.speechEdits};
     for(const read of lines)read(speechEdits);
     const plan=[];
     // Materialize incoming beds at the start of this floor for standalone
     // replays. Keep all original stop events even though they have no card.
     for(const [cue,read] of sounds)if(cue.continued){
       const next=read();delete next.continued;delete next.until;delete next.anchorLength;
       plan.push(next);
     }
     for(const cue of view.plan)plan.push(sounds.has(cue)?sounds.get(cue)():{...cue});
     for(const cue of plan)delete cue.skipped;
     return savePlan(view,{plan,speechEdits});
   });
 };
}
