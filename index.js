import {channels,story,clean,demo,hash,rules,offline,analyze,request,clamp} from './score.js';
import {mount,icon} from './panel.js';
import {Bank,search,measure} from './library.js';
import {Player,keyOf} from './player.js';

const context=()=>globalThis.SillyTavern?.getContext?.();
const moduleName='gujiGramophone';
const defaults={speed:360,music:34,ambient:29,fx:55,mb:100,auto:false,follow:false,tap:true,night:false,
 ai:false,net:false,intimate:false,base:'',model:'',rules,hidden:[]};
function messageNode(id){return document.querySelector('#chat .mes[mesid="'+id+'"] .mes_text')}
function readVisible(id){
 const node=messageNode(id);
 if(!node||node.closest('[hidden],[aria-hidden=true]'))throw Error('该楼正文尚未显示，等加载完成再播放');
 const copy=node.cloneNode(true);
 // Only inspect the selected message. Remove hidden subtrees before using plain text.
 const original=node.querySelectorAll('*'), cloned=copy.querySelectorAll('*');
 for(let i=0;i<original.length;i++){
   const el=original[i];
   if(!copy.contains(cloned[i]))continue;
   const style=getComputedStyle(el);
   if(el.hidden||style.display==='none'||style.visibility==='hidden'||style.opacity==='0')cloned[i].remove();
 }
 const omit='script,style,iframe,pre,code,svg,details,button,textarea,select,input,[hidden],[aria-hidden=true],.mes_reasoning,.mes_buttons,.sdg-slot,.sdg-marker,.mes_img_container,.statusbar,[data-status-bar],[data-jijiphone],.jijiphone-embed';
 copy.querySelectorAll(omit).forEach(el=>el.remove());
 copy.querySelectorAll('br').forEach(el=>el.replaceWith('\n'));
 copy.querySelectorAll('p,div,li,blockquote,h1,h2,h3,h4,tr').forEach(el=>{el.before('\n');el.after('\n')});
 return story(clean(copy.textContent).split(/\n+/));
}
function room(){
 const c=context(),char=c.characters?.[c.characterId];
 return JSON.stringify([c.groupId??null,char?.avatar??c.characterId,c.chatId??c.getCurrentChatId?.()]);
}
function target(id){
 const c=context();
 if(id==null)id=c.chat.findLastIndex(m=>m&&!m.is_user&&!m.is_system&&m.mes?.trim());
 const m=c.chat[id];
 if(!m||m.is_user||m.is_system||!m.mes?.trim())throw Error('请先打开一条可见的角色回复');
 const key=room(),swipe=m.swipe_id??0,raw=m.mes,book=readVisible(id);
 if(!book.total)throw Error('这条回复里没有可读的正文');
 const identity=hash(JSON.stringify([key,id,swipe,raw,book.rows.map(r=>r.text)]));
 return {id,book,key,swipe,identity,valid:()=>{
   const msg=context()?.chat?.[id];
   return room()===key&&msg&&!msg.is_system&&!msg.is_user&&(msg.swipe_id??0)===swipe&&msg.mes===raw;
 }};
}
const demoTarget=()=>({id:-1,book:story(demo),identity:'demo',key:'demo',valid:()=>true});
function init(){
 const c=context();if(!c||document.getElementById('guji-gramophone'))return;
 const {root,$,host,entry}=mount();
 const previous=c.extensionSettings?.[moduleName]||{};
 const scope=previous.scope||Math.random().toString(36).slice(2)+Date.now();
 const cfg={...defaults,...previous,scope};
 const tokenSlot='gujiAudio.session.'+scope;
 function persist(){
   const values={scope};for(const k of Object.keys(defaults))values[k]=cfg[k];
   context().extensionSettings[moduleName]=values;context().saveSettingsDebounced();
 }
 let secrets={};try{secrets=JSON.parse(sessionStorage.getItem(tokenSlot)||'{}')}catch{}
 cfg.key=secrets.base===cfg.base?secrets.key||'':'';cfg.fs=secrets.fs||'';
 if(!previous.scope)persist();
 const say=t=>{$('notice').textContent=t};
 const bank=new Bank(cfg);
 const ready=bank.init().then(()=>true,()=>{say('当前浏览器无法使用本地声音库，仍可播放内置声音');return false});
 let active=null,run=null,armed=false,seeking=false,findCtl=null,modelCtl=null;
 let revision=0,autoTimer,followTimer,preview=null,preCtl,previewCtx;
 let lastPaint=-1;
 const player=new Player(cfg,bank,paint);
 const guard=fn=>async(...args)=>{try{await fn(...args)}catch(e){if(e.name!=='AbortError')say(message(e))}};
 function message(e){
   return e.name==='TimeoutError'?'请求超时，请检查网络':e.name==='TypeError'?'网络或地址异常，请检查地址和浏览器跨域权限':e.message||'操作失败';
 }
 function markActive(value){
   host.toggleAttribute('active',value);
   $('mini').hidden=!value||!$('layer').hidden;
 }
 function bar(el,v){
   el.value=v;el.style.setProperty('--value',((+el.value-Number(el.min))/(+el.max-Number(el.min))*100)+'%');
 }
 function toggleTheme(){
   host.toggleAttribute('night',cfg.night);$('theme').innerHTML=icon(cfg.night?'sun':'moon');
 }
 function clipName(cue){
   return player.clips.get(keyOf(cue))?.item?.name||bank.assets.find(i=>i.id===cue.id)?.name||cue.q||'淡出';
 }
 function row(parent,name,info,ops=[],link=''){
   const div=document.createElement('div');div.className='sound';
   const part=document.createElement('div');part.className='grow';part.textContent=name;
   const sub=document.createElement('small');sub.textContent=info;part.append(sub);div.append(part);
   if(link&&link.startsWith('https://')){
    const a=document.createElement('a');a.href=link;a.rel='noopener noreferrer';a.target='_blank';a.textContent='来源';div.append(a);
   }
   for(const [label,handler] of ops){
    const b=document.createElement('button');b.textContent=label;b.onclick=guard(handler);div.append(b);
   }
   parent.append(div);
 }
 function timeline(){
   const l=$('list');l.replaceChildren();
   const cues=player.cues;
   if(!cues.length)l.textContent=player.book?'沿用当前环境，暂无新音效':'播放后显示声音和触发段落';
   for(const cue of cues){
     const val=player.clips.get(keyOf(cue));
     const note=val?.error|| (cue.skipped?'已错过，未补播':(cue.id==='net'&&val&&!val.buffer?'正在搜索':''));
     row(l,clipName(cue),channels[cue.kind]+' · 第 '+(cue.at+1)+' 字 '+note,[['第 '+cue.line+' 段',()=>jump(cue.at)]]);
   }
 }
 function paint(why){
   const p=player,playing=p.state==='playing',total=p.book?.total||0,at=Math.floor(p.position);
   if(why){
     const pic=playing?'pause':'play';
     $('play').innerHTML=$('miniPlay').innerHTML=icon(pic);
     $('play').setAttribute('aria-label',playing?'暂停':p.state==='paused'?'继续':'播放');
     $('disc').classList.toggle('spin',playing);
     timeline();
   }
   if(!why&&lastPaint===at)return;
   lastPaint=at;
   if(!seeking){
     for(const n of ['progress','scrub'])bar($(n),total?p.position/total*1000:0);
     $('percent').textContent=(total?Math.floor(p.position/total*100):0)+'%';
   }
   $('pos').textContent=at+' / '+total+' 字';
   const music=p.loops.music?.c,amb=p.loops.ambient?.c;
   const current=p.book?.rows.find(r=>r.end>at)||p.book?.rows.at(-1);
   const header=active?.id===-1?'试听 · 雨夜来信':active?active.id+' 楼 · '+(current?'第 '+current.line+' 段':'准备中'):'等你翻开故事';
   $('track').textContent=header;
   $('sub').textContent=current?.text||'随正文播放纯音乐、环境声和动作音';
   const status={idle:'尚未开始',loading:'加载中',paused:'已暂停',ended:p.hold?'等下一楼':'已结束'};
   $('time').textContent=status[p.state]||[music&&clipName(music).split(' · ')[0],amb&&clipName(amb)].filter(Boolean).join(' / ')||'随读中';
   if(why==='ended'&&!p.hold){armed=false}
   if(why==='ended'&&p.hold)say('本楼读完，音乐和环境声延续到下一楼');
 }
 function disarm(){
   clearTimeout(autoTimer);clearTimeout(followTimer);armed=false;seeking=false;
   run?.abort();run=null;revision++;active=null;player.interrupt();markActive(false);
   $('play').disabled=$('fresh').disabled=false;paint('stop');
 }
 function stop(){
   endPreview();disarm();say('已停止播放');
 }
 function jump(pos){
   if(player.state==='ended')return start(active?.id,false,false,pos);
   player.seek(pos,true);
 }
 async function start(id,force=false,carry=false,offset=0){
   const goal=id===-1?demoTarget():target(id);
   const keep=!!(carry&&active&&goal.key===active.key&&goal.id>active.id&&player.state!=='paused');
   const beds=keep?Object.fromEntries(Object.entries(player.loops).map(([k,v])=>[k,v.c])):{};
   endPreview();run?.abort();
   const controller=run=new AbortController(),signal=controller.signal;
   const ver=++revision;
   const valid=()=>!signal.aborted&&ver===revision&&goal.valid();
   active=goal;armed=goal.id!==-1&&cfg.auto;
   player.interrupt(keep);paint('begin');markActive(true);
   $('play').disabled=$('fresh').disabled=true;
   say(goal.id===-1?'准备试听…':cfg.ai?'正在整理本轮声音…':'正在加载本地素材…');
   try{
     await player.unlock();await ready;
     if(!valid())return;
     const model=cfg.ai&&goal.id!==-1;
     const key=hash(JSON.stringify(['v2',goal.identity,model?[cfg.model,cfg.base,cfg.rules,cfg.net,cfg.intimate]:null,bank.assets.map(v=>v.id),
        Object.values(beds).map(keyOf)]));
     let plan=force?null:await bank.getScore(key).catch(()=>null),status=plan?'已使用本楼记录':'';
     if(!plan){
       let save=true;
       try{
        if(model&&(!cfg.base||!cfg.model))throw Error('请先填写副 API 地址和模型');
        plan=model?await analyze(cfg,goal.book,bank.assets,beds,signal):offline(goal.book,beds);
        status=model?'副 API 已提取本轮声音':goal.id===-1?'内置试听 · 轻点进度条可跳转':'离线规则 · 可在设置中开启副 API';
       }catch(e){
        if(!valid())return;
        plan=offline(goal.book,beds);save=false;status=message(e)+'，已改用离线规则';
       }
       if(valid()&&save)bank.saveScore(key,plan).catch(()=>{});
     }
     if(!valid())return;
     await player.load(goal.book,plan,beds,armed,signal,offset);
     if(!valid())return;
     say(status);
   }catch(e){
     if(!signal.aborted&&ver===revision){disarm();say(message(e))}
   }finally{
     if(ver===revision){
       if(!goal.valid())disarm();
       $('play').disabled=$('fresh').disabled=false;
     }
   }
 }
 const togglePlay=guard(async()=>{
   if($('play').disabled)return;
   if(player.state==='playing'){player.pause();say('已暂停，可拖动进度条');return}
   if(player.state==='paused'){
     endPreview();await player.resume();say('继续随读');return;
   }
   await start();
 });
 $('play').onclick=$('miniPlay').onclick=togglePlay;
 $('stop').onclick=$('miniStop').onclick=stop;
 $('demo').onclick=guard(()=>start(-1));
 $('redo').onclick=guard(()=>start(active?.id));
 $('fresh').onclick=guard(()=>start(active?.id===-1?undefined:active?.id,true));
 for(const n of ['scrub','progress']){
   const e=$(n);
   e.oninput=()=>{
     if(!player.book||player.state==='loading'){bar(e,0);return}
     seeking=true;bar(e,e.value);$('percent').textContent=Math.round(e.value/10)+'%';
     $('pos').textContent=Math.round(player.book.total*e.value/1000)+' / '+player.book.total+' 字';
   };
   e.onchange=guard(()=>{seeking=false;if(player.book){const pos=player.book.total*e.value/1000;if(player.state==='ended')return jump(pos);player.seek(pos)}});
   e.onpointercancel=()=>{seeking=false};
 }
 for(const k of ['speed','music','ambient','fx','mb']){
   const el=$(k);
   function setRange(){
     bar(el,cfg[k]);$(k+'Out').textContent=cfg[k]+(k==='speed'?' 字/分':k==='mb'?' M':'%');
   }
   setRange();
   el.oninput=()=>{
     if(k==='speed')player.tick();
     cfg[k]=Number(el.value);setRange();if(k!=='speed'&&k!=='mb')player.levels();
   };
   el.onchange=guard(async()=>{persist();if(k==='mb'){await bank.prune();renderLibrary()}});
 }
 toggleTheme();
 $('theme').onclick=()=>{cfg.night=!cfg.night;toggleTheme();persist()};
 const checks=['auto','ai','net','intimate','tap','follow'],fields=['base','model','key','fs','rules'];
 for(const k of checks)$(k).checked=cfg[k];
 for(const k of fields)$(k).value=cfg[k];
 $('base').oninput=()=>{if($('base').value.trim()!==cfg.base)$('key').value=''};
 function fromForm(){
   return {...cfg,...Object.fromEntries(fields.map(k=>[k,$(k).value.trim()])),...Object.fromEntries(checks.map(k=>[k,$(k).checked]))};
 }
 $('save').onclick=guard(()=>{
   const val=fromForm();
   if(val.ai&&(!val.model||!val.base))throw Error('请先填好副 API 地址和模型');
   if(!val.rules)val.rules=rules;
   if(!val.auto){armed=false;player.hold=false;if(player.state==='ended')disarm()}else if(active?.id>=0){armed=true;player.hold=true}
   if(run&&(cfg.ai!==val.ai||cfg.net!==val.net||cfg.intimate!==val.intimate||cfg.base!==val.base||cfg.fs!==val.fs||cfg.key!==val.key))disarm();
   if(cfg.intimate!==val.intimate||cfg.fs!==val.fs){findCtl?.abort();results=[];drawResults();endPreview()}
   Object.assign(cfg,val);
   persist();
   sessionStorage.setItem(tokenSlot,JSON.stringify({base:val.base,key:val.key,fs:val.fs}));
   renderLibrary();say('已保存，提取设置在下次分析时生效');
 });
 $('reset').onclick=()=>{$('rules').value=rules;say('已填入默认提示词，保存后生效')};
 $('fetchModels').onclick=guard(async()=>{
   const v=fromForm();if(!v.base)throw Error('请先填写接口地址');
   modelCtl?.abort();modelCtl=new AbortController();
   const {signal}=modelCtl;
   say('正在拉取模型…');
   const j=await request(v,signal);
   if(signal.aborted||v.base!==$('base').value.trim())return;
   const list=(j.data||j.models||[]).map(v=>v.id||v.name||v).filter(s=>typeof s==='string');
   if(!list.length)throw Error('未获取到模型，可直接输入');
   $('models').replaceChildren(...list.map(t=>new Option(t,t)));
   if(!$('model').value)$('model').value=list[0];
   say('已拉取 '+list.length+' 个模型，点模型框可选择或输入');
 });

 function endPreview(){
   preCtl?.abort();
   if(preview){preview.stop();preview=null}
 }
 function audition(){
   if(player.state==='playing')player.pause();
   endPreview();preCtl=new AbortController();
   if(!previewCtx)previewCtx=new AudioContext();
   if(previewCtx.state==='suspended')previewCtx.resume().catch(()=>{});
   return preCtl.signal;
 }
 async function listen(item){
   const signal=audition();say('正在准备试听…');
   const clip=await bank.read(item,previewCtx,signal,true);signal.throwIfAborted();
   const src=previewCtx.createBufferSource(),gain=previewCtx.createGain();
   src.buffer=clip.buffer;gain.gain.value=clip.scale*.48;src.connect(gain).connect(previewCtx.destination);
   preview=src;src.start(0,clip.offset);
   src.onended=()=>{if(preview===src){preview=null;say('试听结束')}};
   if(item.link)lastHeard={ref:item.ref,bytes:clip.bytes};
   say('试听中 · '+item.name);
 }
 let lastHeard=null,results=[];
 function reference(item){
   return item.source?item.source+' · '+item.credit+' · CC0':item.builtin?'内置':'本地导入';
 }
 function drawResults(){
   const found=$('found');found.replaceChildren();
   for(const item of results)row(found,item.name,reference(item)+' · '+Math.round(item.duration)+' 秒',[
     ['试听',()=>listen(item)],
     ['收录',async()=>{
       if(lastHeard?.ref!==item.ref)throw Error('请先试听本条素材，确认内容合适');
       if(item.kind==='music'&&!confirm('确认这首曲子没有歌词、哼唱或其他人声？'))return;
       const chosen=await bank.add(item,lastHeard.bytes);renderLibrary();say('已收录 '+chosen.name);
     }],['屏蔽',()=>hide(item)]
   ],item.homepage);
 }
 async function hide(item){
   endPreview();cfg.hidden=[...new Set([...cfg.hidden,item.ref])];persist();
   for(const meta of bank.info.filter(i=>i.ref===item.ref&&i.temporary))await bank.remove(meta.id);
   results=results.filter(i=>i.ref!==item.ref);drawResults();renderLibrary();say('已屏蔽在线素材，手动收录的副本仍保留');
 }
 function renderLibrary(){
   $('usage').textContent=(bank.size/1048576).toFixed(1)+' MB · '+bank.info.filter(i=>i.temporary).length+' 条';
   $('source').textContent=(cfg.fs?'Freesound':'Openverse')+' · 仅搜索 CC0 素材，请试听后再收录';
   $('mine').replaceChildren();$('cached').replaceChildren();
   for(const item of bank.assets.filter(i=>i.kind===$('kind').value)){
     const ops=[['试听',()=>listen(item)]];
     if(!item.builtin)ops.push(['移除',async()=>{if(confirm('移除「'+item.name+'」？')){endPreview();await bank.remove(item.id);renderLibrary()}}]);
     row($('mine'),item.name,reference(item),ops,item.homepage);
   }
   for(const item of bank.info.filter(i=>i.temporary))row($('cached'),item.name,reference(item),[
     ['试听',()=>listen(item)],['收录',async()=>{
      const data=await bank.db('clips','get',item.id);
      await bank.add(item,data);await bank.remove(item.id);renderLibrary();say('已保存到我的声音');
     }],['屏蔽',()=>hide(item)]
   ],item.homepage);
   $('unhide').hidden=!cfg.hidden.length;
 }
 $('unhide').onclick=()=>{cfg.hidden=[];persist();renderLibrary();say('已解除屏蔽')};
 $('clear').onclick=guard(async()=>{await bank.prune(true);renderLibrary();say('临时缓存已清空')});
 $('kind').onchange=()=>{findCtl?.abort();results=[];drawResults();renderLibrary();endPreview()};
 $('quiet').onclick=()=>{endPreview();say('试听已停止')};
 $('search').onclick=guard(async()=>{
   findCtl?.abort();findCtl=new AbortController();
   const {signal}=findCtl;say('正在搜索…');
   results=[];drawResults();
   const items=await search($('kind').value,$('query').value,cfg,signal,true);
   if(signal.aborted)return;
   results=items;drawResults();say(items.length?'找到 '+items.length+' 条候选，收录前请先试听':'未找到可用音频，试试更短的英文关键词');
 });
 $('upload').onclick=()=>{$('files').click()};
 $('files').onchange=guard(async()=>{
   const files=Array.from($('files').files);$('files').value='';
   const kind=$('kind').value;if(!files.length)return;
   if(kind==='music'&&!confirm('确认选中的配乐都是无歌词、无人声的纯音乐？'))return;
   if(!previewCtx)previewCtx=new AudioContext();
   let count=0,reason='';
   for(const f of files)try{
     if(f.size>24*1048576)throw Error('单个文件不能超过 24 MB');
     const bytes=await f.arrayBuffer();
     const buf=await previewCtx.decodeAudioData(bytes.slice(0));
     const max={music:360,ambient:150,fx:18}[kind];
     if(buf.duration>max)throw Error('该类音频最长 '+max+' 秒');
     measure(buf,kind);
     await bank.add({name:f.name.replace(/\.[^.]+$/,'').slice(0,90),kind},bytes);count++;
   }catch(e){reason=e.message}
   renderLibrary();say('成功导入 '+count+' / '+files.length+' 条'+(reason?' · '+reason:''));
 });
 ready.then(renderLibrary);
 root.querySelector('[data-tab="sounds"]').addEventListener('click',renderLibrary);
 $('layer').addEventListener('click',e=>{
   if($('layer').hidden||e.target.closest('nav'))endPreview();
 });
 root.addEventListener('keydown',e=>{if(e.key==='Escape')endPreview()});
 function anchor(p){
   if(!p||!active||active.id<0||!player.book||!['playing','paused'].includes(player.state))return null;
   const node=messageNode(active.id);
   if(!node||!node.contains(p)||p.closest('details,pre,button,textarea,a,.sdg-slot'))return null;
   const t=clean(p.textContent).trim();
   const matches=player.book.rows.filter(r=>r.text===t||r.text.startsWith(t.slice(0,25)));
   return t&&matches.length===1?matches[0]:null;
 }
 const chat=document.getElementById('chat');
 chat?.addEventListener('click',e=>{
   if(!cfg.tap||!$('layer').hidden||e.target.closest('button,input,select,a,summary,details')||!getSelection()?.isCollapsed)return;
   const r=anchor(e.target.closest('p,li,blockquote'));
   if(r)player.seek(r.start,true);
 });
 let userScroll=0;
 for(const name of ['touchmove','wheel'])chat?.addEventListener(name,()=>userScroll=performance.now()+1200,{passive:true});
 chat?.addEventListener('scroll',()=>{
   if(!cfg.follow||!$('layer').hidden||performance.now()>userScroll||!active||active.id<0)return;
   clearTimeout(followTimer);
   followTimer=setTimeout(()=>{
     if(!active||active.id<0||!active.valid())return;
     const box=chat.getBoundingClientRect(),y=box.top+box.height*.38;
     for(const p of messageNode(active.id)?.querySelectorAll('p,li')||[]){
       const b=p.getBoundingClientRect();if(b.bottom<y||b.top>box.bottom)continue;
       const r=anchor(p);
       if(r&&Math.abs(player.position-r.start)>Math.max(35,cfg.speed/10))player.seek(r.start);
       break;
     }
   },320);
 },{passive:true});
 const events=c.eventTypes||c.event_types;
 const on=(key,cb)=>{if(events?.[key])c.eventSource?.on(events[key],cb)};
 on('CHAT_CHANGED',()=>{stop();say('已切换聊天，点播放开始新故事')});
 on('CHARACTER_DELETED',()=>stop());
 const invalidated=()=>{
   clearTimeout(autoTimer);
   if(active&&active.id>=0&&!active.valid()){
     const was=armed;disarm();armed=was;markActive(was);say('正文内容已变更，已停止旧声音');
   }
 };
 on('MESSAGE_EDITED',id=>{
   const current=active?.id===Number(id);invalidated();
   if(current)upcoming(id);
 });
 on('MESSAGE_UPDATED',()=>{if(active&&!active.valid())invalidated()});
 for(const name of ['MESSAGE_DELETED','MESSAGE_SWIPE_DELETED'])on(name,invalidated);
 let streaming=false,pending;
 function upcoming(id){
   if(document.hidden||!armed||!cfg.auto||player.state==='paused'||id==null||streaming)return;
   const m=context().chat[id];if(!m||m.is_user||m.is_system||!m.mes?.trim()||m.mes==='...')return;
   clearTimeout(autoTimer);
   autoTimer=setTimeout(guard(async()=>{
     if(!armed||!cfg.auto||streaming||player.state==='paused'||m!==context().chat[id])return;
     if(active?.id===id&&active.valid())return;
     await start(Number(id),false,true);
   }),350);
 }
 on('MESSAGE_SWIPED',id=>{
    invalidated();upcoming(id);
 });
 on('GENERATION_STARTED',(type,_args,dry)=>{
    if(dry||type==='quiet')return;
    streaming=true;pending=undefined;
    if(['swipe','regenerate'].includes(type)&&active?.id>=0&&active.id===context().chat.length-1){
       const was=armed;disarm();armed=was;markActive(was);say('等待新回复');
    }
 });
 on('CHARACTER_MESSAGE_RENDERED',id=>{pending=id;upcoming(id)});
 on('MESSAGE_RECEIVED',id=>{pending=id;upcoming(id)});
 on('GENERATION_ENDED',()=>{streaming=false;invalidated();upcoming(pending);pending=undefined});
 on('GENERATION_STOPPED',()=>{streaming=false;pending=undefined;invalidated()});
 document.addEventListener('visibilitychange',()=>{
   if(document.hidden){endPreview();clearTimeout(autoTimer);if(player.state==='playing')player.pause();else if(player.state!=='paused')disarm()}
 });
 // Local extension hook only. No voice vendor, prompt or upload is enabled by this plug-in.
 let voice;
 globalThis.GujiGramophone=Object.freeze({
   open:()=>entry.click(),stop,
   setDucking(fraction=1){player.duck=clamp(fraction,0,1,1);player.levels()},
   registerVoiceAdapter(fn){if(fn!=null&&typeof fn!=='function')throw TypeError('需要语音函数');voice=fn},
   async speak({role,text,signal}){
     if(!voice)throw Error('尚未接入语音服务');
     return voice({role,text,signal});
   },
   getProgress(){return {state:player.state,position:player.position,total:player.book?.total||0,messageId:active?.id}}
 });
 paint('init');
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
