import {validTraits} from './fit.js';
import {matchAsset} from './assets.js';
import {channels,clamp,lengthOf,queryText} from './score.js';
import {attributes,directions,rooms} from './acoustics.js';

function anchor(book,word,line,from=0){
 if(!word)throw Error('请填写触发词或字位');
 const hits=[];
 for(const r of book.rows){
   if(line&&r.line!==Number(line))continue;
   let index=-1;
   while((index=r.text.indexOf(word,index+1))>=0){
     const at=r.start+lengthOf(r.text.slice(0,index));
     if(at>=from)hits.push(at);
     if(hits.length>1)throw Error('「'+word+'」出现多次，请用更长的原句或直接填字位');
   }
 }
 if(!hits.length)throw Error('正文找不到「'+word+'」');
 return hits[0];
}
function literal(s=''){
 const value=s.trim().replace(/^\/(.*)\/[gimuys]*$/,'$1').replace(/^\^|\$$/g,'');
 if(/(?<!\\)[*+?()[\]{}|]/.test(value))throw Error('请用正文原词替换复杂正则');
 return value.replace(/\\([/^$.*+?()[\]{}|\\])/g,'$1');
}
const kindMap={music:'music',ambiance:'ambient',sfx:'fx',sfx_wait:'fx'};
function preset(value,table){
 const aliases={'正前方站立':'center','正前方':'center','路过（左→右）':'ltr','路过（右→左）':'rtl','大房间':'hall','小房间':'indoors','左侧':'left','右侧':'right'};
 return aliases[value]||Object.keys(table).find(k=>table[k]===value||k===value);
}
function readTags(raw,book){
 const list=[];
 for(const block of raw.matchAll(/<(Music|Ambiance|SFX_WAIT|SFX)>\s*([\s\S]*?)<\/\1>/gi)){
   const kind=kindMap[block[1].toLowerCase()];
   for(const line of block[2].matchAll(/\[([\s\S]*?)\]/g)){
     const fields=Object.create(null);
     for(const pair of line[1].split(/[,，]\s*(?=\w+\s*[:=])/)){
       const m=pair.match(/^\s*(\w+)\s*[:=]\s*(.*)$/s);
       if(m)fields[m[1].toLowerCase()]=m[2].trim();
     }
     const start=literal(fields.regex_start||fields.regex);
     const at=start?anchor(book,start):kind==='fx'?null:0;
     if(at===null)throw Error('动作音缺少触发原词');
     const end=literal(fields.regex_end);
     list.push({kind,id:fields.src,at,until:end?anchor(book,end,0,at+1):undefined,
       wait:block[1].toLowerCase()==='sfx_wait',spatial:preset(fields.spatial,directions),
       room:preset(fields.ir_description,rooms),gain:fields.volume===undefined?.8:Number(fields.volume)/100});
   }
 }
 if(!list.length)throw Error('未识别到 Music、Ambiance、SFX 或 SFX_WAIT 标签');
 return list;
}
export function normalizeCue(raw,book,assets,online){
 if(!raw||!Object.hasOwn(channels,raw.kind))throw Error('请检查声音分类');
 const {kind}=raw;
 const at=raw.at!=null?Number(raw.at):raw.word?anchor(book,String(raw.word),raw.line):kind!=='fx'?book.rows[Number(raw.line)-1]?.start:undefined;
 if(!Number.isInteger(at)||at<0||at>=book.total)throw Error('触发字位超出正文');
 const line=book.rows.find(r=>r.end>at).line;
 let id=raw.id;
 const stop=id==='stop'&&kind!=='fx',net=id==='net';
 const q=net?queryText(raw.q||raw.query):'';
 if(net&&(!online||!q))throw Error('请开启在线搜索并检查英文搜索词');
 if(!stop&&!net){
   const set=assets.filter(v=>v.kind===kind);
   const item=matchAsset(set,kind,id)||set.find(v=>v.name.split(' · ')[0]===id);
   if(!item)throw Error('素材库中没有匹配的「'+String(id||'未选素材')+'」');
   id=item.id;
 }
 const cue={kind,id,line,at,q,gain:clamp(raw.gain,0,1,.8),pan:clamp(raw.pan,-1,1,0),...attributes(raw)};
 if(Number.isInteger(raw.anchorLength)&&raw.anchorLength>0)cue.anchorLength=Math.min(raw.anchorLength,book.total-at);
 if(net&&validTraits(raw.traits))cue.traits=validTraits(raw.traits);
 if(!stop&&kind!=='fx'&&(raw.until!=null||raw.endLine!=null)){
   const until=raw.until!=null?Number(raw.until):book.rows[Number(raw.endLine)-1]?.end;
   if(!Number.isInteger(until)||until<=at||until>book.total)throw Error('结束位置应在触发位置之后，且不能超过本楼');
   cue.until=until;
 }
 if(kind==='fx'&&raw.seconds>0)cue.seconds=clamp(raw.seconds,.1,600);
 if(kind==='fx'&&raw.startSec!=null&&Number.isFinite(+raw.startSec)&&+raw.startSec>=0)cue.startSec=+raw.startSec;
 if(id==='knock'&&raw.seconds>0)cue.seconds=clamp(raw.seconds,.05,4);
 if(raw.away&&!cue.spatial)cue.spatial='away';
 if(raw.matched&&typeof raw.matched==='string')cue.matched=raw.matched;
 return cue;
}
export function readPlan(text,book,assets,online){
 const str=text.trim().replace(/^```(?:json|xml)?\s*|\s*```$/gi,'');
 const data=str.startsWith('<')?readTags(str,book):JSON.parse(str);
 const list=Array.isArray(data)?data:data?.cues;
 if(!Array.isArray(list))throw Error('请提供 cues 数组');
 return list.map(c=>normalizeCue(c,book,assets,online)).sort((a,b)=>a.at-b.at);
}
