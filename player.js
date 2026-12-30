import {within} from './deadline.js';
import {Narration} from './narration.js';
import {soundKey} from './fit.js';
import {route,timing,mixOutput,fadeGain,fadeOut,cueEnvelope} from './acoustics.js';
import {finalBeds,clamp,sustained} from './score.js';
const covers=(c,pos)=>sustained(c)&&c.at<=pos&&pos<c.until;
const onAnchor=(c,pos)=>c.kind==='fx'&&!sustained(c)&&c.at<=pos&&pos<c.at+(c.anchorLength||1);
export const keyOf=c=>{
 const key=c.id==='net'?soundKey(c):c.backup?JSON.stringify([c.id,c.backup,c.traits]):c.id;
 if(sustained(c))return key+'|span|'+(c.startSec??'auto');
 if(c.kind==='fx'&&c.wait)return key+'|wait|'+(c.startSec??'auto')+'|'+(c.seconds??'auto');
 return c.kind==='fx'&&(c.startSec!=null||c.seconds)?key+'|'+(c.startSec??'auto')+'|'+(c.seconds??'auto'):key;
};
export function setActionLoop(src,clip){
 src.loop=true;
 src.loopStart=clip.offset??0;
 if(clip.loopEnd>src.loopStart)src.loopEnd=clip.loopEnd;
}
// Use the same trimmed length for playback and for the floor plan, even
// after the decoded buffer has left the playback window.
function playbackLength(c,clip){
 const duration=clip.buffer.duration-(clip.offset??0);
 const cap=c.seconds||Infinity;
 return Math.max(.01,Math.min(duration,cap));
}
export function clipReport(c,clip){
 return {name:clip.item?.name,source:clip.source||clip.item?.source,fallback:clip.fallback,startSec:clip.startSec,
   seconds:c.kind==='fx'&&!sustained(c)?playbackLength(c,clip):undefined};
}
export class Player{
 constructor(cfg,bank,paint){
   this.cfg=cfg;this.bank=bank;this.paint=paint;
   this.loops={};this.fx=new Set();this.ranges=new Map();this.buses={};this.clips=new Map();this.reports=new Map();this.cues=[];this.startState={};
   this.seekVersion=0;this.position=0;this.state='idle';this.hold=false;this.duck=1;this.waitUntil=0;this.pausedClips=[];
 }
 async unlock(signal){
   if(!this.ac){
    const a=this.ac=new AudioContext();
    const comp=mixOutput(a);
    // Independent of the user's mix, so moving a slider during dialogue
    // also sets the level that returns once the line has finished.
    const bed=this.bed=a.createGain();
    bed.connect(comp);
    for(const kind of ['music','ambient','fx','narrator','dialogue']){
      const bus=this.buses[kind]=a.createGain();bus.gain.value=this.level(kind);bus.connect(kind==='music'||kind==='ambient'?bed:comp);
    }
   }
   const ac=this.ac;
   await within(signal,5000,'浏览器启动音频超时，请点播放重试',()=>ac.resume());
   if(ac!==this.ac||ac.state!=='running')throw Error('请再点一次播放来启用音频');
 }
 level(kind){
   const volume=kind==='narrator'||kind==='dialogue'?(this.cfg[kind+'Volume']??85):this.cfg[kind]??this.cfg.fx;
   return volume/100*((this.cfg.master??100)/100)*(['music','ambient'].includes(kind)?this.duck:1);
 }
 levels(duration=.02){
   for(const [kind,bus] of Object.entries(this.buses)){
     const level=this.level(kind);
     if(duration===0){
       // Imported levels must apply even while the speech buses are idle.
       bus.gain.cancelScheduledValues(0);
       bus.gain.value=level;
     }else fadeGain(bus.gain,level,this.ac.currentTime,duration);
   }
 }
 source(c,clip,loop){
   const a=this.ac,src=a.createBufferSource(),bus=c.kind;
   const span=sustained(c);
   // Only a bounded action can repeat. A preset loop flag describes the
   // recording, not how long the action lasts in this particular scene.
   const len=span?Infinity:playbackLength(c,clip);
   src.buffer=clip.buffer;src.loop=loop;
   if(span)setActionLoop(src,clip);
   const start=a.currentTime+(loop||span?0:c.delay||0);
   const {vol,pan,disconnect}=route(a,src,this.scene?.[bus]??this.buses[bus],c,this.cfg,start,len);
   cueEnvelope(vol.gain,clip.scale,this.cfg,bus,start,loop?Infinity:len);
   const item={c,clip,vol,src,pan,start,ends:start+len};
   src.onended=()=>{this.fx.delete(item);disconnect(item.stopped)};
   if(!loop&&!span&&c.seconds)src.start(start,clip.offset,len);
   else src.start(start,clip.offset);
   return item;
 }
 stopItem(item,seconds){
   if(!item)return;
   item.stopped=true;
   const now=this.ac.currentTime;
   fadeGain(item.vol.gain,0,now,seconds);
   item.src.stop(now+seconds+.015);
 }
 release(item){
   const {kind}=item.c,gain=item.vol.gain,now=this.ac.currentTime;
   // A delayed action that never began has no tail to fade out.
   if(item.start>now){item.src.stop(now);return}
   const seconds=timing(this.cfg,kind+'Out'),end=this.block?.endsAt;
   // Never fade twice if the speech clock already started the release.
   const gated=this.scene?.[kind]&&end!=null&&end<=now;
   if(!gated){
     const level=gain.value;
     gain.cancelScheduledValues(now);
     fadeOut(gain,level,now,seconds,kind);
   }
   // This is a natural ending. Let the room response decay after the dry sound.
   item.src.stop(Math.max(now,(gated?end:now)+seconds+.015));
   if(kind==='fx')item.src.loop=false;
 }
 // Mobile browsers can delay the reader tick while Web Audio keeps looping.
 // Arm the two scene channels on the actual speech clock, never on a timer.
 // Music bypasses these gains. A ready next sentence cancels the fade.
 guardScene(b){
   if(b.endsAt!=null)return;
   const end=this.speech.scheduledEnd(b.end);
   if(end==null)return;
   b.endsAt=end;
   for(const [kind,node] of Object.entries(this.scene)){
     fadeOut(node.gain,1,end,timing(this.cfg,kind+'Out'),kind);
   }
 }
 finishScene(waiting=false){
   const music=waiting&&finalBeds(this.cues,this.startState,this.position).music;
   this.syncActions(this.position,false);
   for(const [key,item] of Object.entries(this.loops)){
     if(key==='music'&&music&&keyOf(music)===keyOf(item.c))continue;
     this.release(item);delete this.loops[key];
   }
   this.scene=null;
   this.deferredAt=null;
   this.waitUntil=0;
 }
 silenceFx(){
   for(const v of this.fx)this.stopItem(v,.055);
   for(const v of this.ranges.values())this.stopItem(v,.055);
   this.ranges.clear();
   this.fx.clear();this.waitUntil=0;this.deferredAt=null;this.resumeAt=null;this.pausedClips.length=0;this.seekVersion++;this.seeking=null;
 }
 syncLoops(pos=this.position){
   if(this.entering||this.seeking)return;
   const wanted=finalBeds(this.cues,this.startState,pos);
   for(const kind of ['music','ambient','ambient2']){
     const prev=this.loops[kind],c=wanted[kind],key=c&&keyOf(c);
     if(prev&&key&&keyOf(prev.c)===key&&['spatial','room','filter','pan'].every(k=>prev.c[k]===c[k])){
       // Keep the original envelope intact when a bed continues across floors.
       prev.c=c;
       continue;
     }
     const clip=key&&this.clips.get(key);
     if(prev){this.release(prev);delete this.loops[kind]}
     if(clip?.buffer)this.loops[kind]=this.source(c,clip,true);
   }
   this.syncActions(pos);
 }
 // Key by cue, not asset: overlapping ranges can share decoded audio
 // while having independent end positions, placement and fades.
 syncActions(pos,allowStart=true){
   for(const item of this.fx){
     if(allowStart&&(item.rowEnd==null||pos<item.rowEnd))continue;
     this.fx.delete(item);
     if(item.ends>this.ac.currentTime)this.release(item);
   }
   for(const [cue,item] of this.ranges){
     if(allowStart&&covers(cue,pos))continue;
     this.release(item);this.ranges.delete(cue);
   }
   if(!allowStart)return;
   for(const cue of this.cues){
     if(!covers(cue,pos)||this.ranges.has(cue))continue;
     if(cue.at===pos&&this.speech?.awaitingStart(pos))continue;
     const clip=this.clips.get(keyOf(cue));
     if(clip?.buffer)this.ranges.set(cue,this.source(cue,clip,false));
   }
 }
 get readingSpeed(){return this.speech?.speed||this.cfg.speed}
 preload(pos,signal,end){
   const wanted=Object.values(finalBeds(this.cues,this.startState,pos));
   // Keep distant network lookups out of the way of early retries.
   const speed=this.readingSpeed,horizon=Math.max(speed*.55,30);
   const list=wanted.concat(this.cues.filter(c=>{
     if(covers(c,pos)||onAnchor(c,pos)&&this.clips.get(keyOf(c))?.ready)return true;
     if(end!=null)return c.id!=='stop'&&c.at>=pos&&c.at<end;
     const ahead=c.id.startsWith('ref-')?Math.max(18,speed*.32):c.id==='net'?horizon:Math.max(horizon,160);
     return c.id!=='stop'&&c.at>=pos&&c.at<=pos+ahead;
   }));
   // Prime immediate one-shots before long background downloads.
   const first=c=>c.kind==='fx'&&c.at<=pos+Math.max(4,speed/15);
   list.sort((a,b)=>Number(first(b))-Number(first(a)));
   const needed=new Set(list.map(keyOf));
   for(const [k,value] of this.clips)if(!needed.has(k)){
     value.controller?.abort();this.clips.delete(k);
   }
   for(const cue of list){
     const k=keyOf(cue);
     if(this.clips.has(k))continue;
     const same=this.loops[cue.layer===2?'ambient2':cue.kind];
     if(same&&keyOf(same.c)===k){this.clips.set(k,same.clip);continue}
     const pending={controller:new AbortController()};
     const request=AbortSignal.any([signal,pending.controller.signal]);
     this.clips.set(k,pending);
     this.reports.delete(k);
     const urgent=cue.at<=pos+Math.max(1,speed/30);
     pending.ready=within(request,30000,'加载音频超时',attempt=>this.bank.resolve(cue,this.ac,attempt,urgent)).then(clip=>{
       if(signal.aborted||this.clips.get(k)!==pending)return;
       this.clips.set(k,clip);
       // Keep the result after large decoded buffers leave the preload window.
       this.reports.set(k,clipReport(cue,clip));
       if(this.state==='playing'){
         if(this.seeking)this.tick();
         // Recheck the current interval, not the one that started the download.
         else if(cue.kind!=='fx'||sustained(cue)){
           if(this.block)this.tick();
           else this.syncLoops();
         }
       }
       this.paint('clip');
     }).catch(e=>{
       if(signal.aborted||this.clips.get(k)!==pending)return;
       pending.error=e.message;this.reports.set(k,{error:e.message});this.paint('clip');
     });
   }
 }
 get buffering(){
   if(this.reserving)return '已备好 '+this.reserveSeconds.toFixed(1)+' 秒';
   const b=this.block;
   if(!b||b.ready||b.error)return '';
   return '第 '+b.row.line+' 段 · '+(b.lines?'配音 '+b.spoken+'/'+b.lines:'准备中');
 }
 // A block spans one spoken sentence or the unvoiced space before it.
 // Start only what is due in this block. Other downloads can finish later.
 get nextBlock(){return this.ahead?.[0]}
 fillBlocks(){
   let pos=this.ahead.at(-1)?.end??this.block?.end??this.position;
   const fresh=[];
   const rows=this.book.rows,first=rows.findIndex(row=>row.end>this.position);
   if(first<0)return;
   // Bound only decoded samples and sound downloads, never the synthesis queue.
   // Include the whole contiguous reserve in Web Audio scheduling even if
   // it spans many very short paragraphs. Keep the usual lookahead for gaps.
   const segments=this.speech.segments,through=this.speech.readyThrough(this.position);
   let r=first,i=this.speech.index;
   while(r<rows.length&&(pos<through||this.ahead.length+fresh.length<6&&r<first+3)){
     const row=rows[r];
     if(pos>=row.end){r++;continue}
     while(i>=0&&i<segments.length&&segments[i].end<=pos)i++;
     const line=segments[i];
     const end=line?Math.min(row.end,line.start>pos?line.start:line.end):row.end;
     fresh.push({row,from:pos,end,spoken:0,ready:false});
     pos=end;
   }
   if(!fresh.length)return;
   this.preload(this.position,this.signal,pos);
   for(const b of fresh){
     if(!this.block)this.block=b;else this.ahead.push(b);
     this.prepareBlock(b);
   }
 }
 prepareBlock(block){
   const {from,end}=block,current=this.signal,version=this.seekVersion;
   const valid=()=>!current.aborted&&version===this.seekVersion;
   const update=()=>{if(valid()&&this.block===block)this.paint('buffer')};
   // preload() handles all effects separately. A missing clip must never
   // hold up this line or any of the following lines on the audio clock.
   const speech=this.speech.prepareRange(from,end,(done,total)=>{
     block.lines=total;block.spoken=done;update();
   });
   block.job=speech.then(error=>{
     if(!valid())return;
     block.error=error;
     block.ready=!error;
     this.scheduleReady();
     if(this.entering&&this.block===block&&this.state==='playing')this.tick();
     if(block.lines)this.paint('speech');
   });
   block.job.catch(e=>{if(valid())this.onError?.(e)});
 }
 // Out-of-order completions must not schedule speech across a missing line.
 scheduleReady(){
   let last=this.block;
   if(!last?.ready)return;
   for(const b of this.ahead){
     if(!b.ready)break;
     if(last.endsAt!=null){
       if(this.ac.currentTime>=last.endsAt)break;
       for(const node of Object.values(this.scene))node.gain.cancelScheduledValues(0);
       last.endsAt=undefined;
     }
     last=b;
   }
   this.speech.allowThrough(last.end);
   if(this.scene)this.guardScene(last);
 }
 pauseForVoice(){
   const {speaker,message}=this.block.error;
   const detail=message+'，已停在这句，点播放重试';
   this.voiceError=speaker+' · '+detail;
   this.state='paused';this.ac.suspend().catch(()=>{});
   this.paint('pause');
   this.onVoiceError?.(this.voiceError,{speaker,detail});
 }
 enterBlock(){
   const b=this.block;
   if(b.error)return this.pauseForVoice();
   this.fillBlocks();
   this.last=this.ac.currentTime;
   if(!this.scene){
     this.scene={};
     for(const kind of ['fx','ambient']){
       const node=this.scene[kind]=this.ac.createGain();
       node.gain.value=1;node.connect(this.buses[kind]);
     }
   }
   this.speech.advance(this.position,this.position,this.last);
   this.scheduleReady();
   this.syncLoops();
   if(!b.quiet)this.fire(this.position-1,this.position);
 }
 // Count playable time only up to the first missing line. No wall-clock
 // timer can force playback to start with a hole in that reserve.
 get canStartEarly(){
   return this.state==='loading'&&this.reserving&&!!this.releaseReserve;
 }
 startEarly(){
   if(!this.canStartEarly)return false;
   this.releaseReserve();
   this.releaseReserve=null;
   return true;
 }
 async reserveSpeech(signal){
   if(!this.block.lines||this.pendingStart||this.ac.state!=='running')return;
   const speech=this.speech,first=speech.index,lines=speech.segments;
   let seconds=0,wake;
   const early=new Promise(resolve=>wake=resolve);
   signal.addEventListener('abort',wake,{once:true});
   try{
     for(let i=first;i>=0&&i<lines.length;i++){
       // Disabled tracks still advance by reading speed. They are not
       // missing recordings and must not hold up the preceding speech.
       if(i>first&&lines[i].start!==lines[i-1].end)break;
       speech.prepare(i);
       const state=speech.pending.get(i);
       if(!state||state.failed)break;
       if(!state.buffer){
         if(!seconds)break;
         this.reserveSeconds=seconds;
         this.reserving=true;this.releaseReserve=wake;
         this.paint('buffer');
         await Promise.race([state.ready,early]);
         if(signal.aborted||!this.releaseReserve||this.pendingStart)break;
       }
       const duration=speech.preparedDuration(i-first);
       if(!duration)break;
       seconds+=duration;
       if(seconds>=speech.reserveTarget)break;
     }
   }finally{
     signal.removeEventListener('abort',wake);
     if(this.signal===signal){
       this.reserving=false;this.releaseReserve=null;this.reserveSeconds=0;
     }
   }
 }
 async load(book,cues,previous,hold,signal,offset=0,voice=null){
   this.interrupt(true);
   this.state='loading';this.position=clamp(offset,0,book.total);this.book=book;this.startState=previous;this.cues=cues;this.hold=hold;
   this.control=new AbortController();
   this.signal=AbortSignal.any([signal,this.control.signal]);
   const current=this.signal;
   this.voiceError='';
   if(voice){
     this.speech=new Narration(book,{...voice,byParagraph:true,buses:this.buses,mix:this.cfg,bed:this.bed?.gain},this.ac,current,this.position);
   }
   if(this.speech?.segments.length)this.fillBlocks();
   if(!this.block)this.preload(this.position,current);
   this.paint('load');
   if(this.block){
     await this.block.job;
     current.throwIfAborted();
     await this.reserveSpeech(current);
   }
   else{
     const early=[...Object.values(finalBeds(cues,previous,this.position)),...cues.filter(c=>covers(c,this.position)||c.at>=this.position&&c.at<this.position+Math.max(4,this.cfg.speed/15))];
     const timeoutMs=early.some(c=>c.id==='net'||c.id.startsWith('ref-'))?5200:2400;
     let timeout;
     try{
       await Promise.race([Promise.all(early.map(c=>this.clips.get(keyOf(c))?.ready)),new Promise(f=>timeout=setTimeout(f,timeoutMs))]);
     }finally{clearTimeout(timeout)}
   }
   current.throwIfAborted();
   if(this.pendingStart||['interrupted','suspended'].includes(this.ac.state)){
     this.pendingStart=true;
     this.state='paused';this.paint('pause');return;
   }
   this.begin();
 }
 deferStart(){
   if(this.state!=='loading')return;
   this.pendingStart=true;this.startEarly();
   this.ac.suspend().catch(()=>{});
 }
 begin(){
   this.pendingStart=false;
   this.state='playing';this.last=this.ac.currentTime;this.lastPreload=this.position;
   if(this.block)this.enterBlock();
   else{this.syncLoops();this.fire(this.position-1,this.position)}
   this.timer=setInterval(()=>this.tick(),65);
   if(this.state==='playing')this.paint('play');
 }
 playEffect(c,clip){
   const rowEnd=this.book.rows[c.line-1]?.end??this.book.rows.find(r=>r.end>c.at)?.end;
   if(this.entering||this.seeking||this.position>=rowEnd){c.skipped=true;return}
   delete c.skipped;
   const item=this.source(c,clip,false);
   item.rowEnd=rowEnd;
   this.fx.add(item);
   if(c.wait&&!this.speech?.playing&&Number.isFinite(item.ends))this.waitUntil=Math.max(this.waitUntil,item.ends);
 }
 fire(start,end){
   if(this.deferredAt===start)start--;
   this.deferredAt=null;
   for(const c of this.cues){
     if(c.kind!=='fx'||sustained(c)||c.at<=start||c.at>end)continue;
     if(c.at===end&&this.speech?.awaitingStart(end)){this.deferredAt=end;continue}
     const key=keyOf(c),clip=this.clips.get(key);
     // A regular tick can pass a short anchor at high reading speed.
     // A late download, however, must still belong to the current word.
     if(clip?.buffer){this.playEffect(c,clip);continue}
     c.skipped=true;
     if(!clip?.ready||clip.error)continue;
     const version=this.seekVersion;
     const playLate=()=>{
       if(version!==this.seekVersion||this.signal.aborted)return;
       if(this.state==='paused'){this.pausedClips.push(playLate);return}
       if(this.state!=='playing')return;
       // Web Audio may have passed the anchor while the UI was throttled.
       if(this.speech?.playing)this.tick();
       if(this.state!=='playing'||version!==this.seekVersion)return;
       const loaded=this.clips.get(key);
       if(!loaded?.buffer||!onAnchor(c,this.position))return;
       this.playEffect(c,loaded);this.paint('clip');
     };
     clip.ready.then(playLate);
   }
 }
 tick(){
   if(this.state!=='playing')return;
   const now=this.ac.currentTime,old=this.position;
   if(this.entering){
     this.last=now;
     if(this.block.error)return this.pauseForVoice();
     if(!this.block.ready)return;
     this.entering=false;this.enterBlock();this.paint('buffer');return;
   }
   if(this.seeking){
     const {keys,until}=this.seeking;
     if(now<until&&keys.some(k=>{const v=this.clips.get(k);return v?.ready&&!v.error})){
       this.last=now;return;
     }
     this.seeking=null;this.last=now;this.syncLoops();this.fire(old-1,old);this.paint('seek');return;
   }
   if(this.waitUntil>now){this.last=now;return}
   const delta=Math.max(0,now-Math.max(this.waitUntil,this.last));this.waitUntil=0;this.last=now;
   const natural=Math.min(this.book.total,old+delta*this.cfg.speed/60);
   const playing=this.speech?.playing;
   const next=this.speech?.advance(old,natural,now)??natural;
   if(this.block&&this.speech?.playing!==playing)this.scheduleReady();
   const blocking=!this.speech?.playing&&this.cues.find(c=>c.kind==='fx'&&!sustained(c)&&c.wait&&c.at>old&&c.at<=next&&this.clips.get(keyOf(c))?.buffer);
   this.position=blocking?.at??next;
   // Fire before pruning the previous window. A tick often lands a fraction
   // of a character beyond an effect sitting exactly on the preload boundary.
   if(this.nextBlock&&this.position>=this.block.end){
     const edge=this.block.end;
     // Don't start the next sentence or replay a missed last action in a gap.
     const gap=!this.nextBlock.ready||(this.block.endsAt!=null&&now>=this.block.endsAt);
     this.position=edge;
     if(gap)this.finishScene(true);
     // A delayed UI tick can skip the last word of a short sentence.
     // Keep the boundary itself for enterBlock so its cue fires only once.
     else if(this.block.row===this.nextBlock.row&&old<edge-1)this.fire(old,edge-1);
     this.block=this.ahead.shift();
     this.entering=!this.block.ready;
     if(this.block.error)return this.pauseForVoice();
     if(!this.entering)this.enterBlock();
     this.paint('buffer');return;
   }
   this.syncLoops();this.fire(old,this.position);
   if(!this.block&&this.position-this.lastPreload>Math.max(12,this.readingSpeed/10)){
     this.preload(this.position,this.signal);this.lastPreload=this.position;
   }
   if(this.position>=this.book.total){
    this.state='ended';clearInterval(this.timer);this.speech?.stop();
    // During auto-continue only the current, unexpired music may bridge replies.
    this.finishScene(this.hold);
    this.paint('ended');return;
   }
   this.paint();
 }
 seek(pos,trigger=false){
   if(!['playing','paused'].includes(this.state))return;
   this.voiceError='';
   this.position=clamp(pos,0,this.book.total);this.last=this.ac.currentTime;
   this.silenceFx();this.speech?.reset(this.position);this.lastPreload=this.position;
   if(this.pendingStart){
     this.pendingStart=false;
     this.timer=setInterval(()=>this.tick(),65);
   }
   if(trigger)for(const cue of this.cues){
     const key=keyOf(cue);
     if(cue.at!==this.position)continue;
     delete cue.skipped;
     if(this.clips.get(key)?.error)this.clips.delete(key);
   }
   this.ahead=[];
   if(this.speech?.segments.length){
     this.finishScene(true);
     this.block=null;this.fillBlocks();
     this.entering=!!this.block;
     if(this.block){
       this.block.quiet=!trigger;
       this.paint('seek');return;
     }
   }
   this.preload(this.position,this.signal);
   if(trigger){
     const keys=this.cues.filter(c=>c.at===this.position&&c.kind==='fx').map(keyOf);
     // A deliberate jump onto a not-yet-loaded action holds the cursor for
     // its decode. Normal reading never waits this long for a late effect.
     if(keys.some(k=>this.clips.get(k)?.ready)){
       this.seeking={keys,until:this.last+5.2};
       this.finishScene(true);
     }
   }
   this.syncLoops();
   if(trigger&&!this.seeking){
     if(this.state==='playing')this.fire(this.position-1,this.position);
     else this.resumeAt=this.position;
   }
   this.paint('seek');
 }
 pause(){
   if(this.state!=='playing')return;
   this.tick();if(this.state==='ended')return;
   this.state='paused';this.ac.suspend().catch(()=>{});this.paint('pause');
 }
 async resume(){
   if(this.state!=='paused')return;
   await this.unlock(this.signal);
   if(this.state!=='paused')return;
   if(this.pendingStart){this.begin();return}
   if(this.voiceError)this.seek(this.position,true);
   this.last=this.ac.currentTime;this.state='playing';
   if(this.resumeAt!=null){this.fire(this.resumeAt-1,this.resumeAt);this.resumeAt=null}
   for(const play of this.pausedClips.splice(0))play();
   this.paint('play');
 }
 interrupt(keep=false){
   clearInterval(this.timer);this.control?.abort();this.speech=null;this.silenceFx();
   this.voiceError='';this.block=this.scene=null;this.ahead=[];this.entering=false;this.pendingStart=false;this.reserving=false;this.releaseReserve=null;this.reserveSeconds=0;
   this.clips.clear();this.reports.clear();
   for(const [kind,v] of Object.entries(this.loops)){
     if(keep&&kind==='music')continue;
     this.stopItem(v,.14);delete this.loops[kind];
   }
   if(!keep&&this.ac?.state==='suspended'){this.ac.close().catch(()=>{});this.ac=null;this.buses={}}
   this.position=0;this.cues=[];this.startState={};this.book=null;this.state='idle';
 }
}
