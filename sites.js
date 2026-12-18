import {apiRequest,within} from './deadline.js';
// 按请求单独选择站点和模型，绝不执行 /profile 或改动聊天页面的选择。
const staticCatalog=new Set(['claude','vertexai','zai']);
const proxySources=new Set(['openai','claude','mistralai','makersuite','vertexai','deepseek','xai','zai','moonshot']);
const regional={vertexai:'vertexai_region',zai:'zai_endpoint'};
const manual={id:'manual',name:'手填中转地址',source:'manual',model:''};
function hostName(url){
 try{return new URL(url).host}catch{return ''}
}
// 只认已填好的兼容地址和实际代理，不从提供商下拉框枚举直连服务。
let hostModule;
function relay(url){
 try{
   const u=new URL(url);
   return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password&&
     !/^(?:api\.(?:openai|anthropic|deepseek|mistral|groq|x|moonshot)\.(?:com|ai|cn)|generativelanguage\.googleapis\.com|[^.]+\.openai\.azure\.com)$/i.test(u.hostname);
 }catch{return false}
}
function presets(ctx){return ctx.proxies??hostModule?.proxies}
export function sites(ctx){
 const result=[],saved=ctx.extensionSettings?.connectionManager?.profiles||[],proxies=presets(ctx);
 const seen=new Set();
 for(const profile of saved){
   const route=ctx.CONNECT_API_MAP?.[profile.api];
   if(!profile.id||!profile.api||(route?route.selected!=='openai':profile.mode!=='cc'))continue;
   const source=route?.source||profile.api;
   if(source==='custom'){
     if(!relay(profile['api-url']))continue;
   }else{
     if(!proxySources.has(source)||!profile.proxy||profile.proxy==='None')continue;
     const proxy=proxies?.find(v=>v.name===profile.proxy);
     if(proxies&&!relay(proxy?.url))continue;
     if(proxy)seen.add(proxy.url);
   }
   result.push({id:'profile:'+profile.id,name:profile.name||profile.id,source,model:profile.model||'',profile});
 }
 const settings=ctx.chatCompletionSettings;
 if(settings){
   const primary=settings.chat_completion_source;
   for(const source of new Set([primary,'custom'])){
     const addr=source==='custom'?settings.custom_url:proxySources.has(source)?settings.reverse_proxy:'';
     if(!relay(addr))continue;
     const live={...settings,chat_completion_source:source};
     const id='live:'+source+':'+fingerprint(JSON.stringify([addr,live[regional[source]]||'',null,null]));
     const name=(primary===source?'当前中转 · ':'酒馆中转 · ')+hostName(addr);
     result.push({id,source,name,model:ctx.getChatCompletionModel?.(live)||live[source+'_model']||'',live});
     seen.add(addr);
   }
 }
 // Unbound proxy presets use the OpenAI-compatible route with their own password.
 for(const proxy of proxies||[]){
   if(!relay(proxy.url)||!proxy.name||proxy.name==='None'||seen.has(proxy.url))continue;
   const id='proxy:'+fingerprint(JSON.stringify([proxy.name,proxy.url]));
   result.push({id,source:'openai',name:proxy.name+' · '+hostName(proxy.url),model:'',proxy});
 }
 result.push(manual);
 return result;
}
function fingerprint(s){
 let x=2166136261;
 for(let i=0;i<s.length;i++)x=Math.imul(x^s.charCodeAt(i),16777619);
 return (x>>>0).toString(36);
}
export function chosenSite(ctx,id){
 const found=sites(ctx).find(s=>s.id===id);
 if(!found)throw Error('所选酒馆站点已更改或删除，请重新选择');
 return found;
}
export function siteKey(ctx,cfg){
 if(!cfg.site||cfg.site==='manual')return ['manual',cfg.base];
 const item=sites(ctx).find(s=>s.id===cfg.site),p=item?.profile;
 return [cfg.site,item?.source,p?.['api-url'],p?.['secret-id'],p?.proxy];
}
export function modelNames(response){
 const entries=response?.data?.data??response?.data?.models??response?.data??response?.models??response;
 if(!Array.isArray(entries))return [];
 const names=entries.map(it=>typeof it==='string'?it:it?.id||it?.model||it?.name||it?.value);
 return [...new Set(names.filter(s=>typeof s==='string').map(s=>s.trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
}
export async function siteBody(ctx,site){
 const {profile:p,source,live}=site;
 const body={chat_completion_source:source};
 const current=ctx.chatCompletionSettings||{};
 if(p?.['secret-id'])body.secret_id=p['secret-id'];
 const url=p?.['api-url'];
 if(source==='custom'){
    body.custom_url=p?url:live.custom_url;
    if(!body.custom_url)throw Error('所选档案缺少 API 地址，请在酒馆更新该档案');
    if(p&&!body.secret_id&&url!==current.custom_url){
      throw Error('这个自定义站点未绑定密钥，请在酒馆连接管理器更新该档案');
    }
    if(live){
      for(const key of ['custom_include_headers','custom_include_body','custom_exclude_body','custom_prompt_post_processing']){
        if(live[key])body[key]=ctx.substituteParams?.(live[key])??live[key];
      }
    }else if(p['prompt-post-processing'])body.custom_prompt_post_processing=p['prompt-post-processing'];
 }
 if(regional[source]){
   const field=regional[source],value=url||p?.[field]||live?.[field];
   if(value)body[field]=value;
 }
 const extras={vertexai:['vertexai_auth_mode','vertexai_express_project_id']};
 for(const key of extras[source]||[])if((p||live)?.[key])body[key]=(p||live)[key];
 if(proxySources.has(source)){
   if(site.proxy){
     body.reverse_proxy=site.proxy.url;body.proxy_password=site.proxy.password;
   }else if(p?.proxy&&p.proxy!=='None'){
     const proxies=presets(ctx)??(await import('/scripts/openai.js')).proxies;
     const item=proxies?.find(v=>v.name===p.proxy);
     if(!relay(item?.url))throw Error('找不到该站点的酒馆代理预设');
     body.reverse_proxy=item.url;body.proxy_password=item.password;
   }else if(live?.reverse_proxy){
     body.reverse_proxy=live.reverse_proxy;body.proxy_password=live.proxy_password;
   }
 }
 if(source!=='custom'&&!relay(body.reverse_proxy))throw Error('请先选择有效的中转站');
 return body;
}
// Different relay adapters expose HTTP status codes, error objects or text.
export function rateLimited(e){
 return [e?.status,e?.statusCode,e?.response?.status,e?.code,e?.message,typeof e==='object'?'':e]
   .some(value=>/\b429\b|too many requests|rate[_ ]limit(?:ed|_exceeded)?\b/i.test(String(value)));
}
// Record the client-side handoff only. A returned fetch promise does not
// imply that the relay has received the request.
async function post(ctx,path,body,signal,trace){
 const headers=ctx.getRequestHeaders(),jsonBody=JSON.stringify(body);
 signal.throwIfAborted();
 const request=fetch('/api/backends/chat-completions/'+path,{
   method:'POST',headers,body:jsonBody,cache:'no-store',signal,
 });
 trace?.('已调用酒馆接口，等待转发结果');
 const rsp=await request;
 signal.throwIfAborted();
 trace?.('酒馆响应 HTTP '+rsp.status);
 if(!rsp.ok)throw Error('酒馆接口返回 HTTP '+rsp.status);
 const json=await rsp.json();
 if(rateLimited(json?.error)||json?.quota_error)throw Error('酒馆接口返回 HTTP 429');
 if(json?.error)throw Error('酒馆站点请求失败，请检查该站点的地址、密钥和模型');
 return json;
}
export async function tavernRequest(ctx,cfg,caller,payload){
 const site=chosenSite(ctx,cfg.site);
 const body=await within(caller,6000,'读取酒馆中转配置超时，尚未发出请求',()=>siteBody(ctx,site));
 const host=hostName(body.custom_url||body.reverse_proxy);
 const trace=label=>cfg.onRequest?.(label,host);
 if(!payload&&staticCatalog.has(site.source)){
   const select=globalThis.document?.getElementById('model_'+site.source+'_select');
   const menu=Array.from(select?.options||[]).filter(o=>!o.disabled&&o.value).map(o=>o.value);
   if(menu.length)return {data:menu,localList:true};
 }
 if(!payload)return apiRequest(caller,signal=>post(ctx,'status',body,signal),'models');
 const data={...body,messages:payload.messages,stream:false,model:cfg.model,use_sysprompt:true};
 return apiRequest(caller,async signal=>{
   // Use the same authenticated endpoint as ChatCompletionService. This
   // preserves HTTP errors and separates dispatch from reading the body.
   if(ctx.getRequestHeaders)return post(ctx,'generate',data,signal,trace);
   // Compatibility with hosts that only expose a service object.
   let job;
   if(ctx.ChatCompletionService?.sendRequest){
     job=ctx.ChatCompletionService.sendRequest(data,true,signal);
   }else if(site.profile&&ctx.ConnectionManagerRequestService?.sendRequest){
     job=ctx.ConnectionManagerRequestService.sendRequest(site.profile.id,data.messages,undefined,
       {stream:false,signal,extractData:true,includePreset:false,includeInstruct:false},{...body,model:cfg.model});
   }else throw Error('酒馆请求接口不可用，尚未发出请求');
   trace('已调用酒馆适配器，等待返回');
   const result=await job;
   signal.throwIfAborted();
   trace('酒馆适配器已返回');
   return result;
 });
}
export function bindSites({$,ctx,cfg,say,guard,request,onChoice}){
 let currentId,controller;
 const remembered=new Map(Object.entries(cfg.siteModels||{})), catalogs=new Map();
 const input=$('model'),menu=$('modelList'),source=$('site');
 const writeOption=(sel,label,value)=>{
   const option=document.createElement('option');option.value=value;option.textContent=label;sel.append(option);
 };
 function renderList(value,items){
   menu.replaceChildren();
   const list=[...new Set([value,...items].filter(Boolean))];
   if(!value)writeOption(menu,'选择模型','');
   for(const name of list)writeOption(menu,name,name);
   writeOption(menu,'手动输入模型名','__custom__');
   menu.value=value||'';input.value=value||'';
   input.hidden=!!value||items.length>0;
 }
 function switchSite(id){
   controller?.abort();$('fetchModels').disabled=false;
   if(currentId)remembered.set(currentId,input.value.trim());
   currentId=id;
   const item=sites(ctx()).find(v=>v.id===id);
   $('manual').hidden=id!=='manual';
   const value=remembered.get(id)??(id===cfg.site?cfg.model:'');
   const chosen=item?(value||item.model||''):'';
   $('fetchModels').disabled=menu.disabled=input.disabled=!item;
   renderList(chosen,catalogs.get(id)||[]);
   $('siteNote').textContent=!item?'站点已不可用，请重新选择。':item.profile?
    '沿用酒馆中转档案，副模型独立保存。':item.live||item.proxy?
    '使用酒馆已保存的中转配置，副模型独立保存。':'仅在当前标签页保留手填密钥。';
 }
 function refresh(){
   const all=sites(ctx());
   const id=currentId||cfg.site||all[0].id;
   source.replaceChildren();
   for(const item of all){
     const duplicate=all.some(other=>other!==item&&other.name===item.name);
     const extra=duplicate?' · '+(hostName(item.profile?.['api-url'])||item.source)+' · '+item.id.slice(-5):'';
     writeOption(source,item.name+extra,item.id);
   }
   if(!all.some(item=>item.id===id))writeOption(source,'请重新选择中转站',id);
   source.value=id;switchSite(id);
 }
 source.onchange=()=>switchSite(source.value);
 menu.onchange=()=>{
   const custom=menu.value==='__custom__';
   input.hidden=!!menu.value&&!custom;
   input.value=custom?'':menu.value;
   if(!input.hidden)input.focus?.();
 };
 $('base').oninput=()=>{
   controller?.abort();$('fetchModels').disabled=false;
   if($('base').value.trim()!==cfg.base)$('key').value='';
   catalogs.delete('manual');renderList('',[]);
 };
 $('fetchModels').onclick=guard(async()=>{
   const site=currentId;
   const conf={...cfg,site,base:$('base').value.trim(),key:$('key').value.trim()};
   if(site==='manual'&&!conf.base)throw Error('请先填写接口地址');
   controller?.abort();controller=new AbortController();
   const {signal}=controller;
   say('正在拉取所选站点的模型…');$('fetchModels').disabled=true;
   try{
     const response=await request(conf,signal);
     if(signal.aborted||site!==currentId)return;
     const names=modelNames(response);
     if(!names.length)throw Error('没有可用模型，可手动填写');
     catalogs.set(site,names);
     const value=input.value.trim();
     renderList(names.includes(value)?value:names.length===1?names[0]:'',names);
     if(input.value)onChoice?.();
     say((response?.localList?'酒馆内置列表有 ':'已拉取 ')+names.length+' 个模型，请选择后保存');
   }finally{if(!signal.aborted)$('fetchModels').disabled=false}
 });
 refresh();
 if(!presets(ctx())&&typeof window!=='undefined'){
   import('/scripts/openai.js').then(mod=>{hostModule=mod;if(!controller)refresh()}).catch(()=>{});
 }
 return {refresh,read(){
   const model=input.value.trim();
   remembered.set(currentId,model);
   return {site:currentId,model,siteModels:Object.fromEntries(remembered)};
 }};
}
