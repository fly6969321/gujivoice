import {packItem} from './story-pack.js';
import {channels,story,demo,auditionPlan,auditionTrack,hash,rules,offline,analyze,request,clamp} from './score.js';
import {bindMaterials} from './materials.js';
import {mount,icon} from './panel.js';
import {Bank,search,measure} from './library.js';
import {sites,chosenSite,bindSites,siteKey} from './sites.js';
import {route} from './acoustics.js';
import {bindArrangement,normalizeCue} from './arrange.js';
import {bindPacks} from './packs.js';
import {extras,flags,texts,bindPreferences} from './preferences.js';
import {bindReadingGestures} from './gestures.js';
import {Reader,readFloor,pointInFloor,maskStory,omit} from './reader.js';
import {Player,keyOf} from './player.js';

const context=()=>globalThis.SillyTavern?.getContext?.();
const moduleName='gujiGramophone';
const defaults={...extras,controlsVersion:1,speed:60,readMode:'highlight',site:'',siteModels:{},music:34,ambient:29,fx:55,mb:100,auto:false,follow:false,tap:true,night:false,
 ai:false,net:false,packEnabled:true,intimate:false,base:'',model:'',rules,hidden:[]};
function messageNode(id){return document.querySelector('#chat .mes[mesid="'+id+'"] .mes_text')}
function room(){
 const c=context(),char=c.characters?.[c.characterId];
 return JSON.stringify([c.groupId??null,char?.avatar??c.characterId,c.chatId??c.getCurrentChatId?.()]);
}
function buildTarget(id,cfg){
 const c=context();
 if(id==null)id=c.chat.findLastIndex(m=>m&&!m.is_user&&!m.is_system&&m.mes?.trim());
 const m=c.chat[id];
 if(!m||m.is_user||m.is_system||!m.mes?.trim())throw Error('请先打开一条可见的角色回复');
 const key=room(),swipe=m.swipe_id??0,raw=m.mes,floor=readFloor(messageNode(id),cfg),book=floor.book;
 if(!book.total)throw Error('这条回复里没有可读的正文');
 const identity=hash(JSON.stringify([key,id,swipe,raw,book.rows.map(r=>r.text)]));
 return {id,book,floor,key,swipe,identity,valid:()=>{
   const msg=context()?.chat?.[id];
   return room()===key&&msg&&!msg.is_system&&!msg.is_user&&(msg.swipe_id??0)===swipe&&msg.mes===raw;
 }};
}
const demoTarget=()=>({id:-1,book:story(demo),identity:'demo',key:'demo',valid:()=>true});
function init(){
 const c=context();if(!c||document.getElementById('guji-gramophone'))return;
 const {root,$,host,entry,close}=mount();
 const previous=c.extensionSettings?.[moduleName]||{};
 const scope=previous.scope||Math.random().toString(36).slice(2)+Date.now();
 const cfg={...defaults,scope};
 for(const k of Object.keys(defaults))if(Object.hasOwn(previous,k))cfg[k]=previous[k];
 // 0.2.0 saved false even when the user had never touched the floating button.
 const upgrading=!previous.controlsVersion;
 if(upgrading)cfg.orbEnabled=true;
 if(typeof cfg.rules!=='string'||!cfg.rules.trim())cfg.rules=rules;
 if(!cfg.site)cfg.site=previous.base?'manual':sites(c)[0].id;
 if(!previous.readMode&&cfg.speed===360)cfg.speed=defaults.speed;
 cfg.speed=clamp(Math.round(cfg.speed),10,1500,60);
 const target=id=>buildTarget(id,cfg);
 const tokenSlot='gujiAudio.session.'+scope;
 // Retain inactive, user-authored text without loading it into the editor or requests.
 const oldPrompts=Array.isArray(previous.promptPresets)?previous.promptPresets
   .filter(p=>typeof p?.rules==='string').map(({name,rules})=>({name,rules})):[];
 function persist(){
   const values={scope};for(const k of Object.keys(defaults))values[k]=cfg[k];
   if(oldPrompts.length)values.promptPresets=oldPrompts;
   context().extensionSettings[moduleName]=values;context().saveSettingsDebounced();
 }
 let secrets={};try{secrets=JSON.parse(sessionStorage.getItem(tokenSlot)||'{}')}catch{}
 cfg.key=secrets.base===cfg.base?secrets.key||'':'';cfg.fs=secrets.fs||'';
 if(upgrading||!previous.scope||!previous.readMode)persist();
 const history=[];
 const say=t=>{
   $('notice').textContent=t;
   if(/正在识别|正在入库/.test(t))return;
   history.unshift(new Date().toLocaleTimeString()+'  '+String(t).slice(0,180));
   history.length=Math.min(history.length,25);$('logs').textContent=history.join('\n');
 };
 $('clearLogs').onclick=()=>{history.length=0;$('logs').textContent='暂无记录'};
 const bank=new Bank(cfg);
 const ready=bank.init().then(()=>true,()=>{say('当前浏览器无法使用本地声音库，仍可播放内置声音');return false});
 let previousFloor=null,active=null,run=null,armed=false,findCtl=null;
 let revision=0,autoTimer,followTimer,preview=null,preCtl,previewCtx;
 const reader=new Reader();
 let chat,observer,resetGestures;
 let lastPaint=-1,userScroll=0,editCtl,editor,testCtl;

 const player=new Player(cfg,bank,paint);
 function showSource(result=''){
   $('planSource').textContent=result||(cfg.ai?'副 API · '+(cfg.model||'请选择中转站和模型'):'离线匹配 · 需要副模型时，请在设置中开启副 API');
 }
 showSource();
 function warn(text){
   say(text);
   if($('layer').hidden)globalThis.toastr?.warning?.(text,'咕叽留声机');
 }
 const guard=fn=>async(...args)=>{try{await fn(...args)}catch(e){if(e.name!=='AbortError')warn(message(e))}};
 function message(e){
   return e.name==='TimeoutError'?'请求超时，请检查网络':e.name==='TypeError'?'网络或地址异常，请检查地址和浏览器跨域权限':e.message||'操作失败';
 }
 function updateFloor(el){
   const id=Number(el.closest('.mes')?.getAttribute('mesid'));
   const selected=active?.id===id;
   const state=selected?player.state:'idle';
   const waiting=selected&&(state==='idle'||state==='loading');
   const [toggle,stopButton]=el.children;
   const label=waiting?'正在准备声音':state==='playing'?'暂停随读':state==='paused'?'继续随读':'随读本楼';
   const pic=state==='playing'?'pause':waiting?'again':'play';
   if(toggle.title!==label){
     toggle.innerHTML=icon(pic);toggle.title=label;toggle.setAttribute('aria-label',label);
     toggle.disabled=waiting;el.dataset.state=state;
   }
   stopButton.hidden=!selected||(state==='ended'&&!player.hold);
 }
 function updateButtons(){chat?.querySelectorAll('.guji-floor').forEach(updateFloor)}
 function addButtons(mes){
   const id=Number(mes.getAttribute('mesid')),msg=context().chat[id];
   const bar=mes.querySelector('.mes_buttons')||mes.querySelector('.ch_name');
   if(!bar)return;
   const found=bar.querySelector('.guji-floor');
   if(!cfg.enabled||!msg||msg.is_user||msg.is_system){found?.remove();return}
   if(found?.firstElementChild?.onclick){updateFloor(found);return}
   found?.remove();
   const el=document.createElement('span'),toggle=document.createElement('button'),cancel=document.createElement('button');
   el.className='guji-floor';toggle.type=cancel.type='button';
   cancel.innerHTML=icon('stop');cancel.title='停止随读，恢复全文';cancel.setAttribute('aria-label',cancel.title);
   cancel.onclick=e=>{e.stopPropagation();stop()};
   toggle.onclick=guard(e=>{
     e.stopPropagation();
     const id=Number(mes.getAttribute('mesid'));
     if(active?.id===id&&active.valid()&&['playing','paused'].includes(player.state))return togglePlay();
     return start(id);
   });
   el.append(toggle,cancel);bar.prepend(el);updateFloor(el);
 }
 function scan(){
   const current=document.getElementById('chat');
   if(current!==chat){
     observer?.disconnect();chat=current;
     if(chat){
       prefs.refresh();
       observer?.observe(chat,{subtree:true,childList:true,attributes:true,attributeFilter:['mesid']});
     }
   }
   chat?.querySelectorAll('.mes[mesid]').forEach(addButtons);
 }
 function redraw(){
   if(!active?.floor||!['playing','paused'].includes(player.state))return;
   reader.attach(active.floor,cfg);reader.draw(Math.floor(player.position));
 }
 function bar(el,v){
   el.value=v;el.style.setProperty('--value',((+el.value-Number(el.min))/(+el.max-Number(el.min))*100)+'%');
 }
 function toggleTheme(){
   host.toggleAttribute('night',cfg.night);$('theme').innerHTML=icon(cfg.night?'sun':'moon');
 }
 function clipName(cue){
   if(cue.id===auditionTrack.id)return auditionTrack.name;
   return player.clips.get(keyOf(cue))?.item?.name||player.reports.get(keyOf(cue))?.name||bank.assets.find(i=>i.id===cue.id)?.name||cue.q||'淡出';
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
     const key=keyOf(cue),val=player.clips.get(key),report=player.reports.get(key);
     const error=val?.error||report?.error;
     const fallback=report?.fallback?report.fallback+'，已改用内置音效':'';
     const provider=cfg.fs?'Freesound':'Openverse';
     const ready=report?.source?'已就绪 · '+report.source:report?.name?'本地素材':'';
     const state=error||fallback||ready||(val?'正在搜索 · '+provider:'待加载');
     const packState=error||fallback||(report?.name?'内置剧情库':val?'正在加载剧情音频':'待加载');
     const note=[cue.id==='net'?[cue.q,state].join(' · '):packItem(cue.id)?packState:error,
       cue.skipped&&!error?'已错过触发字，点段落重播':''].filter(Boolean).join(' · ');
     const ops=[['第 '+cue.line+' 段',()=>jump(cue.at)]];
     if(cue.id!=='stop'&&active?.floor)ops.unshift([error?'重试试听':'试听',()=>previewCue(cue)]);
     row(l,clipName(cue),channels[cue.kind]+(cue.wait?' · 等待':'')+' · 第 '+(cue.at+1)+' 字 '+note,ops);
   }
 }
 function paint(why){
   const p=player,playing=p.state==='playing',total=p.book?.total||0,at=Math.floor(p.position);
   if(why){
     const pic=playing?'pause':'play';
     $('play').innerHTML=icon(pic);updateButtons();
     $('play').setAttribute('aria-label',playing?'暂停':p.state==='paused'?'继续':'播放');
     $('disc').classList.toggle('spin',playing);
     timeline();
   }
   if(!why&&lastPaint===at)return;
   lastPaint=at;
   if(p.state==='ended')reader.clear();
   else if(active?.floor&&(playing||p.state==='paused')){
     if(!active.valid()){disarm();return}
     if(!active.floor.node.isConnected||reader.view&&!reader.connected()){
       // Themes may re-render a floor without changing the actual reply.
       reader.clear();
       let updated;
       try{updated=target(active.id)}catch{disarm();return}
       if(updated.identity!==active.identity){disarm();return}
       active=updated;
     }
     if(!reader.view)reader.attach(active.floor,cfg);
     reader.draw(at,playing&&$('layer').hidden&&performance.now()>=userScroll);
   }
   $('pos').textContent=total?'第 '+Math.min(at+1,total)+' 字 · 共 '+total+' 字':'';
   const music=p.loops.music?.c,amb=p.loops.ambient?.c;
   const current=p.book?.rows.find(r=>r.end>at)||p.book?.rows.at(-1);
   const header=active?.id===-1?'试听 · 雨夜来信':active?active.id+' 楼 · '+(current?'第 '+current.line+' 段':'准备中'):'等你翻开故事';
   $('track').textContent=header;
   const text=current?.text||'随正文播放纯音乐、环境声和动作音';
   if(current&&active?.id===-1&&p.state!=='ended'){
     const letters=Array.from(text),i=at-current.start,mark=document.createElement('mark');
     mark.textContent=letters[i]||'';
     $('sub').replaceChildren(letters.slice(0,i).join(''),mark,cfg.readMode==='highlight'?letters.slice(i+1).join(''):'');
   }else $('sub').textContent=text;
   const status={idle:'尚未开始',loading:'加载中',paused:'已暂停',ended:p.hold?'等下一楼':'已结束'};
   $('time').textContent=status[p.state]||[music&&clipName(music).split(' · ')[0],amb&&clipName(amb)].filter(Boolean).join(' / ')||'随读中';
   if(why==='ended'&&!p.hold){armed=false}
   if(why==='ended'&&p.hold)say('本楼读完，音乐和环境声延续到下一楼');
 }
 function disarm(){
   clearTimeout(autoTimer);clearTimeout(followTimer);resetGestures?.();armed=false;reader.clear();
   run?.abort();run=null;revision++;active=null;player.interrupt();
   $('play').disabled=$('fresh').disabled=false;paint('stop');
 }
 function stop(){
   editCtl?.abort();editor?.close();endPreview();disarm();showSource();say('已停止播放');
 }
 function jump(pos){
   if(active?.id>=0)close();
   if(player.state==='ended')return start(active?.id,false,false,pos);
   player.seek(pos,true);
 }
 function selectedId(){
   return active?.id>=0?active.id:previousFloor?.key===room()&&context().chat[previousFloor.id]?previousFloor.id:undefined;
 }
 function requireEnabled(){
   if(!cfg.enabled)throw Error('请先在设置中启用咕叽留声机');
 }
 async function preparePlan(goal,beds,signal,force=false){
   const assets=bank.assets,model=cfg.ai;
   const key=goal.identity+':'+hash(JSON.stringify(['v7',model?[cfg.model,siteKey(context(),cfg),cfg.rules,cfg.net,cfg.intimate]:null,
     assets.map(v=>[v.id,v.kind,v.name]),Object.values(beds).map(keyOf)]));
   const manualKey='edit:'+goal.identity;
   const mode=model?'副 API · '+cfg.model:'离线匹配';
   if(!force){
     const manual=await bank.getScore(manualKey).catch(()=>null);
     if(manual){
       try{return {plan:manual.map(c=>normalizeCue(c,goal.book,assets,cfg.net)),status:'本楼手动编排'}}
       catch{warn('手动方案引用的素材不可用，本次重新匹配')}
     }
     const previous=await bank.getScore(key).catch(()=>null);
     if(previous)return {plan:previous,status:mode+' · 已使用本楼记录'};
   }
   signal.throwIfAborted();
   if(!goal.valid())throw Error('楼层已变化');
   let plan;
   try{
     if(model&&(!cfg.model||(cfg.site==='manual'&&!cfg.base)))throw Error('请先选择中转站和模型');
     plan=model?await analyze(cfg,goal.book,assets,beds,signal):offline(goal.book,beds,assets);
   }catch(e){
     signal.throwIfAborted();
     return {failed:true,plan:offline(goal.book,beds,assets),status:'副 API 提取失败，已改用离线匹配 · '+message(e)};
   }
   signal.throwIfAborted();
   if(goal.valid()){
     if(force)await bank.removePlan(manualKey).catch(()=>{});
     await bank.saveScore(key,plan).catch(()=>{});
   }
   return {plan,status:mode};
 }
 async function start(id,force=false,carry=false,offset=null,provided=null){
   requireEnabled();editCtl?.abort();editor?.close();
   if(id!==-1){
     endPreview();
     if(active?.id===-1){disarm();showSource()}
   }
   reader.clear();
   let goal;
   try{goal=id===-1?demoTarget():target(id)}catch(e){redraw();throw e}
   if(goal.floor&&streaming&&goal.id===context().chat.length-1){redraw();throw Error('请等这条回复生成完再随读')}
   const keep=!!(carry&&active&&goal.key===active.key&&goal.id>active.id&&player.state!=='paused');
   const beds=keep?Object.fromEntries(Object.entries(player.loops).map(([k,v])=>[k,v.c])):{};
   endPreview();run?.abort();
   const controller=run=new AbortController(),signal=controller.signal;
   const ver=++revision;
   const valid=()=>!signal.aborted&&ver===revision&&goal.valid();
   if(goal.floor)previousFloor={key:goal.key,id:goal.id};
   active=goal;armed=goal.id!==-1&&cfg.auto;
   player.interrupt(keep);userScroll=0;
   if(goal.floor&&!carry)close();
   paint('begin');
   const sample=goal.id===-1;
   $('play').disabled=true;$('fresh').disabled=!sample;
   say(sample?'准备试听…':cfg.ai?'正在整理本轮声音…':'正在加载本地素材…');
   showSource(sample?'独立试听 · 雨夜来信':goal.id+' 楼 · 正在匹配声音…');
   try{
     // Mark the chosen character while the model and clips are loading.
     if(goal.floor&&offset!==null){reader.attach(goal.floor,cfg);reader.draw(offset)}
     await player.unlock();await ready;
     if(!valid())return;
     const result=sample?{plan:auditionPlan(goal.book),status:'独立试听 · 雨夜来信'}:
       provided?.identity===goal.identity?{plan:provided.plan,status:'本楼手动编排'}:await preparePlan(goal,beds,signal,force);
     const {plan,failed}=result;
     const status=(sample?'':goal.id+' 楼 · ')+result.status;
     if(!valid())return;
     const online=plan.filter(c=>c.id==='net').length;
     const detail=online?' · '+(cfg.fs?'Freesound':'Openverse')+' 检索 '+online+' 处':'';
     showSource(status+(plan.length?' · '+plan.length+' 处声音':' · 无新增声音')+detail);
     await player.load(goal.book,plan,beds,armed,signal,offset??0);
     if(!valid())return;
     if(failed)warn(status);else say(status);
   }catch(e){
     if(!signal.aborted&&ver===revision){disarm();showSource();warn(message(e))}
   }finally{
     if(ver===revision){
       if(!goal.valid())disarm();
       $('play').disabled=$('fresh').disabled=false;
     }
   }
 }
 const togglePlay=guard(async()=>{
   if($('play').disabled)return;
   if(player.state==='playing'){player.pause();say('已暂停，轻点播放继续');return}
   if(player.state==='paused'){
     endPreview();if(active?.floor)close();await player.resume();say('继续随读');return;
   }
   await start();
 });
 $('play').onclick=togglePlay;
 $('stop').onclick=stop;
 $('demo').onclick=guard(()=>start(-1));
 $('redo').onclick=guard(()=>start(active?.id));
 $('fresh').onclick=guard(()=>{
   return start(selectedId(),true);
 });
 function setSpeed(value,save=true){
   if(save)player.tick();
   cfg.speed=clamp(Math.round(value),10,1500,cfg.speed);
   $('speed').value=cfg.speed;
   for(const b of root.querySelectorAll('[data-speed]'))b.setAttribute('aria-pressed',String(+b.dataset.speed===cfg.speed));
   if(save)persist();
 }
 setSpeed(cfg.speed,false);
 $('speed').onchange=()=>setSpeed($('speed').value||cfg.speed);
 $('speed').onkeydown=e=>{if(e.key==='Enter')$('speed').blur()};
 $('slower').onclick=()=>setSpeed(cfg.speed-10);
 $('faster').onclick=()=>setSpeed(cfg.speed+10);
 for(const b of root.querySelectorAll('[data-speed]'))b.onclick=()=>setSpeed(b.dataset.speed);
 $('readMode').value=cfg.readMode;
 $('readMode').onchange=()=>{cfg.readMode=$('readMode').value;redraw();persist()};
 const refreshRanges=[];
 for(const k of ['master','music','ambient','fx','wait','mb','orbSize','hiAlpha','buzzMs']){
   const el=$(k);
   function setRange(){
     bar(el,cfg[k]);$(k+'Out').textContent=cfg[k]+(k==='mb'?' M':k==='orbSize'?' px':k==='buzzMs'?' ms':'%');
   }
   setRange();refreshRanges.push(setRange);
   el.oninput=()=>{
     cfg[k]=Number(el.value);setRange();
     if(['orbSize','hiAlpha'].includes(k))prefs.refresh();
     if(['music','ambient','master','wait','fx'].includes(k))player.levels();
   };
   el.onchange=guard(async()=>{persist();if(k==='mb'){await bank.prune();renderLibrary()}});
 }
 toggleTheme();
 $('theme').onclick=()=>{cfg.night=!cfg.night;toggleTheme();redraw();persist()};
 const checks=[...flags,'auto','ai','net','packEnabled','intimate','tap','follow'],fields=[...texts,'base','key','fs','rules'];
 for(const k of checks)$(k).checked=cfg[k];
 for(const k of fields)$(k).value=cfg[k];
 const prefs=bindPreferences({$,cfg,persist,entry,guard,say,apply(data){
   stop();Object.assign(cfg,data);toggleTheme();setSpeed(cfg.speed,false);
   $('readMode').value=cfg.readMode;refreshRanges.forEach(fn=>fn());
   for(const k of checks)if(k in data)$(k).checked=cfg[k];
   for(const k of texts)$(k).value=cfg[k];
   scan();
 }});
 const siteControls=bindSites({$,ctx:context,cfg,say,guard,request});
 root.querySelector('[data-tab="settings"]').addEventListener('click',siteControls.refresh);
 entry.addEventListener('click',siteControls.refresh);
 entry.addEventListener('click',timeline);
 function fromForm(){
   return {...cfg,...siteControls.read(),...Object.fromEntries(fields.map(k=>[k,$(k).value.trim()])),...Object.fromEntries(checks.map(k=>[k,$(k).checked]))};
 }
 $('save').onclick=guard(()=>{
   const val=fromForm();
   if(val.enabled&&val.ai){
     chosenSite(context(),val.site);
     if(val.site==='manual'&&!val.base)throw Error('请先填写副 API 地址');
     if(!val.model)throw Error('请先选择或填写副模型');
   }
   maskStory('',{omitLines:val.omitLines});
   if(!val.rules)val.rules=rules;
   $('rules').value=val.rules;
   if(!val.auto){armed=false;player.hold=false;if(player.state==='ended')disarm()}else if(active?.id>=0){armed=true;player.hold=true}
   if(run&&(cfg.site!==val.site||cfg.model!==val.model||cfg.ai!==val.ai||cfg.net!==val.net||cfg.intimate!==val.intimate||cfg.base!==val.base||cfg.fs!==val.fs||cfg.key!==val.key))disarm();
   if(cfg.intimate!==val.intimate||cfg.fs!==val.fs){findCtl?.abort();results=[];drawResults();endPreview()}
   if(cfg.intimate!==val.intimate||cfg.packEnabled!==val.packEnabled||!val.enabled||['readFrom','readTo','omitLines'].some(k=>cfg[k]!==val[k]))stop();
   if(!val.enabled)findCtl?.abort();
   editCtl?.abort();editor?.close();testCtl?.abort();
   resetGestures();Object.assign(cfg,val);prefs.refresh();scan();
   persist();
   sessionStorage.setItem(tokenSlot,JSON.stringify({base:val.base,key:val.key,fs:val.fs}));
   if(!active)showSource();
   renderLibrary();say('已保存，提取设置在下次分析时生效');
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
   src.buffer=clip.buffer;gain.gain.value=clip.scale*.48*cfg.master/100*(item.volume??100)/100;src.connect(gain).connect(previewCtx.destination);
   preview=src;
   if(item.pack){
     const duration=Math.min(item.kind==='fx'?10:18,clip.buffer.duration-clip.offset);
     const end=previewCtx.currentTime+duration;
     gain.gain.setValueAtTime(gain.gain.value,end-Math.min(.15,duration*.2));
     gain.gain.linearRampToValueAtTime(0,end);
     src.start(0,clip.offset,duration);
     renderBuiltins();updateUsage();
   }else src.start(0,clip.offset);
   src.onended=()=>{if(preview===src){preview=null;say('试听结束')}};
   if(item.link)lastHeard={ref:item.ref,bytes:clip.bytes};
   say('试听中 · '+item.name);
 }
 async function previewCue(cue){
   if(cue.id==='stop')throw Error('淡出指令没有试听音频');
   const signal=audition();say('正在准备带效果的试听…');
   const key=keyOf(cue),existing=player.clips.get(key);
   const clip=existing?.buffer?existing:await bank.resolve(cue,previewCtx,signal);
   signal.throwIfAborted();
   if(player.cues.includes(cue)&&existing?.error&&player.clips.get(key)===existing){
     player.clips.set(key,clip);
     player.reports.set(key,{name:clip.item.name,source:clip.source||clip.item.source,fallback:clip.fallback});
     timeline();
   }
   const ac=previewCtx,src=ac.createBufferSource(),start=ac.currentTime+(cue.delay||0);
   const seconds=Math.min(cue.seconds||12,clip.buffer.duration-clip.offset);
   const graph=route(ac,src,ac.destination,cue,cfg,start,seconds);
   src.buffer=clip.buffer;preview=src;
   const gain=graph.vol.gain;
   gain.value=0;
   gain.linearRampToValueAtTime(clip.scale*cue.gain*(clip.item.volume??100)/100*player.level(cue.wait?'wait':cue.kind),start+.01);
   gain.setTargetAtTime(0,start+Math.max(.02,seconds-.12),.04);
   src.onended=()=>{graph.disconnect(preview!==src);if(preview===src){preview=null;say('试听结束')}};
   src.start(start,clip.offset,seconds);say('效果试听 · '+clip.item.name);
 }
 async function counts(){
   if(!await ready)return;
   try{
     const ids=await bank.planKeys(),mine=ids.filter(id=>id.startsWith('edit:')).length;
     $('planCount').textContent='自动方案 '+(ids.length-mine)+' 条 · 手动编排 '+mine+' 条';
   }catch{$('planCount').textContent='方案缓存暂时不可用'}
 }
 function draftGoal(){
   const id=selectedId();
   if(active?.floor&&active.id===id&&active.valid())return active;
   return target(id);
 }
 editor=bindArrangement({$,bank,cfg,say,guard,quiet:endPreview,preview:previewCue,abandon:()=>say('已收起，未保存的改动已放弃'),
   async commit({goal},cues){
     requireEnabled();
     if(!goal.valid())throw Error('该回复已变化，请重新编排');
     const snapshot=editCtl;
     await player.unlock();
     if(snapshot!==editCtl||snapshot?.signal.aborted||!goal.valid())return;
     if(!await ready)throw Error('本地缓存不可用，无法保存方案');
     await bank.saveScore('edit:'+goal.identity,cues);
     if(snapshot!==editCtl||snapshot?.signal.aborted||!goal.valid())return;
     await start(goal.id,false,false,0,{identity:goal.identity,plan:cues});
   }
 });
 async function openPlan(blank=false){
   requireEnabled();endPreview();editCtl?.abort();
   const goal=draftGoal();
   if(streaming&&goal.id===context().chat.length-1)throw Error('请等这条回复生成完再编排');
   if(active?.id<0)stop();
   if(player.state==='playing')player.pause();
   const {signal}=editCtl=new AbortController();
   const useCurrent=active?.identity===goal.identity&&player.book;
   const position=useCurrent?Math.floor(player.position):0;
   previousFloor={id:goal.id,key:goal.key};
   say('正在读取本楼方案…');await ready;signal.throwIfAborted();
   const result=blank?{plan:[],status:'空白方案'}:useCurrent?{plan:player.cues,status:'当前播放方案'}:await preparePlan(goal,{},signal);
   signal.throwIfAborted();if(!goal.valid())throw Error('正文发生变化，请重新打开');
   editor.open({goal,position},result.plan);
   say(result.status+' · 编排不会修改聊天正文');counts();
 }
 $('openPlan').onclick=guard(()=>openPlan());$('emptyPlan').onclick=guard(()=>openPlan(true));
 $('editCurrent').onclick=guard(()=>{root.querySelector('[data-tab="edit"]').click();return openPlan()});
 root.querySelector('[data-tab="edit"]').addEventListener('click',()=>{
   const id=selectedId();
   $('editHelp').textContent=(id!=null?'已选第 '+id+' 楼。':'默认读取最近一条角色回复。')+'查看方案会优先用缓存，无缓存时按设置提取。手动编排不调用模型。';
   counts();
 });
 $('clearFloor').onclick=guard(async()=>{
   const goal=draftGoal();
   if(!confirm('清除第 '+goal.id+' 楼当前版本的自动和手动方案？'))return;
   stop();await bank.removePlan('edit:'+goal.identity);await bank.clearPlans(goal.identity+':');
   await counts();say('已清除本楼方案');
 });
 $('clearPlans').onclick=guard(async()=>{
   if(!confirm('清除全部自动配音方案？手动编排和素材会保留。'))return;
   await bank.clearPlans();await counts();say('已清理自动方案');
 });
 $('testRead').onclick=guard(()=>{
   const idx=selectedId();reader.clear();
   try{
     const {book}=buildTarget(idx,fromForm());
     $('cleanResult').textContent=book.rows.map(r=>r.line+' · '+r.text).join('\n');
     $('cleanResult').hidden=false;say('过滤后 '+book.total+' 字 · 仅本地预览');
   }finally{redraw()}
 });
 $('apiTest').onclick=guard(async()=>{
   requireEnabled();
   const conf=fromForm();if(!conf.rules)conf.rules=rules;
   chosenSite(context(),conf.site);
   if(!conf.model||conf.site==='manual'&&!conf.base)throw Error('请先选好中转站和模型');
   testCtl?.abort();const {signal}=testCtl=new AbortController();
   const book=story(['窗外下着雨。','忽然有人敲门。']);
   say('正在发送两句测试文本…');
   const cues=await analyze({...conf,net:false,intimate:false},book,bank.assets.filter(i=>i.builtin&&!i.pack),{},signal);
   signal.throwIfAborted();say('副 API 测试成功 · '+(cues.map(clipName).join(' / ')||'模型选择留白'));
 });
 let checkCtl;
 $('fs').oninput=()=>{checkCtl?.abort();$('soundTest').hidden=true};
 $('testSound').onclick=guard(async()=>{
   checkCtl?.abort();
   const {signal}=checkCtl=new AbortController();
   const fs=$('fs').value.trim(),provider=fs?'Freesound':'Openverse';
   const label=$('soundTest');
   const report=text=>{label.hidden=false;label.textContent=provider+' · '+text};
   report('正在测试搜索…');
   try{
     // Deliberately bypass caches and local fallback: this tests the entered key.
     const list=await search('fx','knock',{fs,intimate:false,hidden:[]},signal);
     signal.throwIfAborted();
     if(!list.length){report('搜索已连通，敲门声没有可用的 CC0 预览');return}
     report('搜索成功，正在检查音频…');
     const ac=previewCtx??=new AudioContext();
     for(const item of list.slice(0,2)){
       for(const link of [item.link,item.alternate].filter(Boolean)){
         try{
           await bank.read({...item,link},ac,signal);
           signal.throwIfAborted();
           const hint=!$('net').checked?'请开启自动搜索':!$('ai').checked?'自动补音效还需开启副 API':'';
           report('搜索、下载和解码正常'+(hint?' · '+hint:'')+(fs!==cfg.fs?' · 记得保存设置':''));
           return;
         }catch{signal.throwIfAborted()}
       }
     }
     report('搜索成功，预览下载或解码失败，请检查音频域名的网络与跨域限制');
   }catch(e){if(!signal.aborted)report(message(e).replace(provider+' ',''))}
 });
 let lastHeard=null,results=[];
 function reference(item){
   return item.source?item.source+' · '+item.credit+' · CC0':item.builtin?'内置':item.author?'导入 · '+item.author:'本地导入';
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
 let builtinPage=0;
 function renderBuiltins(){
   const list=bank.assets.filter(i=>i.builtin).sort((a,b)=>Number(!a.pack)-Number(!b.pack)||
     Number(!!a.manual)-Number(!!b.manual));
   const preset=list.filter(i=>i.pack),local=list.length-preset.length;
   const groups=['日常配乐','日常环境','日常动作','悬疑配乐','悬疑动作','亲密音效','其他配乐','本地内置'];
   const groupOf=i=>i.group||'本地内置';
   const picker=$('builtinGroup'),selected=picker.value;
   const choices=['',...groups.filter(g=>list.some(i=>groupOf(i)===g))];
   picker.replaceChildren(...choices.map(key=>{
     const opt=document.createElement('option');opt.value=key;
     opt.textContent=key?key+' · '+list.filter(i=>groupOf(i)===key).length:'全部分组';
     return opt;
   }));
   picker.value=choices.includes(selected)?selected:'';
   $('packTotal').textContent=cfg.packEnabled?
    '剧情库 '+preset.length+' 条 · 离线 '+local+' 条'+(cfg.intimate?'':' · 亲密组已隐藏'):'本地 '+local+' 条 · 剧情库已关闭';
   $('packTip').hidden=!cfg.packEnabled;
   const q=$('builtinQuery').value.trim().toLowerCase();
   const matches=list.filter(i=>(!picker.value||groupOf(i)===picker.value)&&
     [i.name,...(i.keys||[])].some(name=>name.toLowerCase().includes(q)));
   const size=5,pages=Math.max(1,Math.ceil(matches.length/size));
   builtinPage=Math.max(0,Math.min(builtinPage,pages-1));
   const area=$('builtins');area.replaceChildren();
   if(!matches.length)area.textContent='当前分组没有匹配的声音';
   for(const item of matches.slice(builtinPage*size,builtinPage*size+size)){
     const cached=item.pack&&bank.info.some(v=>v.id==='pack-'+hash(item.url));
     const info=[item.group||channels[item.kind],item.manual?'仅手动':'',cached?'已缓存':''].filter(Boolean).join(' · ');
     row(area,item.name,info,[['试听',()=>listen(item)]]);
   }
   $('builtinPages').hidden=pages===1;
   $('builtinPage').textContent=(builtinPage+1)+' / '+pages;
   $('builtinPrev').disabled=!builtinPage;$('builtinNext').disabled=builtinPage>=pages-1;
 }
 $('builtinQuery').oninput=$('builtinGroup').onchange=()=>{builtinPage=0;renderBuiltins()};
 $('builtinPrev').onclick=()=>{builtinPage--;renderBuiltins()};
 $('builtinNext').onclick=()=>{builtinPage++;renderBuiltins()};
 function updateUsage(){
   const temp=bank.info.filter(i=>i.temporary);
   $('usage').textContent=(bank.size/1048576).toFixed(1)+' MB · '+temp.length+' 条';
 }
 function renderLibrary(){
   updateUsage();
   $('source').textContent=(cfg.fs?'Freesound':'Openverse')+' · 仅搜索 CC0 素材，请试听后再收录';
   materials.render();$('cached').replaceChildren();renderBuiltins();
   for(const item of bank.info.filter(i=>i.temporary&&!i.pack&&(!i.explicit||cfg.intimate)))row($('cached'),item.name,reference(item),[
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
 const materials=bindMaterials({$,bank,ready,guard,say,row,listen,endPreview,reference,redraw:renderLibrary,measure,
   decoder:()=>previewCtx??=new AudioContext()});
 bindPacks({$,ctx:context,guard,say,materials});
 ready.then(renderLibrary);
 root.querySelector('[data-tab="sounds"]').addEventListener('click',renderLibrary);
 $('layer').addEventListener('click',e=>{
   if($('layer').hidden||e.target.closest('nav')){
     endPreview();
     if(active?.id===-1)stop();
   }
 });
 root.addEventListener('keydown',e=>{if(e.key==='Escape'){endPreview();if(active?.id===-1)stop()}});
 function anchor(p){
   if(!p||!active||active.id<0||!player.book||!['playing','paused'].includes(player.state))return null;
   const node=messageNode(active.id);
   if(!node||!node.contains(p)||p.closest('details,pre,button,textarea,a,.sdg-slot'))return null;
   return reader.lineAt(p);
 }
 if(globalThis.MutationObserver){
   observer=new MutationObserver(changes=>{
     for(const change of changes){
       if(change.type==='attributes'){addButtons(change.target);continue}
       for(const node of change.addedNodes){
         if(node.nodeType!==1)continue;
         if(node.matches('.mes[mesid]'))addButtons(node);
         else if(node.matches('.mes_buttons')&&node.closest('.mes[mesid]'))addButtons(node.closest('.mes'));
         else node.querySelectorAll('.mes[mesid]').forEach(addButtons);
       }
     }
   });
 }
 scan();
 resetGestures=bindReadingGestures({
   cfg,
   eligible(id,el){
     if(!$('layer').hidden||el.closest(omit))return false;
     const m=context().chat[id];
     return m&&!m.is_user&&!m.is_system;
   },
   double:guard(async(e,id)=>{
     if(chat!==document.getElementById('chat'))scan();
     const same=active?.id===id&&active.valid()&&reader.view&&reader.floor.node===e.floor&&reader.connected();
     const floor=same?{...reader.floor,runs:reader.runs}:target(id).floor;
     const at=pointInFloor(floor,e);
     if(at==null){warn('请双击可读的剧情正文');return}
     document.getSelection()?.removeAllRanges();
     clearTimeout(followTimer);userScroll=0;
     if(same&&['playing','paused'].includes(player.state)){
       player.seek(at,true);
       if(player.state==='paused')await player.resume();
     }else await start(id,false,false,at);
   }),
   single(e,id){
     if(active?.id!==id||!active.valid())return;
     const r=anchor(e.target.closest('p,li,blockquote'));
     if(r)player.seek(r.start,true);
   }
 });
 for(const name of ['touchmove','wheel'])document.addEventListener(name,e=>{
   if(chat?.contains(e.target))userScroll=performance.now()+1200;
 },{passive:true,capture:true});
 document.addEventListener('scroll',e=>{
   if(e.target!==chat)return;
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
 },{passive:true,capture:true});
 const events=c.eventTypes||c.event_types;
 const on=(key,cb)=>{if(events?.[key])c.eventSource?.on(events[key],cb)};
 on('CONNECTION_PROFILE_LOADED',siteControls.refresh);
 on('CHAT_CHANGED',()=>{previousFloor=null;streaming=false;pending=undefined;$('cleanResult').textContent='';$('cleanResult').hidden=true;stop();scan();say('已切换聊天，点播放开始新故事')});
 on('CHARACTER_DELETED',()=>stop());
 const invalidated=()=>{
   clearTimeout(autoTimer);resetGestures();
   if(previousFloor&&!context().chat[previousFloor.id])previousFloor=null;
   if(editCtl&&!editCtl.signal.aborted&&!editor.valid()){editCtl.abort();editor.close()}
   if(active&&active.id>=0&&!active.valid()){
     const was=armed;disarm();armed=was;say('正文内容已变更，已停止旧声音');
   }
 };
 on('MESSAGE_EDITED',id=>{
   const current=active?.id===Number(id);invalidated();
   if(current)upcoming(id);
 });
 on('MESSAGE_UPDATED',()=>{if(active&&!active.valid())invalidated()});
 on('MESSAGE_DELETED',()=>{previousFloor=null;invalidated()});
 on('MESSAGE_SWIPE_DELETED',invalidated);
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
       const was=armed;disarm();armed=was;say('等待新回复');
    }
 });
 on('CHARACTER_MESSAGE_RENDERED',id=>{scan();pending=id;upcoming(id)});
 on('MESSAGE_RECEIVED',id=>{pending=id;upcoming(id)});
 on('GENERATION_ENDED',()=>{streaming=false;invalidated();upcoming(pending);pending=undefined});
 on('GENERATION_STOPPED',()=>{streaming=false;pending=undefined;invalidated()});
 document.addEventListener('visibilitychange',()=>{
   if(document.hidden){resetGestures();endPreview();clearTimeout(autoTimer);if(player.state==='playing')player.pause();else if(player.state!=='paused')disarm()}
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
