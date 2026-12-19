import {hash} from './score.js';
import {stock,providers,voiceList,synthesize,fishFreeModel,legacyDoubaoVoice} from './speech.js';

const roles={narrator:'旁白',dialogue:'台词'};
const initial={mimo:{narrator:'茉莉',dialogue:'白桦'},doubao:{narrator:'zh_female_vv_uranus_bigtts',dialogue:'zh_male_m191_uranus_bigtts'},fish:{}};
const lines={narrator:'夜色渐深，窗外的雨慢慢停了。',dialogue:'你来啦，我还以为你会晚一点到。'};
function option(parent,value,label){
 const opt=document.createElement('option');
 opt.value=value;opt.textContent=label;parent.append(opt);
}
export function bindVoices({$,root,scope,say,guard,stop,quiet,preview,headers,ctx}){
 const slot='gujiAudio.voice.'+scope;
 function read(storage,name){
   try{return JSON.parse(globalThis[storage].getItem(slot+name)||'{}')||{}}catch{return {}}
 }
 const saved=read('localStorage','.settings');
 // Older versions saved the paid default on any settings edit.
 const model=!saved.model||(!saved.fishModelChosen&&saved.model==='s3-pro')?fishFreeModel:saved.model;
 const settings={enabled:saved.enabled===true,rosterOnly:saved.dialogue===''&&saved.rosterOnly===true,remember:!!saved.remember,routes:saved.routes||{},
   model,fishModelChosen:!!saved.fishModelChosen,narrator:'mimo',dialogue:'mimo',voices:{}};
 const keys=read(settings.remember?'localStorage':'sessionStorage','.keys');
 const lists={...stock,fish:[]},browsing={};
 const catalog=$('voiceCatalog'),assign={narrator:$('setNarrator'),dialogue:$('setDialogue')};
 let site='mimo',fishScope,pull,more=false,page=1;
 const current=role=>settings.voices[role][settings[role]]||'';
 function save(secret=false){
   try{
     globalThis.localStorage.setItem(slot+'.settings',JSON.stringify(settings));
     if(secret){
       const local=settings.remember;
       globalThis[local?'localStorage':'sessionStorage'].setItem(slot+'.keys',JSON.stringify(keys));
       globalThis[local?'sessionStorage':'localStorage'].removeItem(slot+'.keys');
     }
   }catch{say('当前浏览器未能保存配音配置，本次打开期间仍可使用')}
 }
 function changed(secret=false){
   quiet();stop();save(secret);
 }
 function config(provider,voice){
   return provider?{provider,key:keys[provider]||'',voice,model:provider==='fish'?settings.model:undefined,
     appId:provider==='doubao'?keys.appId:'',proxy:settings.routes[provider]==='proxy',relay:settings.routes[provider]==='relay',headers}:null;
 }
 function addVoices(select,service,list){
   const groups=new Map();
   for(const [v,name] of list){
     const group=service==='doubao'?(v.startsWith('zh_')?'中文':'英文')+(v.includes('_female_')?'女声':'男声'):'';
     if(group&&!groups.has(group)){
       const node=document.createElement('optgroup');node.label=group;groups.set(group,node);select.append(node);
     }
     option(groups.get(group)||select,v,name);
   }
 }
 function fill(role){
   const select=$(role+'Voice'),service=settings[role],custom=$(role+'Id');
   select.replaceChildren();
   $(role+'Controls').hidden=!service;
   $(role+'Listen').disabled=!service;
   custom.hidden=true;
   if(!service)return;
   const list=lists[service],id=current(role);
   if(!id)option(select,'',list.length?'请选择音色':'请先拉取音色');
   addVoices(select,service,list);
   if(id&&!list.some(([v])=>v===id)){
     const legacy=service==='doubao'&&legacyDoubaoVoice(id);
     option(select,id,legacy?'请重选 2.0 音色':settings.voices[role][service+'Name']||id);
   }
   option(select,'!custom','手动输入音色 ID');
   select.value=current(role);
   custom.value=current(role);
 }
 // Browsing an interface never changes either role until the user assigns it.
 function renderCatalog(){
   const list=lists[site],selected=browsing[site]||Object.keys(roles).filter(r=>settings[r]===site).map(current).find(Boolean);
   catalog.replaceChildren();
   if(!list.length)option(catalog,'','请先拉取音色');
   addVoices(catalog,site,list);
   catalog.disabled=$('catalogListen').disabled=assign.narrator.disabled=assign.dialogue.disabled=$('addCast').disabled=!list.length;
   if(list.some(([id])=>id===selected))catalog.value=selected;
   browsing[site]=catalog.value;
 }
 function choose(role,provider,voice,name){
   if(role==='dialogue')settings.rosterOnly=false;
   settings[role]=provider;$(role+'Service').value=provider;
   settings.voices[role][provider]=voice;settings.voices[role][provider+'Name']=name;
   changed();fill(role);
 }
 function listen(provider,voice,label,example,button,role='dialogue'){
   if(button.textContent==='停止'){quiet();say('试听已停止');return}
   const conf=config(provider,voice);
   if(!conf?.key){show(provider);$('voiceKey').focus();throw Error('请先填写'+providers[provider]+'密钥')}
   if(!voice)throw Error('请选择音色');
   say('正在试听'+label+'…');
   return preview(signal=>synthesize(conf,$('voiceLine').value.trim()||example,signal),role,button);
 }
 catalog.onchange=()=>{quiet();browsing[site]=catalog.value};
 $('catalogListen').onclick=guard(()=>listen(site,catalog.value,catalog.selectedOptions[0]?.textContent,lines.narrator,$('catalogListen')));
 for(const [role,button] of Object.entries(assign))button.onclick=()=>{
   const name=catalog.selectedOptions[0]?.textContent;
   if(!catalog.value)return;
   choose(role,site,catalog.value,name);
   say(roles[role]+' · '+providers[site]+' · '+name);
 };
 function updateMore(){ $('voiceNext').hidden=site!=='fish'||!more }
 function show(provider){
   if(!provider)return;
   pull?.abort();if(site!==provider)quiet();site=provider;
   for(const b of root.querySelectorAll('[data-voice-site]'))b.setAttribute('aria-pressed',String(b.dataset.voiceSite===site));
   $('voiceRoute').value=settings.routes[site]||'direct';
   $('voiceRelay').hidden=$('voiceRelay').disabled=site==='fish';
   $('voiceKey').value=keys[site]||'';
   $('voiceApp').hidden=site!=='doubao';
   $('voiceFish').hidden=site!=='fish';
   $('voiceKey').placeholder=site==='doubao'&&keys.appId?'Access Token':providers[site]+' API Key';
   $('voiceStatus').textContent=site==='fish'&&!lists.fish.length?'填写密钥后拉取音色':(site==='fish'?'已拉取 ':'官方音色 · ')+lists[site].length+' 项';
   renderCatalog();
   $('voiceFetch').disabled=$('voiceNext').disabled=false;
   updateMore();
 }
 function proxy(){return {proxy:settings.routes[site]==='proxy',headers}}
 async function fetchVoices(next=false){
   pull?.abort();pull=new AbortController();
   const {signal}=pull,key=site,number=next?page+1:1;
   $('voiceFetch').disabled=$('voiceNext').disabled=true;
   $('voiceStatus').textContent='正在拉取…';
   try{
     const data=await voiceList(key,keys[key],signal,{page:number,scope:$('voiceScope').value,query:$('voiceQuery').value,...proxy()});
     signal.throwIfAborted();
     if(!data.items.length){$('voiceStatus').textContent='没有匹配音色，已保留原选择';more=false;updateMore();return}
     // A partial public documentation response must not wipe the built-in choices.
     lists[key]=[...new Map([...(next?lists[key]:stock[key]),...data.items])];
     if(key==='fish'){fishScope=$('voiceScope').value;page=number;more=!!data.more;updateMore()}
     renderCatalog();
     for(const role of Object.keys(roles))if(settings[role]===key&&$(role+'Id').hidden)fill(role);
     $('voiceStatus').textContent='已拉取 '+data.items.length+' 个音色'+(data.items.length!==lists[key].length?' · 共可选 '+lists[key].length+' 个':'');
     if(site===key&&!$('voices').hidden)assign.dialogue.scrollIntoView?.({block:'nearest'});
   }catch(e){
     if(!signal.aborted){
       const msg=e.name==='TypeError'?'连接或跨域受限，可检查酒馆代理':e.message;
       $('voiceStatus').textContent=msg+(key!=='fish'?'，仍可用内置音色':'');
     }
   }finally{if(!signal.aborted)$('voiceFetch').disabled=$('voiceNext').disabled=false}
 }
 for(const [role,label] of Object.entries(roles)){
   const service=$(role+'Service'),choice=$(role+'Voice'),id=$(role+'Id');
   option(service,'','关闭');
   if(role==='dialogue')option(service,'roster','仅音色表');
   for(const [code,name] of Object.entries(providers))option(service,code,name);
   if(saved[role]===''||Object.hasOwn(providers,saved[role]))settings[role]=saved[role];
   settings.voices[role]={mimo:initial.mimo[role],doubao:initial.doubao[role],...saved.voices?.[role]};
   service.value=role==='dialogue'&&settings.rosterOnly?'roster':settings[role];fill(role);
   service.onchange=()=>{
     if(role==='dialogue')settings.rosterOnly=service.value==='roster';
     settings[role]=service.value==='roster'?'':service.value;
     changed();show(settings[role]);fill(role);
     if(!service.value)say(label+'已关闭'+(role==='dialogue'?'，角色音色表已保留':''));
     else if(service.value==='roster')say('仅朗读匹配到音色表的台词');
   };
   choice.onchange=()=>{
     const provider=settings[role];
     if(choice.value==='!custom'){show(provider);id.hidden=false;id.focus();id.select();return}
     if(!choice.value)return;
     choose(role,provider,choice.value,choice.selectedOptions[0]?.textContent);
     browsing[provider]=choice.value;show(provider);
   };
   id.oninput=()=>{
     const provider=settings[role];
     settings.voices[role][provider]=id.value.trim();delete settings.voices[role][provider+'Name'];changed();
   };
   $(role+'Listen').onclick=guard(()=>{
     show(settings[role]);
     return listen(settings[role],current(role),label,lines[role],$(role+'Listen'),role);
   });
 }
 $('voiceOn').checked=settings.enabled;
 $('voiceOn').onchange=()=>{settings.enabled=$('voiceOn').checked;changed();say(settings.enabled?'已开启配音，下次播放生效':'已关闭配音')};
 for(const b of root.querySelectorAll('[data-voice-site]'))b.onclick=()=>show(b.dataset.voiceSite);
 $('voiceKey').oninput=()=>{
   pull?.abort();keys[site]=$('voiceKey').value.trim();changed(true);
   if(site==='fish'){lists.fish=[];more=false;delete browsing.fish;show(site);for(const r of Object.keys(roles))if(settings[r]==='fish')fill(r)}
   $('voiceFetch').disabled=$('voiceNext').disabled=false;updateMore();
 };
 $('voiceAppId').value=keys.appId||'';
 $('voiceAppId').oninput=()=>{keys.appId=$('voiceAppId').value.trim();changed(true);show(site)};
 $('voiceKeep').checked=settings.remember;
 $('voiceKeep').onchange=()=>{settings.remember=$('voiceKeep').checked;save(true)};
 $('voiceModel').value=settings.model;
 $('voiceModel').onchange=()=>{settings.model=$('voiceModel').value;settings.fishModelChosen=true;changed()};
 $('voiceRoute').onchange=()=>{settings.routes[site]=$('voiceRoute').value;changed();show(site)};
 $('voiceFetch').onclick=()=>fetchVoices();$('voiceNext').onclick=()=>fetchVoices(true);
 $('voiceQuery').oninput=$('voiceScope').onchange=()=>{more=false;show(site)};
 $('voiceStop').onclick=()=>{quiet();say('试听已停止')};
 // Only public speaker labels go into the model request. Provider voice IDs
 // and authentication stay in the local configuration used for synthesis.
 let cardKey,roster,rules;
 function renderCast(){
   const box=$('castList');
   box.replaceChildren();
   $('castHint').textContent=roster.length?'填角色名可固定音色，留空由副 API 分配。选「仅音色表」会跳过未匹配的台词。':'在上方选音色加入。空表时副 API 可从默认台词服务的可用列表选角。';
   for(const item of roster){
     const block=document.createElement('div'),row=document.createElement('div'),title=document.createElement('strong');
     block.className='voice-row';row.className='row';
     title.textContent=item.name+' · '+providers[item.provider];
     row.append(title);block.append(row);
     const play=document.createElement('button'),remove=document.createElement('button');
     play.textContent='试听';remove.textContent='移除';
     play.onclick=guard(()=>listen(item.provider,item.voice,item.name,lines.dialogue,play));
     remove.onclick=()=>{roster=roster.filter(v=>v!==item);saveCast();renderCast()};
     row.append(play,remove);
     for(const [field,tip] of [['characters','角色名、别称（用顿号分隔）'],['description','音色特点（可选）']]){
       const el=document.createElement('input');
       el.placeholder=tip;el.value=item[field]||'';
       el.setAttribute('aria-label',item.name+' · '+tip);
       el.oninput=()=>{item[field]=el.value;saveCast()};
       block.append(el);
     }
     box.append(block);
   }
 }
 function refresh(){
   const c=ctx(),avatar=c.characters?.[c.characterId]?.avatar;
   const id=c.groupId!=null?['group',c.groupId]:avatar?['card',avatar]:['character',c.characterId??c.chatId??c.getCurrentChatId?.()];
   const key='.cast.'+hash(JSON.stringify(id));
   if(cardKey===key)return;
   cardKey=key;
   const data=read('localStorage',cardKey);
   roster=Array.isArray(data.items)?data.items.filter(v=>v?.voice&&Object.hasOwn(providers,v.provider)):[];
   rules=$('castRules').value=data.rules||'';
   $('castScope').textContent=c.groupId!=null?'当前群聊':c.name2||'当前角色卡';
   renderCast();
 }
 function saveCast(){
   changed();
   try{localStorage.setItem(slot+cardKey,JSON.stringify({items:roster,rules}))}
   catch{say('无法保存角色音色表，本次打开期间仍可使用')}
 }
 $('castRules').oninput=()=>{rules=$('castRules').value;saveCast()};
 $('addCast').onclick=()=>{
   refresh();
   const voice=catalog.value;
   if(!voice)return;
   let i=roster.findIndex(v=>v.provider===site&&v.voice===voice);
   if(i===-1){
     i=roster.length;
     roster.push({provider:site,voice,name:catalog.selectedOptions[0].textContent,characters:'',description:''});
     saveCast();renderCast();
   }
   $('castList').children[i].scrollIntoView({block:'center'});
   say('已在角色音色表中 · '+roster[i].name);
 };
 function castOptions(opts,missing,floor){
   // A saved cast is never permission to speak when dialogue is off.
   if(!settings.dialogue&&!settings.rosterOnly)return;
   refresh();
   const c=ctx(),provider=settings.dialogue;
   // A custom ID may be private. Only use public list entries when a
   // catalog is implicit. Private voices can still be added explicitly.
   let items=roster;
   if(!items.length&&opts.dialogue&&lists[provider].some(([id])=>id===opts.dialogue.voice)&&
      (provider!=='fish'||fishScope!=='mine')){
     items=lists[provider].map(([voice,name])=>({provider,voice,name}));
   }
   if(!items.length&&!opts.dialogue)return;
   const configs=new Map();
   const speakers=items.map(({provider,voice,name,characters,description},i)=>{
     const id='v'+(i+1);
     const hint=voice.includes('_female_')?'女声':voice.includes('_male_')?'男声':'';
     const conf=config(provider,voice);
     if(conf.key)configs.set(id,{...conf,name});
     else missing.push(name+'缺少'+providers[provider]+'密钥');
     return {id,name,...(characters?.trim()?{characters:characters.trim()}:{}),
       ...(description?.trim()||hint?{description:description?.trim()||hint}:{})};
   });
   if(!configs.size&&!opts.dialogue)return;
   const prompt={speakers,rules,character:c.name2,user:c.name1};
   const profile=hash(JSON.stringify([cardKey,prompt,items.map(v=>[v.provider,v.voice])]));
   const history='.roles.'+hash(JSON.stringify([cardKey,c.chatId??c.getCurrentChatId?.()]));
   const saved=read('localStorage',history);
   // Assignments come only from earlier, unchanged floors of this chat.
   // Re-extraction must not be biased by the answer it is replacing.
   const stamp=i=>{
     const msg=c.chat[i];
     return msg&&hash(JSON.stringify([msg.swipe_id??0,msg.mes]));
   };
   const roles=saved.profile===profile&&Array.isArray(saved.roles)?
     saved.roles.filter(v=>v?.character&&v.stamp&&v.stamp===stamp(v.floor)):[];
   prompt.previous=roles.filter(v=>v.floor<floor).map(({character,speaker})=>({character,speaker}));
   const signature=hash(JSON.stringify([profile,prompt.previous]));
   const source=stamp(floor);
   return {configs,prompt,signature,remember(dialogues){
     const known=new Map(roles.filter(v=>v.floor!==floor).map(v=>[v.character,v]));
     for(const {character,speaker} of dialogues){
       if(!character||!speaker||known.get(character)?.floor<floor)continue;
       known.set(character,{character,speaker,floor,stamp:source});
     }
     try{localStorage.setItem(slot+history,JSON.stringify({profile,roles:[...known.values()]}))}catch{}
   }};
 }
 refresh();
 show(settings.narrator||settings.dialogue||'mimo');
 const enabled=()=>settings.enabled&&$('voiceOn').checked&&!!(settings.narrator||settings.dialogue||settings.rosterOnly);
 return {refresh,enabled,
   options(floor){
     if(!enabled())return null;
     const opts={};
     const missing=[];
     for(const [role,label] of Object.entries(roles)){
       const conf=config(settings[role],current(role));
       if(!conf)continue;
       if(!conf.key||!conf.voice)missing.push(label+'缺少'+(!conf.key?'密钥':'音色'));
       else opts[role]={...conf,name:lists[conf.provider].find(([v])=>v===conf.voice)?.[1]||settings.voices[role][conf.provider+'Name']};
     }
     opts.cast=castOptions(opts,missing,floor);
     if(missing.length)opts.warning=missing.join(' · ')+'，这部分按阅读速度播放';
     if(!opts.narrator&&!opts.dialogue&&!opts.cast&&!opts.warning)return null;
     return opts;
   }
 };
}
