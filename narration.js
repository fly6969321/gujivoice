import {analyzeLevel} from './levels.js';
import {timing} from './acoustics.js';
import {within} from './deadline.js';
import {synthesize} from './speech.js';
import {splitSpeech} from './casting.js';
export {splitSpeech};

const slot=s=>s.speaker||s.role;
const render=(config,s,text,signal)=>within(signal,50000,'合成语音超时',
 attempt=>synthesize(s.tone?{...config,tone:s.tone}:config,text,attempt));
export const configFor=(options,s)=>s.speaker?options.cast?.configs.get(s.speaker):options[s.role];

// Prepare one sentence even if the browser has not allowed sound output yet.
// The pending request is transferred to the player, never stored on disk.
export function primeSpeech(book,options,signal){
 if(!options)return;
 const s=splitSpeech(book).find(v=>configFor(options,v));
 if(!s)return;
 const ready=render(configFor(options,s),s,s.text,signal);
 ready.catch(()=>{}); // No unhandled rejection if the floor is never played.
 options.first={start:s.start,text:s.text,ready};
}

// Only decoded sentences in a fully prepared paragraph can enter the audio
// clock. A failed speaker doesn't stop other speakers or change their timing.
export class Narration{
 constructor(book,options,ac,signal,offset,fail){
   this.book=book;this.ac=ac;this.options=options;this.signal=signal;this.fail=fail;
   this.segments=splitSpeech(book).filter(s=>this.config(s));
   this.durations=new Map();this.failed=new Set();this.pending=new Map();this.reset(offset);
   signal.addEventListener('abort',()=>this.stop(),{once:true});
 }
 config(s){return configFor(this.options,s)}
 stop(){
   this.cancel?.abort();
   if(this.duckEnd!=null){
     const gain=this.options.bed,now=this.ac.currentTime;
     if(gain.cancelAndHoldAtTime)gain.cancelAndHoldAtTime(now);
     else{
       const level=gain.value;
       gain.cancelScheduledValues(now);gain.setValueAtTime(level,now);
     }
     gain.linearRampToValueAtTime(1,now+.12);
     this.duckEnd=null;
   }
   for(const {source} of this.pending.values())if(source){source.stop();source.disconnect()}
   this.pending.clear();this.limit=0;
   this.playing=null;
 }
 reset(offset){
   this.stop();
   this.cancel=new AbortController();
   this.index=this.segments.findIndex(s=>s.end>offset);
   this.offset=Math.floor(offset);
   if(!this.options.byParagraph)this.prime(offset);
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
     if(s.original){
       const chars=Array.from(s.text);
       text=chars.slice(Math.floor(chars.length*(start-s.start)/(s.end-s.start))).join('').trim();
     }else{
       const row=this.book.rows.find(r=>r.end>start);
       text=Array.from(row.text).slice(start-row.start,s.end-row.start).join('').replace(/^[“「『‘"]|[”」』’"]$/gu,'').trim();
     }
   }
   if(!/[\p{L}\p{N}]/u.test(text))return;
   const config=this.config(s),state={start,role:s.role};
   const signal=this.cancel.signal;
   this.pending.set(i,state);
   const first=this.options.first;
   this.options.first=null;
   const audio=first&&first.start===start&&first.text===text?first.ready:render(config,s,text,signal);
   state.ready=audio.then(async bytes=>{
     signal.throwIfAborted();
     let buffer;
     try{buffer=await within(signal,10000,'语音解码超时',()=>this.ac.decodeAudioData(bytes))}catch{throw Error('浏览器无法解码返回的语音')}
     signal.throwIfAborted();
     if(!buffer?.duration)throw Error('返回的语音为空');
     // Measure before scheduling, so a run of queued sentences stays gapless.
     state.scale=buffer.getChannelData?analyzeLevel(buffer).scale:1;
     state.buffer=buffer;
     if(start===s.start)this.durations.set(start,buffer.duration);
   }).catch(e=>{
     if(signal.aborted||this.signal.aborted)return;
     this.failed.add(slot(s));
     this.fail(s.role,e.message,s.character||config.name);
   });
 }
 // Keep the provider queue ordered. Audio downloads run independently.
 async prepareRange(from,end,progress){
   const signal=this.cancel.signal;
   const indices=[];
   for(let i=this.index;i>=0&&i<this.segments.length;i++){
     const s=this.segments[i];
     if(s.start>=end)break;
     if(s.end>from)indices.push(i);
   }
   progress(0,indices.length);
   let done=0;
   for(const i of indices){
     signal.throwIfAborted();
     this.prepare(i);
     await this.pending.get(i)?.ready;
     signal.throwIfAborted();
     progress(++done,indices.length);
   }
 }
 schedule(state,at){
   if(state.source)return;
   const src=state.source=this.ac.createBufferSource();
   const {mix,buses}=this.options,role=state.role;
   const bus=buses?.[role]||this.options.bus;
   src.buffer=state.buffer;
   const duration=src.buffer.duration;
   const fadeIn=mix&&Math.min(duration*.48,timing(mix,role+'In'));
   const fadeOut=mix&&Math.min(duration*.48,timing(mix,role+'Out'));
   const scale=state.scale??1;
   if(fadeIn||fadeOut||scale!==1){
     // Each queued sentence gets its own envelope. The shared role bus stays live.
     const envelope=this.ac.createGain(),gain=envelope.gain;
     gain.value=scale;
     src.connect(envelope);envelope.connect(bus);
     if(fadeIn){gain.setValueAtTime(0,at);gain.linearRampToValueAtTime(scale,at+fadeIn)}
     if(fadeOut){gain.setValueAtTime(scale,at+duration-fadeOut);gain.linearRampToValueAtTime(0,at+duration)}
     src.onended=()=>envelope.disconnect();
   }else src.connect(bus);
   state.at=at;src.start(at);
   const gain=this.options.bed;
   if(role==='dialogue'&&gain&&mix?.dialogueVolume!==0){
     // Schedule on the same clock as the audio, including future sentences.
     // Adjacent dialogue replaces the release at the shared boundary.
     const low=.35,release=.35,gap=at-(this.duckEnd??-Infinity);
     gain.cancelScheduledValues(at);
     if(gap>0&&gap<=release)gain.linearRampToValueAtTime(low+(1-low)*gap/release,at);
     else gain.setValueAtTime(gap<=0?low:1,at);
     gain.linearRampToValueAtTime(low,at+Math.min(.06,duration/2));
     this.duckEnd=at+duration;
     gain.setValueAtTime(low,this.duckEnd);
     gain.linearRampToValueAtTime(1,this.duckEnd+release);
   }
 }
 // Queue contiguous clips on the Web Audio clock, not on the next UI tick.
 // Gaps in the script are unvoiced text and must use the reading clock.
 allowThrough(end){
   this.limit=end;
   if(!this.playing||this.signal.aborted)return;
   let at=this.playing.start+this.playing.duration;
   for(let i=this.index+1;i<this.segments.length;i++){
     const s=this.segments[i],state=this.pending.get(i);
     if(s.end>end||s.start!==this.segments[i-1].end||!state?.buffer)break;
     // A late paragraph starts with its first cue in enterBlock().
     if(!state.source&&at<(this.ac.currentTime||0))break;
     this.schedule(state,at);
     at=state.at+state.buffer.duration;
   }
 }
 // An effect at a speech boundary follows the start of that sentence, even
 // when the synthesis request is still pending after the last one ends.
 awaitingStart(pos){
   if(this.index<0)return false;
   const i=this.segments[this.index]?.end===pos?this.index+1:this.index;
   const segment=this.segments[i];
   if(!segment||this.failed.has(slot(segment))||i===this.index&&this.playing)return false;
   const state=this.pending.get(i);
   return state?.start===pos&&!state.source;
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
   if(!this.options.byParagraph)this.prime(old);
   if(old<current.start)return Math.min(next,current.start);
   if(old>=current.end){
     this.pending.get(this.index)?.source?.disconnect();
     this.pending.delete(this.index++);this.playing=null;
     return this.advance(old,next,now);
   }
   const state=this.pending.get(this.index);
   // A failed look-ahead for the same role must not desync the current recording.
   if(!state||!state.buffer&&this.failed.has(slot(current)))return Math.min(next,current.end);
   if(!state.buffer)return old;
   if(!this.playing){
     this.schedule(state,now);
     this.playing={start:state.at,from:state.start,duration:state.buffer.duration};
     if(this.options.byParagraph)this.allowThrough(this.limit);
     else if(this.segments[this.index+1]?.start===current.end)this.prepare(this.index+1);
   }
   const fraction=Math.min(1,Math.max(0,(now-this.playing.start)/this.playing.duration));
   return Math.max(old,state.start+fraction*(current.end-state.start));
 }
}
