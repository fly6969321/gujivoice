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
 const lists={...stock,fish:[]};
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
 function config(role){
   const provider=settings[role];
   return provider?{provider,key:keys[provider]||'',voice:current(role),model:settings.model,
     appId:provider==='doubao'?keys.appId:'',proxy:settings.routes[provider]==='proxy',relay:settings.routes[provider]==='relay',headers}:null;
 }
 function fill(role){
   const select=$(role+'Voice'),service=settings[role],custom=$(role+'Id');
   select.replaceChildren();
   $(role+'Controls').hidden=!service;
   $(role+'Listen').disabled=!service;
   custom.hidden=true;
   if(!service)return;
   const list=lists[service],id=current(role);
   if(!id&&list.length){
     const [first,title]=list[0];settings.voices[role][service]=first;
     settings.voices[role][service+'Name']=title;save();
   }
   const groups=new Map();
   if(!list.length&&!id)option(select,'','请先拉取音色');
   for(const [v,name] of list){
     const group=service==='doubao'?(v.startsWith('zh_')?'中文':'英文')+(v.includes('_female_')?'女声':'男声'):'';
     if(group&&!groups.has(group)){
       const node=document.createElement('optgroup');node.label=group;groups.set(group,node);select.append(node);
     }
     option(groups.get(group)||select,v,name);
   }
   if(id&&!list.some(([v])=>v===id))option(select,id,settings.voices[role][service+'Name']||id);
   option(select,'!custom','手动输入音色 ID');
   select.value=current(role);
   custom.value=current(role);
 }
 function updateMore(){ $('voiceNext').hidden=site!=='fish'||!more }
 function show(provider){
   if(!provider)return;
   pull?.abort();site=provider;
   for(const b of root.querySelectorAll('[data-voice-site]'))b.setAttribute('aria-pressed',String(b.dataset.voiceSite===site));
   $('voiceRoute').value=settings.routes[site]||'direct';
   $('voiceRelay').hidden=$('voiceRelay').disabled=site==='fish';
   $('voiceKey').value=keys[site]||'';
   $('voiceApp').hidden=site!=='doubao';
   $('voiceFish').hidden=site!=='fish';
   $('voiceKey').placeholder=site==='doubao'&&keys.appId?'Access Token':providers[site]+' API Key';
   $('voiceStatus').textContent=site==='fish'?'可拉取音色或直接填写音色 ID':'内置官方音色 · '+lists[site].length+' 项';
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
     lists[key]=[...new Map([...(next?lists[key]:[]),...data.items])];
     if(key==='fish'){page=number;more=!!data.more;updateMore()}
     for(const role of Object.keys(roles))if(settings[role]===key){
       if(!current(role)){
         const [id,name]=lists[key][0];settings.voices[role][key]=id;settings.voices[role][key+'Name']=name;
       }
       fill(role);
     }
     save();$('voiceStatus').textContent='已拉取 '+lists[key].length+' 个音色';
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
     if(choice.value==='!custom'){id.hidden=false;id.focus();id.select();return}
     id.hidden=true;id.value=choice.value;
     settings.voices[role][provider]=choice.value;
     settings.voices[role][provider+'Name']=choice.selectedOptions[0]?.textContent;
     changed();
   };
   id.oninput=()=>{
     const provider=settings[role];
     settings.voices[role][provider]=id.value.trim();delete settings.voices[role][provider+'Name'];changed();
   };
   $(role+'Listen').onclick=guard(async()=>{
     show(settings[role]);
     const conf=config(role);
     if(!conf?.key){$('voiceKey').focus();throw Error('请先填写'+providers[settings[role]]+'密钥')}
     say('正在试听'+label+'…');
     await preview(signal=>synthesize(conf,$('voiceLine').value.trim()||lines[role],signal),settings.volume);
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
   if(site==='fish'){lists.fish=[];more=false;for(const r of Object.keys(roles))if(settings[r]==='fish')fill(r)}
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
       const conf=config(role);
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
