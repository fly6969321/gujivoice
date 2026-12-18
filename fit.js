import {paceOf,assetPace} from './assets.js';
// Story text stays here. Only fixed search phrases and the original API query
// can go to a provider. Traits are used locally for ranking and cache identity.
const kids=/孩子|孩童|儿童|小朋友|小孩|小学生|幼儿|小男孩|小女孩/;
export const childrenHeard=(context,action)=>kids.test(context)&&!/成年人|成人|大人|家长|观众|球迷|同事/.test(action);
const footsteps=/\b(?:footsteps?|footfalls?|steps?|walking|running|sneakers?|heels?|shoe scuff|shoe skid)\b/i;
const people=/\b(?:cheer\w*|chatt\w*|crowd|murmur|talking|walla|laughter|laughing|babble)\b/i;
const clap=/\b(?:claps?|clapping|applause|handclaps?)\b/i;
const surfaces=[
 ['wood',/木(?:质|制|头|板|地板|门|楼梯|桌|桥)|原木/ ,/\b(?:wood|wooden|hardwood|parquet|timber)\b|木质|木板|木地板|木门/],
 ['hard',/水泥|石板|瓷砖|地砖|大理石|混凝土|柏油/ ,/\b(?:hard|stone|marble|pavement|cement|concrete|asphalt|tiles?|tiled)\b|水泥|石板|瓷砖|地砖|大理石/],
 ['metal',/铁(?:门|板|梯)|钢(?:板|门)|金属/,/\b(?:iron|metal|steel|metallic)\b|金属|铁门/],
 ['soft',/地毯|软垫/,/\b(?:rug|carpet\w*)\b|地毯/],
 ['snow',/积雪|雪地|雪上/,/\bsnow\w*\b|雪地/],
 ['gravel',/碎石|砂砾|沙砾|砂石/,/\b(?:gravel|pebbles)\b|碎石|沙砾/],
 ['grass',/草地|草坪|草丛/,/\bgrass\w*\b|草地/],
 ['sand',/沙滩|沙地/,/\b(?:sand|beach)\b|沙滩/]
];
const traits=new Set(['fast','normal','slow','indoor','hall','outdoor','group','gentle','near','far','heels','run','sneakers','single',...surfaces.map(([s])=>s)]);
export function validTraits(str){
 return [...new Set(String(str||'').split(' ').filter(s=>traits.has(s)))].sort().join(' ');
}
export function soundKey(c){
 return c.kind+'|'+c.q+(c.traits?'|'+c.traits:'');
}
export function sceneCue(c,row){
 if(c.id!=='net'||!c.q||!row||c.kind==='music')return c;
 // at is a code point offset. Scope the action to its own clause so the
 // next action (e.g. a cheering audience) cannot change who made this sound.
 const pos=c.at-row.start,chars=Array.from(row.text);
 const before=chars.slice(Math.max(0,pos-36),pos).join(''),after=chars.slice(pos,pos+40).join('');
 const stop=/[。！？；，,;!?\n]/u;
 const action=before.split(stop).pop().slice(-16)+after.split(stop)[0].slice(0,21);
 const around=before+after;
 const pace=paceOf(c.traits)||paceOf(c.q)||paceOf(action);
 const hints=pace?[pace]:[];
 const out={...c};
 let q=c.q.toLowerCase().replace(/-/g,' ');
 if(clap.test(q)){
   const group=/众人|大家|人群|全场|纷纷|齐声|一齐|观众|雷动|一片掌声|响起.{0,3}掌声/.test(action);
   const repeated=/连拍|接连|连着|连续|[两二三几数多\d]下|拍了拍|不停/.test(action);
   if(group)q='applause';
   else if(repeated)q='hand claps';
   else if(/拍手|拍.{0,5}(?:下|记|次)手|击掌|双手一拍|拍响.{0,3}手|一[声记下].{0,4}掌声/.test(action))q='single clap';
 }
 if(people.test(q)&&childrenHeard(around,action)){
   if(/cheer/.test(q)||(!/chatt|murmur|laugh/.test(q)&&/欢呼/.test(action)))q='children cheering';
   else if(/laugh|笑声|嬉笑/.test(q+action))q='children laughing';
   else if(/chatt|murmur|talk|babble|walla|私语|交谈|叽叽喳喳/.test(q+action))q='children chatter';
 }
 const step=footsteps.test(q);
 // Carry the landing surface across a comma only when the next clause
 // describes those same shoes, rather than a different action or door.
 const landing=step?after.match(/^[^。！？；，,;!?]{0,14}[，,]((?:鞋底|脚下|脚步|踩在|踏在)[^。！？；，,;!?]{0,15})/u)?.[1]||'':'';
 if(step){
   if(/跑|冲刺|飞奔|奔跑|狂奔/.test(action)||/\b(?:run|running|sprint)\b/.test(q)){
     hints.push('run');
     if(/^(?:walking|footsteps?|running|steps|footsteps hallway)$/.test(q))q='running footsteps';
   }
   if(/一窝蜂|几个人|两人|成群|一群|纷纷|一队|孩子们|众人/.test(action)||/group/.test(q))hints.push('group');
   if(/高跟鞋|细跟鞋/.test(action)||/heels/.test(q))hints.push('heels');
   if(/运动鞋|球鞋|帆布鞋/.test(action))hints.push('sneakers');
   if(/让了?半步|挪了?半步|退了?半步/.test(action))q='shoe scuff';
   else if(/迈了?[一半]步|迈进.{0,6}半步/.test(action))hints.push('single');
 }
 if(/\b(?:door|hinge)\b/.test(q)&&!/knock|bell|lock/.test(q)&&/门/.test(action)){
   if(/吱呀|吱嘎|嘎吱|咿呀|门轴/.test(action))q='door creak';
   else if(/摔上|摔门|甩上/.test(action))q='door slam';
   else if(/关上|关门|合上|掩上/.test(action))q='door close';
   else if(/推开|开门|拉开/.test(action))q='door open';
 }
 if(step||/\b(?:door|hinge|knock|table)\b/.test(q)){
   const surface=surfaces.find(([,re,en])=>re.test(action+landing)||en.test(q));
   if(surface)hints.push(surface[0]);
 }
 if(/走廊|长廊|楼道|回廊/.test(action)||c.room==='hall')hints.push('hall');
 else if(/户外|室外|街上|操场|花园/.test(action)||c.room==='outside')hints.push('outdoor');
 else if(/教室|室内|房间|排练室|屋内|大厅|客厅|卧室/.test(around)||c.room==='indoors')hints.push('indoor');
 if(/轻轻|轻柔|微微|细碎|轻声|细微|轻缓|轻响|微风|轻风|轻拂|穿堂风|衣袖|袖口/.test(action))hints.push('gentle');
 if(c.spatial==='far'||/远处|渐远|尽头/.test(action))hints.push('far');
 else if(c.spatial==='near'||/耳边|身旁|近处/.test(action))hints.push('near');
 if(q!==c.q.toLowerCase().replace(/-/g,' '))out.q=q;
 if(hints.length)out.traits=validTraits(hints.join(' '));
 return out;
}

const normalize=s=>String(s||'').toLowerCase().replace(/[_-]+/g,' ');
const crowd=/\b(?:crowds?|audience|stadium|concert|spectators?|ovation|group|arena|rally|fans)\b|观众|人群|集体|群体|多人|全场/;
const solo=/\b(?:solo|single|isolated|one (?:person|hand|clap)|individual)\b|单人|单次|一声/;
const youth=/\b(?:kids?|child(?:ren)?|boys?|girls?|pupils?|kindergarten|schoolchildren)\b|儿童|孩子|小孩|童声/;
const running=/\b(?:run|runs|running|jog\w*|sprint\w*)\b|奔跑|跑步|跑近|跑远/;
const heels=/\b(?:high heels?|heels?|stiletto\w*)\b|高跟/;
const room=/\b(?:room|indoors?|interior|inside|classroom|hallway|hall|corridor|school|stairway)\b|室内|走廊|楼道|教室/;
const outside=/\b(?:outdoors?|exterior|outside|street|park|forest|playground)\b|户外|室外|操场/;
const sport=/\b(?:sports?|stadium|arena|football|soccer|match|rally|concert|fans)\b|球场|球赛|体育场/;
const soft=/\b(?:soft\w*|quiet\w*|gentle|gently|subtle|light|delicate|calm|breeze)\b|轻柔|轻声|轻微|微风/;
const heavy=/\b(?:storm\w*|thunder\w*|hurricane|violent|heavy|loud|howl\w*|strong|aggressive|slams?|slamming)\b|狂风|暴风|猛烈|用力|摔门/;
const beats=/\b(?:808|909|drum\w*|snare|beats?|synth\w*|techno|hip hop|bpm|remix|percussion)\b|电子鼓|鼓点/;
export const oneClap=q=>/\b(?:single|solo|one|isolated) (?:hand ?)?clap\b/i.test(q);

// Rank descriptive metadata against the ORIGINAL intent, including after a
// broader fallback search. Reject only explicit conflicts. Missing labels
// are neutral, since many usable field recordings have very short titles.
export function fitScore(c,item){
 const q=normalize(c.q),title=normalize(item.name);
 const words=title+' '+normalize(item.tags);
 const labels=new Set(c.traits?.split(' ')),has=t=>labels.has(t);
 let n=0;
 const pace=paceOf(c.traits)||paceOf(q),candidate=assetPace(item)||paceOf(item.tags);
 if(pace&&candidate)n+=pace===candidate?9:pace==='normal'||candidate==='normal'?-3:-12;
 if(c.kind==='music'){
   if(/\bpiano\b/.test(q)){
     if(/\bpiano\b|钢琴/.test(words))n+=5;
     if(/\b(?:solo piano|piano solo)\b|钢琴独奏/.test(words))n+=6;
     if(!/guitar|band|drum/.test(q)&&/\b(?:guitar|band|drums?)\b/.test(title))n-=5;
   }
   if(/soft|gentle|calm|tender/.test(q))n+=(soft.test(words)?5:0)-(beats.test(words)||heavy.test(words)?12:0);
   return n;
 }
 if(clap.test(q)){
   const one=oneClap(q),many=/applause|crowd|audience/.test(q);
   if(!many){
     if(crowd.test(title)||beats.test(title)||/\b(?:thunderclap|thunder|trap|rain|slate|clapperboard)\b/.test(title))return -Infinity;
     if(/applause|掌声|鼓掌/.test(title)&&!solo.test(title))return -Infinity;
     if(solo.test(title))n+=10;
     if(crowd.test(words)||beats.test(words))n-=12;
     if(one&&item.duration>0&&item.duration<1.5)n+=3;
     if(/clapping|claps/.test(title))n+=one?-3:4;
   }else{
     if(solo.test(title)&&!crowd.test(title))return -Infinity;
     if(crowd.test(words))n+=8;
   }
 }
 if(people.test(q)){
   if(youth.test(q)){
     if(!youth.test(words)&&/\b(?:adults?|men|women|bar|pub)\b|成人/.test(title))return -Infinity;
     n+=youth.test(words)?8:-6;
   }
   if(!sport.test(q)&&sport.test(words))n-=15;
   if(/cheer/.test(q))n+=/cheer|yay|hooray|欢呼/.test(title)?6:-4;
   if(!/shout|scream|yell/.test(q)&&/scream|shout|yell|尖叫/.test(title))n-=7;
   if(/chatt|murmur|walla|babble/.test(q)){
     if(/murmur|babble|walla|indistinct|unintelligible|muffled|人群杂音|低语/.test(words))n+=8;
     if(/scream|yell|shout|cheering|sung|尖叫|欢呼/.test(title))n-=12;
   }
   if(/\b(?:english|russian|german|french|spanish|italian|intelligible|dialog|chanting)\b/.test(words))n-=14;
 }
 if(footsteps.test(q)){
   const run=has('run')||running.test(q);
   if(!has('heels')&&!heels.test(q)&&heels.test(title))n-=13;
   if(has('heels')&&heels.test(words))n+=12;
   if(has('sneakers')&&/sneaker|trainer|运动鞋/.test(words))n+=8;
   if(running.test(words))n+=run?9:-6;
   else if(run&&/\bwalk\w*\b|走路|慢走/.test(title))n-=9;
   if(crowd.test(words))n+=has('group')?6:-6;
   if(has('single')&&solo.test(words))n+=8;
   if(/scuff/.test(q)){
     if(/skid|brake|急停|打滑/.test(title)&&!/scuff/.test(title))return -Infinity;
     if(/scuff|scrape|shuffle|friction|摩擦|挪步/.test(words))n+=9;
   }
   if(/skid/.test(q)&&/skid|screech|squeak|急停/.test(words))n+=9;
 }
 if(footsteps.test(q)||/\b(?:door|hinge|table|knock)\b/.test(q)){
   const surface=surfaces.find(([id,,re])=>has(id)||re.test(q));
   if(surface){
     if(surface[2].test(words))n+=surface[2].test(title)?13:8;
     else if(surfaces.some(([, ,re])=>re.test(title)))return -Infinity;
   }
 }
 if(/\b(?:door|hinge)\b/.test(q)){
   if(!/car|vehicle|train|garage|elevator/.test(q)&&/\b(?:car|vehicle|train|garage|elevator|refrigerator)\b|车门|电梯/.test(title))return -Infinity;
   if(!/bell|lock|knock/.test(q)&&/door ?bell|knock|门铃|敲门/.test(title))return -Infinity;
   if(/knock/.test(q)&&/door ?bell|门铃/.test(title)&&!/knock|敲门/.test(title))return -Infinity;
   if(/bell/.test(q)&&/knock|敲门/.test(title)&&!/bell|门铃/.test(title))return -Infinity;
   if(/creak|squeak/.test(q))n+=/creak|squeak|hinge|吱呀|嘎吱|门轴/.test(words)?8:-7;
   if(!/slam/.test(q)&&/slam|摔门/.test(title))n-=15;
   const opens=/\bopen\w*\b|开门|推门/.test(title),closes=/\b(?:clos\w*|shut\w*)\b|关门/.test(title);
   if((/open/.test(q)&&closes&&!opens)||(/clos|shut/.test(q)&&opens&&!closes))return -Infinity;
 }
 if(/(?:cloth|fabric|coat|jacket|pockets?|sleeve)/.test(q)&&!q.includes('zipper')){
   if(/\b(?:zipper|velcro|keys|coins|paper|leaves|plastic bag)\b|拉链|钥匙|硬币|塑料袋/.test(title))return -Infinity;
   if(/cloth|jacket|fabric|sleeve|coat|衣料|衣袖|衣服/.test(words))n+=5;
 }
 if(/\b(?:glass|cup|mug)\b/.test(q)){
   const fragile=/break\w*|shatter\w*|smash\w*|破碎|碎裂/;
   if(!fragile.test(q)&&fragile.test(title))return -Infinity;
   if(fragile.test(q)&&fragile.test(words))n+=8;
   if(/clink|toast/.test(q)&&/clink|toast|碰杯/.test(words))n+=7;
   if(/table|put down|set down/.test(q)&&/table|desk|put down|set down|桌面|放下/.test(words))n+=8;
 }
 if(/notification|message alert/.test(q)&&!/alarm|siren/.test(q)){
   if(/alarm|siren|ringtone|emergency|警报|闹铃|来电/.test(title))n-=14;
   if(/message|sms|notification|提示音|消息/.test(words))n+=6;
 }
 if(/\brain(?:fall)?\b/.test(q)){
   if(!heavy.test(q)&&heavy.test(words))n-=10;
   if(/window/.test(q)&&/window|glass|窗/.test(words))n+=7;
 }
 if(/\bwind\b/.test(q)&&!heavy.test(q)){
   if(/\b(?:wind chimes?|turbine|flute|microphone noise)\b|风铃/.test(title))return -Infinity;
   if(heavy.test(words))n-=9;
 }
 if(has('gentle')||soft.test(q))n+=(soft.test(words)?6:0)-(heavy.test(words)?11:0);
 if(has('hall')||has('indoor'))n+=(room.test(words)?5:0)-(outside.test(words)?6:0);
 if(has('hall')&&/hallway|corridor|stairway|走廊|楼道/.test(words))n+=5;
 if(has('outdoor'))n+=(outside.test(words)?5:0)-(room.test(words)?6:0);
 if(/\b(?:far|distant|distance|background)\b|远处|远景/.test(words))n+=has('far')?5:has('near')?-6:0;
 return n;
}
export function bestLocal(c,list){
 let best,top=-Infinity;
 for(const item of list){
   const score=fitScore(c,item);
   if(score>top){top=score;best=item}
 }
 return best;
}
