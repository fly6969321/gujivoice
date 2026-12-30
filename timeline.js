import {configFor,voiceLines} from './narration.js';
import {sustained} from './score.js';

export const secondsLabel=n=>Number(n.toFixed(2))+' 秒';
export const rangeLabel=(at,end)=>'第 '+(at+1)+(end>at+1?'–'+end:'')+' 字';

// Keep only the labels needed for the view, never a copy of TTS credentials.
export function rolePlan(book,voice){
 if(!voice)return [];
 return voiceLines(book,voice).flatMap(s=>{
   const config=configFor(voice,s);
   return config?[{...s,name:config.name||'自定义音色'}]:[];
 });
}

const track=c=>c.kind==='ambient'&&c.layer===2?'ambient2':c.kind;
export function soundPlan(book,plan,beds={}){
 const sounds=Object.values(beds).map(c=>({...c,at:0,line:1,continued:true})).concat(plan);
 const ends={};
 // Character positions are zero-based and end-exclusive, like the reader.
 const spans=[];
 for(let i=sounds.length-1;i>=0;i--){
   const cue=sounds[i],{at,kind}=cue;
   let end=sustained(cue)?cue.until:undefined;
   if(kind!=='fx'){
     const key=track(cue);
     end=Math.min(ends[key]??book.total,cue.continued?book.total:cue.until??book.total);
     ends[key]=at;
     if(cue.id==='stop'||end<=at)continue;
   }
   const row=book.rows[cue.line-1];
   const anchor=cue.continued||!cue.anchorLength?'':Array.from(row.text).slice(at-row.start,at-row.start+Math.min(12,cue.anchorLength)).join('');
   spans.push({cue,end,anchor,...(kind==='fx'&&!sustained(cue)?{rowEnd:row?.end}:{})});
 }
 return spans.reverse();
}

// Before synthesis the reading pace is an estimate. Replace it per sentence
// as the speech buffers arrive. Never treat a file's length as a loop's span.
export function timingPlan(total,speed,lines,durations,sounds,lookup){
 const step=new Float64Array(total).fill(60/speed);
 const voiced=new Uint8Array(total);
 for(const s of lines){
   const seconds=durations?.get(s.start);
   const start=s.clockStart??s.start,end=s.clockEnd??s.end;
   if(seconds)step.fill(seconds/(end-start),start,end);
   voiced.fill(1,start,end);
 }
 const actions=new Map(),pauses=new Map();
 for(const {cue:c} of sounds){
   if(c.kind!=='fx'||sustained(c))continue;
   const {report,item}=lookup(c);
   const raw=item?.duration;
   const file=raw>0?Math.max(0,raw-(c.startSec||0)):0;
   const expected=file?Math.min(c.seconds||Infinity,file):c.seconds;
   const seconds=report?.seconds||expected;
   const blocking=c.wait&&!voiced[c.at];
   actions.set(c,{seconds,blocking,known:!!report?.seconds});
   if(blocking&&seconds&&!report?.error)pauses.set(c.at,Math.max(pauses.get(c.at)||0,seconds+(c.delay||0)));
 }
 const clock=new Float64Array(total+1);
 for(let i=0;i<total;i++)clock[i+1]=clock[i]+step[i]+(pauses.get(i)||0);
 const endAt=(at,seconds)=>{
   const target=clock[at]+seconds;
   let lo=at+1,hi=total;
   while(lo<hi){
     const mid=Math.floor((lo+hi)/2);
     if(clock[mid]+1e-7<target)lo=mid+1;else hi=mid;
   }
   return lo;
 };
 return sounds.map(({cue:c,end,anchor,rowEnd})=>{
   const {at}=c;
   if(c.kind!=='fx'||sustained(c)){
     const spanSeconds=clock[end]-clock[at];
     return {cue:c,anchor,range:rangeLabel(at,end),duration:'约 '+secondsLabel(spanSeconds),
       ...(sustained(c)?{spanSeconds}:{})};
   }
   const {seconds:raw,blocking,known}=actions.get(c);
   const left=rowEnd!=null?Math.max(0,clock[rowEnd]-clock[at]-(c.delay||0)):Infinity;
   const seconds=raw&&Math.min(raw,left);
   const stop=seconds&&!blocking?endAt(at,seconds+(c.delay||0)):at+1;
   const range=seconds?rangeLabel(at,stop):'触发 '+rangeLabel(at,Math.min(total,at+(c.anchorLength||1)));
   const duration=seconds?(known&&raw===seconds?'':'预计 ')+secondsLabel(seconds):left===0?'延迟超过本段':'时长待加载';
   return {cue:c,anchor,range:(stop>at+1?'约':'')+range,duration};
 });
}
