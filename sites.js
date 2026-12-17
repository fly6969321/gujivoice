// 按请求单独选择站点和模型，绝不执行 /profile 或改动聊天页面的选择。
const staticCatalog=new Set(['claude','ai21','vertexai','perplexity','zai','minimax']);
const proxySources=new Set(['openai','claude','mistralai','makersuite','vertexai','deepseek','xai','zai','moonshot']);
const regional={vertexai:'vertexai_region',zai:'zai_endpoint',siliconflow:'siliconflow_endpoint',minimax:'minimax_endpoint',pollinations:'pollinations_endpoint'};
const manual={id:'manual',name:'手填 OpenAI 兼容接口',source:'manual',model:''};
function hostName(url){
 try{return new URL(url).host}catch{return ''}
}
export function sites(ctx){
 const result=[];
 const saved=ctx.extensionSettings?.connectionManager?.profiles||[];
 for(const profile of saved){
   const route=ctx.CONNECT_API_MAP?.[profile.api];
   if(!profile.id||!profile.api||(route?route.selected!=='openai':profile.mode!=='cc'))continue;
   const source=route?.source||profile.api;
   result.push({id:'profile:'+profile.id,name:profile.name||profile.id,source,model:profile.model||'',profile});
 }
 const settings=ctx.chatCompletionSettings;
 if(settings){
   const select=globalThis.document?.getElementById?.('chat_completion_source');
   const labels=new Map(Array.from(select?.options||[]).filter(o=>o.value&&!o.disabled).map(o=>[o.value,o.textContent.trim()]));
   const primary=settings.chat_completion_source;
   for(const source of new Set([primary,...labels.keys()])){
     if(!source||source==='custom'&&!settings.custom_url)continue;
     const selected=source===primary;
     const live={...settings,chat_completion_source:source};
     // A reverse proxy belongs to the active connection, not to every provider.
     if(!selected){delete live.reverse_proxy;delete live.proxy_password}
     const addr=source==='custom'?live.custom_url:proxySources.has(source)?live.reverse_proxy:'';
     const region=live[regional[source]]||'';
     const azure=source==='azure_openai'?[live.azure_base_url,live.azure_deployment_name]:null;
     const workers=source==='workers_ai'?live.workers_ai_account_id:null;
     const id='live:'+source+':'+fingerprint(JSON.stringify([addr||'',region,azure,workers]));
     const name=(selected?'酒馆当前站点 · ':'酒馆 · ')+(hostName(addr)||labels.get(source)||source);
     result.push({id,source,name,model:ctx.getChatCompletionModel?.(live)||live[source+'_model']||'',live});
   }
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
 const extras={azure_openai:['azure_base_url','azure_deployment_name','azure_api_version'],
   workers_ai:['workers_ai_account_id'],vertexai:['vertexai_auth_mode','vertexai_express_project_id']};
 for(const key of extras[source]||[])if((p||live)?.[key])body[key]=(p||live)[key];
 if(proxySources.has(source)){
   if(p?.proxy&&p.proxy!=='None'){
     const proxies=ctx.proxies??(await import('/scripts/openai.js')).proxies;
     const item=proxies?.find(v=>v.name===p.proxy);
     if(!item)throw Error('找不到该站点的酒馆代理预设');
     body.reverse_proxy=item.url;body.proxy_password=item.password;
   }else if(live?.reverse_proxy){
     body.reverse_proxy=live.reverse_proxy;body.proxy_password=live.proxy_password;
   }
 }
 return body;
}
async function post(ctx,path,body,signal){
 signal.throwIfAborted();
 const rsp=await fetch('/api/backends/chat-completions/'+path,{
   method:'POST',headers:ctx.getRequestHeaders(),body:JSON.stringify(body),cache:'no-store',signal,
 });
 if(!rsp.ok)throw Error('酒馆接口返回 HTTP '+rsp.status);
 const json=await rsp.json();
 if(json?.error)throw Error('酒馆站点请求失败，请检查该站点的地址、密钥和模型');
 return json;
}
export async function tavernRequest(ctx,cfg,caller,payload){
 const site=chosenSite(ctx,cfg.site);
 const signal=AbortSignal.any([caller,AbortSignal.timeout(90000)]);
 if(!payload&&staticCatalog.has(site.source)){
    const select=globalThis.document?.getElementById('model_'+site.source+'_select');
    const menu=Array.from(select?.options||[]).filter(o=>!o.disabled&&o.value).map(o=>o.value);
    if(menu.length)return {data:menu,localList:true};
 }
 const body=await siteBody(ctx,site);
 signal.throwIfAborted();
 if(!payload)return post(ctx,'status',body,signal);
 const data={...body,messages:payload.messages,stream:false,model:cfg.model,use_sysprompt:true};
 if(ctx.ChatCompletionService?.sendRequest){
   return ctx.ChatCompletionService.sendRequest(data,true,signal);
 }
 if(site.profile&&ctx.ConnectionManagerRequestService?.sendRequest){
   return ctx.ConnectionManagerRequestService.sendRequest(site.profile.id,data.messages,undefined,
     {stream:false,signal,extractData:true,includePreset:false,includeInstruct:false},{...body,model:cfg.model});
 }
 return post(ctx,'generate',data,signal);
}
export function bindSites({$,ctx,cfg,say,guard,request}){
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
   const chosen=value||item?.model||'';
   renderList(chosen,catalogs.get(id)||[]);
   $('siteNote').textContent=!item?'站点已不可用，请重新选择。':item.profile?
    '酒馆连接档案 · '+item.source+'，只在留声机里使用选中的模型。':item.live?
    '使用酒馆为该站点保存的连接信息，副模型单独保存。未配置的站点需先在酒馆连接。':'仅在当前标签页保留手填密钥。';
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
   if(!all.some(item=>item.id===id))writeOption(source,'原站点已不可用',id);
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
     say((response?.localList?'酒馆内置列表有 ':'已拉取 ')+names.length+' 个模型，请选择后保存');
   }finally{if(!signal.aborted)$('fetchModels').disabled=false}
 });
 refresh();
 return {refresh,read(){
   const model=input.value.trim();
   remembered.set(currentId,model);
   return {site:currentId,model,siteModels:Object.fromEntries(remembered)};
 }};
}
