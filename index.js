import {assetPace} from './assets.js';
import {within} from './deadline.js';
import {primeSpeech} from './narration.js';
import {SpeechCache} from './speech-cache.js';
import {assignLines,lineKey} from './casting.js';
import {bindEditors} from './editor.js';
import {rules,upgradeRules,editedRules} from './prompts.js';
import {channels,story,storySource,hash,finalBeds,completePlan,analyze,requestPlan,parsePlan,request,clamp} from './score.js';
import {bindMaterials} from './materials.js';
import {trimEditor} from './trim.js';
import {mount,icon,placeReadMenu,title} from './panel.js';
import {Bank,search,measure,providers,sourceLabel,searchProvider,audioKey} from './library.js';
import {sites,chosenSite,bindSites,siteKey,rateLimited} from './sites.js';
import {route,mixOutput,fadeGain,cueEnvelope} from './acoustics.js';
import {analyzeLevel,speechScale} from './levels.js';
import {tuneVoice} from './prosody.js';
import {bindVoices} from './voice-panel.js';
import {providerName,synthesize} from './speech.js';
import {bindPacks,groupsOf} from './packs.js';
import {extras,flags,texts,bindPreferences} from './preferences.js';
import {bindReadingGestures} from './gestures.js';
import {Reader,readFloor,pointInFloor,maskStory,omit} from './reader.js';
import {rolePlan,soundPlan,timingPlan,secondsLabel,rangeLabel} from './timeline.js';
import {Player,keyOf,clipReport,setActionLoop} from './player.js';

const context=()=>globalThis.SillyTavern?.getContext?.();
const moduleName='gujiGramophone';
const defaults={...extras,controlsVersion:1,speed:60,readMode:'highlight',site:'',siteModels:{},music:85,ambient:85,fx:85,mb:100,auto:false,night:false,
 ai:false,net:false,useFs:true,useOv:true,disabledGroups:[],base:'',model:'',rules,rulesVersion:1,hidden:[]};
function messageNode(id){return document.querySelector('#chat .mes[mesid="'+id+'"] .mes_text')}
function room(){
 const c=context(),char=c.characters?.[c.characterId];
 return JSON.stringify([c.groupId??null,char?.avatar??c.characterId,c.chatId??c.getCurrentChatId?.()]);
}
// SillyTavern also sets is_system when a chat message is hidden from the
// prompt. Only an explicit selection may read such a character reply.
function characterReply(m,manual=false){
 if(!m||m.is_user)return false;
 if(!m.is_system)return true;
 if(!manual||m.extra?.type||m.extra?.isSmallSys||m.extra?.tool_invocations?.length)return false;
 const name=typeof m.name==='string'?m.name.trim():'';
 if(!name||name==='SillyTavern System')return false;
 const c=context();
 return name===c.name2||name===c.characters?.[c.characterId]?.name||!!m.original_avatar||
   Array.isArray(m.swipes)&&m.swipes.length>0;
}
function buildTarget(id,cfg,manual){
 const c=context();
 if(id==null)id=c.chat.findLastIndex(m=>characterReply(m)&&m.mes?.trim());
 const m=c.chat[id];
 if(!characterReply(m,manual)||!m.mes?.trim())throw Error('请先打开一条可见的角色回复');
 const key=room(),swipe=m.swipe_id??0,raw=storySource(m),floor=readFloor(messageNode(id),cfg,m.extra),book=floor.book;
 if(!book.total)throw Error('这条回复里没有可读的正文');
 const rows=book.rows.map(r=>r.italics?[r.text,r.italics]:r.text);
 const identify=text=>hash(JSON.stringify([key,id,swipe,text,rows]));
 const identity=identify(raw),legacy=raw===m.mes?null:identify(m.mes);
 return {id,book,floor,key,swipe,identity,legacy,manual,chatLength:c.chat.length,valid:()=>{
   const msg=context()?.chat?.[id];
   return room()===key&&characterReply(msg,manual)&&(msg.swipe_id??0)===swipe&&storySource(msg)===raw;
 }};
}
// Keep plugin-entered keys off the SillyTavern settings object and exports.
// A saved manual token can only be restored for the exact same relay address.
function localKeys(cfg,say){
 const legacy='gujiAudio.session.'+cfg.scope,slot='gujiAudio.keys.'+cfg.scope;
 const fsSlot=legacy+'.freesound';
 const read=(storage,key)=>{
   try{return JSON.parse(globalThis[storage].getItem(key))}catch{return null}
 };
 const old=read('sessionStorage',legacy);
 const saved=read('localStorage',slot);
 const relay=saved||old;
 cfg.key=relay?.base===cfg.base?relay.key||'':'';
 let fs;
 try{fs=localStorage.getItem(fsSlot)}catch{}
 cfg.fs=fs??old?.fs??'';
 function store(key,value){
   try{
     if(value)localStorage.setItem(key,value);else localStorage.removeItem(key);
     return true;
   }catch{say('当前浏览器无法保存密钥，本次打开期间仍可使用');return false}
 }
 const saveRelay=()=>store(slot,cfg.key?JSON.stringify({base:cfg.base,key:cfg.key}):'');
 const saveSound=()=>store(fsSlot,cfg.fs);
 if(old){
   const doneRelay=saved||!cfg.key||saveRelay();
   const doneSound=fs!=null||!cfg.fs||saveSound();
   if(doneRelay&&doneSound)try{sessionStorage.removeItem(legacy)}catch{}
 }
 return {saveRelay,saveSound};
}
function init(){
 const c=context();if(!c||document.getElementById('guji-gramophone'))return;
 const {root,$,host,entry,close,toast}=mount();
 const previous=c.extensionSettings?.[moduleName]||{};
 const scope=previous.scope||Math.random().toString(36).slice(2)+Date.now();
 const cfg={...defaults,scope};
 for(const k of Object.keys(defaults))if(Object.hasOwn(previous,k))cfg[k]=previous[k];
 // Carry the old, device-local voice level over to both new mixer channels.
 const migrateMix=previous.narratorVolume==null||previous.dialogueVolume==null;
 if(migrateMix){
   try{
     const old=JSON.parse(localStorage.getItem('gujiAudio.voice.'+scope+'.settings'))?.volume;
     for(const key of ['narratorVolume','dialogueVolume'])if(previous[key]==null&&Number.isFinite(old))cfg[key]=clamp(old,0,100);
   }catch{}
 }
 // 0.2.0 saved false even when the user had never touched the floating button.
 const upgrading=!previous.controlsVersion;
 if(upgrading)cfg.orbEnabled=true;
 cfg.rules=previous.rulesVersion?editedRules(cfg.rules):upgradeRules(cfg.rules);
 if(!Array.isArray(cfg.disabledGroups))cfg.disabledGroups=[];
 if(!cfg.site)cfg.site=previous.base?'manual':sites(c)[0].id;
 if(!previous.readMode&&cfg.speed===360)cfg.speed=defaults.speed;
 cfg.speed=clamp(Math.round(cfg.speed),10,1500,60);
 const target=(id,manual=false)=>buildTarget(id,cfg,manual);
 const backgroundBlocked=()=>document.hidden&&cfg.backgroundPlay!==true;
 // Retain inactive, user-authored text without loading it into the editor or requests.
 const oldPrompts=Array.isArray(previous.promptPresets)?previous.promptPresets
   .filter(p=>typeof p?.rules==='string').map(({name,rules})=>({name,rules})):[];
 function persist(){
   const values={scope};for(const k of Object.keys(defaults))values[k]=cfg[k];
   if(oldPrompts.length)values.promptPresets=oldPrompts;
   context().extensionSettings[moduleName]=values;context().saveSettingsDebounced();
 }
 const obsoleteHaptics=Object.hasOwn(previous,'vibration')||Object.hasOwn(previous,'buzzMs');
 if(upgrading||migrateMix||obsoleteHaptics||!previous.scope||!previous.readMode)persist();
 const history=[];
 const record=t=>{
   if(/正在识别|正在入库/.test(t))return;
   history.unshift(new Date().toLocaleTimeString()+'  '+String(t).slice(0,180));
   history.length=Math.min(history.length,25);$('logs').textContent=history.join('\n');
 };
 const say=t=>{$('notice').textContent=t;record(t)};
 $('clearLogs').onclick=()=>{history.length=0;$('logs').textContent='暂无记录'};
 const keys=localKeys(cfg,say);
 const bank=new Bank(cfg),recordings=new SpeechCache(scope);
 const ready=bank.init(previous.intimate).then(async()=>{
   const local=c.extensionSettings?.['st-immersive-sound'];
   if(local?.audio_resources_profiles){
     const tags=groupsOf(local);
     if(tags.size)await bank.regroup(tags,true).catch(()=>warn('读取已有分组失败，可手动导入音效设定'));
   }
   if(Object.hasOwn(previous,'intimate')||JSON.stringify(previous.disabledGroups||[])!==JSON.stringify(cfg.disabledGroups))persist();
   return true;
 },()=>{say('当前浏览器的本地存储不可用，请检查权限');return false});
 let previousFloor=null,active=null,run=null,findCtl=null;
 const queued=new Map();
 let revision=0,autoTimer,awaitingFinal,preview=null,preCtl,previewCtx;
 const reader=new Reader();
 let chat,floorChat,observer,resetGestures,selection;
 const menu=$('readMenu');
 let lastPaint=-1,browsingChat=false,testCtl,work;

 const autoNetwork=()=>cfg.ai&&cfg.net&&providers(cfg).length>0;
 const player=new Player(cfg,bank,paint);
 // Progress belongs to its request. A late completion must not clear a newer one.
 function finishWork(signal,reason){
   if(!work||signal&&signal!==work.signal)return;
   const last=work;work=null;
   clearInterval(last.timer);
   last.signal.removeEventListener('abort',last.cancel);
   if(last.timed){
     $('planSource').hidden=true;
     $('planSource').textContent='';
     paintOrb();
   }
   if(reason){
     const text=last.id+' 楼 · '+reason;
     say(text);
   }
 }
 function phase(id,signal,label,timed=false,start=Date.now()){
   signal.throwIfAborted();
   finishWork();
   const task=work={id,signal,start,timed,cancel:()=>finishWork(signal,'提取已取消')};
   signal.addEventListener('abort',task.cancel,{once:true});
   const display=()=>{
     if(task!==work)return;
     if(timed){
       const elapsed=Math.max(0,(Date.now()-task.start)/1000);
       $('planSource').textContent=label+' · '+cfg.model+' · '+elapsed.toFixed(1)+' 秒';
       $('planSource').hidden=false;
     }
     const text=timed?(voices.enabled()?'正在提取…':'仅提取配乐和音效…'):id+' 楼 · '+label+'…';
     if(!task.last||$('notice').textContent===task.last)$('notice').textContent=text;
     task.last=text;
   };
   display();
   if(timed){task.timer=setInterval(display,1000);paintOrb()}
 }
 async function libraryReady(id,signal){
   signal.throwIfAborted();clearPlan();
   phase(id,signal,'读取素材库');
   await within(signal,10000,'读取素材库超时，请重试',()=>ready);
 }
 function warn(text,voice){
   say(text);
   if($('layer').hidden)toast.show(text,voice);
 }
 const guard=fn=>async(...args)=>{try{await fn(...args)}catch(e){if(e.name!=='AbortError')warn(message(e))}};
 function message(e){
   return e.name==='TimeoutError'?'请求超时，请检查网络':e.name==='TypeError'?'网络或地址异常，请检查地址和浏览器跨域权限':e.message||'操作失败';
 }
 function updateFloor(el){
   const id=Number(el.closest('.mes')?.getAttribute('mesid'));
   const selected=active?.id===id;
   const state=selected?player.state:'idle';
   const early=selected&&player.canStartEarly;
   const waiting=selected&&!early&&(state==='idle'||state==='loading');
   const [toggle,stopButton]=el.children;
   const label=selected&&player.voiceError?'重试本句':early?'提前播放':waiting?'正在准备声音':state==='playing'?'暂停随读':state==='paused'?'继续随读':'随读本楼';
   const pic=state==='playing'?'pause':waiting?'again':'play';
   if(toggle.title!==label){
     toggle.innerHTML=icon(pic);toggle.title=label;toggle.setAttribute('aria-label',label);
     toggle.disabled=waiting;el.dataset.state=state;
   }
   stopButton.hidden=!selected||(state==='ended'&&!player.hold);
 }
 function paintOrb(){
   const orb=$('orb'),state=player.state,waiting=[...queued.values()].find(v=>v.job);
   const busy=state==='loading'||state==='idle'&&active||state==='playing'&&player.buffering;
   const fetching=waiting&&!waiting.data;
   // Preparing the next floor should not replace the current playback light.
   const mode=busy?'working':state==='playing'?'playing':fetching?'working':state==='paused'?'paused':waiting?'ready':'idle';
   const fresh=$('fresh'),extracting=work?.timed;
   const label=extracting?'停止提取':'重新提取本轮声音';
   if(fresh.title!==label){
     fresh.innerHTML=icon(extracting?'stop':'reroll');
     fresh.title=label;fresh.setAttribute('aria-label',label);
   }
   fresh.disabled=!extracting&&!!(busy||fetching);
   $('redo').disabled=!!active&&(state==='idle'||state==='loading');
   const status={working:'正在准备声音',ready:'已备好',idle:'',playing:'播放中',paused:'已暂停'}[mode];
   orb.setAttribute('data-state',mode);
   orb.title='打开'+title+(status?' · '+status:'');
   orb.setAttribute('aria-label',orb.title);
   if(selection)refreshReadMenu();
 }
 function updateButtons(){paintOrb();floorChat?.querySelectorAll('.guji-floor').forEach(updateFloor)}
 function addButtons(mes){
   const id=Number(mes.getAttribute('mesid')),msg=context().chat[id];
   const bar=mes.querySelector('.mes_buttons')||mes.querySelector('.ch_name');
   if(!bar)return;
   const found=bar.querySelector('.guji-floor');
   if(!cfg.enabled||cfg.orbEnabled||!characterReply(msg,true)){found?.remove();return}
   if(found?.firstElementChild?.onclick){updateFloor(found);return}
   found?.remove();
   const el=document.createElement('span'),toggle=document.createElement('button'),cancel=document.createElement('button');
   el.className='guji-floor';toggle.type=cancel.type='button';
   cancel.innerHTML=icon('stop');cancel.title='停止随读，恢复全文';cancel.setAttribute('aria-label',cancel.title);
   cancel.onclick=e=>{e.stopPropagation();stop()};
   toggle.onclick=guard(e=>{
     e.stopPropagation();
     const id=Number(mes.getAttribute('mesid'));
     if(active?.id===id&&active.valid()&&(player.canStartEarly||['playing','paused'].includes(player.state)))return togglePlay();
     return start(id);
   });
   el.append(toggle,cancel);bar.prepend(el);updateFloor(el);
 }
 function scan(){
   const current=document.getElementById('chat');
   if(current!==chat){
     chat=current;
     if(chat)prefs.refresh();
   }
   // Only the per-message controls need to follow DOM replacements.
   // Floating mode and power-off leave the transcript unobserved.
   const target=cfg.enabled&&!cfg.orbEnabled?chat:null;
   if(target!==floorChat){
     observer?.disconnect();
     floorChat?.querySelectorAll('.guji-floor').forEach(el=>el.remove());
     floorChat=target;
     if(floorChat)observer?.observe(floorChat,{subtree:true,childList:true,attributes:true,attributeFilter:['mesid']});
   }
   floorChat?.querySelectorAll('.mes[mesid]').forEach(addButtons);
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
   return div;
 }
 // The latest extracted floor can be waiting for audio permission or queued
 // behind a different speaker. Its plan must not borrow that player's clips.
 let view;
 function clearPlan(){
   view=null;
   $('speechPlan').open=false;
   timeline();
 }
 const script=(book,result)=>({...book,dialogues:result.dialogues,speechEdits:result.speechEdits});
 function present(goal,result,voice,beds){
   if(!cfg.enabled||!goal.valid())return;
   const lines=rolePlan(script(goal.book,result),voice);
   const sounds=soundPlan(goal.book,result.plan,beds);
   view={id:goal.id,valid:goal.valid,result,book:goal.book,lines,sounds,total:goal.book.total,reports:new Map(),durations:new Map()};
   timeline();
 }
 bindEditors({$,assets:()=>bank.assets,editCastRules:()=>voices.editCastRules(),
   getPlan(){
     const snapshot=view;
     if(!snapshot)return;
     const {id,sounds,result}=snapshot;
     const speechEdits=result.draft??result.speechEdits;
     const lines=snapshot.lines.map(s=>{
       const original=s.original??s.text;
       return {...s,original,text:speechEdits?.[lineKey(s)]??original};
     });
     return {id,lines,plan:result.plan,speechEdits,
       sounds:sounds.map(s=>({...s,report:snapshot.reports.get(keyOf(s.cue))})),
       current:()=>view===snapshot&&snapshot.valid()};
   },
   async savePlan(snapshot,edits){
     const {result}=view;
     // Keep the spoken script paired with the audio until an explicit
     // re-extraction. Only the editor sees pending changes in the meantime.
     const {speechEdits,recording,dialogues}=result;
     const draft=JSON.stringify(edits.speechEdits)===JSON.stringify(speechEdits||{})?undefined:edits.speechEdits;
     const saved={plan:edits.plan,speechEdits,recording,dialogues,draft,edited:true};
     await bank.saveScore(result.replayKey,saved);
     if(!snapshot.current())return;
     Object.assign(result,saved);
     view.sounds=soundPlan(view.book,edits.plan);
     if(active?.id===view.id)active.pendingReplay=true;
     view.reports.clear();view.durations=new Map();
     timeline();say(view.id+(draft?' 楼 · 改稿已保存，点重新提取后生效':' 楼 · 已保存声音，重播时生效'));
   },
   saveRules(value){
     $('rules').value=cfg.rules=editedRules(value,cfg.rules);
     persist();say('配音提示词已保存，下次提取生效');
   }
 });
 function timeline(){
   const l=$('list'),speech=$('speechList');
   l.replaceChildren();speech.replaceChildren();
   $('queue').classList.toggle('empty',!view);
   $('castNames').hidden=$('speechPlan').hidden=true;
   $('castNames').textContent=$('cast').textContent=$('floorPlan').textContent='';
   if(!view)return;
   const {id,lines,sounds,total,result}=view;
   const live=player.cues===result.plan;
   if(live){
     for(const [k,r] of player.reports)view.reports.set(k,r);
     if(player.speech)view.durations=player.speech.durations;
   }
   const assets=new Map(bank.assets.map(item=>[item.id,item]));
   const lookup=cue=>({report:view.reports.get(keyOf(cue)),item:assets.get(cue.id)});
   $('floorPlan').textContent=id+' 楼'+(sounds.length?' · '+sounds.length+' 处声音':'');
   if(lines.length){
     const count=lines.filter(s=>s.role==='narrator').length,inner=lines.filter(s=>s.inner).length;
     const spoken=lines.length-count-inner;
     const names=new Set();
     for(const s of lines){
       const label=(s.role==='narrator'?'旁白':s.character||'台词')+(s.inner?'（心声）':'')+' · '+s.name;
       names.add(label);
       const seconds=view.durations.get(s.start);
       const info=[rangeLabel(s.start,s.end),seconds?secondsLabel(seconds):'',s.tone].filter(Boolean).join(' · ');
       row(speech,label,info+'\n'+s.text);
     }
     $('speechPlan').hidden=$('castNames').hidden=false;
     $('castNames').textContent=[...names].join(' / ');
     $('cast').textContent=[count?'旁白 '+count+' 句':'',spoken?'台词 '+spoken+' 句':'',inner?'心声 '+inner+' 句':''].filter(Boolean).join(' · ');
   }
   if(!sounds.length)l.textContent='本楼暂无配乐或音效';
   for(const {cue,range,duration,anchor,spanSeconds} of timingPlan(total,cfg.speed,lines,view.durations,sounds,lookup)){
     const {report,item}=lookup(cue);
     const val=live&&player.clips.get(keyOf(cue));
     const error=val?.error||report?.error;
     const name=report?.name||val?.item?.name||item?.name||cue.q||channels[cue.kind];
     const kind=channels[cue.kind];
     const state=error||(report?.fallback?'已替补 · '+report.source:
       cue.id==='net'&&!report?.name?(val?'正在选音':'待选音'):'');
     const note=[range,duration,spanSeconds?'持续':cue.delay?'延迟 '+secondsLabel(cue.delay):''].filter(Boolean).join(' · ');
     const extra=[cue.continued?'承接上楼':anchor?'「'+anchor+'」':'',state,
       cue.endUnresolved?'结束词未定位，按单次播放':'',
       cue.skipped&&!error?'已错过触发字':''].filter(Boolean).join(' · ');
     const ops=[];
     if(active?.id===id&&(live||active.pendingReplay)&&player.state!=='loading'){
       ops.push([error?'重试试听':'试听',()=>previewCue(cue,spanSeconds)],['第 '+cue.line+' 段',()=>live?jump(cue.at):start(id,false,false,cue.at)]);
     }
     row(l,kind+' · '+name,note+(extra?'\n'+extra:''),ops);
   }
 }
 function paint(why){
   const p=player,playing=p.state==='playing',total=p.book?.total||0,at=Math.floor(p.position);
   // Opening the panel rebuilds the timeline. Avoid rebuilding every row
   // on the audio path when several background requests finish together.
   if((why==='speech'||why==='clip')&&$('layer').hidden){
     if(view&&player.cues===view.result.plan){
       if(player.speech)view.durations=player.speech.durations;
       if(why==='clip')for(const [key,report] of player.reports)view.reports.set(key,report);
     }
     return;
   }
   // A tap to resume can settle after the tab has already been hidden.
   if(why==='play'&&backgroundBlocked()){p.pause();return}
   if(why){
     const pic=playing?'pause':'play';
     $('play').innerHTML=icon(pic);updateButtons();
     if(p.state==='loading')$('play').disabled=!p.canStartEarly;
     $('play').title=p.voiceError?'重试本句':p.canStartEarly?'提前播放':playing?'暂停':p.state==='paused'?'继续':'播放';
     $('play').setAttribute('aria-label',$('play').title);
     $('disc').classList.toggle('spin',playing);
     if(why!=='buffer')timeline();
   }
   if(!why&&lastPaint===at)return;
   lastPaint=at;
   if(p.state==='ended')reader.clear();
   else if(active?.floor&&(playing||p.state==='paused')){
     if(!active.valid()){disarm('正文已变化，已停止播放');return}
     if(!active.floor.node.isConnected||(reader.view?!reader.connected():active.floor.runs[0]?.node.isConnected===false)){
       // Themes may re-render a floor without changing the actual reply.
       reader.clear();
       let updated;
       try{updated=target(active.id,active.manual)}catch{disarm('无法读取本楼，已停止播放');return}
       if(updated.identity!==active.identity){disarm('正文已变化，已停止播放');return}
       active={...updated,chatLength:active.chatLength};
     }
     if(!document.hidden){
       if(!reader.view)reader.attach(active.floor,cfg);
       reader.draw(at,playing&&menu.hidden&&$('layer').hidden&&!browsingChat);
     }
   }
   const current=p.book?.rows.find(r=>r.end>at)||p.book?.rows.at(-1);
   const header=active?active.id+' 楼'+(current?' · 第 '+current.line+' 段':''):'';
   $('playInfo').hidden=!total;
   $('pos').textContent=total?header+' · '+Math.min(at+1,total)+'/'+total+' 字':'';
   const status={loading:'加载中',paused:p.voiceError?'配音失败 · 点播放重试':'已暂停',ended:p.hold?'等下一楼':'已结束'};
   const spoken=p.speech?.currentRole;
   if(p.buffering&&(playing||p.state==='loading')){
     status[p.state]=p.buffering;
     if(!work&&!p.voiceError)$('notice').textContent=p.canStartEarly?p.buffering+' · 点播放可提前听':'正在准备'+p.buffering;
   }else if(p.speech?.awaitingStart(p.position))status.playing='正在合成配音';
   if(why==='buffer'&&playing&&!p.buffering&&!work&&!p.voiceError&&$('notice').textContent.startsWith('正在准备第 ')){
     $('notice').textContent=header+' · 随读中';
   }
   const role=spoken==='narrator'?'旁白':spoken==='dialogue'?p.speech.currentCharacter||'台词':'随读中';
   $('time').textContent=total?status[p.state]||role:'';
   if(why==='play'&&queued.size)drain();
   if(why==='ended'&&p.hold){
     say(queued.size?'本楼读完，准备接播':'本楼已播完，等待下一楼');
     drain();
   }
 }
 function drop(id){
   if(queued.has(id)&&view?.id===id)clearPlan();
   queued.get(id)?.controller?.abort();queued.delete(id);paintOrb();
 }
 function clearQueue(){
   clearTimeout(autoTimer);
   awaitingFinal=null;
   if(view&&queued.has(view.id))clearPlan();
   for(const item of queued.values())item.controller?.abort();
   queued.clear();paintOrb();
 }
 function disarm(reason='任务已取消'){
   if(!work&&player.state==='loading'&&active){
     const text=active.id+' 楼 · '+reason;
     say(text);
   }
   finishWork(null,reason);
   clearPlan();
   clearQueue();browsingChat=false;resetGestures?.();reader.clear();
   run?.abort();run=null;revision++;active=null;player.interrupt();
   $('play').disabled=$('fresh').disabled=false;paint('stop');
 }
 function stop(){
   // Ignore a late render notification for a reply the user just stopped.
   const last=context().chat.length-1;
   if(queued.has(last)||active?.id===last)stoppedFloor=last;
   testCtl?.abort();endPreview();disarm();say('已停止播放');
 }
 function jump(pos){
   browsingChat=false;
   if(active?.id>=0)close();
   if(player.state==='ended')return start(active?.id,false,false,pos);
   player.seek(pos,true);
 }
 function selectedId(){
   if(previousFloor?.key===room()&&context().chat[previousFloor.id])return previousFloor.id;
   return active?.id>=0?active.id:undefined;
 }
 function requireEnabled(){
   if(!cfg.enabled)throw Error('请先在设置中启用'+title);
 }
 async function preparePlan(goal,beds,signal,force,voice){
   requireEnabled();
   const result=await extractPlan(goal,beds,signal,force,voice);
   signal.throwIfAborted();
   if(!goal.valid())throw Error('楼层已变化');
   if(voice&&result.recording||force){
     // Rotate only after successful extraction, even if the new script is
     // identical. A rejected model response leaves the previous take intact.
     const failed=()=>{
       if(voice?.cacheWarning)return;
       const text='配音未能缓存，重播可能重新合成';
       if(voice)voice.cacheWarning=text;
       warn(text);
     };
     const cache=await within(signal,3000,'打开配音缓存超时',attempt=>recordings.begin(result.recording?.cacheId||goal.identity,force,attempt,result.recording?.id))
       .catch(()=>{signal.throwIfAborted();failed()});
     if(voice){voice.cache=cache;voice.cacheError=failed}
   }
   return result;
 }
 async function extractPlan(goal,beds,signal,force,voice){
   const cast=voice?.cast;
   const assets=bank.assets,model=cfg.ai,online=autoNetwork();
   // IndexedDB reads in ID order, whereas a fresh import uses insertion
   // order. Only sort the signature so a reload still finds the same plan.
   const library=assets.map(v=>[v.id,v.kind,v.name,v.group,v.manual,v.loop,assetPace(v)])
     .sort(([a],[b])=>a<b?-1:a>b?1:0);
   const inputs=[online?'v16':'v15',cast?.signature,online,model?[cfg.model,siteKey(context(),cfg),cfg.rules,cfg.net,bank.includeTagged]:null,
     library];
   const keyFor=loops=>':'+hash(JSON.stringify([...inputs,loops]));
   const loops=Object.values(beds).map(keyOf);
   const key=keyFor(loops),standalone=loops.length?keyFor([]):key;
   // A recorded floor owns its cast, including when the roster or rules
   // change later. Keep the older plan keys for migration and music-only use.
   const canRecord=!!(voice?.narrator||cast);
   const takeKey=goal.identity+':speech',replayKey=canRecord?takeKey:goal.identity+standalone;
   if(!force){
     phase(goal.id,signal,'读取本楼记录');
     const previous=await within(signal,10000,'读取本楼记录超时，请重试',async()=>{
       const read=async suffix=>{
         const get=id=>bank.getScore(id+suffix).catch(()=>null);
         const saved=await get(goal.identity);
         if(saved||!goal.legacy)return saved;
         // Adopt a pre-0.5.36 plan once. Keep its audio in place, even
         // after the tag changes again or a user edits the sound plan.
         const old=await get(goal.legacy);
         if(!old)return null;
         if(old.recording)old.recording={...old.recording,cacheId:goal.legacy};
         signal.throwIfAborted();
         await bank.saveScore(goal.identity+suffix,old).catch(()=>{});
         return old;
       };
       const take=await read(':speech');
       if(take)return take;
       const saved=await read(standalone);
       if(key===standalone||saved?.edited)return saved;
       return read(key);
     });
     signal.throwIfAborted();
     if(previous){
       // Ignore legacy per-cue levels even on edited floors and inherited beds.
       // Keep the recordings, material choices, spatial cues and timing intact.
       const cues=!loops.length&&previous.inherited?[...previous.inherited,...previous.plan]:previous.plan;
       const plan=cues.map(({gain,volume,...cue})=>cue);
       const {speechEdits,draft,dialogues,recording}=previous;
       if(recording)voice?.restore(recording);
       const result={replayKey:recording?takeKey:replayKey,plan,speechEdits,draft,dialogues,recording,status:'已使用本楼记录'};
       if(canRecord&&!recording){
         result.recording=voice.snapshot(result.dialogues);
         await saveTake(goal,result,beds,signal,previous.edited);
         signal.throwIfAborted();
       }
       present(goal,result,voice,beds);
       return result;
     }
   }
   signal.throwIfAborted();
   if(!goal.valid())throw Error('楼层已变化');
   let plan,sentAt,dialogues;
   try{
     if(model&&(!cfg.model||(cfg.site==='manual'&&!cfg.base)))throw Error('请先选择中转站和模型');
     if(model)phase(goal.id,signal,'准备副 API 请求');
     const onRequest=(label,host)=>{
       if(signal.aborted||!goal.valid())return;
       const stage=sentAt==null?'正在提取':'读取结果';
       sentAt??=Date.now();
       const route=[label,host,cfg.model].filter(Boolean).join(' · ');
       record(goal.id+' 楼 · '+route);
       phase(goal.id,signal,stage,true,sentAt);
     };
     const onInput=info=>{if(!signal.aborted&&goal.valid())record(goal.id+' 楼 · '+info)};
     const reply=model?await requestPlan({...cfg,onRequest,onInput,net:online,includeTagged:bank.includeTagged},goal.book,assets,beds,signal,cast?.prompt):null;
     signal.throwIfAborted();
     if(model)phase(goal.id,signal,voice?'核对配音方案':'核对配乐与音效');
     if(cast)dialogues=assignLines(goal.book,cast.prompt,model?(reply?.voices??[]):undefined);
     const book={...goal.book,dialogues};
     const modelPlan=model?parsePlan(reply,book,assets,online):null;
     plan=completePlan(book,beds,assets,online,modelPlan);
   }catch(e){
     signal.throwIfAborted();
     if(!model)throw e;
     if(rateLimited(e))throw Error('副 API 限流（429），请稍后重新提取');
     const reason=e instanceof SyntaxError?'返回格式错误':message(e);
     throw Error('副 API 提取失败 · '+(sentAt?'':'未发出请求 · ')+reason);
   }
   signal.throwIfAborted();
   // Only explicit drafts on the same original character ranges can be
   // carried into a fresh take. Never inherit the previous cast or audio.
   let speechEdits;
   if(force&&canRecord){
     const previous=await within(signal,3000,'读取改稿超时',()=>bank.getScore(takeKey)).catch(()=>null);
     signal.throwIfAborted();
     // An empty draft means the user explicitly restored the originals.
     speechEdits=previous?.draft??previous?.speechEdits;
   }
   const recording=canRecord?voice.snapshot(dialogues):undefined;
   const result={replayKey,plan,dialogues,speechEdits,recording,status:model?'已提取':'本地素材'};
   if(goal.valid()){
     phase(goal.id,signal,'保存本楼记录');
     present(goal,result,voice,beds);
     // Saving a usable result is best effort. Stalled storage cannot block playback.
     if(canRecord)await saveTake(goal,result,beds,signal);
     else await within(signal,3000,'保存记录超时',async()=>{
       if(force){
         await bank.removePlan(takeKey);
         if(goal.legacy)await bank.removePlan(goal.legacy+':speech');
       }
       await bank.saveScore(goal.identity+key,{plan});
     }).catch(()=>{});
     signal.throwIfAborted();
   }
   return result;
 }
 async function saveTake(goal,result,beds,signal,edited){
   const {plan,dialogues,speechEdits,recording}=result;
   // Carrying audio is already live during auto-play. A standalone replay
   // needs the same incoming music/ambience, starting on this floor.
   const inherited=soundPlan(goal.book,plan,beds).filter(s=>s.cue.continued).map(({cue})=>{
     const {continued,until,anchorLength,...copy}=cue;
     return copy;
   });
   await within(signal,3000,'保存记录超时',()=>bank.saveScore(result.replayKey,
     {plan,inherited,dialogues,speechEdits,recording,edited})).catch(()=>{});
   signal.throwIfAborted();
 }
 function reportFailure(id,e){
   // Late MESSAGE_RECEIVED / RENDERED events must not retry a failed request.
   stoppedFloor=id;
   previousFloor={key:room(),id};
   const text=id+' 楼 · '+message(e);
   warn(text);
 }
 async function start(id,force=false,carry=false,offset=null){
   requireEnabled();
   endPreview();
   reader.clear();
   let goal;
   try{goal=target(id,!carry&&id!=null)}catch(e){redraw();throw e}
   if(goal.floor&&streaming&&goal.id===context().chat.length-1){redraw();throw Error('请等这条回复生成完再随读')}
   // A tap can take over an in-flight automatic extraction without a second bill.
   const item=queued.get(goal.id);
   const prepared=!force&&item?.identity===goal.identity&&current(item)?item:null;
   if(prepared)queued.delete(goal.id);
   else if(item)drop(goal.id);
   if(!carry&&goal.id!==active?.id){
     if(!item)clearQueue();
     else for(const id of queued.keys())if(id<goal.id)drop(id);
   }
   const keep=!!(carry&&active&&goal.key===active.key&&goal.id>active.id&&player.state!=='paused');
   const beds=keep?finalBeds(player.cues,player.startState,player.position):{};
   endPreview();run?.abort();
   const controller=run=new AbortController(),signal=controller.signal;
   if(prepared)signal.addEventListener('abort',()=>prepared.controller.abort(),{once:true});
   const ver=++revision;
   const valid=()=>!signal.aborted&&ver===revision&&goal.valid();
   if(goal.floor)previousFloor={key:goal.key,id:goal.id};
   if(!carry||!active)browsingChat=false;
   active=goal;
   player.interrupt(keep);
   if(goal.floor&&!carry)close();
   paint('begin');
   $('play').disabled=true;paintOrb();
   const owner=prepared?.controller.signal||signal;
   try{
     // Start resume() inside the tap gesture, without holding up extraction.
     const audio=player.unlock(signal).then(()=>null,e=>e);
     // Mark the chosen character while the model and clips are loading.
     if(goal.floor&&offset!==null){reader.attach(goal.floor,cfg);reader.draw(offset)}
     if(!prepared)await libraryReady(goal.id,signal);
     if(!valid())return;
     const data=prepared?await prepared.job:null;
     const voice=data?data.voice:voices.options(goal.id);
     const result=data?.result??await preparePlan(goal,beds,signal,force,voice);
     if(!valid())return;
     if(prepared)present(goal,result,voice,beds);
     phase(goal.id,owner,'等待浏览器允许播放');
     const audioError=await audio;
     if(!valid())return;
     finishWork(owner);
     // Keep the plan and tapped character if the page or browser blocks audio.
     if(audioError||backgroundBlocked()||player.ac?.state==='suspended'||player.ac?.state==='interrupted'){
       const data={result,voice};
       const item={...queueItem(goal.id),manual:goal.manual,identity:goal.identity,book:goal.book,controller,
         data,job:Promise.resolve(data),blocked:true,offset};
       queued.set(goal.id,item);
       active=null;run=null;reader.clear();player.interrupt();paint('stop');
       readyToPlay(goal.id,audioError&&!document.hidden?message(audioError):'');return;
     }
     const {plan}=result;
     const status=(goal.id+' 楼 · ')+result.status;
     say(goal.id+' 楼 · 正在加载声音…');
     voice?.cast?.remember?.(result.dialogues);
     await player.load(script(goal.book,result),plan,beds,cfg.auto,signal,offset??0,voice?.narrator||voice?.cast?voice:null);
     if(!valid())return;
     if(player.voiceError)return;
     if(player.pendingStart)say(goal.id+' 楼 · 已备好，点播放继续');
     else if(voice?.warning||voice?.cacheWarning)warn(voice.warning||voice.cacheWarning);
     else if(voice)say(status+' · 配音随读');
     else if(cfg.ai&&cfg.net&&!autoNetwork())say(sourceLabel(cfg));
     else say(!cfg.ai&&!plan.length&&!bank.assets.length?'素材库为空或分类已关闭，可到「素材库」导入或开启分类':status+' · 仅配乐和音效');
   }catch(e){
     if(valid()){finishWork(owner);disarm();reportFailure(goal.id,e)}
   }finally{
     if(ver===revision){
       if(!goal.valid()){
         disarm('正文已变化，提取已取消');
         const note=goal.id+' 楼 · 正文已变化，提取已取消';
         say(note);
       }
       $('play').disabled=false;paintOrb();
     }
   }
 }
 const togglePlay=guard(async()=>{
   if($('play').disabled)return;
   if(player.state==='loading'){player.startEarly();return}
   if(player.state==='playing'){player.pause();say('已暂停');return}
   if(player.state==='paused'){
     endPreview();browsingChat=false;if(active?.floor)close();await player.resume();if(!player.voiceError)say(player.buffering?'正在准备'+player.buffering:'继续随读');return;
   }
   const next=[...queued.keys()].sort((a,b)=>a-b)[0];
   // Stay on the selected floor unless a new reply arrived since it started.
   const replay=player.state==='ended'&&active?.valid()&&active.chatLength===context().chat.length?active.id:undefined;
   await start(next??replay,false,false,queued.get(next)?.offset??null);
 });
 $('play').onclick=togglePlay;
 $('stop').onclick=stop;
 $('redo').onclick=guard(()=>start(active?.id));
 function cancelExtraction(id){
   if(active?.id===id)stop();
   else if(queued.has(id)){
     stoppedFloor=id;drop(id);drain(0);
   }else return;
   const text=id+' 楼 · 已取消提取';say(text);
 }
 $('fresh').onclick=guard(()=>{
   requireEnabled();
   if(work?.timed)return cancelExtraction(work.id);
   const id=view?.id??selectedId();
   if(view&&!view.valid())throw Error('楼层已变化，请重新选择');
   // The panel may show the next floor while the current one is playing.
   // Replace just its queued job, preserving the current audio and pause state.
   if(queued.has(id)&&active&&active.id<id&&['playing','paused'].includes(player.state)){
     drop(id);
     const item=queueItem(id);
     queued.set(id,item);
     return prepareNext(item);
   }
   return start(id,true);
 });
 function setSpeed(value,save=true){
   if(save)player.tick();
   cfg.speed=clamp(Math.round(value),10,1500,cfg.speed);
   $('speed').value=cfg.speed;
   if(save){persist();timeline()}
 }
 setSpeed(cfg.speed,false);
 $('speed').onchange=()=>setSpeed($('speed').value||cfg.speed);
 $('speed').onkeydown=e=>{if(e.key==='Enter')$('speed').blur()};
 $('slower').onclick=()=>setSpeed(cfg.speed-10);
 $('faster').onclick=()=>setSpeed(cfg.speed+10);
 $('readMode').value=cfg.readMode;
 $('readMode').onchange=()=>{cfg.readMode=$('readMode').value;redraw();persist()};
 const refreshRanges=[];
 for(const k of ['master','narratorVolume','dialogueVolume','music','ambient','fx','mb','orbSize','hiAlpha']){
   const el=$(k);
   function setRange(){
     bar(el,cfg[k]);$(k+'Out').textContent=cfg[k]+(k==='mb'?' M':k==='orbSize'?' px':'%');
   }
   setRange();refreshRanges.push(setRange);
   function updateRange(){
     cfg[k]=Number(el.value);setRange();
     if(['orbSize','hiAlpha'].includes(k))prefs.refresh();
     if(['music','ambient','master','fx','narratorVolume','dialogueVolume'].includes(k)){
       player.levels();
       if(preview&&previewBus)fadeGain(previewBus.gain,player.level(previewKind),previewCtx.currentTime,.02);
     }
   }
   el.oninput=updateRange;
   el.onchange=guard(async()=>{
     if(cfg[k]!==Number(el.value))updateRange();
     persist();if(k==='mb'){await bank.prune();renderLibrary()}
   });
 }
 toggleTheme();
 $('theme').onclick=()=>{cfg.night=!cfg.night;toggleTheme();redraw();persist()};
 const checks=[...flags,'auto','ai','net','useFs','useOv'],fields=[...texts,'base','key','fs','rules'];
 for(const k of checks)$(k).checked=cfg[k];
 for(const k of fields)$(k).value=cfg[k];
 // Power changes must not wait for Save or depend on validating unrelated
 // fields. Preserve the user's auto, model and voice preferences for later.
 function disable(){
   toast.hide();
   cfg.enabled=false;
   materials.stopScan();
   if(beforeGeneration)beforeGeneration.disabled=true;
   stop();
   findCtl?.abort();clearSoundTest();
 }
 $('enabled').onchange=()=>{
   if($('enabled').checked)cfg.enabled=true;
   else disable();
   persist();prefs.refresh();scan();
   say(cfg.enabled?'已启用'+title:'已关闭'+title);
 };
 function setAuto(enabled){
   cfg.auto=enabled;
   if(!enabled){
     clearQueue();player.hold=false;
     if(player.state==='ended')disarm();
   }else if(active?.id>=0)player.hold=true;
 }
 $('auto').onchange=()=>{setAuto($('auto').checked);persist()};
 $('backgroundPlay').onchange=()=>{cfg.backgroundPlay=$('backgroundPlay').checked;persist()};
 $('doubleTap').onchange=()=>{
   cfg.doubleTap=$('doubleTap').checked;
   resetGestures();prefs.refresh();persist();
 };
 const prefs=bindPreferences({$,cfg,persist,entry,guard,say,apply(data){
   if(data.enabled)stop();else disable();
   Object.assign(cfg,data);player.levels(0);toggleTheme();setSpeed(cfg.speed,false);
   $('readMode').value=cfg.readMode;refreshRanges.forEach(fn=>fn());
   for(const k of checks)if(k in data)$(k).checked=cfg[k];
   for(const k of texts)$(k).value=cfg[k];
   scan();
 }});
 function setOrbEnabled(enabled){
   cfg.orbEnabled=enabled;
   prefs.syncOrb();scan();persist();
 }
 $('orbEnabled').onchange=()=>setOrbEnabled($('orbEnabled').checked);
 $('orbToggle').onclick=()=>{
   setOrbEnabled(!cfg.orbEnabled);
   say(cfg.orbEnabled?'已显示悬浮窗':'已隐藏悬浮窗，可从酒馆扩展打开'+title);
 };
 // Model tests and real floor requests must use the same selection, even
 // when the settings panel is closed without pressing its general Save button.
 const siteControls=bindSites({$,ctx:context,cfg,say,guard,request,onChoice:saveRoute});
 function saveRoute(){
   const route={...siteControls.read(),ai:$('ai').checked,base:$('base').value.trim(),key:$('key').value.trim()};
   if(!['site','ai','model','base','key'].some(k=>route[k]!==cfg[k]))return;
   testCtl?.abort();
   const canceled=!!work||player.state==='loading';
   if(canceled||queued.size){
     if(active&&['idle','loading'].includes(player.state))disarm('已更换副 API，旧任务已取消');
     else clearQueue();
   }
   Object.assign(cfg,route);
   persist();
   if(!keys.saveRelay())return;
   say(canceled?'已更换副 API，旧任务已取消，点重新提取':cfg.ai?(cfg.model?'副 API 配置已保存':'请选择模型'):'副 API 已关闭');
 }
 for(const id of ['site','modelList','model','ai','base','key'])$(id).addEventListener('change',saveRoute);
 $('key').addEventListener('input',saveRoute);
 root.querySelector('[data-tab="settings"]').addEventListener('click',siteControls.refresh);
 entry.addEventListener('click',siteControls.refresh);
 entry.addEventListener('click',timeline);
 function fromForm(){
   return {...cfg,...siteControls.read(),...Object.fromEntries(fields.map(k=>[k,k==='rules'?editedRules($(k).value,cfg.rules):$(k).value.trim()])),
     ...Object.fromEntries(checks.map(k=>[k,$(k).checked]))};
 }
 $('save').onclick=guard(()=>{
   const val=fromForm();
   if(val.enabled&&val.ai){
     chosenSite(context(),val.site);
     if(val.site==='manual'&&!val.base)throw Error('请先填写副 API 地址');
     if(!val.model)throw Error('请先选择或填写副模型');
   }
   maskStory('',{omitLines:val.omitLines});
   $('rules').value=val.rules;
   setAuto(val.auto);
   const changed=cfg.fs!==val.fs||cfg.useFs!==val.useFs||cfg.useOv!==val.useOv;
   if((run||queued.size)&&(cfg.rules!==val.rules||cfg.site!==val.site||cfg.model!==val.model||cfg.ai!==val.ai||cfg.net!==val.net||cfg.base!==val.base||changed||cfg.key!==val.key))disarm();
   if(changed){findCtl?.abort();results=[];drawResults();endPreview()}
   if(!val.enabled)disable();
   else if(changed||['readFrom','readTo','omitLines'].some(k=>cfg[k]!==val[k]))stop();
   testCtl?.abort();
   resetGestures();Object.assign(cfg,val);prefs.refresh();scan();
   persist();
   const relaySaved=keys.saveRelay(),soundSaved=keys.saveSound();
   renderLibrary();
   if(relaySaved&&soundSaved)say('已保存 · '+librarySource());
 });
 let previewBus,previewKind,adjustAudition;
 function previewOutput(kind){
   if(!previewBus){
     previewBus=previewCtx.createGain();
     previewBus.connect(mixOutput(previewCtx));
   }
   previewKind=kind;
   previewBus.gain.cancelScheduledValues(0);
   previewBus.gain.value=player.level(kind);
   return previewBus;
 }
 function endPreview(){
   adjustAudition=null;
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
 const voices=bindVoices({$,root,scope,guard,say,ctx:context,stop:()=>{if(active||run||queued.size)disarm('配音配置已变化，任务已取消')},quiet:endPreview,
   headers:()=>context().getRequestHeaders?.(),
   bar,retunePreview:tuning=>adjustAudition?.(tuning),
   async preview(fetchAudio,role,button,tuning){
     requireEnabled();
     const signal=audition();
     button.textContent='停止';
     let timer;
     const reset=()=>{clearTimeout(timer);adjustAudition=null;button.textContent='试听'};
     signal.addEventListener('abort',reset,{once:true});
     try{
       const bytes=await fetchAudio(signal);signal.throwIfAborted();
       const original=await previewCtx.decodeAudioData(bytes);signal.throwIfAborted();
       const output=previewOutput(role);
       let level,started;
       function playSample(){
         const buffer=tuning?tuneVoice(previewCtx,original,tuning):original;
         const scale=speechScale(buffer),now=previewCtx.currentTime;
         // Crossfade at the same relative position without another TTS request.
         const progress=preview?(now-started)/preview.buffer.duration:0;
         if(progress>=1)return;
         const src=previewCtx.createBufferSource(),next=previewCtx.createGain();
         src.buffer=buffer;
         src.connect(next).connect(output);
         if(preview){
           fadeGain(level.gain,0,now,.012);
           preview.stop(now+.012);
           next.gain.value=0;fadeGain(next.gain,scale,now,.012);
         }else next.gain.value=scale;
         src.onended=()=>{if(preview===src){preview=null;reset();say('试听结束')}};
         const offset=progress*buffer.duration;
         started=now-offset;level=next;preview=src;src.start(now,offset);
       }
       playSample();say('正在试听音色');
       if(tuning)adjustAudition=current=>{
         if(current!==tuning||timer!=null)return;
         timer=setTimeout(()=>{timer=null;playSample()},100);
       };
     }catch(e){if(!signal.aborted)reset();throw e}
   }
 });
 entry.addEventListener('click',voices.refresh);
 root.querySelector('[data-tab="voices"]').addEventListener('click',voices.refresh);
 player.onVoiceError=warn;
 player.onError=e=>{
   if(player.state==='loading'||!active)return;
   const id=active.id;
   disarm();reportFailure(id,e);
 };
 async function listen(item){
   const signal=audition();say('正在准备试听…');
   const clip=await bank.read(item,previewCtx,signal,true);signal.throwIfAborted();
   const src=previewCtx.createBufferSource(),gain=previewCtx.createGain();
   src.buffer=clip.buffer;gain.gain.value=clip.scale;src.connect(gain).connect(previewOutput(item.kind));
   preview=src;
   if(item.kind==='ambient'){
     const duration=clip.buffer.duration-clip.offset;
     cueEnvelope(gain.gain,clip.scale,cfg,item.kind,previewCtx.currentTime,duration);
     src.start(0,clip.offset,duration);
     if(item.preset)updateUsage();
   }else if(item.preset){
     const duration=clip.buffer.duration-clip.offset;
     const end=previewCtx.currentTime+duration;
     gain.gain.setValueAtTime(gain.gain.value,end-Math.min(.15,duration*.2));
     gain.gain.linearRampToValueAtTime(0,end);
     src.start(0,clip.offset,duration);
     updateUsage();
   }else src.start(0,clip.offset);
   src.onended=()=>{if(preview===src){preview=null;say('试听结束')}};
   if(item.link&&!item.trim)lastHeard={ref:item.ref,bytes:clip.bytes};
   say('试听中 · '+item.name);
 }
 async function previewCue(cue,spanSeconds){
   if(cue.id==='stop')throw Error('淡出指令没有试听音频');
   const signal=audition();say('正在准备带效果的试听…');
   const key=keyOf(cue),existing=player.clips.get(key);
   const clip=existing?.buffer?existing:await bank.resolve(cue,previewCtx,signal);
   signal.throwIfAborted();
   if(player.cues.includes(cue)&&existing?.error&&player.clips.get(key)===existing){
     player.clips.set(key,clip);
     player.reports.set(key,clipReport(cue,clip));
     timeline();
   }
   const ac=previewCtx,src=ac.createBufferSource(),start=ac.currentTime+(cue.delay||0);
   const seconds=spanSeconds??Math.min(cue.seconds||Infinity,clip.buffer.duration-clip.offset);
   const graph=route(ac,src,previewOutput(cue.kind),cue,cfg,start,seconds);
   src.buffer=clip.buffer;preview=src;
   if(spanSeconds)setActionLoop(src,clip);
   cueEnvelope(graph.vol.gain,clip.scale,cfg,cue.kind,start,seconds);
   src.onended=()=>{graph.disconnect(preview!==src);if(preview===src){preview=null;say('试听结束')}};
   src.start(start,clip.offset,seconds);say('效果试听 · '+clip.item.name);
 }
 $('testRead').onclick=guard(()=>{
   const idx=selectedId();reader.clear();
   try{
     const {book}=buildTarget(idx,fromForm(),idx!=null);
     $('cleanResult').textContent=book.rows.map(r=>r.line+' · '+r.text).join('\n');
     $('cleanResult').hidden=false;say('过滤后 '+book.total+' 字 · 仅本地预览');
   }finally{redraw()}
 });
 $('apiTest').onclick=guard(async()=>{
   requireEnabled();
   const conf=fromForm();
   chosenSite(context(),conf.site);
   if(!conf.model||conf.site==='manual'&&!conf.base)throw Error('请先选好中转站和模型');
   if(testCtl&&!testCtl.signal.aborted){
     testCtl.abort();say('已取消副 API 测试');return;
   }
   const ctl=testCtl=new AbortController(),{signal}=ctl;
   const book=story(['窗外下着雨。','忽然有人敲门。']);
   say('准备发送两句测试文本…');
   const onRequest=(label,host)=>say(['示例',label,host,conf.model].filter(Boolean).join(' · '));
   $('apiTest').textContent='取消副 API 测试';
   try{
     const cues=await analyze({...conf,onRequest,net:false},book,[],{},signal);
     signal.throwIfAborted();say('副 API 测试成功 · '+(cues.map(clipName).join(' / ')||'模型选择留白'));
   }finally{
     if(testCtl===ctl){testCtl=null;$('apiTest').textContent='用示例测试副 API'}
   }
 });
 let checkCtl;
 function clearSoundTest(){checkCtl?.abort();$('soundTest').hidden=true}
 $('fs').oninput=()=>{
   clearSoundTest();
   const value=$('fs').value.trim();
   if(value===cfg.fs)return;
   cfg.fs=value;keys.saveSound();
   findCtl?.abort();results=[];drawResults();
   $('source').textContent=librarySource();
 };
 $('useFs').onchange=$('useOv').onchange=clearSoundTest;
 $('testSound').onclick=guard(async()=>{
   checkCtl?.abort();
   const {signal}=checkCtl=new AbortController();
   const options={fs:$('fs').value.trim(),useFs:$('useFs').checked,useOv:$('useOv').checked,hidden:[]};
   const label=$('soundTest'),names=providers(options),notes=new Map();
   if(options.useFs&&!options.fs)notes.set('Freesound','缺少 Key');
   for(const name of names)notes.set(name,'正在测试…');
   if(!notes.size)notes.set('音效库','请先开启一个站点');
   const report=(name,detail)=>{
     if(signal.aborted)return;
     if(name)notes.set(name,detail);
     label.hidden=false;
     label.textContent=[...notes].map(([key,val])=>key+' · '+val).join('\n');
     if(['useFs','useOv','fs'].some(k=>cfg[k]!==options[k]))label.textContent+='\n修改后请点「保存设置」';
   };
   report();
   await Promise.all(names.map(async name=>{
     try{
       const list=await searchProvider(name,'fx','knock',options,signal);
       signal.throwIfAborted();
       if(!list.length)return report(name,'搜索已连通，暂无可用预览');
       report(name,'搜索成功，正在检查音频…');
       const ac=previewCtx??=new AudioContext();
       for(const item of list.slice(0,2)){
         for(const link of [item.link,item.alternate].filter(Boolean)){
           try{
             await bank.read({...item,link},ac,signal);
             return report(name,'搜索、下载和解码正常');
           }catch{signal.throwIfAborted()}
         }
       }
       report(name,'搜索成功，下载或解码失败');
     }catch(e){report(name,message(e).replace(name+' ',''))}
   }));
 });
 let lastHeard=null,results=[];
 let editing;
 function closeTrim(parent){
   if(!editing||parent&&!parent.contains(editing.box))return;
   editing.ctl.abort();editing.box.remove();editing=null;
   endPreview();
 }
 function playSelection(clip,range,watch){
   const signal=audition(),ac=previewCtx;
   const src=ac.createBufferSource(),gain=ac.createGain();
   src.buffer=clip.buffer;
   gain.gain.value=analyzeLevel(clip.buffer,range).scale;
   src.connect(gain).connect(previewOutput(clip.item.kind));
   src.onended=()=>{if(preview===src){preview=null;say('选段试听结束')}};
   src.start(0,range.start,range.duration);preview=src;
   watch(signal,ac,src);say('正在试听选段');
 }
 async function editSelection(item,line){
   const same=editing?.line===line;
   closeTrim();endPreview();
   if(same)return;
   const box=document.createElement('div'),ctl=new AbortController();
   editing={line,box,ctl,item};
   box.className='cut-editor';box.textContent='正在读取音频…';line.after(box);
   try{
     const reuse=!item.id&&item.ref&&lastHeard?.ref===item.ref?lastHeard.bytes:null;
     const clip=await bank.read(item,decoder(),ctl.signal,true,reuse);
     ctl.signal.throwIfAborted();
     if(!item.id&&item.ref)lastHeard={ref:item.ref,bytes:clip.bytes};
     trimEditor(box,clip,{guard,play:playSelection,stop:()=>{endPreview();say('试听已停止')},
       cancel:()=>{closeTrim();say('已取消剪辑')},
       save:async(clip,range,name)=>{
         const saved=await bank.saveSelection(clip,range,name);
         if(editing?.box===box)closeTrim();
         renderLibrary();say('已保存到素材音频 · '+Number(saved.duration.toFixed(3))+' 秒');
       }
     });
     box.scrollIntoView({block:'nearest'});
   }catch(e){if(editing?.box===box)closeTrim();throw e}
 }
 function onlineRow(parent,item,collect){
   const duration=item.duration?' · '+Number(Number(item.duration).toFixed(2))+' 秒':'';
   const line=row(parent,item.name,reference(item)+duration,[
     ['试听',()=>listen(item)],['收录',collect],['剪辑收录',()=>editSelection(item,line)],['屏蔽',()=>hide(item)]
   ],item.homepage);
 }
 function reference(item){
   return item.source?[item.source,item.credit,item.license||'CC0'].filter(Boolean).join(' · '):item.url?'按需加载':item.author?'导入 · '+item.author:'本地导入';
 }
 function drawResults(){
   const found=$('found'),activeEdit=editing?.line.parentElement===found?editing:null;
   found.replaceChildren();
   for(const item of results){
     // The second provider can finish while a user edits a first-batch result.
     if(activeEdit&&item.ref===activeEdit.item.ref){
       found.append(activeEdit.line,activeEdit.box);continue;
     }
     onlineRow(found,item,async()=>{
       const collected=()=>bank.visible.some(i=>!i.trim&&i.source&&(i.ref===item.ref||audioKey(i)===audioKey(item)));
       if(collected()){say('这条声音已经收录');return}
       const signal=findCtl.signal;
       say('正在收录…');
       const bytes=lastHeard?.ref===item.ref?lastHeard.bytes:(await bank.read(item,decoder(),signal,true)).bytes;
       signal.throwIfAborted();
       if(collected())return;
       const chosen=await bank.add(item,bytes);renderLibrary();say('已收录 '+chosen.name);
     });
   }
   if(activeEdit&&!found.contains(activeEdit.box))closeTrim();
 }
 async function hide(item){
   endPreview();cfg.hidden=[...new Set([...cfg.hidden,item.ref,audioKey(item)])];persist();
   for(const meta of bank.info.filter(i=>i.temporary&&(i.ref===item.ref||audioKey(i)===audioKey(item))))await bank.remove(meta.id);
   results=results.filter(i=>i.ref!==item.ref&&audioKey(i)!==audioKey(item));drawResults();renderLibrary();say('已屏蔽在线素材，手动收录的副本仍保留');
 }
 function updateUsage(){
   const temp=bank.info.filter(i=>i.temporary);
   $('usage').textContent=(bank.size/1048576).toFixed(1)+' MB · '+temp.length+' 条';
 }
 function librarySource(){return sourceLabel(cfg)+(cfg.useFs&&!cfg.fs&&cfg.useOv?' · Freesound 缺少 Key':'')}
 function renderLibrary(){
   updateUsage();if($('cacheFold').open)recordingUsage();
   $('source').textContent=librarySource();
   materials.render();closeTrim($('cached'));$('cached').replaceChildren();
   for(const item of bank.info.filter(i=>i.temporary&&!i.forUrl&&!i.pack))onlineRow($('cached'),item,async()=>{
      const data=await bank.db('clips','get',item.id);
      if(!data)throw Error('缓存已清理，请重新加载这条声音');
      await bank.add(item,data);await bank.remove(item.id);renderLibrary();say('已保存到素材音频');
   });
   $('unhide').hidden=!cfg.hidden.length;
 }
 $('unhide').onclick=()=>{cfg.hidden=[];persist();renderLibrary();say('已解除屏蔽')};
 $('clear').onclick=guard(async()=>{await bank.prune(true);renderLibrary();say('临时缓存已清空')});
 const queryHint=$('query').placeholder;
 $('kind').onchange=()=>{
   $('query').placeholder=$('kind').value==='intimate'?'如 亲吻、kiss':queryHint;
   findCtl?.abort();results=[];drawResults();renderLibrary();endPreview();
 };
 $('quiet').onclick=()=>{endPreview();say('试听已停止')};
 $('search').onclick=guard(async()=>{
   findCtl?.abort();findCtl=new AbortController();
   const {signal}=findCtl;say('正在搜索…');
   results=[];drawResults();
   $('source').textContent=sourceLabel(cfg);
   const items=await search($('kind').value,$('query').value,{...cfg,includeTagged:bank.includeTagged},signal,true,(status,partial)=>{
     if(signal.aborted)return;
     $('source').textContent=status;
     results=partial;drawResults();
   });
   if(signal.aborted)return;
   results=items.filter(i=>!cfg.hidden.includes(i.ref)&&!cfg.hidden.includes(audioKey(i)));drawResults();say(results.length?'找到 '+results.length+' 条候选':'未找到可用音频，试试更短的关键词');
 });
 const decoder=()=>typeof OfflineAudioContext==='function'?new OfflineAudioContext(2,1,24000):previewCtx??=new AudioContext();
 let taggedSearch=bank.includeTagged;
 const materials=bindMaterials({$,bank,ready,guard,say,row,listen,endPreview,reference,redraw:renderLibrary,measure,
   change:()=>{
     if(active||run||queued.size)stop();else endPreview();
     if(taggedSearch!==bank.includeTagged){
       taggedSearch=bank.includeTagged;findCtl?.abort();results=[];drawResults();
     }
     persist();renderLibrary();
   },
   decoder});
 bindPacks({$,ctx:context,guard,say,materials});
 ready.then(()=>{taggedSearch=bank.includeTagged;renderLibrary()});
 root.querySelector('[data-tab="sounds"]').addEventListener('click',renderLibrary);
 async function recordingUsage(){
   const size=await recordings.usage().catch(()=>null);
   $('speechUsage').textContent=size==null?'配音缓存不可用':'配音 · '+(size/1048576).toFixed(1)+' MB';
   $('clearSpeech').disabled=!size;
 }
 $('clearSpeech').onclick=guard(async()=>{
   if(!confirm('清空本机所有楼层的配音缓存？下次播放需重新合成，可能产生费用。'))return;
   await recordings.clear();await recordingUsage();say('已清空配音缓存');
 });
 $('cacheFold').addEventListener('toggle',e=>{if(e.target.open)recordingUsage();else closeTrim($('cached'))});
 $('layer').addEventListener('click',e=>{
   if($('layer').hidden||e.target.closest('nav')){
     closeTrim();endPreview();
   }
 });
 root.addEventListener('keydown',e=>{if(e.key==='Escape'){closeTrim();endPreview()}});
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
 function dismissMenu(){
   if(!selection)return false;
   selection=null;menu.hidden=true;return true;
 }
 function refreshReadMenu(){
   const {goal,point}=selection;
   if(!goal.valid()||messageNode(goal.id)!==goal.floor.node){dismissMenu();return}
   const same=active?.identity===goal.identity,state=player.state;
   const playing=same&&['playing','paused'].includes(state);
   const busy=same&&['idle','loading'].includes(state);
   const pending=queued.get(goal.id),waiting=!!pending?.job;
   $('menuHere').disabled=$('menuStart').disabled=busy;
   $('menuFresh').disabled=!!(busy||pending?.job&&!pending.data);
   // Never slide the re-extract button under a finger when a floor ends.
   if(menu.hidden){
     $('menuToggle').hidden=!(playing||busy||same&&player.hold);
     $('menuStop').hidden=$('menuToggle').hidden&&!waiting;
   }
   const early=same&&player.canStartEarly;
   $('menuToggle').disabled=!playing&&!early;
   $('menuStop').disabled=!same&&!waiting;
   const label=same&&player.voiceError?'重试本句':early?'提前播放':playing?(state==='paused'?'继续':'暂停'):busy?'准备中':same&&player.hold?'等接播':'已结束';
   if($('menuToggle').textContent!==label)$('menuToggle').innerHTML=icon(playing&&state==='playing'?'pause':'play')+label;
   if(menu.hidden)placeReadMenu(menu,point);
 }
 function showReadMenu(e,id){
   if(chat!==document.getElementById('chat'))scan();
   const same=active?.id===id&&active.valid()&&reader.view&&reader.floor.node===e.floor&&reader.connected();
   const goal=same?active:target(id,true);
   const floor=same?{...reader.floor,runs:reader.runs}:goal.floor;
   const at=pointInFloor(floor,e);
   if(at==null){warn('请双击可读的剧情正文');return}
   document.getSelection()?.removeAllRanges();
   selection={goal,at,point:{clientX:e.clientX,clientY:e.clientY}};
   refreshReadMenu();
 }
 // Keep the exact tapped offset. Opening or dismissing the menu does no audio work.
 menu.onclick=guard(async e=>{
   const button=e.target.closest('button');
   if(!selection||!button||button.disabled)return;
   const {goal,at}=selection;
   dismissMenu();
   if(button.id==='menuCancel'||!cfg.enabled||!goal.valid()||messageNode(goal.id)!==goal.floor.node)return;
   const same=active?.identity===goal.identity;
   if(button.id==='menuStop'){
     if(same&&work?.id!==goal.id)stop();
     else cancelExtraction(goal.id);
     return;
   }
   if(button.id==='menuToggle'){
     if(same&&(player.canStartEarly||['playing','paused'].includes(player.state)))await togglePlay();
     return;
   }
   if(same&&$('play').disabled)return;
   browsingChat=false;
   if(button.id==='menuFresh')return start(goal.id,true);
   const offset=button.id==='menuHere'?at:0;
   if(same&&!active.pendingReplay&&['playing','paused'].includes(player.state)){
     player.seek(offset,true);
     if(player.state==='paused')await player.resume();
   }else await start(goal.id,false,false,offset);
 });
 entry.addEventListener('click',dismissMenu);
 for(const type of ['pointerdown','touchstart'])document.addEventListener(type,e=>{
   if(!selection||e.composedPath().includes(menu))return;
   // The gesture handler dismisses the menu on taps inside readable text.
   const text=e.target.closest?.('#chat .mes[mesid] .mes_text');
   if(!text||e.target.closest('a,summary,[contenteditable=true],[role=button],audio,video,label')||
     !readable(Number(text.closest('.mes').getAttribute('mesid')),e.target))dismissMenu();
 },{capture:true,passive:true});
 document.addEventListener('keydown',e=>{
   if(e.key==='Escape'&&dismissMenu()){e.preventDefault();e.stopPropagation()}
 },true);
 globalThis.addEventListener?.('resize',dismissMenu);
 globalThis.visualViewport?.addEventListener('resize',dismissMenu);
 globalThis.visualViewport?.addEventListener('scroll',dismissMenu);
 function readable(id,el){
   if(!$('layer').hidden||el.closest(omit))return false;
   return characterReply(context().chat[id],true);
 }
 const resetInput=bindReadingGestures({cfg,eligible:readable,dismiss:dismissMenu,double:guard(showReadMenu)});
 resetGestures=()=>{dismissMenu();resetInput()};
 // Browsing never seeks or starts another synthesis. Only explicit playback
 // controls reattach the viewport, even when another floor queues up.
 for(const name of ['touchmove','wheel'])document.addEventListener(name,e=>{
   if(active&&$('layer').hidden&&chat?.contains(e.target))browsingChat=true;
 },{passive:true,capture:true});
 document.addEventListener('scroll',e=>{
   if(e.target===document||e.target===chat)dismissMenu();
 },{passive:true,capture:true});
 const events=c.eventTypes||c.event_types;
 const on=(key,cb)=>{if(events?.[key])c.eventSource?.on(events[key],cb)};
 on('CONNECTION_PROFILE_LOADED',siteControls.refresh);
 on('CHAT_CHANGED',()=>{toast.hide();voices.refresh();previousFloor=null;streaming=false;beforeGeneration=pending=undefined;$('cleanResult').textContent='';$('cleanResult').hidden=true;stop();stoppedFloor=undefined;scan();say(cfg.enabled&&cfg.auto?'已切换聊天，等待新回复':'已切换聊天')});
 on('CHARACTER_DELETED',()=>stop());
 const invalidated=()=>{
   resetGestures();
   for(const item of queued.values())if(!current(item)){
     if(item.controller)finishWork(item.controller.signal,'正文已变化，提取已取消');
     drop(item.id);
   }
   if(view&&!view.valid())clearPlan();
   if(previousFloor&&!context().chat[previousFloor.id])previousFloor=null;
   if(active&&active.id>=0&&!active.valid()){
     disarm('正文已变化，任务已取消');say('正文内容已变更，已停止旧声音');
   }
 };
 on('MESSAGE_EDITED',id=>{
   const selected=active?.id===Number(id)||queued.has(Number(id));invalidated();
   if(selected)upcoming(id);
 });
 on('MESSAGE_UPDATED',id=>{
   id=Number(id);
   const item=queued.get(id);
   const refresh=item&&!current(item)&&sameVersion(item);
   const final=awaitingFinal?.id===id&&awaitingFinal.key===room();
   invalidated();
   if((refresh||final)&&stoppedFloor!==id)upcoming(id);
 });
 on('MESSAGE_DELETED',()=>{previousFloor=null;awaitingFinal=null;invalidated()});
 on('MESSAGE_SWIPE_DELETED',invalidated);
 let streaming=false,pending,beforeGeneration,stoppedFloor;
 const activeVoice=()=>active&&voices.enabled()&&
   (player.state==='idle'||player.state==='loading'||player.state==='playing'&&player.speech?.segments.length);
 function eligible(){return cfg.enabled&&cfg.auto&&!streaming&&!backgroundBlocked()&&player.state!=='paused'}
 function drain(delay=300){
   clearTimeout(autoTimer);
   if(!queued.size||!eligible())return;
   autoTimer=setTimeout(guard(prepareNext),delay);
 }
 function sameVersion(item){
   return item.key===room()&&item.swipe===(context().chat[item.id]?.swipe_id??0);
 }
 function current(item){
   const msg=context().chat[item.id];
   // The host can replace a message object while rendering the same reply.
   return queued.get(item.id)===item&&sameVersion(item)&&characterReply(msg,item.manual)&&item.raw===storySource(msg);
 }
 function expired(item){
   if(current(item))return false;
   if(queued.get(item.id)===item){
     if(item.controller)finishWork(item.controller.signal,'正文已变化，提取已取消');
     drop(item.id);drain(0);
   }
   return true;
 }
 function queueItem(id){
   const msg=context().chat[id];
   return {id,key:room(),raw:storySource(msg),swipe:msg.swipe_id??0,retries:0};
 }
 function readyToPlay(id,reason=''){
   const note=id+' 楼 · 已提取，'+(reason||'点播放开始随读');
   say(note);paintOrb();
 }
 async function prepareNext(retry){
   if(!cfg.enabled||(!retry&&!eligible()))return;
   const item=retry||[...queued.values()].sort((a,b)=>a.id-b.id)[0];
   if(!item)return;
   const {id}=item;
   if(!current(item)){
     if(queued.get(id)===item){
       drop(id);
       if(sameVersion(item)&&stoppedFloor!==id)upcoming(id);
       drain();
     }
     return;
   }
   if(active&&active.valid()&&id<=active.id){
     drop(id);drain(0);return;
   }
   // A paused or still-loading floor keeps priority. Let it finish choosing
   // its cast before using those assignments to plan the next reply.
   if(active&&['idle','loading'].includes(player.state))return;
   if(!item.job){
     let goal;
     try{goal=target(id)}catch(e){
       // MESSAGE_RECEIVED can precede the DOM, even after GENERATION_ENDED.
       if(item.retries++<12){drain(240);return}
       drop(id);warn('第 '+id+' 楼未自动提取 · '+message(e));drain(0);return;
     }
     const controller=item.controller=new AbortController(),signal=controller.signal;
     item.identity=goal.identity;item.book=goal.book;
     const beds=active&&goal.key===active.key&&goal.id>active.id?
       finalBeds(player.cues,player.startState):{};
     item.job=(async()=>{
       await libraryReady(id,signal);signal.throwIfAborted();
       const voice=voices.options(id);
       const result=await preparePlan(goal,beds,signal,!!retry,voice);
       signal.throwIfAborted();
       if(!goal.valid())throw Error('楼层已变化');
       return {result,voice};
     })();
     paintOrb();
     try{item.data=await item.job}
     catch(e){
       // A manual start may already have taken ownership of this same job.
       if(expired(item))return;
       finishWork(signal);drop(id);
       if(!queued.size&&active&&active.id<id){
         if(player.state==='ended')disarm();
         else player.hold=false;
       }
       reportFailure(id,e);
       drain(0);return;
     }
     if(expired(item))return;
     finishWork(signal);
     if(backgroundBlocked()&&!activeVoice()&&player.state!=='paused'){
       item.blocked=true;readyToPlay(id);return;
     }
     if(!eligible()||activeVoice()){
       const text=id+' 楼 · 已提取，等待接播';
       say(text);
     }
     paintOrb();
   }
   if(!item.data||item.opening||item.blocked||!eligible()||activeVoice())return;
   // Never leave a request stuck behind a suspended mobile AudioContext.
   item.opening=true;
   const permitted=await Promise.race([player.unlock(item.controller.signal).then(()=>true,()=>false),
     new Promise(resolve=>setTimeout(()=>resolve(false),250))]);
   item.opening=false;
   if(expired(item))return;
   if(backgroundBlocked()){item.blocked=true;readyToPlay(id);return}
   if(!eligible()||activeVoice())return;
   if(!permitted){
     item.blocked=true;
     const {result,voice}=item.data;
     primeSpeech(script(item.book,result),voice,item.controller.signal);
     readyToPlay(id);return;
   }
   await start(id,false,true);
 }
 function upcoming(id){
   if(!cfg.enabled||!cfg.auto||id==null||streaming)return;
   id=Number(id);
   const m=context().chat[id];
   if(!characterReply(m))return;
   const text=storySource(m).trim();
   if(!text||text==='...')return;
   if(awaitingFinal?.id===id)awaitingFinal=null;
   if(active?.id===id&&!active.valid())invalidated();
   if(active&&active.valid()&&id<=active.id)return;
   const known=queued.get(id);
   if(known&&current(known)){drain();return}
   if(known)drop(id);
   if(!voices.enabled())clearQueue();
   if(active)player.hold=true;
   queued.set(id,queueItem(id));
   drain();
 }
 function received(id,type){
   if(type==='first_message'||type==='impersonate'||type==='quiet'||stoppedFloor===Number(id))return;
   if(streaming)pending=id;
   else upcoming(id);
 }
 on('MESSAGE_SWIPED',id=>{
   // Switching candidates is navigation. A real new swipe starts its own
   // generation, which clears this guard and queues the completed reply.
   if(!streaming){
     stoppedFloor=Number(id);
     if(awaitingFinal?.id===stoppedFloor)awaitingFinal=null;
   }
   invalidated();
 });
 on('GENERATION_STARTED',(type,_args,dry)=>{
   if(dry||['quiet','impersonate'].includes(type))return;
   dismissMenu();
   streaming=true;pending=undefined;stoppedFloor=undefined;awaitingFinal=null;
   if(!cfg.enabled){beforeGeneration={disabled:true};return}
   const chat=context().chat,last=chat.length-1;
   beforeGeneration={type,key:room(),last,raw:storySource(chat[last]),swipe:chat[last]?.swipe_id};
   if(['swipe','regenerate','continue'].includes(type)){
     drop(last);
     if(active?.id===last){disarm();say('等待新回复')}
   }
 });
 on('CHARACTER_MESSAGE_RENDERED',(id,type)=>{scan();received(id,type)});
 on('MESSAGE_RECEIVED',received);
 on('GENERATION_ENDED',()=>{
   const before=beforeGeneration,chat=context().chat,last=chat.length-1;
   // A reply that was still streaming when disabled must not be picked up
   // again by the host's final render event after a quick off/on cycle.
   if(!cfg.enabled||before?.disabled){
     stoppedFloor=Number(pending??last);
     streaming=false;beforeGeneration=pending=undefined;
     return;
   }
   const changed=before&&before.key===room()&&(last>before.last||last===before.last&&
     (before.raw!==storySource(chat[last])||before.swipe!==chat[last]?.swipe_id));
   const id=pending??(changed?last:null);
   streaming=false;beforeGeneration=pending=undefined;invalidated();
   // Regeneration can finish before its placeholder is replaced. Only accept
   // an update for that exact floor, never edits elsewhere in the chat.
   if(cfg.auto&&before?.type==='regenerate'&&before.key===room()&&
     before.last>=0&&stoppedFloor!==before.last&&['','...'].includes(storySource(chat[before.last]).trim())){
     awaitingFinal={key:before.key,id:before.last};
   }
   if(id!=null&&stoppedFloor!==Number(id))upcoming(id);
   drain();
 });
 on('GENERATION_STOPPED',()=>{
   awaitingFinal=null;
   const last=context().chat.length-1;
   stoppedFloor=Number(pending??last);
   if(pending!=null||!beforeGeneration||beforeGeneration.last!==last||beforeGeneration.raw!==storySource(context().chat[last]))drop(stoppedFloor);
   streaming=false;beforeGeneration=pending=undefined;invalidated();drain();
 });
 document.addEventListener('visibilitychange',()=>{
   if(!document.hidden){
     if(player.state==='playing'){
       // The OS may have suspended Web Audio even though the user opted in.
       if(['suspended','interrupted'].includes(player.ac?.state)){
         player.pause();
         if(player.state==='paused')say('浏览器已暂停音频，点播放继续');
       }else{lastPaint=-1;paint()}
     }
     drain();return;
   }
   resetGestures();endPreview();
   if(!backgroundBlocked())return;
   clearTimeout(autoTimer);
   if(player.state==='playing')player.pause();
   else if(player.state==='loading')player.deferStart();
   else if(player.state==='ended'){
     // Stop looping audio without destroying a pending extraction.
     run?.abort();run=null;active=null;revision++;player.interrupt();paint('stop');
   }
 });
 // Keep the external adapter separate from the opt-in built-in reader.
 let voice;
 globalThis.GujiGramophone=Object.freeze({
   open:()=>entry.click(),stop,
   resolveCharacterVoice(name){
     if(!cfg.enabled||typeof name!=='string'||!name.trim())return;
     const key=room(),character=name.trim();
     const resolve=()=>cfg.enabled&&room()===key&&voices.characterVoice(character,view);
     const stamp=c=>hash(JSON.stringify([key,c.provider,c.model,c.voice]));
     const voice=resolve();
     if(!voice)return;
     const id=stamp(voice);
     // Give the phone an audio producer, never keys, private IDs or headers.
     return Object.freeze({id,label:[providerName(voice.provider,voice.model),voice.name].filter(Boolean).join(' · '),
       async synthesize(text,signal){
         signal?.throwIfAborted();
         const current=resolve();
         if(!current||stamp(current)!==id)throw Error('电台音色已变化，请重新点语音条');
         if(typeof text!=='string'||!text.trim()||text.length>500)throw Error('请检查微信语音内容和长度');
         const bytes=await synthesize(current,text,signal);
         signal?.throwIfAborted();
         if(!cfg.enabled||room()!==key)throw Error('已取消');
         return new Blob([bytes],{type:'audio/mpeg'});
       }});
   },
   setDucking(fraction=1){player.duck=clamp(fraction,0,1,1);player.levels()},
   registerVoiceAdapter(fn){if(fn!=null&&typeof fn!=='function')throw TypeError('需要语音函数');voice=fn},
   async speak({role,text,signal}){
     requireEnabled();
     if(!voice)throw Error('尚未接入语音服务');
     return voice({role,text,signal});
   },
   getProgress(){return {state:player.state,position:player.position,total:player.book?.total||0,messageId:active?.id}}
 });
 paint('init');
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
