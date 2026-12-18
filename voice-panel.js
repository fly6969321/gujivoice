import {stock,providers,voiceList,synthesize} from './speech.js';

const roles={narrator:'旁白',dialogue:'台词'};
const initial={mimo:{narrator:'茉莉',dialogue:'白桦'},doubao:{narrator:'zh_female_vv_uranus_bigtts',dialogue:'zh_male_m191_uranus_bigtts'},fish:{}};
const lines={narrator:'夜色渐深，窗外的雨慢慢停了。',dialogue:'你来啦，我还以为你会晚一点到。'};
function option(parent,value,label){
 const opt=document.createElement('option');
 opt.value=value;opt.textContent=label;parent.append(opt);
}
export function bindVoices({$,root,scope,say,guard,stop,quiet,preview,headers,levels}){
 const slot='gujiAudio.voice.'+scope;
 function read(storage,name){
   try{return JSON.parse(globalThis[storage].getItem(slot+name)||'{}')||{}}catch{return {}}
 }
 const saved=read('localStorage','.settings');
 const settings={enabled:!!saved.enabled,remember:!!saved.remember,routes:saved.routes||{},
   model:saved.model||'s3-pro',narrator:'mimo',dialogue:'mimo',voices:{},volume:saved.volume??85};
 const keys=read(settings.remember?'localStorage':'sessionStorage','.keys');
 const lists={...stock,fish:[]},browsing={};
 const catalog=$('voiceCatalog'),assign={narrator:$('setNarrator'),dialogue:$('setDialogue')};
 let site='mimo',pull,more=false,page=1;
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
   return provider?{provider,key:keys[provider]||'',voice,model:settings.model,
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
   if(id&&!list.some(([v])=>v===id))option(select,id,settings.voices[role][service+'Name']||id);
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
   catalog.disabled=$('catalogListen').disabled=assign.narrator.disabled=assign.dialogue.disabled=!list.length;
   if(list.some(([id])=>id===selected))catalog.value=selected;
   browsing[site]=catalog.value;
 }
 function choose(role,provider,voice,name){
   settings[role]=provider;$(role+'Service').value=provider;
   settings.voices[role][provider]=voice;settings.voices[role][provider+'Name']=name;
   changed();fill(role);
 }
 function listen(provider,voice,label,example,button){
   if(button.textContent==='停止'){quiet();say('试听已停止');return}
   const conf=config(provider,voice);
   if(!conf?.key){$('voiceKey').focus();throw Error('请先填写'+providers[provider]+'密钥')}
   if(!voice)throw Error('请选择音色');
   say('正在试听'+label+'…');
   return preview(signal=>synthesize(conf,$('voiceLine').value.trim()||example,signal),settings.volume,button);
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
     if(key==='fish'){page=number;more=!!data.more;updateMore()}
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
   for(const [code,name] of Object.entries(providers))option(service,code,name);
   if(saved[role]===''||Object.hasOwn(providers,saved[role]))settings[role]=saved[role];
   settings.voices[role]={mimo:initial.mimo[role],doubao:initial.doubao[role],...saved.voices?.[role]};
   service.value=settings[role];fill(role);
   service.onchange=()=>{settings[role]=service.value;changed();show(service.value);fill(role)};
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
     return listen(settings[role],current(role),label,lines[role],$(role+'Listen'));
   });
 }
 $('voiceOn').checked=settings.enabled;
 $('voiceOn').onchange=()=>{settings.enabled=$('voiceOn').checked;changed();say(settings.enabled?'已开启配音，下次播放生效':'已关闭配音')};
 $('voiceVolume').value=settings.volume;
 const level=()=>{$('voiceVolumeOut').textContent=settings.volume+'%';$('voiceVolume').style.setProperty('--value',settings.volume+'%')};
 level();
 $('voiceVolume').oninput=()=>{settings.volume=+$('voiceVolume').value;level();levels();save()};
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
 $('voiceModel').onchange=()=>{settings.model=$('voiceModel').value;changed()};
 $('voiceRoute').onchange=()=>{settings.routes[site]=$('voiceRoute').value;changed();show(site)};
 $('voiceFetch').onclick=()=>fetchVoices();$('voiceNext').onclick=()=>fetchVoices(true);
 $('voiceQuery').oninput=$('voiceScope').onchange=()=>{more=false;show(site)};
 $('voiceStop').onclick=()=>{quiet();say('试听已停止')};
 show(settings.narrator||settings.dialogue||'mimo');
 return {
   options(){
     if(!settings.enabled)return null;
     const opts={volume:()=>settings.volume};
     const missing=[];
     for(const [role,label] of Object.entries(roles)){
       const conf=config(settings[role],current(role));
       if(!conf)continue;
       if(!conf.key||!conf.voice)missing.push(label+'缺少'+(!conf.key?'密钥':'音色'));
       else opts[role]=conf;
     }
     if(missing.length)opts.warning=missing.join(' · ')+'，这部分按阅读速度播放';
     if(!opts.narrator&&!opts.dialogue&&!opts.warning)opts.warning='旁白和台词均已关闭，按阅读速度播放';
     return opts;
   }
 };
}
