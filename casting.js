// The model can only point at text from this floor and voices offered to it.
// All stored ranges use the same Unicode character positions as the reader.
import {toneOf} from './tone.js';
const pairs={'“':'”','「':'」','『':'』','‘':'’','"':'"'};
const noises=/^(?:吱呀|吱嘎|嘎吱|吱扭|咔哒|咔嚓|咯吱|哐当|叮咚|砰|啪|咚咚|叮|哗啦|嗒嗒|哒哒)$/;
function effect(before,word,after){
 return noises.test(word)&&!/(?:喊|说|读|学|模仿|念|叫道|道)[：:]?$/.test(before)&&
   (/^(?:地|的)?(?:一声|几声|两声|一下|作响|响|声|地响)/.test(after)||/(?:发出|传来|响起|听见|只听|听到|门锁|木门|门轴|窗户|抽屉).{0,5}$/.test(before));
}
const actual=s=>s.trim().replace(/^[“「『‘"]|[”」』’"]$/gu,'').trim();
export function quoteRanges(book){
 const ranges=[],stack=[];
 let turn=0;
 for(const row of book.rows){
   const chars=Array.from(row.text);
   let from=0,number=0;
   const add=end=>{
     if(end>from)ranges.push({line:row.line,quote:++number,turn,start:row.start+from,end:row.start+end});
   };
   for(let i=0;i<chars.length;i++){
     const ch=chars[i];
     // Long quotations can repeat the opening mark at the start of each
     // paragraph. Only the last paragraph closes the original speech turn.
     if(i===0&&stack.length===1&&pairs[ch]===stack[0]&&ch!==stack[0])continue;
     if(stack.length&&ch===stack.at(-1)){
       stack.pop();
       if(!stack.length)add(i+1);
     }else if(Object.hasOwn(pairs,ch)){
       if(!stack.length){
         const end=chars.indexOf(pairs[ch],i+1);
         if(end>i&&end-i<7&&effect(chars.slice(Math.max(0,i-12),i).join(''),chars.slice(i+1,end).join(''),chars.slice(end+1,end+8).join(''))){
           i=end;continue;
         }
         from=i;turn++;
       }
       stack.push(pairs[ch]);
     }
   }
   if(stack.length)add(chars.length);
 }
 return ranges;
}
// Preserve the original quote numbering. A thought can be italic, quoted,
// or both, but must occupy just one span on the reading clock.
const thoughtCue=/(?:心想|心里想|心中想|心道|暗想|暗道|暗自想|心里嘀咕|心中默念|内心(?:独白|OS)?|心声)(?:道|着)?[，,：:]?$/i;
function speechRanges(book,entries=[]){
 const ranges=quoteRanges(book);
 for(const row of book.rows){
   if(!row.italics?.length)continue;
   const chars=Array.from(row.text);
   for(const [i,span] of row.italics.entries()){
     const italic=i+1;
     let {start,end}=span;
     while(start<end&&/\s/.test(chars[start-row.start]))start++;
     while(end>start&&/\s/.test(chars[end-row.start-1]))end--;
     if(start===end)continue;
     const before=chars.slice(0,start-row.start).join('').trimEnd();
     const after=chars.slice(end-row.start).join('').trimStart();
     const text=chars.slice(start-row.start,end-row.start).join('');
     const entry=entries.find(e=>Number(e?.line)===row.line&&Number(e?.italic)===italic);
     const overlaps=ranges.filter(r=>r.start<end&&r.end>start);
     if(overlaps.length){
       const first=overlaps[0],quoted=chars.slice(first.start-row.start,first.end-row.start).join('');
       if(actual(quoted)===actual(text)){
         Object.assign(first,{italic,inner:true});
         continue;
       }
       // A thought may itself quote someone. Only consume an entire
       // nested quotation, never split a spoken line at an emphasis tag.
       if(!entry||entry.speaker==='narrator'||entry.inner===false||
          overlaps.some(r=>r.start<start||r.end>end))continue;
       for(const part of overlaps)ranges.splice(ranges.indexOf(part),1);
     }
     // An emphasized word inside a sentence is not a new speaker.
     const standalone=(!before||/[。！？!?…：:；;”」』]$/.test(before))&&
       (!after||/[。！？!?…；;]$/.test(text)||/^[。！？!?…；;“「『]/.test(after));
     if(!standalone&&!thoughtCue.test(before)&&!entry)continue;
     ranges.push({line:row.line,start,end,italic,inner:true});
   }
 }
 return ranges.sort((a,b)=>a.start-b.start);
}
const label=value=>typeof value==='string'?value.trim():'';
const names=s=>label(s).split(/[、,，/；;|\n]/).map(v=>v.trim()).filter(Boolean);
// Only an explicit NPC suffix turns a role field into a category. A literal
// name or title (e.g. 老管家) must still work for local speaker attribution.
function npcType(value,explicitField=false){
 const text=label(value).normalize('NFKC').replace(/\s+/g,'');
 const hit=text.match(/^(?:(年长|老年|年迈|中年|成年|年轻|青年|少年|儿童)的?)?([男女])性?(npc)?$/i);
 if(!hit||(!explicitField&&!hit[3]))return '';
 const age=hit[1]||'';
 return ({青年:'年轻',老年:'年长',年迈:'年长'}[age]||age)+hit[2]+'NPC';
}
export function classifySpeaker(speaker){
 if(!speaker.characters||speaker.npcTypes)return speaker;
 const aliases=[],types=new Set();
 for(const name of names(speaker.characters)){
   const type=npcType(name);
   if(type)types.add(type);
   else aliases.push(name);
 }
 if(!types.size)return speaker;
 const {characters,...rest}=speaker;
 return {...rest,...(aliases.length?{characters:aliases.join('、')}:{}),npcTypes:[...types]};
}
function unique(list,fn){
 const hits=list.filter(fn);
 if(hits.length===1)return hits[0];
}
// A phone contact already identifies the speaker. No narration, NPC guessing
// or fuzzy matching of partial names is needed.
export function contactSpeaker(cast,character){
 const name=label(character);
 if(!name||name==='旁白'||npcType(name))return;
 const pinned=cast.speakers.filter(v=>names(v.characters).includes(name));
 if(pinned.length)return pinned.length===1?pinned[0].id:undefined;
 return cast.previous?.find(v=>v.character===name)?.speaker;
}
// Resolve explicit bindings locally, including when dialogue or the secondary
// API is off. Voice names are data, never regular expressions.
export function narratorFor(items,rules){
 const pinned=items.filter(item=>names(item.characters).includes('旁白'));
 if(pinned.length)return pinned.length===1?pinned[0]:undefined;
 const clean=s=>label(s).toLowerCase().replace(/[\s「」『』“”"'【】《》]/gu,'');
 for(const line of label(rules).split(/[\n，,。；;！!？?]/)){
   const text=clean(line);
   const target=text.match(/^(?:请|让)?旁白(?:的)?(?:音色|声音|配音)?(?:[:：=]|->)?(?:固定|默认|统一|优先)?(?:使用|选用|采用|指定为|设为|选择|用|为|由|是|选)?[:：=]?(.+)$/)?.[1]
     ||text.match(/^(?:用|使用|由)?(.+?)(?:负责|担任|作为|配|做)旁白$/)?.[1];
   if(!target||/不要|不使用|不用|禁止|不能/.test(target))continue;
   const voice=target.replace(/(?:的音色|音色|配音|来读|朗读|负责)$/,'');
   const hit=unique(items,v=>clean(v.name)===voice);
   if(hit)return hit;
   const qualified=voice.match(/^(小米(?:mimo)?|豆包(?:[23]\.0)?|fish(?:audio)?)[·:：/-]?(?:的)?(.+)$/);
   if(qualified){
     const provider=qualified[1].startsWith('小米')?'mimo':qualified[1].startsWith('豆包')?'doubao':'fish';
     const version=qualified[1].match(/[23]\.0/)?.[0];
     return unique(items,v=>v.provider===provider&&(!version||(v.model||'seed-tts-2.0').endsWith(version))&&clean(v.name)===qualified[2]);
   }
 }
}
// A literal line match also works without a model. Never interpret user names as regexes.
function attribution(row,range,bindings){
 if(!bindings.length)return null;
 const chars=Array.from(row.text);
 const before=chars.slice(0,range.start-row.start).join('').split(/[。！？!?“”「」『』"]/).at(-1).trim();
 const after=chars.slice(range.end-row.start).join('').replace(/^[，,。\s]+/,'');
 // In “甲问乙：”, the final name is an object, not a speaker label.
 // Strip only a known addressee, then resolve the subject as usual.
 const prefix=before.replace(/[：:,，]$/,'').trimEnd();
 let prompt=before;
 for(const [name] of bindings){
   if(!prefix.endsWith(name))continue;
   const subject=prefix.slice(0,-name.length).trimEnd();
   if(/(?:问|提醒|喊住|叮嘱|告诉)$/.test(subject)&&subject.length<prompt.length)prompt=subject;
 }
 let hits=bindings.filter(([name])=>{
   const index=prompt.lastIndexOf(name);
   // In “甲对乙说”, 乙 is the listener. Do not override the model
   // with a name that belongs to the recipient of the speech.
   if(index<0||/(?:对|冲|向|朝|跟|看着|叫住|告诉|注视着)[^，,。！？：:]{0,8}$/.test(prompt.slice(0,index)))return false;
   const suffix=prompt.slice(index+name.length).trim();
   if(range.inner&&suffix.length<=14&&!/[，,]/.test(suffix.slice(0,-1))&&thoughtCue.test(suffix))return true;
   return /^(?:[：:]|[^，,：:]{0,10}(?:说|道|问|喊|喊住|提醒|告诉|答|应|笑|叮嘱|开口|低语|打趣)(?:道|着|了句)?[，,：:]?)$/.test(suffix);
 });
 if(!hits.length){
   const verb=range.inner?/^(?:在心里|在心中|暗自)?(?:心想|心道|暗想|想道|默念)(?:着)?(?:$|[，,。！？!?])/u:
     /^(?:轻声|低声|缓缓|笑着|淡淡地)?(?:说道|说|问|答|喊|道|开口)(?:了|着)?(?:$|[，,。！？!?])/u;
   hits=bindings.filter(([name])=>after.startsWith(name)&&verb.test(after.slice(name.length)));
 }
 hits.sort((a,b)=>b[0].length-a[0].length);
 return hits.length===1||hits.length&&hits.every(([n])=>hits[0][0].endsWith(n))?hits[0]:null;
}
function locate(row,entry,ranges){
 const q=Number(entry.quote),text=label(entry.text);
 const candidate=Number(entry.italic)>0?ranges.find(r=>r.italic===Number(entry.italic)):
   q>0?ranges.find(r=>r.quote===q):null;
 if(!text)return candidate;
 const chars=Array.from(row.text);
 const same=ranges.filter(r=>actual(chars.slice(r.start-row.start,r.end-row.start).join(''))===actual(text));
 if(candidate&&same.includes(candidate))return candidate;
 const occurrence=Number(entry.occurrence);
 if(same.length)return same.length===1?same[0]:same[occurrence-1];
 // Unquoted dialogue must be an exact and unambiguous substring. Reusing
 // endpoints from an overlapping quote would cause duplicate speech.
 if(!/[\p{L}\p{N}]/u.test(text))return;
 const hits=[];
 for(let i=0;(i=row.text.indexOf(text,i))>=0;i+=text.length)hits.push(i);
 const at=hits.length===1?hits[0]:hits[occurrence-1];
 if(at==null)return;
 const start=row.start+Array.from(row.text.slice(0,at)).length,end=start+Array.from(text).length;
 if(ranges.some(r=>start<r.end&&end>r.start))return;
 const range={line:row.line,start,end};
 ranges.push(range);
 return range;
}
export function assignLines(book,cast,entries=[]){
 entries=Array.isArray(entries)?entries:[];
 const ranges=speechRanges(book,entries);
 if(!cast)return ranges;
 const list=cast.speakers.map(classifySpeaker);
 const types=new Map();
 for(const voice of list)for(const type of voice.npcTypes||[]){
   if(!types.has(type))types.set(type,voice);
 }
 const bindings=list.flatMap(v=>names(v.characters).map(name=>[name,v]));
 const byName=name=>unique(bindings,b=>b[0]===name)?.[1];
 const byVoice=name=>name&&name!=='default'?(list.find(v=>v.id===name)||unique(list,v=>v.name===name)):null;
 const byLine=new Map(book.rows.map(r=>[r.line,[]]));
 for(const r of ranges)byLine.get(r.line).push(r);
 const assigned=new Map();
 for(const item of entries){
   if(!item||typeof item!=='object')continue;
   const row=book.rows[Number(item.line)-1];
   if(!row)continue;
   const range=locate(row,item,byLine.get(row.line));
   if(!range||assigned.has(range))continue;
   assigned.set(range,item);
   if(!range.quote&&!range.italic)ranges.push(range);
 }
 const known=new Map((cast.previous||[]).map(v=>[v.character,byVoice(v.speaker)]));
 const turns=new Map(),result=[];
 for(const range of ranges.sort((a,b)=>a.start-b.start)){
   const row=book.rows[range.line-1],entry=assigned.get(range)||{};
   if(entry.inner===true)range.inner=true;
   if(entry.inner===false)delete range.inner;
   const direct=attribution(row,range,bindings);
   if(entry.speaker==='narrator'&&!direct&&entry.inner!==true)continue;
   const prior=range.turn&&turns.get(range.turn);
   const rawName=label(entry.character);
   const nameType=types.size&&npcType(rawName);
   const modelName=!nameType&&/^[\p{L}\p{M}\p{N} .·_-]+$/u.test(rawName)?rawName:'';
   const named=/^(?:他|她|对方|未知|不明|未确定|某人|路人|其他|角色|unknown|default|npc)$/i.test(modelName)?'':modelName;
   // A category identifies a voice, never a person. Tolerate models that
   // echo the category in character or speaker instead of npcType.
   const type=types.size&&(npcType(entry.npcType??entry.npc_type,true)||nameType||npcType(entry.speaker));
   const category=type&&(types.get(type)||types.get(type.endsWith('男NPC')?'男NPC':'女NPC'));
   const fallback=range.inner&&(!entry.speaker||entry.speaker==='default')&&!category?label(cast.character):'';
   const name=direct?.[0]||prior?.character||named||fallback;
   const pinned=direct?.[1]||byName(name);
   const voice=pinned||prior?.voice||category||known.get(name)||byVoice(label(entry.speaker))||byName(label(entry.speaker));
   const character=(pinned||(!name&&!voice?.npcTypes)?names(voice?.characters)[0]:'')||name;
   if(voice){
     range.speaker=voice.id;
     if(character)known.set(character,voice);
   }
   if(character)range.character=character;
   const tone=toneOf(entry.tone)||toneOf(entry.emotion);
   if(tone)range.tone=tone;
   if(Array.isArray(entry.tones))range.tones=entry.tones.slice(0,range.end-range.start).map(toneOf);
   if(range.turn)turns.set(range.turn,{voice,character});
   result.push(range);
 }
 return result;
}

// Never infer actions from a line of speech, including unquoted lines identified by the model.
export function narration(book){
 const lines=book.rows.map(r=>Array.from(r.text));
 for(const r of book.dialogues||speechRanges(book)){
   const row=book.rows[r.line-1],chars=lines[r.line-1];
   for(let i=r.start-row.start;i<r.end-row.start;i++)chars[i]=' '.repeat(chars[i].length);
 }
 return lines.map(chars=>chars.join(''));
}
export const lineKey=s=>s.role+'-'+s.start+'-'+s.end;
function innerTone(tone){
 const prefix='内心独白，轻声内收';
 if(!tone)return prefix;
 return toneOf(prefix+'，'+tone)||toneOf('内心独白，'+Array.from(tone).slice(0,75).join(''))||prefix;
}
export function splitSpeech(book){
 const spans=book.dialogues||speechRanges(book),out=[];
 let cursor=0;
 for(const row of book.rows){
   const chars=Array.from(row.text);
   const emit=(from,to,span)=>{
     let sentence=0,spoken=false;
     function flush(end,sentenceEnd=false){
       const text=actual(chars.slice(from,end).join(''));
       if(/[\p{L}\p{N}]/u.test(text)){
         const style=span?.tones?.[sentence]||span?.tone;
         const tone=span?.inner?innerTone(style):style;
         spoken=true;
         out.push({...(tone?{tone}:{}),...(span?.inner?{inner:true}:{}),role:span?'dialogue':'narrator',text,start:row.start+from,end:row.start+end,
          ...(span?.speaker?{speaker:span.speaker}:{}),...(span?.character?{character:span.character}:{})});
       }
       // Length limits split audio requests, not the director's sentence.
       if(sentenceEnd&&spoken){sentence++;spoken=false}
       from=end;
     }
     for(let i=from;i<to;i++){
       const ch=chars[i];
       if(i+2===to&&/[”」』’"]/.test(chars[i+1]))continue;
       if(/[。！？!?；]/.test(ch))flush(i+1,true);
       else if(i-from>=90&&/[，、,：]/.test(ch)||i-from>=219)flush(i+1);
     }
     flush(to);
   };
   let pos=0;
   while(cursor<spans.length&&spans[cursor].line===row.line){
     const span=spans[cursor++];
     emit(pos,span.start-row.start);
     emit(span.start-row.start,span.end-row.start,span);
     pos=span.end-row.start;
   }
   emit(pos,chars.length);
 }
 // Keep the original character positions for the reader, even when the spoken
 // wording changes. Only a user edit in this exact sentence can replace it.
 if(book.speechEdits)for(const s of out){
   const text=book.speechEdits[lineKey(s)];
   if(typeof text==='string'&&text.trim()){s.original=s.text;s.text=text}
 }
 return out;
}
