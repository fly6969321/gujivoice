import {editedRules,responseFormat} from './prompts.js';
import {apiRequest} from './deadline.js';
import {narration} from './casting.js';
import {sceneCue,bestLocal} from './fit.js';
import {fillScene,eventQuery} from './scene.js';
import {matchAsset,modelLabel,groupOf,assetPace,paceOf} from './assets.js';
import {attributes,locationHint} from './acoustics.js';
import {tavernRequest,rateLimited} from './sites.js';
// 全部定位按可见正文的 Unicode 字符计算。模型只提供句子锚点，不负责数字计数。
export const channels = {music:'纯音乐',ambient:'环境音',fx:'动作音'};
export const lengthOf = s=>Array.from(s).length;

// DrawGen appends its tag to mes and may later replace or remove it. Strip
// only drawing markers, retaining the rest of the raw text (including italics).
function withoutDrawings(s,omit,extra){
 const tag=typeof extra?.sdg_tag==='string'?extra.sdg_tag.trimEnd():'',env=extra?.sdg_env;
 if(tag&&s.trimEnd().endsWith(tag)){
   const i=s.trimEnd().length-tag.length;
   s=s.slice(0,i)+omit(s.slice(i));
 }
 if(typeof env==='string'&&/^[A-Za-z][\w-]*$/.test(env)){
   const start=s.lastIndexOf('<'+env);
   if(start>=0&&new RegExp('^<'+env+'\\s*>[\\s\\S]*</'+env+'\\s*>\\s*$').test(s.slice(start))){
     s=s.slice(0,start)+omit(s.slice(start));
   }
 }
 return s.replace(/image([#＃]{2,})(?![#＃])(?:(?!image[#＃]{2})[\s\S])*?\1/gi,omit)
   .replace(/<draw\s*>[\s\S]*?<\/draw\s*>/gi,omit);
}
export function storySource(msg){
 return withoutDrawings(String(msg?.mes??''),()=>'',msg?.extra).trimEnd();
}
// 阅读时保留被过滤片段的 UTF-16 占位，以便定位到原来的 DOM 文本节点。
export function clean(s,keepOffsets=false,filter,extra){
 const omit=t=>keepOffsets?'\0'.repeat(t.length):'';
 const filtered=String(s??'').replace(/<(think|thinking|analysis|details|script|style|statusbar|summary|memory|metadata|phone|jiji_phone|jijiphone)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,omit);
 const visible=withoutDrawings(filtered,omit,extra)
 .replace(/(!?)\[([^\]]*)\]\([^)]*\)/g,(m,pic,t)=>pic?omit(m):omit('[')+t+omit(m.slice(1+t.length)));
 // Match literal markers before stripping angle brackets and underscores,
 // but never allow a filter to expose the contents of a hidden block.
 const result=(filter?filter(visible):visible)
 .replace(/<br\s*\/?>|<\/p>/gi,m=>'\n'+omit(m.slice(1))).replace(/<[^>]+>/g,omit).replace(/[\u200b\ufeff*_\x60]/g,omit);
 return keepOffsets?result:result.trim();
}
export function story(lines) {
 let total=0;
 const rows=lines.map(s=>s.trim()).filter(Boolean).map((text,i)=>{
   const start=total; total+=lengthOf(text);
   return {line:i+1,start,end:total,text};
 });
 return {rows,total};
}
export function hash(input) {
 let x=2166136261,y=0x811ca9e9;
 for(let i=0;i<input.length;i++){
  x=Math.imul(x^input.charCodeAt(i),16777619);
  y=Math.imul(y^input.charCodeAt(input.length-i-1),0x5bd1e995);
 }
 return (x>>>0).toString(36)+'-'+(y>>>0).toString(36);
}
export const clamp=(val,lo,hi,def=lo)=>Number.isFinite(+val)?Math.min(hi,Math.max(lo,+val)):def;
export function queryText(s) {
 if(typeof s!=='string'||/[\/@:?#&<>{}]/.test(s))return '';
 return s.replace(/[^a-zA-Z0-9 -]/g,' ').replace(/\s+/g,' ').trim().slice(0,85);
}
const imagined=/(?:想起|回忆|记得|记忆里|那年|往日|曾经|梦里|梦见|忆起|脑海里|假如|要是|没等|不等|如果|要不然|仿佛|好像|打算|本想|准备|正要|差点|差一点|还没来得及|忘了|忘记|不曾|无意要|想要|不要|别去|以为)/u;
const negated=/(?:没(?:有)?|并未|从未|未曾|不再|不敢|没有听到|没听见|不肯|不想|拒绝|禁止|不许|不准|不必|不能|别|不)(?:再|去|能|肯|想|敢|曾|听见|听到|听清|发出|响起|传来|一点|一声|任何|半点|人|会|在|先|真的|轻轻|用力|直接|伸手|抬手|把|那扇|的|[了过着]){0,6}$/u;
function audible(prefix,phrase){
 const before=prefix.split(/[ ，,。！？!?；;：:…—]/u).at(-1);
 return !imagined.test(before)&&!negated.test(before)&&
  !/^(?:没(?:有)?|并未|想起|回忆|未曾|从未|不曾|仿佛|如果|假如|不要|别去|正要|准备|打算)/u.test(phrase);
}
function locate(row,spoken,word,kind,stop,occurrence){
 if(!word)return 0;
 let from=0,count=0,hits=[];
 for(;;){
   const pos=row.text.indexOf(word,from);
   if(pos<0)break;
   const real=spoken.slice(pos,pos+word.length);
   count++;
   if((!occurrence||count===occurrence)&&(kind==='music'||stop||(real.trim()&&audible(spoken.slice(0,pos),real))))hits.push(pos);
   from=pos+word.length;
 }
 // 两处仍都成立时，缺省放弃，避免把后面的动作配到前面。
 return hits.length===1?hits[0]:-1;
}
function performanceHints(id,text,pos){
 const phrase=text.slice(pos).split(/[。！？；，、,;!?]/u,1)[0];
 if(id==='walk'&&/远去|渐远|走远|远了|渐行渐远|离去|远离|渐渐消失|越来越远/.test(phrase))return {away:true};
 if(id!=='knock')return {};
 const m=phrase.match(/([一两二12])(?:下|声|次|记)/);
 if(!m)return {};
 return {seconds:/[一1]/.test(m[1])?.25:.67};
}
// The end phrase includes its final character. Store the exclusive boundary
// in the reader's code-point coordinates, never in UTF-16 or audio seconds.
export const sustained=c=>c.kind==='fx'&&Number.isInteger(c.until)&&c.until>c.at;
export function actionEnd(book,raw,at){
 const word=typeof raw.endWord==='string'?raw.endWord.trim():'';
 // A paragraph number alone isn't an action range.
 if(!word)return;
 const row=raw.endLine==null?book.rows.find(r=>r.end>at):book.rows[Number(raw.endLine)-1];
 if(!row||row.end<=at)return;
 const occurrence=Number(raw.endOccurrence);
 let from=0,count=0,until;
 for(;;){
   const pos=row.text.indexOf(word,from);
   if(pos<0)break;
   from=pos+word.length;
   count++;
   if(occurrence&&count!==occurrence)continue;
   const start=row.start+lengthOf(row.text.slice(0,pos));
   if(start<at)continue;
   if(until!=null)return;
   until=start+lengthOf(word);
 }
 return until;
}
export function parsePlan(raw,book,assets,online) {
 const body=typeof raw==='string'? JSON.parse(raw.slice(raw.indexOf('{'),raw.lastIndexOf('}')+1)):raw;
 if(!Array.isArray(body?.cues))throw Error('副 API 未返回音效列表');
 const cues=[], spoken=narration(book);
 let ignored=0;
 for(const c of body.cues){
   if(!c||!Object.hasOwn(channels,c.kind))continue;
   let r=book.rows[Number(c.line)-1];
   const word=String(c.word??'').trim();
   if(word&&!r?.text.includes(word)){
     const matches=book.rows.filter(v=>v.text.includes(word));
     r=matches.length===1?matches[0]:null;
   }
   if(!r || (!word&&c.kind==='fx'))continue;
   const asset=matchAsset(assets,c.kind,c.id);
   if(asset?.manual)continue;
   const stop=c.id==='stop'&&c.kind!=='fx';
   const term=online&&!stop?queryText(c.query||c.q):'';
   const q=asset?'':term;
   if(!stop&&!asset&&!q)continue;
   const pos=locate(r,spoken[r.line-1],word,c.kind,stop,Number(c.occurrence));
   if(pos<0){ignored++;continue}
   const at=r.start+lengthOf(r.text.slice(0,pos));
   if(cues.some(v=>v.at===at&&v.kind===c.kind&&(c.kind==='ambient'?(v.layer||1)===(Number(c.layer)===2?2:1):c.kind!=='fx'||v.id===(asset?.id||'net')&&v.q===q)))continue;
   const end=book.rows[Number(c.endLine)-1];
   const until=c.kind==='fx'?actionEnd(book,c,at):end&&end.end>at&&!stop?end.end:null;
   const pace=paceOf(c.pace);
   const cue={...((q||term)&&pace?{traits:pace}:{}),...locationHint(r.text.slice(Math.max(0,pos-10),pos+14),c.kind),...attributes(c),...(word?{anchorLength:lengthOf(word)}:{}),...(until?{until}:{}),kind:c.kind,id:stop?'stop':asset?.id||'net',at,line:r.line,q,...(asset&&term?{backup:term}:{}),pan:clamp(c.pan,-1,1,0)};
   if(sustained(cue)){
     // Its end is a character position. Waiting for the sound would freeze that clock.
     delete cue.wait;delete cue.delay;
   }else if(c.kind==='fx'){
     if(!cue.wait&&(c.endWord||c.endLine!=null))cue.endUnresolved=true;
     if(c.seconds>0&&Number.isFinite(+c.seconds))cue.seconds=+c.seconds;
     if(!cue.seconds)Object.assign(cue,performanceHints(c.id,r.text,pos));
   }
   cues.push(cue);
 }
 if(body.cues.length&&!cues.length&&!ignored)throw Error('没有匹配正文的音效，请检查模型输出');
 return cues.sort((a,b)=>a.at-b.at);
}
const actions=[
 [/(?:手机|手表|手环|电话)(?:又|忽然|突然|猛地|随即|接连|不停地?|一下子|嗡嗡地?|轻轻地?|微微|开始|在(?:口袋|桌上|手中|掌心|兜里)里?){0,4}[震振](?:动|响|了|颤)/,'phoneBuzz'],
 [/闷雷|雷声|雷鸣/,'thunder'],[/(?:敲|叩)(?:了敲|了叩|响了?|了?[一两二三几123]下)?(?:房|木|卧室)?门|(?:敲|叩)(?=了?[一两二三几123](?:下|声|次))(?<=门(?:板|上|边|框|扇|外|前|轻|地|用力|缓缓|指节|指尖){0,8}[敲叩])/,'knock'],
 [/反锁|落锁|门锁|拧动钥匙/,'lock'], [/(?:推|拉|打)开[了那扇这道木房间卧室大铁玻璃防盗前后家]{0,5}门|开门|门(?:就|忽然|突然|缓缓|自己|又|已经){0,3}开了/,'doorOpen_1'],
 [/(?:关|合|带)上[了那扇这道木房间卧室大铁玻璃防盗前后家]{0,5}门|关门|门关了|(?:把|将)(?:房|木|卧室)?门(?:轻轻|随手|缓缓|轻轻地)?(?:带|合|关)上/,'doorClose_1'],[/脚步声|走近|走了过来/,'walk'],
 [/翻(?:了|过|开)?(?:一|几|书)?页/,'bookFlip1'],[/翻开.{0,3}书/,'bookOpen'],[/衣料|衣服窸窣|披上外套/,'cloth1'],
 [/掀开.{0,2}被|扯过被|翻了个身/,'cloth2'],[/杯.{0,3}(?:落|搁|放|碰)|(?:放下|搁下).{0,4}杯/,'cup'],[/消息提示|手机.{0,4}响|叮咚/,'ping']
];
const rooms=[
 [/雨(?:已经|终于|渐渐|慢慢)?(?:停|歇)|雨过天晴/,'stop'],
 [/窗.{0,7}雨|雨.{0,7}窗|隔着.{0,4}雨/,'window'],
 [/下着雨|大雨|小雨|雨声|雨夜|落雨|雨滴|雨点|雨幕|下起了?雨/,'rain'],
 [/浪花|海浪|海边/,'waves'],[/壁炉|篝火/,'fire'],[/虫鸣|蟋蟀/,'crickets'],
 [/鸟鸣|鸟叫/,'birds'],[/树林|森林/,'forest'],[/咖啡馆|咖啡厅/,'town'],[/风声|寒风/,'wind']
];
function nextRoom(part,last){
 const rainy=last==='window'||last==='rain';
 if(!audible('',part)||imagined.test(part))return last;
 if(rainy && /走(?:到|上)街上|走出(?:了)?(?:门|屋|大楼)|踏进雨|冲进雨|走进雨|雨点.{0,6}伞面/.test(part))return 'rain';
 if(rainy && /走进(?:屋|房间|室内)|回到屋里|坐进车|钻进车|上了车|关上车窗/.test(part))return 'window';
 for(const [re,id] of rooms){
   const m=re.exec(part);
   if(!m||!audible(part.slice(0,m.index),m[0]))continue;
   if(id==='stop'&&!rainy)continue;
   if(id==='rain'&&last==='window'&&/^(?:雨声|雨滴|雨点|小雨|大雨)$/.test(m[0]))return last;
   return id;
 }
 return last;
}
const moods=[
 ['dusk',/离别|眼泪|痛苦|葬礼|哽咽|泪水|悲伤|哭泣|难过|忧伤|失落|告别|伤感|sad|farewell/i],
 ['mist',/紧张|悬疑|危险|恐惧|惊悚|诡异|追逐|杀意|不安|警觉|枪声|黑影|suspense|tense|thriller/i],
 ['lilac',/温柔|心动|暧昧|爱情|吻|告白|恋爱|浪漫|相拥|拥抱|脸红|柔情|romance|love|tender/i],
 ['sunday',/晴|早晨|阳光|欢快|开心|明媚|轻快|雀跃|笑出声|嬉笑|happy|sunny/i],
 ['still',/日常|安静|平静|轻柔|舒缓|平和|轻音乐|宁静|calm|peaceful/i]
];
const phoneBuzz=/(?:手机|电话|来电|手表|手环|消息|闹钟).{0,8}(?:[震振](?:动|了|响|颤)|嗡嗡)|(?:[震振]动|嗡嗡).{0,5}(?:手机|电话)|\b(?:(?:cell|smart)?phone|mobile|cell)[\s_-]+(?:\w+[\s_-]+){0,2}(?:vibrat\w*|buzz\w*)\b|\b(?:vibrat\w*|buzz\w*)[\s_-]+(?:cell|smart)?phone\b/i;
const sounds={
 phoneBuzz,
 knock:/敲门|叩门|knock/i,walk:/脚步|走路|footstep|walking/i,lock:/门锁|上锁|lock/i,
 doorOpen_1:/开门|推门|door.*open|open.*door/i,doorClose_1:/关门|摔门|door.*clos|clos.*door/i,
 thunder:/雷声|打雷|thunder/i,bookFlip1:/翻页|翻书|page.*turn/i,cup:/杯子|杯碟|茶杯|cup/i,
 ping:/消息|提示音|notification/i,cloth1:/衣料|衣服|cloth/i,cloth2:/被褥|被子|bedding/i,
 window:/窗.*雨|雨.*窗|window.*rain|rain.*window/i,rain:/雨|rain/i,waves:/海浪|浪声|waves|ocean/i,
 town:/咖啡|cafe|coffee/i,crickets:/虫鸣|蟋蟀|crickets/i,birds:/鸟叫|鸟鸣|birds/i,
 wind:/风声|寒风|wind\b/i,forest:/树林|森林|forest/i,fire:/篝火|壁炉|fireplace/i,
};
function localMatch(asset,id){
 const re=asset.kind==='music'?moods.find(v=>v[0]===id)?.[1]:sounds[id];
 return re?.test(asset.name)&&!(id==='rain'&&sounds.window.test(asset.name));
}
const packActions=[
 [/敲击键盘|敲着键盘|敲键盘|键盘声|键盘打字/,'键盘打字'],
 [/按下(?:了)?快门|快门声/,'拍照快门声'],[/切菜|切着菜/,'厨房 · 切菜'],
 [/心跳声/,'平稳的心跳声'],[/钟表滴答|时钟滴答|钟摆滴答/,'时钟滴答'],
 [/风铃(?:声|轻响|响了)/,'风铃'],[/救护车(?:呼啸)?驶过/,'救护车驶过'],
 [/马蹄声/,'马蹄声'],[/犬吠|狗叫声/,'犬吠 · 近处'],[/蛙鸣|青蛙叫/,'青蛙叫声']
];
const packRooms=[
 [/火车车厢|坐在火车上/,'火车车厢'],[/走进(?:了)?图书馆/,'安静图书馆'],
 [/走进(?:了)?酒吧/,'热闹酒吧'],[/走进(?:了)?超市/,'热闹超市'],
 [/走进(?:了)?餐厅/,'餐厅场景'],[/走进(?:了)?办公室/,'办公室场景'],
 [/走进(?:了)?游乐园/,'热闹游乐园'],[/走进(?:了)?教堂/,'教堂环境']
];
export function offline(book,previous={},assets=[]){
 const cues=[],spoken=narration(book),mine=assets.filter(i=>!i.manual&&!i.explicit);
 const extra=mine.filter(i=>i.preset);
 const byName=new Map(extra.map(i=>[i.name,i]));
 const byId=new Map(mine.map(i=>[i.id,i]));
 function add(row,id,idx=0){
   const kind=byId.get(id)?.kind||(moods.some(([key])=>key===id)?'music':actions.some(([,key])=>key===id)?'fx':'ambient');
   const at=row.start+lengthOf(row.text.slice(0,idx));
   const term=eventQuery(id);
   const local=byId.get(id)||bestLocal(sceneCue({kind,at,id:'net',q:term},row),mine.filter(i=>i.kind===kind&&localMatch(i,id)));
   if(!local&&id!=='stop')return;
   if(cues.some(c=>c.kind===kind&&c.at===at&&c.id===(local?.id||id)))return;
   cues.push({...locationHint(row.text.slice(Math.max(0,idx-9),idx+14),kind),line:row.line,kind,at,id:local?.id||id,...(local&&id!==local.id?{matched:id}:{}),q:'',pan:0,...performanceHints(id,row.text,idx)});
 }
 if(!book.total)return [];
 // 只在开场选底乐，避免用最后一句的反转给开头剧透。
 const opening=spoken.find(t=>t.trim())||'';
 if(!previous.music)add(book.rows[0],moods.find(([,re])=>re.test(opening))?.[0]||'still');
 let last=previous.ambient?.matched||previous.ambient?.id||'';
 for(const row of book.rows){
   const s=spoken[row.line-1].replace(/(?:^|[。！？])[^。！？]*?(?:从回忆(?:里|中)(?:醒|抽离|回过神)|从梦中醒来)/gu,v=>' '.repeat(v.length));
   for(const part of s.matchAll(/[^，。！？；,;!?：:…—]+/gu)){
     const t=part[0].trim();if(!t)continue;
     const base=part.index+part[0].indexOf(t);
     let ambient=nextRoom(t,last);
     if(extra.length&&ambient===last){
       for(const [re,name] of packRooms){
         const m=re.exec(t),item=byName.get(name);
         if(item&&m&&audible(t.slice(0,m.index),m[0])){ambient=item.id;break}
       }
       if(byId.get(last)?.preset&&ambient===last&&/走出|离开|回到家|回到房间/.test(t)&&audible('',t))ambient='stop';
     }
     if(ambient==='wind'&&/带着风声.{0,10}(?:跑|冲)|一阵风声/.test(t))ambient=last;
     if(ambient!==last){const n=cues.length;add(row,ambient,base);if(cues.length>n)last=ambient==='stop'?'':ambient}
     for(const [re,id] of actions){
       const m=re.exec(t);
       if(!m||!audible(t.slice(0,m.index),m[0]))continue;
       if(id==='ping'&&phoneBuzz.test(t))continue;
       if(id==='walk'&&/没(?:有)?(?:再)?响起|始终没|并未响起/.test(t.slice(m.index+m[0].length)))continue;
       add(row,id,base+m.index);
     }
     fillScene(cues,row,t,base,s,mine,audible);
     // Exact short Chinese action names also work without an API.
     for(const item of mine){
       if(item.kind!=='fx')continue;
       const word=item.name.replace(/^(?:音效|动作音|sfx|fx)[ _-]*/i,'').replace(/[\s_0-9-]+$/,'');
       if(!/^[\u3400-\u9fff]{2,12}$/u.test(word)||Object.values(sounds).some(re=>re.test(word)))continue;
       const i=t.indexOf(word);
       if(i<0||!audible(t.slice(0,i),word))continue;
       const at=row.start+lengthOf(row.text.slice(0,base+i));
       if(!cues.some(c=>c.kind==='fx'&&c.at===at))cues.push({line:row.line,kind:'fx',at,id:item.id,q:'',pan:0});
     }
     if(extra.length)for(const [re,name] of packActions){
       const m=re.exec(t),item=byName.get(name);
       if(!item||!m||!audible(t.slice(0,m.index),m[0]))continue;
       const at=row.start+lengthOf(row.text.slice(0,base+m.index));
       if(!cues.some(c=>c.kind==='fx'&&c.at===at))add(row,item.id,base+m.index);
     }
   }
 }
 return cues.sort((a,b)=>a.at-b.at);
}
export function completePlan(book,previous,assets,online,plan){
 // Only an explicitly disabled model uses the local library. An empty model
 // list means silence or continuity, never an invitation to invent new cues.
 if(plan==null)return offline(book,previous,assets);
 if(!online)return plan;
 return plan.map(c=>{
   const row=book.rows[c.line-1];
   if(c.id==='net')return sceneCue(c,row);
   if(!c.backup)return c;
   const alt=sceneCue({...c,id:'net',q:c.backup},row);
   return {...c,backup:alt.q,...(alt.traits?{traits:alt.traits}:{})};
 });
}
export function finalBeds(cues,base={},pos=Infinity){
 const result={...base};
 for(const c of cues)if(c.kind!=='fx'&&c.at<=pos){
   const key=c.kind==='ambient'&&c.layer===2?'ambient2':c.kind;
   if(c.id==='stop'||c.until!=null&&pos>=c.until)delete result[key];else result[key]=c;
 }
 return result;
}
export function endpoint(s,part){
 const u=new URL(s.trim());
 if((u.protocol!=='https:'&&!(u.protocol==='http:'&&['localhost','127.0.0.1','[::1]',location.hostname].includes(u.hostname)))||u.username||u.password||u.hash||u.search)
    throw Error('请填写 HTTPS 接口根地址，本机可用 HTTP');
 u.pathname=u.pathname.replace(/\/+(?:chat\/completions|models)\/?$|\/+$/g,'')+'/'+part;
 return u.href;
}
export async function request(cfg,signal,payload){
 if(cfg.site&&cfg.site!=='manual')return tavernRequest(globalThis.SillyTavern.getContext(),cfg,signal,payload);
 return apiRequest(signal,async attempt=>{
   const url=endpoint(cfg.base,payload?'chat/completions':'models');
   const job=fetch(url,{
    method:payload?'POST':'GET',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
    headers:{...(cfg.key?{Authorization:'Bearer '+cfg.key}:{}),...(payload?{'Content-Type':'application/json'}:{})},
    body:payload?JSON.stringify(payload):undefined,signal:attempt
   });
   cfg.onRequest?.('已调用手填中转，等待副 API 返回',new URL(url).host);
   const resp=await job;
   attempt.throwIfAborted();
   cfg.onRequest?.('中转响应 HTTP '+resp.status,new URL(url).host);
   if(!resp.ok)throw Error('副 API 返回 HTTP '+resp.status);
   return resp.json();
 },payload?'generate':'models');
}
export async function analyze(cfg,book,assets,previous,signal){
 const result=await requestPlan(cfg,book,assets,previous,signal);
 return parsePlan(result,book,assets,cfg.net);
}
// Short IDs belong to this request only. Playback, edits and saved plans always
// use the original IDs, including when two groups have identically named sounds.
function planLibrary(assets,previous){
 const ids=new Map();
 const metadata=item=>{
   const pace=assetPace(item);
   return {...(pace?{pace}:{}),...(item.kind==='fx'&&item.loop?{loop:true}:{})};
 };
 if(assets.length<8){
   const available=assets.map(item=>({kind:item.kind,name:modelLabel(item),id:item.id,...metadata(item)}));
   return {available,playing:previous,ids};
 }
 const groups=new Map(),short=new Map();
 const taken=new Set(assets.flatMap(a=>[a.id,a.name,...(a.keys||[])]));
 let serial=0;
 for(const item of assets){
   const {kind,name}=item,group=groupOf(item),key=JSON.stringify([kind,group]);
   if(!groups.has(key))groups.set(key,{kind,group,items:{}});
   let code;
   do{code=kind[0]+(++serial)}while(taken.has(code));
   ids.set(code,item);short.set(item.id,code);
   const meta=metadata(item);
   groups.get(key).items[code]=meta.pace||meta.loop?{name,...meta}:name;
 }
 const playing=Object.fromEntries(Object.entries(previous||{}).map(([k,c])=>
   [k,short.has(c?.id)?{...c,id:short.get(c.id)}:c]));
 return {available:[...groups.values()],playing,ids};
}
export async function requestPlan(cfg,book,assets,previous,signal,cast){
 assets=assets.filter(a=>!a.manual);
 const {available,playing,ids}=planLibrary(assets,previous);
 // Keep named assignments, aliases and NPC categories in their explicit form.
 const compact=cast?.speakers?.length>=12&&cast.speakers.every(v=>
   Object.keys(v).every(k=>['id','name','description'].includes(k)));
 const roles=compact?{...cast,speakers:Object.fromEntries(cast.speakers.map(
   ({id,name,description})=>[id,description?[name,description]:name]))}:cast;
 const paragraphs=book.rows.map(({line,text,start,italics})=>{
   if(!cast||!italics?.length)return {line,text};
   const chars=Array.from(text);
   return {line,text,italics:italics.map(span=>chars.slice(span.start-start,span.end-start).join('').trim())};
 });
 const prompt=editedRules(cfg.rules);
 const format=responseFormat({net:cfg.net,grouped:ids.size>0,cast,compact,italics:paragraphs.some(p=>p.italics?.length)});
 const system=prompt+'\n\n'+format;
 const user=JSON.stringify({available,playing,...(roles?{cast:roles}:{}),paragraphs});
 const res=await request(cfg,signal,{model:cfg.model,stream:false,messages:[{role:'system',content:system},{role:'user',content:user}]});
 if(cfg.onInput){
   const size=data=>data?lengthOf(JSON.stringify(data)):0;
   const tokens=res?.usage?.prompt_tokens??res?.usage?.input_tokens??res?.usageMetadata?.promptTokenCount;
   cfg.onInput('副 API 输入'+(Number.isFinite(tokens)?' '+tokens+' tokens':'')+
     ' · 分项字符数 · 配音提示词 '+lengthOf(prompt)+' · 返回格式 '+lengthOf(format)+
     ' · 素材 '+size(available)+'（'+assets.length+' 条） · 分角 '+size(roles)+' · 正文 '+size(paragraphs)+' · 延续 '+size(playing));
 }
 if(rateLimited(res?.error)||typeof res==='object'&&rateLimited(res))throw Error('副 API 返回 HTTP 429');
 let reply=res?.choices?.[0]?.message?.content??res?.choices?.[0]?.text??res?.content??res?.text??res?.message?.content??res?.message?.tool_plan??(typeof res==='string'?res:'');
 if(Array.isArray(reply))reply=reply.map(part=>typeof part==='string'?part:part?.text||'').join('');
 if(typeof reply!=='string'||!reply.trim())throw Error('副 API 未返回文本');
 reply=reply.replace(/<think>[\s\S]*?<\/think>/gi,'');
 if(!reply.includes('{')&&rateLimited(reply))throw Error('副 API 返回 HTTP 429');
 const result=JSON.parse(reply.slice(reply.indexOf('{'),reply.lastIndexOf('}')+1));
 if(rateLimited(result?.error))throw Error('副 API 返回 HTTP 429');
 if(ids.size&&Array.isArray(result?.cues))for(const cue of result.cues){
   const item=ids.get(cue?.id);
   if(item&&item.kind===cue.kind)cue.id=item.id;
 }
 return result;
}
