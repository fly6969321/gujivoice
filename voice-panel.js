import {hash} from './score.js';
import {narratorFor} from './casting.js';
import {stock,providers,providerName,voiceList,synthesize,fishFreeModel,legacyDoubaoVoice,doubao2,doubao3} from './speech.js';

const roles={narrator:'旁白',dialogue:'台词'};
const initial={mimo:{narrator:'茉莉',dialogue:'白桦'},doubao:{narrator:'zh_female_vv_uranus_bigtts',dialogue:'zh_male_m191_uranus_bigtts'},
 doubao3:{narrator:'multi_female_tuanzi_v3_uranus_bigtts',dialogue:'multi_male_m191_v3_uranus_bigtts'}};
const lines={narrator:'夜色渐深，窗外的雨慢慢停了。',dialogue:'你来啦，我还以为你会晚一点到。'};
function option(parent,value,label){
 const opt=document.createElement('option');
 opt.value=value;opt.textContent=label;parent.append(opt);return opt;
}
export function bindVoices({$,root,scope,say,guard,stop,quiet,preview,headers,ctx}){
 const slot='gujiAudio.voice.'+scope;
 function read(storage,name){
   try{return JSON.parse(globalThis[storage].getItem(slot+name)||'{}')||{}}catch{return {}}
 }
 const saved=read('localStorage','.settings');
 // Older versions saved the paid default on any settings edit.
 const model=!saved.model||(!saved.fishModelChosen&&saved.model==='s3-pro')?fishFreeModel:saved.model;
 const legacyRoster=saved.dialogue===''&&saved.rosterOnly===true;
 const settings={enabled:saved.enabled===true,routes:saved.routes||{},
   doubaoModel:saved.doubaoModel===doubao3?doubao3:doubao2,
   model,fishModelChosen:!!saved.fishModelChosen,narrator:'mimo',dialogue:'mimo',voices:{}};
 const oldKeys=read('sessionStorage','.keys');
 const keys={...oldKeys,...read('localStorage','.keys')};
 const lists={...stock,fish:[]},browsing={};
 const catalog=$('voiceCatalog'),assign={narrator:$('setNarrator'),dialogue:$('setDialogue')};
 let site='mimo',fishScope,pull,more=false,page=1,cardNarrator;
 // Keep the original 2.0 keys intact. Both models share the Doubao tab.
 const channel=provider=>provider==='doubao'&&settings.doubaoModel===doubao3?'doubao3':provider;
 const modelFor=provider=>provider==='doubao'?settings.doubaoModel:provider==='fish'?settings.model:undefined;
 const labelOf=provider=>providerName(provider,modelFor(provider));
 const binding=role=>role==='narrator'&&settings.narrator?cardNarrator:null;
 const serviceFor=role=>binding(role)?.provider||settings[role];
 const current=role=>binding(role)?.voice||settings.voices[role][channel(settings[role])]||'';
 const routeFor=provider=>{
   const route=settings.routes[channel(provider)];
   if(channel(provider)!=='doubao3')return route||'direct';
   return (route||settings.routes.doubao)==='proxy'?'proxy':'direct';
 };
 function keyFor(provider){
   const key=channel(provider);
   // Never interpret an old Access Token as an API Key or change its route.
   if(key==='doubao3'&&!Object.hasOwn(keys,key)&&!keys.appId&&routeFor('doubao')===(settings.routes.doubao||'direct'))return keys.doubao||'';
   return keys[key]||'';
 }
 function save(secret=false){
   try{
     globalThis.localStorage.setItem(slot+'.settings',JSON.stringify(settings));
     if(secret){
       localStorage.setItem(slot+'.keys',JSON.stringify(keys));
       try{sessionStorage.removeItem(slot+'.keys')}catch{}
     }
   }catch{say('当前浏览器未能保存配音配置，本次打开期间仍可使用')}
 }
 function changed(secret=false){
   quiet();stop();save(secret);
 }
 function config(provider,voice){
   return provider?{provider,key:keyFor(provider),voice,model:modelFor(provider),
     appId:channel(provider)==='doubao'?keys.appId:'',proxy:routeFor(provider)==='proxy',relay:routeFor(provider)==='relay',headers}:null;
 }
 function addVoices(select,service,list){
   const groups=new Map();
   for(const [v,name] of list){
     const group=service==='doubao'?(v.startsWith('multi_')?'多语种':v.startsWith('zh_')?'中文':'英文')+(v.includes('_female_')?'女声':'男声'):'';
     if(group&&!groups.has(group)){
       const node=document.createElement('optgroup');node.label=group;groups.set(group,node);select.append(node);
     }
     option(groups.get(group)||select,v,name);
   }
 }
 function fill(role){
   const service=serviceFor(role),listenButton=$(role+'Listen');
   $(role+'Service').value=service;
   listenButton.disabled=!service;
   if(role==='dialogue'){
     const key=channel(service),id=current(role);
     const name=lists[key]?.find(([v])=>v===id)?.[1]||settings.voices.dialogue[key+'Name'];
     listenButton.title=key==='doubao'&&legacyDoubaoVoice(id)?'请重选 2.0 音色':
       name?'试听台词备用音色 · '+name:id?'试听台词备用音色':'试听当前接口音色';
     return;
   }
   const select=$('narratorVoice'),custom=$('narratorId');
   select.replaceChildren();
   $('narratorControls').hidden=!service;
   custom.hidden=true;
   select.disabled=!!binding(role);
   if(!service)return;
   if(cardNarrator){
     option(select,cardNarrator.voice,cardNarrator.name+' · 本卡');
     return;
   }
   const key=channel(service),list=lists[key],id=current(role);
   if(!id)option(select,'',list.length?'请选择音色':'请先拉取音色');
   addVoices(select,service,list);
   if(id&&!list.some(([v])=>v===id)){
     const legacy=key==='doubao'&&legacyDoubaoVoice(id);
     option(select,id,legacy?'请重选 2.0 音色':settings.voices[role][key+'Name']||id);
   }
   option(select,'!custom','手动输入音色 ID');
   select.value=custom.value=id;
 }
 // Browsing an interface never changes either role until the user assigns it.
 const customId=$('catalogId'),drafts={};
 const catalogVoice=()=>catalog.value==='!custom'?customId.value.trim():catalog.value;
 function updateCatalog(){
   const manual=catalog.value==='!custom';
   customId.hidden=!manual;
   $('catalogListen').disabled=assign.narrator.disabled=assign.dialogue.disabled=!catalogVoice();
   // Never expose a manually entered private ID as a public speaker name.
   $('addCast').disabled=manual||!catalog.value;
 }
 function renderCatalog(){
   const key=channel(site),list=lists[key],selected=browsing[key]||Object.keys(roles).filter(r=>serviceFor(r)===site).map(current).find(Boolean);
   catalog.replaceChildren();
   if(!list.length)option(catalog,'','请先拉取音色');
   addVoices(catalog,site,list);
   option(catalog,'!custom','手动输入音色 ID');
   if(selected==='!custom'||list.some(([id])=>id===selected))catalog.value=selected;
   customId.value=drafts[key]||'';
   browsing[key]=catalog.value;
   updateCatalog();
 }
 function choose(role,provider,voice,name){
   settings[role]=provider;$(role+'Service').value=provider;
   const key=channel(provider);
   settings.voices[role][key]=voice;
   if(name)settings.voices[role][key+'Name']=name;else delete settings.voices[role][key+'Name'];
   changed();fill(role);
 }
 function listen(provider,voice,label,example,button,role='dialogue'){
   if(button.textContent==='停止'){quiet();say('试听已停止');return}
   const conf=config(provider,voice);
   if(!conf?.key){show(provider);$('voiceKey').focus();throw Error('请先填写'+labelOf(provider)+'密钥')}
   if(!voice)throw Error('请选择音色');
   say('正在试听'+label+'…');
   return preview(signal=>synthesize(conf,$('voiceLine').value.trim()||example,signal),role,button);
 }
 catalog.onchange=()=>{
   quiet();browsing[channel(site)]=catalog.value;updateCatalog();
   if(!customId.hidden){customId.focus();customId.select()}
 };
 customId.oninput=()=>{quiet();drafts[channel(site)]=customId.value;updateCatalog()};
 $('catalogListen').onclick=guard(()=>listen(site,catalogVoice(),catalog.selectedOptions[0]?.textContent,lines.narrator,$('catalogListen')));
 for(const [role,button] of Object.entries(assign))button.onclick=()=>{
   const voice=catalogVoice(),name=customId.hidden?catalog.selectedOptions[0]?.textContent:'';
   if(!voice)return;
   choose(role,site,voice,name);
   if(binding(role)){say('已设置默认旁白，本卡使用'+cardNarrator.name);return}
   say((role==='dialogue'?'台词备用':'旁白')+' · '+labelOf(site)+' · '+(name||'自定义音色'));
 };
 function updateMore(){ $('voiceNext').hidden=site!=='fish'||!more }
 function show(provider){
   if(!provider)return;
   pull?.abort();if(site!==provider)quiet();site=provider;
   for(const b of root.querySelectorAll('[data-voice-site]'))b.setAttribute('aria-pressed',String(b.dataset.voiceSite===site));
   const key=channel(site);
   $('voiceRoute').value=routeFor(site);
   $('voiceRelay').hidden=$('voiceRelay').disabled=site==='fish'||key==='doubao3';
   $('voiceKey').value=keyFor(site);
   $('voiceDoubao').hidden=site!=='doubao';
   $('voiceRouteNote').hidden=routeFor(site)==='direct';
   $('voiceApp').hidden=key!=='doubao';
   $('voiceFish').hidden=$('voiceFilters').hidden=site!=='fish';
   $('voiceKey').placeholder=key==='doubao'&&keys.appId?'Access Token':labelOf(site)+' API Key';
   $('voiceStatus').textContent=site==='fish'&&!lists.fish.length?'待拉取':lists[key].length+' 项';
   renderCatalog();
   $('voiceFetch').disabled=$('voiceNext').disabled=false;
   updateMore();
 }
 async function fetchVoices(next=false){
   pull?.abort();pull=new AbortController();
   const {signal}=pull,key=channel(site),number=next?page+1:1;
   $('voiceFetch').disabled=$('voiceNext').disabled=true;
   $('voiceStatus').textContent='正在拉取…';
   try{
     const data=await voiceList(site,keyFor(site),signal,{page:number,scope:$('voiceScope').value,query:$('voiceQuery').value,
       model:modelFor(site),proxy:routeFor(site)==='proxy',headers});
     signal.throwIfAborted();
     if(!data.items.length){$('voiceStatus').textContent='没有匹配音色，已保留原选择';more=false;updateMore();return}
     // A partial public documentation response must not wipe the built-in choices.
     lists[key]=[...new Map([...(next?lists[key]:stock[key]),...data.items])];
     if(key==='fish'){fishScope=$('voiceScope').value;page=number;more=!!data.more;updateMore()}
     renderCatalog();
     for(const role of Object.keys(roles))if(channel(serviceFor(role))===key&&(role!=='narrator'||$('narratorId').hidden))fill(role);
     $('voiceStatus').textContent='已拉取 '+data.items.length+(data.items.length!==lists[key].length?' · 共 '+lists[key].length:'');
     if(channel(site)===key&&!$('voices').hidden)assign.dialogue.scrollIntoView?.({block:'nearest'});
   }catch(e){
     if(!signal.aborted){
       const msg=e.name==='TypeError'?'连接或跨域受限，可检查酒馆代理':e.message;
       $('voiceStatus').textContent=msg+(key!=='fish'?'，仍可用内置音色':'');
     }
   }finally{if(!signal.aborted)$('voiceFetch').disabled=$('voiceNext').disabled=false}
 }
 for(const [role,label] of Object.entries(roles)){
   const service=$(role+'Service');
   option(service,'','关闭');
   for(const code of Object.keys(providers))option(service,code,labelOf(code));
   if(saved[role]===''||Object.hasOwn(providers,saved[role]))settings[role]=saved[role];
   settings.voices[role]={mimo:initial.mimo[role],doubao:initial.doubao[role],doubao3:initial.doubao3[role],...saved.voices?.[role]};
   service.value=settings[role];fill(role);
   service.onchange=()=>{
     settings[role]=service.value;
     changed();show(serviceFor(role));fill(role);
     if(!service.value)say(label+'已关闭'+(role==='dialogue'?'，角色音色表已保留':''));
     else if(binding(role))say('本卡旁白 · '+cardNarrator.name);
   };
   $(role+'Listen').onclick=guard(()=>{
     refresh();
     show(serviceFor(role));
     const voice=current(role)||(role==='dialogue'?catalogVoice():'');
     if(!voice&&role==='dialogue')throw Error('请先在「语音接口」拉取音色或手填音色 ID');
     return listen(serviceFor(role),voice,label,lines[role],$(role+'Listen'),role);
   });
 }
 const choice=$('narratorVoice'),narratorId=$('narratorId');
 choice.onchange=()=>{
   const provider=settings.narrator;
   if(choice.value==='!custom'){show(provider);narratorId.hidden=false;narratorId.focus();narratorId.select();return}
   if(!choice.value)return;
   choose('narrator',provider,choice.value,choice.selectedOptions[0]?.textContent);
   browsing[channel(provider)]=choice.value;show(provider);
 };
 narratorId.oninput=()=>{
   const key=channel(settings.narrator);
   settings.voices.narrator[key]=narratorId.value.trim();delete settings.voices.narrator[key+'Name'];changed();
 };
 $('voiceOn').checked=settings.enabled;
 $('voiceOn').onchange=()=>{settings.enabled=$('voiceOn').checked;changed();say(settings.enabled?'已开启配音，下次播放生效':'已关闭配音')};
 for(const b of root.querySelectorAll('[data-voice-site]'))b.onclick=()=>show(b.dataset.voiceSite);
 $('voiceKey').oninput=()=>{
   pull?.abort();keys[channel(site)]=$('voiceKey').value.trim();changed(true);
   if(site==='fish'){lists.fish=[];more=false;delete browsing.fish;show(site);for(const r of Object.keys(roles))if(serviceFor(r)==='fish')fill(r)}
   $('voiceFetch').disabled=$('voiceNext').disabled=false;updateMore();
 };
 $('voiceAppId').value=keys.appId||'';
 $('voiceAppId').oninput=()=>{keys.appId=$('voiceAppId').value.trim();changed(true);show(site)};
 $('voiceModel').value=settings.model;
 $('voiceModel').onchange=()=>{settings.model=$('voiceModel').value;settings.fishModelChosen=true;changed()};
 $('voiceRoute').onchange=()=>{
   const key=channel(site);
   if(key==='doubao3')keys[key]=$('voiceKey').value.trim();
   settings.routes[key]=$('voiceRoute').value;changed(key==='doubao3');show(site);
 };
 $('doubaoModel').value=settings.doubaoModel;
 $('doubaoModel').onchange=()=>{
   pull?.abort();
   settings.doubaoModel=$('doubaoModel').value===doubao3?doubao3:doubao2;
   changed();
   for(const role of Object.keys(roles)){
     $(role+'Service').querySelector('option[value="doubao"]').textContent=labelOf('doubao');
     if(settings[role]==='doubao')fill(role);
   }
   show('doubao');refresh();syncNarrator();renderCast();
   say('已切换到'+labelOf('doubao')+'，音色按版本保留');
 };
 $('voiceFetch').onclick=()=>fetchVoices();$('voiceNext').onclick=()=>fetchVoices(true);
 $('voiceQuery').oninput=$('voiceScope').onchange=()=>{more=false;show(site)};
 $('voiceStop').onclick=()=>{quiet();say('试听已停止')};
 // Only public speaker labels go into the model request. Provider voice IDs
 // and authentication stay in the local configuration used for synthesis.
 let cardKey,roster,rules;
 const activeCast=()=>roster.filter(v=>v.provider!=='doubao'||(v.model||doubao2)===settings.doubaoModel);
 function syncNarrator(){
   const next=narratorFor(activeCast(),rules);
   if(next===cardNarrator&&(!next||$('narratorVoice').value===next.voice))return;
   cardNarrator=next;
   fill('narrator');
 }
 // Only build the full catalog for the row being edited. A saved Fish
 // voice remains selectable before the online list is loaded again.
 function voicePicker(item,valid){
   const select=document.createElement('select');
   select.setAttribute('aria-label','更换音色 · '+item.name);
   option(select,item.voice,item.name);
   function populate(){
     if(!valid())return;
     const items=activeCast();
     select.replaceChildren();
     for(const provider of Object.keys(providers)){
       const voices=new Map(lists[channel(provider)]);
       if(provider===item.provider)voices.set(item.voice,item.name);
       if(!voices.size)continue;
       const group=document.createElement('optgroup');
       group.label=labelOf(provider);group.dataset.provider=provider;
       const used=new Set(items.filter(v=>v.provider===provider&&v!==item).map(v=>v.voice));
       for(const [id,name] of voices){
         const opt=option(group,id,name);
         opt.disabled=used.has(id);
         opt.selected=provider===item.provider&&id===item.voice;
       }
       select.append(group);
     }
   }
   select.onpointerdown=populate;
   select.onfocus=()=>{if(!select.querySelector('optgroup'))populate()};
   select.onchange=()=>{
     if(!valid())return;
     const opt=select.selectedOptions[0],provider=opt?.parentElement.dataset.provider;
     if(!provider||opt.disabled||(provider===item.provider&&opt.value===item.voice))return;
     Object.assign(item,{provider,voice:opt.value,name:opt.textContent});
     if(provider==='doubao')item.model=settings.doubaoModel;
     else delete item.model;
     saveCast();renderCast();
   };
   return select;
 }
 function renderCast(){
   const box=$('castList'),items=activeCast();
   box.replaceChildren();
   $('castCount').textContent=items.length+' 个音色';
   for(const item of items){
     const block=document.createElement('div'),row=document.createElement('div');
     const valid=()=>!refresh()&&block.isConnected;
     block.className='voice-row';row.className='row';
     const info=document.createElement('div'),service=document.createElement('small');
     info.className='cast-voice';
     service.textContent=labelOf(item.provider);
     info.append(voicePicker(item,valid),service);row.append(info);block.append(row);
     const play=document.createElement('button'),remove=document.createElement('button');
     play.textContent='试听';play.className='listen';
     remove.textContent='移除';remove.className='remove';
     play.onclick=guard(()=>valid()&&listen(item.provider,item.voice,item.name,lines.dialogue,play));
     remove.onclick=()=>{if(!valid())return;roster=roster.filter(v=>v!==item);saveCast();renderCast()};
     row.append(play,remove);
     for(const [field,name,tip] of [['characters','角色名','名字、别称用顿号分隔'],['description','音色特点','可选，如温柔、低沉']]){
       const label=document.createElement('label'),el=document.createElement('input');
       label.textContent=name;
       el.placeholder=tip;el.value=item[field]||'';
       el.setAttribute('aria-label',item.name+' · '+name);
       el.oninput=()=>{if(!valid())return;item[field]=el.value;saveCast()};
       label.append(el);block.append(label);
     }
     box.append(block);
   }
 }
 function refresh(){
   const c=ctx(),card=c.characters?.[c.characterId],group=c.groupId!=null&&c.groupId!=='';
   const id=group?['group',c.groupId]:card?.avatar?['card',card.avatar]:['character',c.characterId??c.chatId??c.getCurrentChatId?.()];
   const key='.cast.'+hash(JSON.stringify(id));
   const name=group?c.groups?.find?.(g=>String(g.id)===String(c.groupId))?.name||'当前群聊':card?.name||c.name2||'当前角色卡';
   if($('castScope').textContent!==name)$('castScope').textContent=name;
   if(cardKey===key)return false;
   cardKey=key;
   const data=read('localStorage',cardKey);
   roster=Array.isArray(data.items)?data.items.filter(v=>v?.voice&&Object.hasOwn(providers,v.provider)):[];
   rules=$('castRules').value=data.rules||'';
   syncNarrator();
   renderCast();
   return true;
 }
 function saveCast(manual=false){
   syncNarrator();
   if(!manual)changed();
   try{
     localStorage.setItem(slot+cardKey,JSON.stringify({items:roster,rules}));
     if(manual)say('已保存 · '+$('castScope').textContent);
     return true;
   }catch{say('无法保存角色音色表，本次打开期间仍可使用');return false}
 }
 $('saveCast').onclick=()=>{if(!refresh())saveCast(true)};
 $('castRules').oninput=()=>{if(!refresh()){rules=$('castRules').value;saveCast()}};
 function editCastRules(){
   refresh();
   const owner=cardKey,original=rules;
   return {value:original,save(value){
     refresh();
     if(owner!==cardKey||rules!==original)throw Error('角色或规则已变化，请重新打开编辑框');
     if(value===original)return;
     $('castRules').value=rules=value;
     saveCast();
   }};
 }
 $('addCast').onclick=()=>{
   refresh();
   const voice=catalog.value;
   if(!voice||voice==='!custom')return;
   const items=activeCast();
   let i=items.findIndex(v=>v.provider===site&&v.voice===voice);
   if(i===-1){
     i=items.length;
     const item={provider:site,voice,name:catalog.selectedOptions[0].textContent,characters:'',description:''};
     if(site==='doubao')item.model=settings.doubaoModel;
     roster.push(item);items.push(item);
     const saved=saveCast();renderCast();
     if(!saved)return;
   }
   $('castList').children[i].scrollIntoView({block:'center'});
   say('已在角色音色表中 · '+items[i].name);
 };
 function castOptions(opts,missing,floor){
   // A saved cast is never permission to speak when dialogue is off.
   if(!settings.dialogue)return;
   refresh();
   const c=ctx(),provider=settings.dialogue,list=lists[channel(provider)];
   // The fallback voice is optional. Only a public catalog or explicitly
   // assigned cast may provide names to the model, never a private ID.
   let items=activeCast().filter(v=>v!==cardNarrator||(v.characters?.trim()&&v.characters.trim()!=='旁白'));
   if(!items.length&&provider&&keyFor(provider)&&(provider!=='fish'||fishScope!=='mine')){
     items=list.filter(([voice])=>provider!==cardNarrator?.provider||voice!==cardNarrator.voice).map(([voice,name])=>({provider,voice,name}));
   }
   // Fish has no built-in fallback. Keep named roles reserved and never
   // choose from a private catalog unless a voice was added to the cast.
   if(provider==='fish'&&keyFor(provider)&&!opts.dialogue){
     const fish=items.filter(v=>v.provider===provider);
     const free=fish.find(v=>!v.characters?.trim());
     const fallback=free?[free.voice,free.name]:fishScope!=='mine'&&list.find(([id])=>!fish.some(v=>v.voice===id)&&(cardNarrator?.provider!=='fish'||cardNarrator.voice!==id));
     if(fallback)opts.dialogue={...config(provider,fallback[0]),name:fallback[1]};
   }
   if(!items.length&&!opts.dialogue)return;
   const configs=new Map();
   const speakers=items.map(({provider,voice,name,characters,description},i)=>{
     const id='v'+(i+1);
     const hint=voice.includes('_female_')?'女声':voice.includes('_male_')?'男声':'';
     const conf=config(provider,voice);
     if(conf.key)configs.set(id,{...conf,name});
     else missing.push(name+'缺少'+labelOf(provider)+'密钥');
     return {id,name,...(characters?.trim()?{characters:characters.trim()}:{}),
       ...(description?.trim()||hint?{description:description?.trim()||hint}:{})};
   });
   if(!configs.size&&!opts.dialogue)return;
   const prompt={speakers,rules,character:c.name2,user:c.name1};
   const separate=items.some(v=>channel(v.provider)==='doubao3');
   const profile=hash(JSON.stringify([cardKey,prompt,items.map(v=>[channel(v.provider),v.voice])]));
   const history='.roles.'+hash(JSON.stringify([cardKey,c.chatId??c.getCurrentChatId?.()]))+(separate?'.doubao3':'');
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
 if(legacyRoster){
   // The removed roster-only mode stored an empty provider. An explicit
   // off selection also stored '', but never set the migration flag.
   const cast=activeCast();
   const provider=cast.find(v=>keyFor(v.provider))?.provider||cast[0]?.provider||settings.narrator||'mimo';
   $('dialogueService').value=settings.dialogue=provider;
   fill('dialogue');
 }
 const migrateKeys=Object.keys(oldKeys).length>0;
 if(migrateKeys||legacyRoster||Object.hasOwn(saved,'remember'))save(migrateKeys);
 show(serviceFor('narrator')||settings.dialogue||'mimo');
 const enabled=()=>settings.enabled&&$('voiceOn').checked&&!!(settings.narrator||settings.dialogue);
 return {refresh,enabled,editCastRules,
   options(floor){
     refresh();
     if(!enabled())return null;
     const opts={};
     const missing=[];
     for(const [role,label] of Object.entries(roles)){
       const conf=config(serviceFor(role),current(role));
       if(!conf)continue;
       if(!conf.key)missing.push(label+'缺少密钥');
       else if(!conf.voice){
         if(role==='narrator')missing.push('旁白缺少音色');
       }else{
         const key=channel(conf.provider);
         opts[role]={...conf,name:binding(role)?.name||lists[key].find(([v])=>v===conf.voice)?.[1]||settings.voices[role][key+'Name']};
       }
     }
     opts.cast=castOptions(opts,missing,floor);
     if(settings.dialogue&&keyFor(settings.dialogue)&&!opts.dialogue&&!opts.cast)missing.push('台词缺少音色');
     if(missing.length)opts.warning=missing.join(' · ')+'，这部分按阅读速度播放';
     if(!opts.narrator&&!opts.dialogue&&!opts.cast&&!opts.warning)return null;
     return opts;
   }
 };
}
