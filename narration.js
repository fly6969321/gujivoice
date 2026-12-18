import {synthesize} from './speech.js';
import {quotedEffect} from './score.js';

// Use the same filtered text and Unicode offsets as the highlighter. Quotation
// marks and punctuation occupy their original positions, never a second pass.
const pairs={'“':'”','「':'」','『':'』','‘':'’','"':'"'};
export function splitSpeech(book){
 const out=[],stack=[];
 for(const row of book.rows){
   const chars=Array.from(row.text);
   let from=0,role=stack.length?'dialogue':'narrator';
   function flush(end){
     const text=chars.slice(from,end).join('').trim().replace(/^[“「『‘"]|[”」』’"]$/gu,'').trim();
     if(/[\p{L}\p{N}]/u.test(text))out.push({role,text,start:row.start+from,end:row.start+end});
     from=end;
   }
   for(let i=0;i<chars.length;i++){
     const ch=chars[i];
     if(stack.length&&ch===stack.at(-1)){
       stack.pop();
       if(!stack.length){flush(i+1);role='narrator'}
       continue;
     }
     if(Object.hasOwn(pairs,ch)){
       const end=chars.indexOf(pairs[ch],i+1);
       if(!stack.length&&end>i&&end-i<7&&quotedEffect(chars.slice(Math.max(0,i-12),i).join(''),
          chars.slice(i+1,end).join(''),chars.slice(end+1,end+8).join(''))){i=end;continue}
       if(!stack.length){flush(i);role='dialogue'}
       stack.push(pairs[ch]);continue;
     }
     if(chars[i+1]!==stack.at(-1)&&(/[。！？!?；]/.test(ch)||i-from>=90&&/[，、,：]/.test(ch)||i-from>=219))flush(i+1);
   }
   flush(chars.length);
 }
 return out;
}

// Maintain one playing segment and at most one look-ahead. A failed request
// falls back to the reading clock without re-sending each remaining sentence.
export class Narration{
 constructor(book,options,ac,signal,offset,fail){
   this.book=book;this.ac=ac;this.options=options;this.signal=signal;this.fail=fail;
   this.segments=splitSpeech(book).filter(s=>options[s.role]);
   this.failed=new Set();this.pending=new Map();this.reset(offset);
   signal.addEventListener('abort',()=>this.stop(),{once:true});
 }
 stop(){
   this.cancel?.abort();this.pending.clear();
   if(this.source){this.source.stop();this.source.disconnect();this.source=null}
   this.playing=null;
 }
 reset(offset){
   this.stop();
   this.cancel=new AbortController();
   this.index=this.segments.findIndex(s=>s.end>offset);
   this.offset=Math.floor(offset);
   this.prime(offset);
 }
 prime(pos){
   if(this.index<0||this.signal.aborted)return;
   const s=this.segments[this.index];
   if(s&&s.start-pos<=24)this.prepare(this.index);
 }
 prepare(i){
   const s=this.segments[i];
   if(!s||this.pending.has(i)||this.failed.has(s.role)||this.signal.aborted)return;
   let text=s.text,start=s.start;
   if(this.offset>s.start){
     start=this.offset;
     const row=this.book.rows.find(r=>r.end>start);
     text=Array.from(row.text).slice(start-row.start,s.end-row.start).join('').replace(/^[“「『‘"]|[”」』’"]$/gu,'').trim();
   }
   if(!/[\p{L}\p{N}]/u.test(text))return;
   const config=this.options[s.role],state={start};
   const signal=this.cancel.signal;
   this.pending.set(i,state);
   state.ready=synthesize(config,text,signal).then(async bytes=>{
     signal.throwIfAborted();
     let buffer;
     try{buffer=await this.ac.decodeAudioData(bytes)}catch{throw Error('浏览器无法解码返回的语音')}
     signal.throwIfAborted();
     if(!buffer?.duration)throw Error('返回的语音为空');
     state.buffer=buffer;
   }).catch(e=>{
     if(signal.aborted||this.signal.aborted)return;
     this.failed.add(s.role);
     this.fail(s.role,e.message);
   });
 }
 // An effect at a speech boundary follows the start of that sentence, even
 // when the synthesis request is still pending after the last one ends.
 awaitingStart(pos){
   if(this.index<0)return false;
   const i=this.segments[this.index]?.end===pos?this.index+1:this.index;
   const segment=this.segments[i];
   if(!segment||this.failed.has(segment.role)||i===this.index&&this.playing)return false;
   return (this.pending.get(i)?.start??segment.start)===pos&&this.pending.has(i);
 }
 get currentRole(){return this.playing?this.segments[this.index]?.role:null}
 get speed(){
   const current=this.segments[this.index];
   return this.playing&&current?60*(current.end-this.playing.from)/this.playing.duration:0;
 }
 advance(old,next,now){
   if(this.index<0||this.signal.aborted)return next;
   const current=this.segments[this.index];
   if(!current)return next;
   this.prime(old);
   if(old<current.start)return Math.min(next,current.start);
   if(old>=current.end){
     this.pending.delete(this.index++);this.playing=null;this.source=null;
     return this.advance(old,next,now);
   }
   const state=this.pending.get(this.index);
   // A failed look-ahead for the same role must not desync the current recording.
   if(!state||!state.buffer&&this.failed.has(current.role))return Math.min(next,current.end);
   if(!state.buffer)return old;
   if(!this.playing){
     const src=this.source=this.ac.createBufferSource();
     src.buffer=state.buffer;
     src.connect(this.options.bus);src.start(now);
     this.playing={start:now,from:state.start,duration:src.buffer.duration};
     if(this.segments[this.index+1]?.start===current.end)this.prepare(this.index+1);
   }
   const fraction=Math.min(1,Math.max(0,(now-this.playing.start)/this.playing.duration));
   return Math.max(old,state.start+fraction*(current.end-state.start));
 }
}
