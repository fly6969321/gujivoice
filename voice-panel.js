import {hash,storySource} from './score.js';
import {classifySpeaker,contactSpeaker,narratorFor} from './casting.js';
import {voiceTuning} from './prosody.js';
import {stock,providers,providerName,voiceList,synthesize,fishFreeModel,legacyDoubaoVoice,doubao2,doubao3} from './speech.js';

const roles={narrator:'旁白',dialogue:'台词'};
const initialNarrator={mimo:'茉莉',doubao:'zh_female_vv_uranus_bigtts',doubao3:'multi_female_tuanzi_v3_uranus_bigtts'};
const lines={narrator:'夜色渐深，窗外的雨慢慢停了。',dialogue:'你来啦，我还以为你会晚一点到。'};
function option(parent,value,label){
 const opt=document.createElement('option');
 opt.value=value;opt.textContent=label;parent.append(opt);return opt;
}
// Accept the ID copied from Fish or a voice share link. Never fetch a pasted URL.
function fishId(value){
 const s=value.trim().replace(/[\u200b-\u200f\ufeff]/g,'');
 const id=s.match(/^https?:\/\/(?:www\.)?fish\.audio\/(?:[\w-]+\/)?m\/([a-f0-9]{32})(?:[/?#]|$)/i)?.[1]||s;
 if(/^[a-f0-9]{32}$/i.test(id))return id.toLowerCase();
 return /^[\w-]+$/.test(id)?id:'';
}
export function bindVoices({$,root,scope,say,guard,stop,quiet,preview,headers,ctx,bar,retunePreview}){
 const slot='gujiAudio.voice.'+scope;
 function read(storage,name){
   try{return JSON.parse(globalThis[storage].getItem(slot+name)||'{}')||{}}catch{return {}}
 }
 const saved=read('localStorage','.settings');
 const globalKey='.cast.global';
 let globalCast=read('localStorage',globalKey).enabled===true;
 const castLabel=()=>globalCast?'全局':'本卡';
 // Older versions saved the paid default on any settings edit.
 const model=!saved.model||(!saved.fishModelChosen&&saved.model==='s3-pro')?fishFreeModel:saved.model;
 const legacyRoster=saved.dialogue===''&&saved.rosterOnly===true;
 const settings={enabled:saved.enabled===true,routes:saved.routes||{},
   doubaoModel:saved.doubaoModel===doubao3?doubao3:doubao2,
   model,fishModelChosen:!!saved.fishModelChosen,narrator:'mimo',dialogue:'mimo',
   // Leave legacy voice IDs intact on disk, but never use them to cast or preview dialogue.
   voices:{...saved.voices,narrator:{...initialNarrator,...saved.voices?.narrator}}};
 const oldKeys=read('sessionStorage','.keys');
 const keys={...oldKeys,...read('localStorage','.keys')};
 const lists={...stock,fish:[]},browsing={};
 const catalog=$('voiceCatalog');
 let site='mimo',fishScope,pull,more=false,page=1,cardNarrator;
 const fishGroups=new Map(),fishAuthors=new Map(),fishLabels=new Map();
 const query=$('voiceQuery'),modeButtons=root.querySelectorAll('#voiceMatch button');
 let match='exact',fishPlaceholder='';
 // Keep the original 2.0 keys intact. Both models share the Doubao tab.
 const channel=provider=>provider==='doubao'&&settings.doubaoModel===doubao3?'doubao3':provider;
 const modelFor=provider=>provider==='doubao'?settings.doubaoModel:provider==='fish'?settings.model:undefined;
 const labelOf=provider=>providerName(provider,modelFor(provider));
 const binding=role=>role==='narrator'&&settings.narrator?cardNarrator:null;
 const serviceFor=role=>binding(role)?.provider||settings[role];
 const narratorVoice=()=>binding('narrator')?.voice||settings.voices.narrator[channel(settings.narrator)]||'';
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
 // Disambiguate duplicate names only in pickers. Keep authors out of saved roles and prompts.
 function labelFishVoices(){
   const counts=new Map(),labels=new Map();
   fishLabels.clear();
   for(const [,name] of lists.fish)counts.set(name,(counts.get(name)||0)+1);
   for(const [id,name] of lists.fish){
     if(counts.get(name)<2)continue;
     const author=fishAuthors.get(id),label=author?name+' · '+author:name;
     const n=(labels.get(label)||0)+1;labels.set(label,n);
     fishLabels.set(id,{name,label:author&&n===1?label:label+' · '+n});
   }
 }
 function voiceOption(parent,service,id,name){
   const opt=option(parent,id,name);
   const entry=service==='fish'&&fishLabels.get(id);
   if(entry&&entry.name===name)opt.label=entry.label;
   return opt;
 }
 function addVoices(select,service,list){
   const groups=new Map();
   for(const [v,name] of list){
     const group=service==='doubao'?(v.startsWith('multi_')?'多语种':v.startsWith('zh_')?'中文':'英文')+(v.includes('_female_')?'女声':'男声'):
       service==='fish'?fishGroups.get(v):'';
     if(group&&!groups.has(group)){
       const node=document.createElement('optgroup');node.label=group;groups.set(group,node);select.append(node);
     }
     voiceOption(groups.get(group)||select,service,v,name);
   }
 }
 function fill(role){
   const service=serviceFor(role),listenButton=$(role+'Listen');
   $(role+'Service').value=service;
   listenButton.disabled=!service;
   $(role+'Tune').hidden=!service;
   if(!service)expandTuning(role,false);
   if(role==='dialogue'){
     listenButton.title='试听台词服务的当前音色';
     return;
   }
   const select=$('narratorVoice'),custom=$('narratorId');
   select.replaceChildren();
   $('narratorControls').hidden=!service;
   custom.hidden=true;
   select.disabled=!!binding(role);
   if(!service)return;
   if(cardNarrator){
     option(select,cardNarrator.voice,cardNarrator.name+' · '+castLabel());
     return;
   }
   const key=channel(service),list=lists[key],id=narratorVoice();
   if(!id)option(select,'',list.length?'请选择音色':'请先拉取音色');
   addVoices(select,service,list);
   if(id&&!list.some(([v])=>v===id)){
     const legacy=key==='doubao'&&legacyDoubaoVoice(id);
     option(select,id,legacy?'请重选 2.0 音色':settings.voices.narrator[key+'Name']||id);
   }
   option(select,'!custom','手动输入音色 ID');
   select.value=custom.value=id;
 }
 // Previewing a catalog voice never changes the cast or narrator.
 const customId=$('catalogId'),customName=$('catalogName'),drafts={};
 const catalogVoice=()=>catalog.value!=='!custom'?catalog.value:
   site==='fish'?fishId(customId.value):customId.value.trim();
 function updateCatalog(){
   const manual=catalog.value==='!custom';
   $('customVoice').hidden=!manual;
   customId.placeholder=site==='fish'?'音色 ID 或链接':'音色 ID';
   $('catalogListen').disabled=$('addCast').disabled=!catalogVoice();
 }
 function renderCatalog(){
   const key=channel(site),placeholder=key==='fish'&&fishPlaceholder;
   const list=placeholder?[]:lists[key],selected=browsing[key]||(serviceFor('narrator')===site?narratorVoice():'');
   $('voiceCount').textContent=list.length+' 项';
   catalog.replaceChildren();
   if(!list.length)option(catalog,'',placeholder||'请先拉取音色');
   option(catalog,'!custom','手动输入音色 ID');
   addVoices(catalog,site,list);
   if(!placeholder)catalog.value=selected==='!custom'||list.some(([id])=>id===selected)?selected:list[0]?.[0]||'';
   customId.value=drafts[key]?.id||'';
   customName.value=drafts[key]?.name||'';
   if(!placeholder)browsing[key]=catalog.value;
   updateCatalog();
 }
 function listen(provider,voice,label,example,button,role){
   if(button.textContent==='停止'){quiet();say('试听已停止');return}
   const conf=config(provider,voice);
   if(!conf?.key){show(provider);$('voiceKey').focus();throw Error('请先填写'+labelOf(provider)+'密钥')}
   if(!voice)throw Error('请选择音色');
   say('正在试听'+label+'…');
   // A catalog audition is a neutral sample. Role previews use the same
   // controls and original recording as the reader.
   return preview(signal=>synthesize(conf,$('voiceLine').value.trim()||example,signal),role||'dialogue',button,role?tuning[role]:null);
 }
 catalog.onchange=()=>{
   quiet();browsing[channel(site)]=catalog.value;updateCatalog();
   if(catalog.value==='!custom'){customId.focus();customId.select()}
 };
 function saveDraft(){
   drafts[channel(site)]={id:customId.value,name:customName.value};
 }
 customName.oninput=saveDraft;
 customId.oninput=()=>{
   quiet();
   const id=catalogVoice();
   if(site==='fish'&&id&&customId.value.includes('/'))customId.value=id;
   saveDraft();updateCatalog();
 };
 $('catalogListen').onclick=guard(()=>listen(site,catalogVoice(),catalog.selectedOptions[0]?.textContent,lines.narrator,$('catalogListen')));
 function setPulling(active){
   $('voiceFetch').disabled=$('voiceNext').disabled=active;
   const searching=site==='fish'&&query.value.trim();
   $('voiceMatch').hidden=!searching;
   $('voiceFetch').textContent=searching?(active?'搜索中':'搜索音色'):(active?'拉取中':'拉取音色');
 }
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
   renderCatalog();
   setPulling(false);
   updateMore();
 }
 async function fetchVoices(next=false){
   pull?.abort();pull=new AbortController();
   const {signal}=pull,key=channel(site),number=next?page+1:1;
   const append=next&&!fishPlaceholder;
   setPulling(true);
   try{
     const data=await voiceList(site,keyFor(site),signal,{page:number,scope:$('voiceScope').value,query:query.value,match,
       model:modelFor(site),proxy:routeFor(site)==='proxy',headers});
     signal.throwIfAborted();
     if(key==='fish'){
       page=data.page??number;more=data.more;updateMore();
       const byName=query.value.trim()&&match!=='keyword';
       if(!data.items.length&&byName){
         if(!append){
           fishPlaceholder=more?'暂无匹配音色':'未找到匹配音色';
           renderCatalog();
         }
         say(more?'暂未匹配，可点「更多」继续':data.limited?'已到可浏览上限，请缩小搜索范围':
           append?'没有更多匹配音色':match==='exact'?'未找到同名音色，可试「名称包含」':'名称中不含该词，可试「综合搜索」');
         return;
       }
       if(!data.items.length&&!more){
         say(data.limited?'已到可浏览上限，请缩小搜索范围':'没有匹配音色，已保留原选择');
         return;
       }
       fishPlaceholder='';
       fishScope=$('voiceScope').value;
       if(!append){fishGroups.clear();fishAuthors.clear()}
       for(const [id,group] of data.groups)fishGroups.set(id,group);
       for(const [id,author] of data.authors||[])fishAuthors.set(id,author);
     }
     // A partial public documentation response must not wipe the built-in choices.
     const base=append?lists[key]:stock[key];
     lists[key]=[...new Map([...base,...data.items])];
     if(key==='fish'){
       const order=['Fish 官方女声','Fish 官方男声','Fish 官方','精准匹配','名称匹配','角色对白','旁白朗读','授权声线','其他音色'];
       const rank=([id])=>order.indexOf(fishGroups.get(id));
       lists.fish.sort((a,b)=>rank(a)-rank(b));
       labelFishVoices();
       if(!append&&data.items.length&&query.value.trim())browsing.fish=lists.fish[0][0];
     }
     renderCatalog();
     for(const role of Object.keys(roles))if(channel(serviceFor(role))===key&&(role!=='narrator'||$('narratorId').hidden))fill(role);
     const count=append?lists[key].length-base.length:data.items.length;
     say(!count&&more?'本页没有新增音色，可点「更多」继续':
       labelOf(site)+(key==='fish'&&query.value.trim()?' · 找到 ':' · 已拉取 ')+count+' 个音色'+(data.partial?'，部分来源暂不可用':data.limited?'，更多请按名称搜索':''));
     if(channel(site)===key&&!$('voices').hidden)$('voiceFetch').scrollIntoView?.({block:'nearest'});
   }catch(e){
     if(!signal.aborted){
       const msg=e.name==='TypeError'?'连接或跨域受限，可检查酒馆代理':e.message;
       say(msg+(key!=='fish'?'，仍可用内置音色':''));
     }
   }finally{if(!signal.aborted)setPulling(false)}
 }
 for(const [role,label] of Object.entries(roles)){
   const service=$(role+'Service');
   option(service,'','关闭');
   for(const code of Object.keys(providers))option(service,code,labelOf(code));
   if(saved[role]===''||Object.hasOwn(providers,saved[role]))settings[role]=saved[role];
   service.value=settings[role];fill(role);
   service.onchange=()=>{
     settings[role]=service.value;
     changed();show(serviceFor(role));fill(role);
     if(!service.value)say(label+'已关闭'+(role==='dialogue'?'，角色音色表已保留':''));
     else if(binding(role))say(castLabel()+'旁白 · '+cardNarrator.name);
   };
   $(role+'Listen').onclick=guard(()=>{
     refresh();
     show(serviceFor(role));
     const voice=role==='dialogue'?catalogVoice():narratorVoice();
     if(!voice&&role==='dialogue')throw Error('请先在「语音接口」拉取音色或手填音色 ID');
     return listen(serviceFor(role),voice,label,lines[role],$(role+'Listen'),role);
   });
 }
 const choice=$('narratorVoice'),narratorId=$('narratorId');
 choice.onchange=()=>{
   const provider=settings.narrator;
   if(choice.value==='!custom'){show(provider);narratorId.hidden=false;narratorId.focus();narratorId.select();return}
   if(!choice.value)return;
   const key=channel(provider);
   settings.voices.narrator[key]=browsing[key]=choice.value;
   settings.voices.narrator[key+'Name']=choice.selectedOptions[0].textContent;
   changed();fill('narrator');show(provider);
 };
 narratorId.oninput=()=>{
   const key=channel(settings.narrator);
   settings.voices.narrator[key]=narratorId.value.trim();delete settings.voices.narrator[key+'Name'];changed();
 };
 $('voiceOn').checked=settings.enabled;
 $('voiceOn').onchange=()=>{settings.enabled=$('voiceOn').checked;changed();say(settings.enabled?'已开启配音，下次播放生效':'已关闭配音')};
 for(const b of root.querySelectorAll('[data-voice-site]'))b.onclick=()=>show(b.dataset.voiceSite);
 function resetFish(){
   lists.fish=[];fishGroups.clear();fishAuthors.clear();fishLabels.clear();more=false;fishScope=undefined;
   fishPlaceholder=query.value.trim()?'请搜索音色':'';
   if(browsing.fish!=='!custom')delete browsing.fish;
   show(site);
   for(const r of Object.keys(roles))if(serviceFor(r)==='fish'&&(r!=='narrator'||narratorId.hidden))fill(r);
 }
 $('voiceKey').oninput=()=>{
   pull?.abort();keys[channel(site)]=$('voiceKey').value.trim();changed(true);
   if(site==='fish')resetFish();
   setPulling(false);updateMore();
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
 $('voiceScope').onchange=resetFish;
 function selectMatch(value){
   match=value;
   for(const b of modeButtons)b.setAttribute('aria-pressed',String(b.dataset.match===match));
 }
 for(const b of modeButtons)b.onclick=()=>{
   selectMatch(b.dataset.match);
   editQuery();
   if(query.value.trim())fetchVoices();
 };
 function editQuery(){
   const id=fishId(query.value),manual=/^[a-f0-9]{32}$/.test(id);
   if(manual)query.value='';
   if(!query.value.trim())selectMatch('exact');
   fishPlaceholder=query.value.trim()&&match!=='keyword'?'请搜索音色':'';
   more=false;show(site);
   if(manual){
     catalog.value=browsing.fish='!custom';
     customId.value=id;customName.value='';saveDraft();updateCatalog();
     query.blur();say('已识别 Fish 音色 ID，可试听或加入音色表');
   }
 }
 query.oninput=editQuery;
 query.onkeydown=e=>{
   if(e.key==='Enter'&&!e.isComposing){e.preventDefault();$('voiceFetch').click()}
 };
 $('voiceStop').onclick=()=>{quiet();say('试听已停止')};
 // Only public speaker labels go into the model request. Provider voice IDs
 // and authentication stay in the local configuration used for synthesis.
 let cardKey,castKey,roster,rules,tuning;
 function expandTuning(role,open){
   $(role+'Adjust').hidden=!open;
   $(role+'Tune').setAttribute('aria-expanded',String(open));
 }
 function showTuning(role){
   const {speed,pitch}=tuning[role];
   bar($(role+'Speed'),speed);
   bar($(role+'Pitch'),pitch);
   $(role+'SpeedOut').textContent=speed.toFixed(2)+'×';
   $(role+'PitchOut').textContent=(pitch>0?'+':'')+pitch+' 半音';
 }
 // Keep the existing per-card narrator key when adding dialogue controls.
 const tuningFields=()=>({tuning:tuning.narrator,dialogueTuning:tuning.dialogue});
 function adjust(role,reset){
   if(refresh())return;
   // Running and preloaded floors share this card's playback controls.
   Object.assign(tuning[role],voiceTuning(reset?null:{speed:+$(role+'Speed').value,pitch:+$(role+'Pitch').value}));
   showTuning(role);
   // Tuning stays on this card even when the roster is shared.
   try{
     const card=JSON.parse(localStorage.getItem(slot+cardKey)||'{}');
     localStorage.setItem(slot+cardKey,JSON.stringify({...card,...tuningFields()}));
   }catch{say('无法保存'+roles[role]+'语速和音高，本次打开期间仍可使用')}
   retunePreview(tuning[role]);
 }
 for(const role of Object.keys(roles)){
   $(role+'Tune').onclick=()=>expandTuning(role,$(role+'Adjust').hidden);
   $(role+'Speed').oninput=$(role+'Pitch').oninput=()=>adjust(role,false);
   $('reset'+role[0].toUpperCase()+role.slice(1)).onclick=()=>adjust(role,true);
 }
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
   voiceOption(select,item.provider,item.voice,item.name);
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
         const opt=voiceOption(group,provider,id,name);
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
     play.onclick=guard(()=>{
       if(!valid())return;
       const role=item===cardNarrator?'narrator':'dialogue';
       return listen(item.provider,item.voice,item.name,lines[role],play,role);
     });
     remove.onclick=()=>{if(!valid())return;roster=roster.filter(v=>v!==item);saveCast();renderCast()};
     row.append(play,remove);
     for(const [field,name,tip] of [['characters','角色名','姓名、别称或年长男NPC'],['description','音色特点','可选，如温柔、低沉']]){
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
   const table=globalCast?globalKey:key;
   const name=globalCast?'全部角色':group?c.groups?.find?.(g=>String(g.id)===String(c.groupId))?.name||'当前群聊':card?.name||c.name2||'当前角色卡';
   if($('castScope').textContent!==name)$('castScope').textContent=name;
   if(cardKey===key&&castKey===table)return false;
   cardKey=key;
   castKey=table;
   const local=read('localStorage',cardKey);
   tuning={narrator:voiceTuning(local.tuning),dialogue:voiceTuning(local.dialogueTuning)};
   for(const role of Object.keys(roles)){
     showTuning(role);
     expandTuning(role,false);
   }
   const data=globalCast?read('localStorage',castKey):local;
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
     const data=globalCast?{enabled:true,items:roster,rules}:{items:roster,rules,...tuningFields()};
     localStorage.setItem(slot+castKey,JSON.stringify(data));
     if(manual)say('已保存 · '+$('castScope').textContent);
     return true;
   }catch{say('无法保存角色音色表，本次打开期间仍可使用');return false}
 }
 const share=$('globalCast');
 share.checked=globalCast;
 share.onchange=()=>{
   if(refresh()){share.checked=globalCast;return}
   // Seed once, including other Doubao models. A deliberately emptied table
   // is still an existing table. Commit the switch and its contents together.
   let first;
   try{
     const raw=localStorage.getItem(slot+globalKey);
     first=raw===null;
     const data=first?{items:roster,rules}:JSON.parse(raw);
     data.enabled=share.checked;
     localStorage.setItem(slot+globalKey,JSON.stringify(data));
   }catch{
     share.checked=globalCast;
     say('无法保存全局音色表，已保留原设置');return;
   }
   quiet();stop();
   globalCast=share.checked;
   refresh();
   say(globalCast?(first?'已复制当前音色表和规则到全局':'已切换到全局音色表'):'已恢复 · '+$('castScope').textContent);
 };
 $('saveCast').onclick=()=>{if(!refresh())saveCast(true)};
 $('castRules').oninput=()=>{if(!refresh()){rules=$('castRules').value;saveCast()}};
 function editCastRules(){
   refresh();
   const owner=castKey,original=rules;
   return {value:original,save(value){
     refresh();
     if(owner!==castKey||rules!==original)throw Error('角色或规则已变化，请重新打开编辑框');
     if(value===original)return;
     $('castRules').value=rules=value;
     saveCast();
   }};
 }
 $('addCast').onclick=()=>{
   refresh();
   const voice=catalogVoice();
   if(!voice||voice==='!custom')return;
   const items=activeCast();
   let i=items.findIndex(v=>v.provider===site&&v.voice===voice);
   const added=i===-1;
   if(added){
     i=items.length;
     const manual=catalog.value==='!custom';
     const known=lists[channel(site)].find(([id])=>id===voice)?.[1];
     let name=(manual&&customName.value.trim())||known;
     // The model sees the label; a private voice ID is only for the TTS service.
     if(!name||(site==='fish'&&name.toLowerCase().includes(voice.toLowerCase()))){
       let n=1;
       do{name='自定义音色 '+n++}while(roster.some(v=>v.name===name));
     }
     const item={provider:site,voice,name,characters:'',description:''};
     if(site==='doubao')item.model=settings.doubaoModel;
     roster.push(item);items.push(item);
     const saved=saveCast();renderCast();
     if(!saved)return;
     if(manual){customName.value='';saveDraft()}
   }
   $('castList').children[i].scrollIntoView({block:'center'});
   say((added?'已加入角色音色表':'已在角色音色表中')+' · '+items[i].name);
 };
 function castOptions(missing,floor){
   // A saved cast is never permission to speak when dialogue is off.
   if(!settings.dialogue)return;
   refresh();
   const c=ctx(),provider=settings.dialogue,list=lists[channel(provider)];
   // Only an empty dialogue roster uses the active service's public catalog.
   let items=activeCast().filter(v=>v!==cardNarrator||(v.characters?.trim()&&v.characters.trim()!=='旁白'));
   if(!items.length&&provider&&keyFor(provider)&&(provider!=='fish'||fishScope!=='mine')){
     items=list.filter(([voice])=>provider!==cardNarrator?.provider||voice!==cardNarrator.voice).map(([voice,name])=>({provider,voice,name}));
   }
   if(!items.length){
     missing.push(keyFor(provider)?'台词缺少音色':'台词缺少密钥');
     return;
   }
   const configs=new Map();
   const speakers=items.map(({provider,voice,name,characters,description},i)=>{
     const id='v'+(i+1);
     const hint=voice.includes('_female_')?'女声':voice.includes('_male_')?'男声':'';
     const conf=config(provider,voice);
     if(conf.key)configs.set(id,{...conf,name});
     else missing.push(name+'缺少'+labelOf(provider)+'密钥');
     return classifySpeaker({id,name,...(characters?.trim()?{characters:characters.trim()}:{}),
       ...(description?.trim()||hint?{description:description?.trim()||hint}:{})});
   });
   if(!configs.size)return;
   const prompt={speakers,rules,character:c.name2,user:c.name1};
   const separate=items.some(v=>channel(v.provider)==='doubao3');
   // Share only the table. Inferred identities belong to a single story and mode.
   const mode=globalCast?'.global':'';
   const profile=hash(JSON.stringify([cardKey,prompt,items.map(v=>[channel(v.provider),v.voice])]))+mode;
   const history='.roles.'+hash(JSON.stringify([cardKey,c.chatId??c.getCurrentChatId?.()]))+(separate?'.doubao3':'')+mode;
   const saved=read('localStorage',history);
   // Assignments come only from earlier, unchanged floors of this chat.
   // Re-extraction must not be biased by the answer it is replacing.
   const stamp=(i,legacy=false)=>{
     const msg=c.chat[i];
     return msg&&hash(JSON.stringify([msg.swipe_id??0,legacy?msg.mes:storySource(msg)]));
   };
   const roles=saved.profile===profile&&Array.isArray(saved.roles)?
     saved.roles.filter(v=>v?.character&&v.stamp&&(v.stamp===stamp(v.floor)||v.stamp===stamp(v.floor,true))):[];
   // Keep a later category correction without changing the cast when an
   // earlier floor is replayed. Only the latest preceding voice is sent.
   const previous=new Map();
   for(const {floor:i,character,speaker} of roles.slice().sort((a,b)=>a.floor-b.floor)){
     if(i<floor)previous.set(character,speaker);
   }
   prompt.previous=Array.from(previous,([character,speaker])=>({character,speaker}));
   const signature=hash(JSON.stringify([profile,prompt.previous]));
   const source=stamp(floor);
   return {configs,prompt,signature,remember(dialogues){
     const known=roles.filter(v=>v.floor!==floor),current=new Map();
     for(const {character,speaker} of dialogues){
       if(character&&speaker)current.set(character,speaker);
     }
     for(const [character,speaker] of current){
       if(previous.get(character)!==speaker)known.push({character,speaker,floor,stamp:source});
     }
     try{localStorage.setItem(slot+history,JSON.stringify({profile,roles:known}))}catch{}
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
   characterVoice(name,view){
     // Manual phone playback is independent of automatic reading. Reuse
     // the exact roster, chat history and swipe checks used for the next floor.
     const floor=ctx().chat.length;
     const cast=castOptions([],floor);
     if(!cast)return;
     const {prompt,signature,configs}=cast;
     // The latest floor may be ready but still waiting to start playback.
     // Only use it if its v1/v2 IDs belong to this exact cast and story.
     if(view?.id===floor-1&&view.result.recording?.signature===signature&&view.valid()){
       const fresh=view.result.dialogues?.findLast(d=>d.character===name&&d.speaker);
       if(fresh)prompt.previous.unshift(fresh);
     }
     return configs.get(contactSpeaker(prompt,name));
   },
   options(floor){
     refresh();
     if(!enabled())return null;
     const opts={tuning};
     // Keep the names and identities used by this recording, never the API
     // credentials, routes or request headers. v1/v2 can move in the roster.
     const stamp=c=>hash(JSON.stringify([c.provider,c.model,c.voice]));
     const label=c=>c&&{id:stamp(c),name:c.name};
     opts.snapshot=dialogues=>{
       const used=new Set(dialogues?.map(d=>d.speaker));
       const speakers=[...(opts.cast?.configs||[])].filter(([id])=>used.has(id)).map(([id,c])=>[id,label(c)]);
       return {id:Date.now()+'-'+Math.random(),signature:opts.cast?.signature,narrator:label(opts.narrator),speakers};
     };
     opts.restore=saved=>{
       delete opts.warning;
       const available=[opts.narrator,...(opts.cast?.configs.values()||[])].filter(Boolean);
       const restore=ref=>available.find(c=>stamp(c)===ref.id)||{name:ref.name,replayOnly:true};
       opts.narrator=settings.narrator&&saved.narrator?restore(saved.narrator):undefined;
       if(settings.dialogue){
         // Never write old v1/v2 assignments to a different profile history.
         const remember=opts.cast?.signature===saved.signature?opts.cast?.remember:undefined;
         const configs=new Map(saved.speakers.map(([id,ref])=>[id,restore(ref)]));
         opts.cast=configs.size?{configs,remember}:undefined;
       }
     };
     const missing=[];
     const conf=config(serviceFor('narrator'),narratorVoice());
     if(conf){
       if(!conf.key)missing.push('旁白缺少密钥');
       else if(!conf.voice)missing.push('旁白缺少音色');
       else{
         const key=channel(conf.provider);
         opts.narrator={...conf,name:cardNarrator?.name||lists[key].find(([v])=>v===conf.voice)?.[1]||settings.voices.narrator[key+'Name']};
       }
     }
     opts.cast=castOptions(missing,floor);
     if(missing.length)opts.warning=missing.join(' · ')+'，这部分按阅读速度播放';
     if(!opts.narrator&&!opts.cast&&!opts.warning)return null;
     return opts;
   }
 };
}
