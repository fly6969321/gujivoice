import {speechScale} from './levels.js';
import {tuneVoice} from './prosody.js';
import {timing,fadeGain} from './acoustics.js';
import {within} from './deadline.js';
import {synthesize} from './speech.js';
import {splitSpeech,lineKey} from './casting.js';
import {hash} from './score.js';
export {splitSpeech};

const slot=s=>s.speaker||s.role;
function render(config,s,text,signal){
 if(config.replayOnly)throw Error('原音色已更换，请重新提取');
 return synthesize(s.tone?{...config,tone:s.tone}:config,text,signal);
}
export const configFor=(options,s)=>s.speaker?options.cast?.configs.get(s.speaker):options[s.role];

// Priming, replay and seeking all use the same recording. Seeking into a
// cached sentence must never replace that sentence with just its suffix.
async function recording(options,s,text,signal){
 const cache=options.cache,key=lineKey(s),tag=hash(s.text);
 if(cache){
   const bytes=await within(signal,3000,'读取配音缓存超时',()=>cache.get(key,tag))
     .catch(()=>{signal.throwIfAborted();options.cacheError?.()});
   signal.throwIfAborted();
   if(bytes)return {bytes,cached:true};
 }
 const bytes=await render(configFor(options,s),s,text,signal);
 return {bytes,cached:false};
}
async function decode(ac,options,s,text,track,signal,retain=false){
 const {cache}=options;
 async function read(bytes){
   const buffer=await within(signal,10000,'语音解码超时',()=>ac.decodeAudioData(bytes));
   if(!buffer?.duration)throw Error('返回的语音为空');
   return buffer;
 }
 signal.throwIfAborted();
 let {bytes,cached}=track;
 if(track.validated)return read(bytes.slice(0));
 if(cached){
   try{
     const buffer=await read(retain?bytes.slice(0):bytes);
     if(retain)track.validated=true;
     return buffer;
   }catch{
     signal.throwIfAborted();
     // A corrupt local file is a miss. Replace it only after a valid decode.
     bytes=await render(configFor(options,s),s,text,signal);
   }
 }
 signal.throwIfAborted();
 // decodeAudioData detaches its input. Keep the compressed original for IDB.
 let buffer;
 try{buffer=await read(cache||retain?bytes.slice(0):bytes)}catch{throw Error('浏览器无法解码返回的语音')}
 if(retain){track.bytes=bytes;track.validated=true}
 if(cache){
   const write=within(retain?options.session:signal,3000,'写入配音缓存超时',attempt=>cache.put(lineKey(s),hash(s.text),bytes,attempt))
     .catch(()=>{if(!signal.aborted)options.cacheError?.()});
   if(!retain)await write;
 }
 return buffer;
}
// Prepare one sentence even if the browser has not allowed sound output yet.
export function primeSpeech(book,options,signal){
 if(!options)return;
 const s=splitSpeech(book).find(v=>configFor(options,v));
 if(!s)return;
 const ready=recording(options,s,s.text,signal);
 ready.catch(()=>{}); // No unhandled rejection if the floor is never played.
 options.first={start:s.start,text:s.text,ready};
}

// One queue per playing floor. Keep compressed recordings for seeking and
// release decoded samples outside the short playback window.
class RecordingQueue{
 constructor(owner){
   this.owner=owner;
   this.jobs=new Map();
   this.failed=new Set();
   this.width=3;this.busy=0;this.cursor=-1;
   // After requesting the first two lines of a longer paragraph, use
   // one slot for the next paragraph's opening. Keep the playback order.
   this.leads=new Map();
   const {segments,book}=owner;
   let i=0;
   for(const [r,row] of book.rows.entries()){
     const first=i;
     while(i<segments.length&&segments[i].start<row.end)i++;
     if(i===segments.length)break;
     if(i-first>=3&&segments[i].start<book.rows[r+1]?.end)this.leads.set(first+2,i);
   }
 }
 job(i){
   if(!this.jobs.has(i)){
     const job={};
     job.ready=new Promise(resolve=>job.finish=resolve);
     this.jobs.set(i,job);
   }
   return this.jobs.get(i);
 }
 seek(index){
   this.cursor=this.start=index;
   for(const [i,job] of this.jobs){
     if(job.track)job.track.buffer=null;
     if(!job.done&&(index<0||i<index)){
       this.jobs.delete(i);job.controller?.abort();job.finish({});
     }
   }
   this.pump();
 }
 stop(){
   clearTimeout(this.cooldown);this.seek(-1);this.jobs.clear();
 }
 pump(){
   const {segments,signal}=this.owner;
   if(this.cooldown)return;
   while(!signal.aborted&&this.cursor>=0&&this.cursor<segments.length&&this.busy<this.width){
     const lead=this.leads.get(this.cursor);
     const ahead=lead!=null&&this.width>1&&this.cursor>=this.start+2&&
       !this.jobs.get(lead)?.done&&!this.jobs.get(lead)?.controller;
     const i=ahead?lead:this.cursor++,job=this.job(i);
     if(job.done||job.controller)continue;
     const s=segments[i];
     if(this.failed.has(slot(s))){job.done=true;job.finish({});continue}
     this.busy++;job.controller=new AbortController();
     this.run(s,i,job).finally(()=>{this.busy--;this.pump()});
   }
 }
 async run(s,i,job){
   const {options,ac}=this.owner,signal=job.controller.signal;
   try{
     const first=options.first;
     options.first=null;
     const track=first&&first.start===s.start&&first.text===s.text?await first.ready:
       await recording(options,s,s.text,signal);
     signal.throwIfAborted();
     // Cache hits far ahead don't need to be decoded until playback approaches.
     // Fresh responses are validated before writing them to the speech cache.
     if(!track.cached||job.needed){
       const buffer=await decode(ac,options,s,s.text,track,signal,true);
       signal.throwIfAborted();
       if(job.needed)track.buffer=buffer;
     }
     job.track=track;job.done=true;job.finish({track});
   }catch(error){
     if(signal.aborted)return;
     if(error.status===429&&!job.retried){
       // Only retry an explicitly rejected request. Drain active work first.
       this.width=1;job.retried=true;job.controller=null;
       this.cursor=Math.min(this.cursor,i);
       const delay=error.retryAfter>0?error.retryAfter:500;
       this.retryAt=Math.max(this.retryAt||0,Date.now()+delay);
       clearTimeout(this.cooldown);
       this.cooldown=setTimeout(()=>{this.cooldown=null;this.pump()},this.retryAt-Date.now());
       return;
     }
     if(!error.speechTimeout)this.failed.add(slot(s));
     job.done=true;job.finish({error});
   }
 }
 async read(i,signal){
   const job=this.job(i);
   job.needed=true;
   const {track,error}=await job.ready;
   signal.throwIfAborted();
   if(error)throw error;
   if(!track)return;
   const buffer=track.buffer;
   track.buffer=null;
   if(buffer)return buffer;
   const {ac,options,segments}=this.owner,s=segments[i];
   return decode(ac,options,s,s.text,track,signal,true);
 }
}

export class Narration{
 constructor(book,options,ac,signal,offset,fail){
   this.book=book;this.ac=ac;this.options={...options,session:signal};this.signal=signal;this.fail=fail;
   this.segments=splitSpeech(book).filter(s=>this.config(s));
   this.durations=new Map();this.failed=new Set();this.pending=new Map();
   if(options.byParagraph)this.queue=new RecordingQueue(this);
   this.reset(offset);
   signal.addEventListener('abort',()=>this.stop(),{once:true});
 }
 config(s){return configFor(this.options,s)}
 stop(seeking=false){
   this.cancel?.abort();
   if(!seeking)this.queue?.stop();
   if(this.duckEnd!=null){
     fadeGain(this.options.bed,1,this.ac.currentTime,.12);
     this.duckEnd=null;
   }
   for(const {source} of this.pending.values())if(source){source.stop();source.disconnect()}
   this.pending.clear();this.limit=0;
   this.playing=null;
 }
 reset(offset){
   this.stop(true);
   this.cancel=new AbortController();
   this.index=this.segments.findIndex(s=>s.end>offset);
   this.offset=Math.floor(offset);
   if(this.queue)this.queue.seek(this.index);else this.prime(offset);
 }
 prime(pos){
   if(this.index<0||this.signal.aborted)return;
   const s=this.segments[this.index];
   if(s&&s.start-pos<=24)this.prepare(this.index);
 }
 prepare(i){
   const s=this.segments[i];
   if(!s||this.pending.has(i)||!this.queue&&this.failed.has(slot(s))||this.signal.aborted)return;
   let text=s.text,start=s.start;
   if(this.offset>s.start&&(this.queue||this.options.cache))start=this.offset;
   else if(this.offset>s.start){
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
   const load=async()=>{
     if(this.queue)return this.queue.read(i,signal);
     const first=this.options.first;
     this.options.first=null;
     const track=first&&first.start===s.start&&first.text===text?await first.ready:await recording(this.options,s,text,signal);
     return decode(this.ac,this.options,s,text,track,signal);
   };
   state.ready=load().then(raw=>{
     signal.throwIfAborted();
     if(!raw){state.failed=true;return}
     // Apply the listener's adjustment after synthesis, keeping each line's
     // original delivery and the cached audio independent of the controls.
     const buffer=tuneVoice(this.ac,raw,this.options.tuning?.[s.role]);
     state.skip=this.queue||this.options.cache?buffer.duration*(start-s.start)/(s.end-s.start):0;
     // Measure before scheduling, so a run of queued sentences stays gapless.
     state.scale=buffer.getChannelData?speechScale(buffer):1;
     state.buffer=buffer;
     if(start===s.start||this.options.cache)this.durations.set(start,buffer.duration);
   }).catch(e=>{
     if(signal.aborted||this.signal.aborted)return;
     // A gateway timeout belongs to this sentence. Do not resubmit it or
     // suppress later lines (including cached audio) from the same speaker.
     state.failed=true;
     if(!e.speechTimeout)this.failed.add(slot(s));
     this.fail(s.role,e.message,s.character||config.name,!!e.speechTimeout);
   });
 }
 // A playback range waits only on its own recordings, never later sentences.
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
   await Promise.all(indices.map(async i=>{
     signal.throwIfAborted();
     this.prepare(i);
     await this.pending.get(i)?.ready;
     signal.throwIfAborted();
     progress(++done,indices.length);
   }));
 }
 schedule(state,at){
   if(state.source)return;
   const src=state.source=this.ac.createBufferSource();
   const {mix,buses}=this.options,role=state.role;
   const bus=buses?.[role]||this.options.bus;
   src.buffer=state.buffer;
   const duration=state.duration=src.buffer.duration-(state.skip||0);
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
   state.at=at;src.start(at,state.skip||0);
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
     at=state.at+state.duration;
   }
 }
 // Only trust a voice actually scheduled up to the very last character.
 scheduledEnd(end){
   for(const [i,state] of this.pending){
     if(state.source&&this.segments[i].end===end)return state.at+state.duration;
   }
 }
 // An effect at a speech boundary follows the start of that sentence, even
 // when the synthesis request is still pending after the last one ends.
 awaitingStart(pos){
   if(this.index<0)return false;
   const i=this.segments[this.index]?.end===pos?this.index+1:this.index;
   const segment=this.segments[i];
   if(!segment||!this.queue&&this.failed.has(slot(segment))||i===this.index&&this.playing)return false;
   const state=this.pending.get(i);
   return state?.start===pos&&!state.failed&&!state.source;
 }
 preparedDuration(offset){
   const state=this.pending.get(this.index+offset);
   return state?.buffer?state.buffer.duration-state.skip:0;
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
   if(!state||state.failed)return Math.min(next,current.end);
   if(!state.buffer)return old;
   if(!this.playing){
     this.schedule(state,now);
     this.playing={start:state.at,from:state.start,duration:state.duration};
     if(this.options.byParagraph)this.allowThrough(this.limit);
     else if(this.segments[this.index+1]?.start===current.end)this.prepare(this.index+1);
   }
   const fraction=Math.min(1,Math.max(0,(now-this.playing.start)/this.playing.duration));
   return Math.max(old,state.start+fraction*(current.end-state.start));
 }
}
