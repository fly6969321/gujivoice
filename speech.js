import {toneOf,fishCue} from './tone.js';
import {stock} from './voices.js';

export const providers={mimo:'小米 MiMo',doubao:'豆包 2.0',fish:'Fish Audio'};
export const doubao2='seed-tts-2.0',doubao3='doubao-seed-tts-3.0';
export const providerName=(provider,model)=>provider==='doubao'&&model===doubao3?'豆包 3.0':providers[provider];
export const legacyDoubaoVoice=id=>/_mars_bigtts\s*$/i.test(id);
export const fishFreeModel='s3-pro-free';
const endpoints={
 mimo:'https://api.xiaomimimo.com/v1/chat/completions',
 doubao:'https://openspeech.bytedance.com/api/v3/tts/unidirectional',
 fish:'https://api.fish.audio/v1/tts'
};
const docs={
 mimo:'https://mimo.mi.com/docs/zh-CN/api/audio/tts-post',
 doubao:'https://docs.volcengine.com/docs/doubao-voice/tone-list-3?lang=zh',
 doubao3:'https://docs.volcengine.com/docs/doubao-voice/voice-list-3-0-1?lang=zh'
};
export function parseList(provider,text,model){
 const names=new Map();
 if(provider==='doubao'){
   // Embedded Markdown escapes hyphens in a few public voice IDs.
   const table=text.replace(/[\u200b-\u200d\ufeff]/g,'').replace(/\\+-/g,'-');
   const v3=model===doubao3;
   for(const m of table.matchAll(/\|([^|\n]{1,48}?)\s*\|\s*((?:zh|en|multi)_(?:female|male)_[\w-]+_uranus_bigtts)\s*\|/g)){
     if(v3!==m[2].startsWith('multi_')||v3!==m[2].endsWith('_v3_uranus_bigtts'))continue;
     names.set(m[2],m[1].trim().replace(v3?/\s*3\.0$/:/\s*2\.0$/,''));
   }
 }else if(provider==='mimo'){
   // The default value can appear in its own row before the full list.
   for(const [section] of text.matchAll(/>mimo_default<\/code>(?:[^<]|<(?!\/li>)){0,2048}/g)){
     for(const m of section.matchAll(/>([a-zA-Z_\u3400-\u9fff]{1,32})<\/code>/g)){
       names.set(m[1],m[1]==='mimo_default'?'默认':m[1]);
     }
   }
 }
 if(!names.size)throw Error('未读到官方音色，已保留原列表');
 return [...names];
}
function request(url,options,config){
 if(!config.proxy)return fetch(url,options);
 // The optional SillyTavern proxy takes the complete, encoded target as one
 // path parameter. Its CSRF token must never be sent to a voice provider.
 const csrf=new Headers(config.headers?.()||{}).get('x-csrf-token');
 const headers={...options.headers,...(csrf?{'X-CSRF-Token':csrf}:{})};
 return fetch('/proxy/'+encodeURIComponent(url),{...options,headers,credentials:'same-origin'});
}
function cleanKey(raw){
 const key=String(raw||'').normalize('NFKC').trim().replace(/[\u200b-\u200f\ufeff]/g,'')
   .replace(/^(?:api[-_ ]?key|authorization|x-api-key)\s*[:=]\s*/i,'')
   .replace(/^bearer\s+/i,'').replace(/^["'“‘]|["'”’]$/g,'').trim();
 if(key&&!/^[!-~]+$/.test(key))throw Error('密钥含异常字符，请重新粘贴');
 return key;
}
export async function voiceList(provider,key,signal,config={}){
 const {page=1,scope='licensed',query=''}=config;
 const options={signal:AbortSignal.any([signal,AbortSignal.timeout(18000)]),credentials:'omit',referrerPolicy:'no-referrer'};
 if(provider!=='fish'){
   if(!Object.hasOwn(docs,provider))throw Error('未知配音服务');
   const doc=provider==='doubao'&&config.model===doubao3?'doubao3':provider;
   const res=await request(docs[doc],options,config);
   if(!res.ok)throw Error('无法更新，已保留原列表');
   return {items:parseList(provider,await res.text(),config.model)};
 }
 key=cleanKey(key);
 if(!key)throw Error('请先填写 Fish Audio API Key');
 const url=new URL('https://api.fish.audio/model');
 const params={page_size:'50',page_number:String(page),...(scope==='mine'?{self:'true'}:{language:'zh',sort_by:'score'}),
   ...(scope==='licensed'?{licensed:'true'}:{}),...(query.trim()?{title:query.trim()}:{})};
 url.search=new URLSearchParams(params);
 const res=await request(url,{...options,redirect:'error',headers:{Authorization:'Bearer '+key}},config);
 if(!res.ok)throw httpError(provider,res.status);
 const data=await res.json();
 if(!Array.isArray(data.items))throw Error('Fish 未返回音色列表');
 const items=data.items.flatMap(v=>{
   const id=v._id||v.id;
   return id&&(!v.state||v.state==='trained')?[[String(id),String(v.title||v.name||id)]]:[];
 });
 return {items,more:data.total!=null?data.total>page*50:data.items.length===50};
}
export function speechRequest({provider,key,voice,appId,model,tone},text){
 if(!Object.hasOwn(endpoints,provider))throw Error('请选择配音服务');
 key=cleanKey(key);
 if(!key)throw Error('请填写'+providerName(provider,model)+'密钥');
 if(!voice)throw Error('请选择'+providerName(provider,model)+'音色');
 if(!text?.trim())throw Error('朗读内容为空');
 const headers={'Content-Type':'application/json'};
 const style=toneOf(tone);
 const instruction=style?'请用'+style+'的语气自然地说这句话。':'';
 let data;
 if(provider==='mimo'){
   headers['api-key']=key;
   data={model:'mimo-v2.5-tts',messages:[{role:'assistant',content:text}],audio:{voice,format:'wav'},stream:false};
   if(instruction)data.messages.unshift({role:'user',content:instruction});
 }else if(provider==='doubao'&&model===doubao3){
   if(appId)throw Error('豆包 3.0 请使用 API Key');
   if(legacyDoubaoVoice(voice)||/^(zh|en)_.*_uranus_bigtts$/i.test(voice))throw Error('请重选豆包 3.0 音色');
   if(!voice.trim()||voice==='.'||voice==='..')throw Error('请检查豆包 3.0 音色 ID');
   const url='https://voice.cn-beijing.volces.com/api/v3/text-to-speech/'+encodeURIComponent(voice)+'/streaming';
   headers['X-Api-Key']=key;
   data={text,model_id:doubao3,output_format:{format:'mp3',sample_rate:24000}};
   if(style)data.voice_settings={instructions:[style]};
   return {url,headers,body:JSON.stringify(data)};
 }else if(provider==='doubao'){
   if(model&&model!==doubao2)throw Error('请选择豆包 2.0 或 3.0 模型');
   if(/_v3_uranus_bigtts$/i.test(voice))throw Error('请切换到豆包 3.0 或重选 2.0 音色');
   if(legacyDoubaoVoice(voice))throw Error('当前为豆包 1.0 音色，请在配音页重选 2.0 音色');
   if(appId){
     headers['X-Api-App-Key']=appId;
     headers['X-Api-Access-Key']=key;
   }else headers['X-Api-Key']=key;
   // The resource header selects the model for public voices, independently of auth.
   headers['X-Api-Resource-Id']=doubao2;
   headers['X-Api-Request-Id']=crypto.randomUUID?.()||'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{
     const r=crypto.getRandomValues(new Uint8Array(1))[0]&15;
     return (c==='x'?r:r&3|8).toString(16);
   });
   data={user:{uid:'guji'},req_params:{text,speaker:voice,audio_params:{format:'mp3',sample_rate:24000}}};
   if(instruction){
     data.req_params.additions=JSON.stringify({context_texts:[instruction]});
   }
 }else{
   headers.Authorization='Bearer '+key;
   headers.model=model||fishFreeModel;
   const cue=style&&(headers.model===fishFreeModel||/^s[23](?:\.1)?-pro$/.test(headers.model))?fishCue(style):'';
   data={text:cue?cue+' '+text:text,reference_id:voice,format:'mp3'};
 }
 return {url:endpoints[provider],headers,body:JSON.stringify(data)};
}
function httpError(provider,status,model){
 if(provider==='fish'&&model&&status===402){
   const hint=model===fishFreeModel?'请检查限免活动及账号权限':'余额不足，可在配音页选 '+fishFreeModel;
   return Error('Fish Audio · '+model+' · HTTP 402 · '+hint);
 }
 const hint=({400:'检查音色与请求参数',401:'检查密钥',402:'检查账户余额',403:'检查密钥与音色权限',429:'请求过多或额度不足'})[status];
 return Error(providerName(provider,model)+' HTTP '+status+(hint?' · '+hint:''));
}
function decodeBase64(str){
 const bytes=atob(str.replace(/^data:audio\/[^,]+,/,''));
 return Uint8Array.from(bytes,c=>c.charCodeAt(0));
}
export async function audioBytes(provider,res,model){
 if(!res.ok)throw httpError(provider,res.status,model);
 const type=res.headers.get('content-type')||'';
 if(/^audio\//i.test(type)||provider==='fish'&&!/json|^text\//i.test(type)){
   const buf=await res.arrayBuffer();
   if(!buf.byteLength)throw Error(providerName(provider,model)+' 返回空音频');
   return buf;
 }
 if(provider==='mimo'){
   const reply=await res.json(),data=reply.choices?.[0]?.message?.audio?.data;
   if(!data)throw Error('小米未返回音频，请检查语音模型和音色');
   return decodeBase64(data).buffer;
 }
 if(provider==='fish')throw Error('Fish 未返回音频，请检查模型和音色 ID');
 // Doubao returns independent base64 fragments. Padding can occur in every
 // fragment, so concatenate the decoded bytes, never the encoded strings.
 const chunks=[],v3=model===doubao3;
 let complete=false;
 for(const raw of (await res.text()).split(/\r?\n|(?<=\})\s*(?=\{)/)){
   const line=raw.trim().replace(/^data:\s*/,'');
   if(!line||line==='[DONE]'||/^(?:event|id|retry):|^:/.test(line))continue;
   let part;
   try{part=JSON.parse(line)}catch{throw Error('豆包音频流格式异常')}
   if(v3){
     if(part.event==='error'||part.error)throw Error('豆包 3.0 合成失败，请检查密钥、音色和模型权限');
     if(part.event==='final'){
       complete=part.reason==='TTS_STREAM_FINAL_REASON_CLOSED'&&part.is_final!==false;
       break;
     }
     if(part.event==='audio'){
       if(!part.audio)throw Error('豆包 3.0 音频片段为空');
       chunks.push(decodeBase64(part.audio));
     }
     continue;
   }
   if(part.code!=null&&![0,20000000].includes(Number(part.code))){
     throw Error('豆包返回 '+String(part.code).replace(/\D/g,'').slice(0,10)+'，请检查鉴权、额度及音色权限');
   }
   if(typeof part.data==='string'&&part.data)chunks.push(decodeBase64(part.data));
 }
 if(v3&&!complete)throw Error('豆包 3.0 音频流未完整返回');
 if(!chunks.length)throw Error('豆包未返回音频，请检查音色权限');
 const result=new Uint8Array(chunks.reduce((n,x)=>n+x.length,0));
 let at=0;
 for(const chunk of chunks){result.set(chunk,at);at+=chunk.length}
 return result.buffer;
}
export async function synthesize(config,text,signal=new AbortController().signal){
 const {url,headers,body}=speechRequest(config,text);
 const options={method:'POST',headers,body,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
   signal:AbortSignal.any([signal,AbortSignal.timeout(50000)])};
 try{
   let res;
   if(config.relay&&config.provider!=='fish'){
     if(config.provider==='doubao'&&config.model===doubao3)throw Error('豆包 3.0 请选择直连或酒馆内置代理');
     // Only used when explicitly selected by the user. The existing server
     // component implements Xiaomi and Doubao but does not accept arbitrary URLs.
     const auth=new Headers(config.headers?.()||{});
     auth.set('Content-Type','application/json');
     const {provider,appId,voice}=config;
     const tone=toneOf(config.tone);
     const payload={provider,appId,voice,key:cleanKey(config.key),resource:headers['X-Api-Resource-Id'],text,...(tone?{tone}:{})};
     res=await fetch('/api/plugins/jiji-music/speech',{...options,credentials:'same-origin',headers:auth,body:JSON.stringify(payload)});
     if(res.status===404)throw Error('未找到咕叽音乐服务端组件，请切换连接方式');
   }else res=await request(url,options,config);
   return await audioBytes(config.provider,res,headers.model||config.model);
 }catch(e){
   signal.throwIfAborted();
   if(e.name==='TypeError')throw Error(providerName(config.provider,config.model)+' 连接失败，请检查网络或在配音页切换连接方式');
   if(e.name==='TimeoutError')throw Error(providerName(config.provider,config.model)+' 合成超时');
   throw e;
 }
}
export {stock};
