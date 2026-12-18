import {catalogue} from './fixtures.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sites,siteBody,tavernRequest,modelNames,siteKey,chosenSite} from '../sites.js';
import {analyze,story} from '../score.js';

function host(){
 const profiles=[
   {id:'a',api:'custom',name:'测试站',mode:'cc','api-url':'https://a.example/v1','secret-id':'a-secret',model:'default'},
   {id:'b',api:'router',name:'测试站',mode:'cc','secret-id':'b-secret',model:'another'},
   {id:'c',api:'kobold',mode:'tc'},
 ];
 return {extensionSettings:{connectionManager:{profiles}},getRequestHeaders:()=>({'X-CSRF-Token':'st-test'}),
  CONNECT_API_MAP:{custom:{selected:'openai',source:'custom'},router:{selected:'openai',source:'openrouter'}},
  chatCompletionSettings:{chat_completion_source:'custom',custom_url:'https://main.example/v1',custom_model:'main',custom_include_headers:'X-Primary: main'}};
}
test('同名站点按档案区分，列表和正文使用同一站点，不改变主聊天选择',async()=>{
 const ctx=host(),signal=new AbortController().signal;
 const main=structuredClone(ctx.chatCompletionSettings);
 assert.deepEqual(sites(ctx).map(item=>item.source),['custom','custom','manual']);
 const cfg={site:'profile:a',model:'second',rules:'配音',temperature:.4,top_p:.9,max_tokens:1500};
 const before=structuredClone(ctx.extensionSettings);
 globalThis.SillyTavern={getContext:()=>ctx};
 const sent=[];
 globalThis.fetch=async(url,opts)=>{
   assert.equal(url,'/api/backends/chat-completions/status');
   assert.equal(opts.headers['X-CSRF-Token'],'st-test');
   sent.push(JSON.parse(opts.body));return Response.json({data:[{id:'second'},'extra',{id:'second'}]});
 };
 assert.deepEqual(modelNames(await tavernRequest(ctx,cfg,signal)),['extra','second']);
 const a={chat_completion_source:'custom',custom_url:'https://a.example/v1',secret_id:'a-secret'};
 assert.deepEqual(sent,[a]);
 delete ctx.getRequestHeaders; // Service-only host.
 let generation;
 ctx.ChatCompletionService={sendRequest:async(data,extract,signal)=>{
   generation=data;assert.equal(extract,true);assert.ok(!signal.aborted);
   return {content:'{"cues":[{"line":1,"word":"敲门","kind":"fx","id":"knock"}]}'};
 }};
 const cues=await analyze(cfg,story(['有人敲门。']),catalogue,{},signal);
 assert.equal(cues[0].at,2);
 assert.deepEqual(generation,{...a,messages:generation.messages,stream:false,model:'second',use_sysprompt:true});
 assert.equal(JSON.parse(generation.messages[1].content).paragraphs[0].text,'有人敲门。');
 assert.throws(()=>chosenSite(ctx,'profile:b'),/更改或删除/);
 assert.notDeepEqual(siteKey(ctx,cfg),siteKey(ctx,{...cfg,site:'profile:b'}));
 assert.deepEqual(ctx.chatCompletionSettings,main);assert.deepEqual(ctx.extensionSettings,before);
});
test('切换当前地址、删除档案或缺少绑定时不把正文发往其他站点',async()=>{
 const ctx=host(),current=sites(ctx).find(s=>s.live);
 assert.equal((await siteBody(ctx,current)).custom_url,'https://main.example/v1');
 ctx.chatCompletionSettings.custom_url='https://different.example/v1';
 assert.throws(()=>chosenSite(ctx,current.id),/更改或删除/);
 const profile=chosenSite(ctx,'profile:a');
 delete profile.profile['secret-id'];
 await assert.rejects(siteBody(ctx,profile),/绑定密钥/);
 ctx.extensionSettings.connectionManager.profiles=[];
 assert.throws(()=>chosenSite(ctx,'profile:a'),/更改或删除/);
});
test('支持酒馆内置模型表、按站点的代理与多种模型返回格式',async()=>{
 const ctx=host(),signal=new AbortController().signal;
 const first=ctx.extensionSettings.connectionManager.profiles[0];
 first.api='claude';first.proxy='专用';
 ctx.proxies=[{name:'专用',url:'https://special.example/',password:'test'}];
 globalThis.document={getElementById:id=>id==='model_claude_select'?{options:[{value:''},{value:'x'},{value:'y',disabled:true}]}:null};
 const response=await tavernRequest(ctx,{site:'profile:a'},signal);
 assert.ok(response.localList);assert.deepEqual(modelNames(response),['x']);
 const data=await siteBody(ctx,chosenSite(ctx,'profile:a'));
 assert.equal(data.reverse_proxy,'https://special.example/');
 assert.deepEqual(modelNames({data:{models:[{name:'m'},'z',{id:'m'}]}}),['m','z']);
 assert.deepEqual(modelNames({data:[{id:'a'},{value:'b'},{model:'c'},null]}),['a','b','c']);
});

test('仅列出配置过的中转站，不枚举直连提供商或错用主站代理',async()=>{
 const ctx=host();
 ctx.extensionSettings.connectionManager.profiles=[];
 const main=ctx.chatCompletionSettings;
 main.chat_completion_source='openai';main.reverse_proxy='https://proxy.example/v1';main.proxy_password='main';
 globalThis.document={getElementById:id=>id==='chat_completion_source'?{options:[
   {value:'openai',textContent:'OpenAI'},{value:'deepseek',textContent:'DeepSeek'}
 ]}:null};
 const list=sites(ctx);
 const item=list.find(i=>i.source==='deepseek');
 assert.equal(item,undefined);
 assert.deepEqual(list.map(v=>v.source),['openai','custom','manual']);
 assert.equal((await siteBody(ctx,list[1])).reverse_proxy,undefined);
 assert.equal(main.chat_completion_source,'openai');
 assert.equal((await siteBody(ctx,list[0])).reverse_proxy,main.reverse_proxy);
});
test('普通直连不出现在菜单，保留 127.0.0.1 和有明确地址的代理预设',async()=>{
 const ctx=host();
 ctx.chatCompletionSettings.chat_completion_source='openai';
 ctx.chatCompletionSettings.custom_url='http://127.0.0.1:18080/v1';
 ctx.extensionSettings.connectionManager.profiles.push({id:'direct',mode:'cc',api:'openai'});
 ctx.proxies=[{name:'None',url:''},{name:'中转',url:'https://r.example/v1',password:'relay'}];
 const all=sites(ctx);
 assert.deepEqual(all.map(v=>v.source),['custom','custom','openai','manual']);
 assert.match(all[1].name,/127.0.0.1:18080/);
 assert.equal((await siteBody(ctx,all[2])).reverse_proxy,'https://r.example/v1');
 assert.equal((await siteBody(ctx,all[2])).proxy_password,'relay');
 assert.throws(()=>chosenSite(ctx,'profile:direct'));
 ctx.chatCompletionSettings.custom_url='https://api.openai.com/v1';
 assert.equal(sites(ctx).some(item=>item.live),false);
});

test('酒馆两种适配器忽略中止时都能独立结束等待，主动取消不会被误报为超时',async t=>{
 const timer=setTimeout;
 t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>timer(fn,ms===90000?35:ms,...args));
 for(const service of ['ChatCompletionService','ConnectionManagerRequestService']){
   const ctx=host(),cfg={site:'profile:a',model:'unit'},payload={messages:[]};
   delete ctx.getRequestHeaders;
   let request;
   ctx[service]={sendRequest:(...args)=>{
     request=service==='ChatCompletionService'?args[2]:args[3].signal;
     return new Promise(()=>{});
   }};
   const ctl=new AbortController();
   await assert.rejects(tavernRequest(ctx,cfg,ctl.signal,payload),/等待副 API 超时（90 秒）/);
   assert.equal(request.aborted,true);
   const job=tavernRequest(ctx,cfg,ctl.signal,payload);
   await new Promise(done=>setImmediate(done));
   assert.equal(request.aborted,false);
   ctl.abort();await assert.rejects(job,{name:'AbortError'});
   assert.equal(request.aborted,true);
 }
});
