import {synthesize} from './speech.js';
import {splitSpeech} from './casting.js';
export {splitSpeech};

const slot=s=>s.speaker||s.role;
const configFor=(options,s)=>s.speaker?options.cast?.configs.get(s.speaker):options[s.role];

// Prepare one sentence even if the browser has not allowed sound output yet.
// The pending request is transferred to the player, never stored on disk.
export function primeSpeech(book,options,signal){
 if(!options)return;
 const s=splitSpeech(book).find(v=>configFor(options,v));
 if(!s)return;
 const ready=synthesize(configFor(options,s),s.text,signal);
 ready.catch(()=>{}); // No unhandled rejection if the floor is never played.
 options.first={start:s.start,text:s.text,ready};
}

// Maintain one playing segment and at most one look-ahead. A failed request
// falls back to the reading clock without re-sending each remaining sentence.
export class Narration{
 constructor(book,options,ac,signal,offset,fail){
   this.book=book;this.ac=ac;this.options=options;this.signal=signal;this.fail=fail;
   this.segments=splitSpeech(book).filter(s=>this.config(s));
   this.failed=new Set();this.pending=new Map();this.reset(offset);
   signal.addEventListener('abort',()=>this.stop(),{once:true});
 }
 config(s){return configFor(this.options,s)}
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
   if(!s||this.pending.has(i)||this.failed.has(slot(s))||this.signal.aborted)return;
   let text=s.text,start=s.start;
   if(this.offset>s.start){
     start=this.offset;
     const row=this.book.rows.find(r=>r.end>start);
     text=Array.from(row.text).slice(start-row.start,s.end-row.start).join('').replace(/^[“「『‘"]|[”」』’"]$/gu,'').trim();
   }
   if(!/[\p{L}\p{N}]/u.test(text))return;
   const config=this.config(s),state={start};
   const signal=this.cancel.signal;
   this.pending.set(i,state);
   const first=this.options.first;
   this.options.first=null;
   const audio=first&&first.start===start&&first.text===text?first.ready:synthesize(config,text,signal);
   state.ready=audio.then(async bytes=>{
     signal.throwIfAborted();
     let buffer;
     try{buffer=await this.ac.decodeAudioData(bytes)}catch{throw Error('浏览器无法解码返回的语音')}
     signal.throwIfAborted();
     if(!buffer?.duration)throw Error('返回的语音为空');
     state.buffer=buffer;
   }).catch(e=>{
     if(signal.aborted||this.signal.aborted)return;
     this.failed.add(slot(s));
     this.fail(s.role,e.message,s.character||config.name);
   });
 }
 // An effect at a speech boundary follows the start of that sentence, even
 // when the synthesis request is still pending after the last one ends.
 awaitingStart(pos){
   if(this.index<0)return false;
   const i=this.segments[this.index]?.end===pos?this.index+1:this.index;
   const segment=this.segments[i];
   if(!segment||this.failed.has(slot(segment))||i===this.index&&this.playing)return false;
   return (this.pending.get(i)?.start??segment.start)===pos&&this.pending.has(i);
 }
 get currentRole(){return this.playing?this.segments[this.index]?.role:null}
 get currentCharacter(){return this.playing?this.segments[this.index]?.character:''}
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
   if(!state||!state.buffer&&this.failed.has(slot(current)))return Math.min(next,current.end);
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
