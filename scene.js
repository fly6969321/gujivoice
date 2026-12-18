import {sceneCue,bestLocal,childrenHeard} from './fit.js';
import {locationHint} from './acoustics.js';

// Each action has a local description and a short public search phrase.
// Never build a search query from the user's story, character, or file name.
const events=[
 [/拍手声?|拍了?拍手|双手一拍|击掌/,'single clap',/拍手|击掌|single clap|solo clap/i,.85,.7],
 [/掌声|鼓起掌|鼓掌/,'applause',/掌声|鼓掌|applause/i,4,.6],
 [/欢呼(?:声)?/,'cheering',/欢呼|cheer/i,3.8,.52],
 [/叽叽喳喳|窃窃私语|交谈声|人声鼎沸|嘈杂的人声|七嘴八舌/,'crowd murmur',/人群杂音|交谈|窃窃私语|murmur|chatter/i,6,.31,{spatial:'far',filter:'soft'}],
 [/笑闹声|嬉闹声|嬉笑声|笑声渐远/,'crowd laughter',/笑声|笑闹|laughter/i,3,.36,{spatial:'far'}],
 [/(?:一群|一队|人群|排着|排成|孩子们).{0,18}(?:涌去|走去|走出|走过|涌出)|纷纷走出/,'group footsteps',/排队|多人.*脚步|group footsteps/i,4,.44],
 [/吱呀|吱嘎|嘎吱|吱吱作响|吱扭/,'door creak',/门.*(?:吱|嘎|咿|轴)|(?:吱呀|嘎吱).*门|door.*creak|creak.*door/i,3,.63],
 [/冷风.{0,5}(?:灌|吹|涌|扑)|寒气.{0,12}(?:漫|涌|钻|灌)|一股凉风/,'wind gust',/冷风|穿堂风|wind gust/i,5,.28],
 [/一阵风声(?![^，。]{0,8}(?:跑|冲))/,'wind gust',/穿堂风|风声|wind gust/i,2,.24],
 [/穿堂风|一阵(?:寒风|冷风|风)掠过|狂风掠过/,'wind gust',/穿堂风|阵风|wind gust/i,5,.37,{spatial:'rtl'}],
 [/冬风|北风呼啸/,'winter wind',/冬风|寒风|winter wind/i,5,.26],
 [/飞奔而出|跑了?出去|冲出(?:房|大|木)?门|跑步声|奔跑声|跑远|跑了?起来|奔向门口/,'running footsteps',/跑步|跑远.*脚步|脚步.*跑|running.*foot|foot.*running/i,5,.62,{spatial:'away'}],
 [/鞋底(?:敲|踩|踏|拍)|脚步.{0,6}回响|脚步声.{0,8}走廊/,'footsteps hallway',/脚步.*回声|走廊.*脚步|hallway/i,3,.4,{room:'hall',spatial:'away'}],
 [/让了?(?:半|一|两)步|退了?(?:半|一)步|挪了?半步/,'shoe scuff',/让步|退步|鞋底摩擦|scuff/i,1.3,.38],
 [/跑得太急|跑了?过来|飞奔而来|跑近/,'running footsteps',/跑近|奔来|跑步|running/i,2.4,.5,{spatial:'closer'}],
 [/脚下(?:一滑|打滑)|急刹住|猛地刹住|急停|鞋底打滑/,'shoe skid',/急停|鞋底打滑|skid/i,1,.46],
 [/(?:拍了?拍|轻拍).{0,7}(?:肩头|肩膀|肩上|肩背)/,'jacket pat',/拍肩|肩膀|jacket pat/i,1.3,.31],
 [/袖口(?:轻|微|缓缓)?(?:抬|擦|拂|动)|挽起袖子|卷起衣袖/,'cloth rustle',/袖口|衣料|cloth rustle/i,1,.32],
 [/(?:衣角|衣摆|下摆).{0,4}(?:拂|动|扬|飘)|拂动.{0,10}(?:下摆|衣角|衣摆)/,'coat rustle',/下摆|衣角|coat rustle/i,1.8,.34],
 [/(?:插|塞|放|伸|揣)(?:回|进|入|到)?.{0,5}(?:口袋|衣兜|裤兜)/,'hands pockets',/口袋|衣兜|pockets/i,2,.44],
 [/迈进|迈入|踏进|踏入|迈了?半步|跨进|跨过门槛|高跟鞋.{0,4}响/,'footsteps',/迈步|高跟鞋|普通脚步/i,1.6,.45],
 [/拉(?:开|上|下|好)(?:了)?.{0,6}拉链|拉链声/,'zipper',/拉链|zipper/i,1.1,.58],
 [/门铃(?:声|响)|按响.{0,3}门铃/,'door bell',/门铃|doorbell/i,2,.63],
 [/倒了?.{0,4}(?:杯水|杯茶|杯酒)|倒水声/,'pour water',/倒水|倒茶|pour/i,2.2,.44],
 [/玻璃.{0,3}(?:碎裂|破碎|摔碎)|玻璃碎了/,'glass breaking',/玻璃碎|glass break/i,2,.55],
 [/敲击键盘|敲着键盘|键盘声|键盘打字/,'keyboard typing',/键盘|typing/i,3,.44],
 [/心跳声|心脏怦怦/,'heartbeat',/心跳|heartbeat/i,4,.35]
];
const human={'cheering':'children cheering','crowd murmur':'children chatter','crowd laughter':'children laughing'};
const door=/开门|推门|吱呀|嘎吱|门轴|door.*(?:open|creak)|(?:open|creak).*door/i;
const queryById={
 knock:'door knock',doorOpen_1:'door open',doorClose_1:'door close',lock:'door lock',walk:'footsteps',thunder:'thunder',
 bookFlip1:'page turn',bookOpen:'opening book',cup:'cup table',cloth1:'cloth rustle',cloth2:'bed sheets',ping:'notification',
 rain:'rain',window:'rain window',waves:'waves',fire:'fireplace',wind:'wind',crickets:'crickets',birds:'birds',forest:'forest',town:'cafe ambience'
};
export const eventQuery=id=>queryById[id]||'';
const near=(a,b,width)=>a.line===b.line&&a.kind===b.kind&&Math.abs(a.at-b.at)<=width;
function matchesEvent(a,b,assets){
 if(!near(a,b,9))return false;
 if(a.kind!=='fx')return (a.layer||1)===(b.layer||1);
 if(a.id===b.id&&(a.id!=='net'||a.q===b.q))return true;
 const name=c=>c.q||assets.find(v=>v.id===c.id)?.name||'';
 const x=name(a),y=name(b);
 if((/single clap|拍手/i.test(x)&&/applause|鼓掌/i.test(y)||/single clap|拍手/i.test(y)&&/applause|鼓掌/i.test(x))&&a.at!==b.at)return false;
 return Math.abs(a.at-b.at)<=1||[door,/脚步|迈步|footstep|走路/i,/衣料|袖口|衣角|下摆|rustle/i,/交谈|杂音|chat|murmur/i,/拍手|鼓掌|掌声|clap|applause/i,/欢呼|cheer/i].some(re=>re.test(x)&&re.test(y));
}
export function fillScene(cues,row,part,base,visible,mine,online,audible){
 for(const [pattern,term,re,seconds,gain,attrs] of events){
   const hit=pattern.exec(part);
   if(!hit||!audible(part.slice(0,hit.index),hit[0])||!visibleEvent(part,hit))continue;
   const context=visible.slice(Math.max(0,base+hit.index-23),base+hit.index+17);
   if(term==='door creak'&&!/门/.test(context))continue;
   const child=Object.hasOwn(human,term)&&childrenHeard(visible.slice(Math.max(0,base+hit.index-35),base+hit.index+38),part);
   const q=child?human[term]:term;
   const candidates=mine.filter(v=>v.kind==='fx'&&re.test(v.name)&&
     (child||!Object.hasOwn(human,term)||!/孩子|孩童|儿童|kids|children/i.test(v.name)));
   const at=row.start+Array.from(row.text.slice(0,base+hit.index)).length;
   const intent=sceneCue({id:'net',kind:'fx',q,at,...attrs},row);
   const sleeve=context.includes('袖口')&&candidates.find(v=>v.name.includes('袖口'));
   const local=sleeve||bestLocal(intent,candidates);
   if(!local&&!online)continue;
   const cue={kind:'fx',line:row.line,at,id:local?.id||'net',q:local?'':q,...(local&&online?{backup:q}:{}),seconds,gain,pan:0,
     ...attrs,...locationHint(context,'fx')};
   if(term==='crowd murmur'&&/围着|围在|身边|身旁|耳边/.test(part))cue.spatial='near';
   const prior=cues.find(v=>matchesEvent(v,cue,mine));
   if(!prior)cues.push(cue);
   else if(term==='door creak'&&local&&/门|door/i.test(prior.q||mine.find(a=>a.id===prior.id)?.name||''))Object.assign(prior,cue);
 }
}
function visibleEvent(part,hit){
 const prefix=part.slice(0,hit.index);
 return !/(?:没有|并未|险些|刚要|还未|没听到|没听见|就要).{0,8}$/.test(prefix)&&
  !/^(?:并未|始终没|没有|没再|未曾|没有再)(?:响|发|出现|传)/.test(part.slice(hit.index+hit[0].length));
}
export function combinePlan(plan,suggestions,assets){
 const result=plan.slice();
 for(const cue of suggestions){
   if(cue.id==='stop'||cue.kind==='music')continue;
   if(cue.kind==='ambient'&&plan.some(v=>v.kind==='ambient'&&(v.layer||1)===(cue.layer||1)))continue;
   const prior=result.find(v=>matchesEvent(v,cue,assets));
   if(!prior)result.push(cue);
   else if(prior.id==='net'&&cue.id==='net'&&prior.q===cue.q){
     // Preserve model timing and gain. Only supply missing scene details.
     const patch={};
     for(const key of ['traits','room','spatial','filter','seconds']){
       if(prior[key]==null&&cue[key]!=null)patch[key]=cue[key];
     }
     if(Object.keys(patch).length)result[result.indexOf(prior)]={...prior,...patch};
   }
 }
 return result.sort((a,b)=>a.at-b.at);
}
