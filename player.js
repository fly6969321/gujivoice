import {route,timing,buzz} from './acoustics.js';
import {finalBeds,clamp} from './score.js';
const cueBus=c=>c.kind==='fx'&&c.wait?'wait':c.kind;
export const keyOf=c=>c.id==='net'?c.kind+'|'+c.q:c.id;
function fade(gain,level,now,duration){
 if(gain.cancelAndHoldAtTime)gain.cancelAndHoldAtTime(now);
 else{const v=gain.value;gain.cancelScheduledValues(now);gain.setValueAtTime(v,now)}
 gain.linearRampToValueAtTime(level,now+duration);
}
export class Player{
 constructor(cfg,bank,paint){
   this.cfg=cfg;this.bank=bank;this.paint=paint;
   this.loops={};this.fx=new Set();this.buses={};this.clips=new Map();this.cues=[];this.startState={};
   this.position=0;this.state='idle';this.hold=false;this.duck=1;this.waitUntil=0;
 }
 async unlock(){
   if(!this.ac){
    const a=this.ac=new AudioContext();
    const comp=a.createDynamicsCompressor();
    comp.threshold.value=-12;comp.ratio.value=5;comp.connect(a.destination);
    for(const kind of ['music','ambient','fx','wait']){
      const bus=this.buses[kind]=a.createGain();bus.gain.value=this.level(kind);bus.connect(comp);
    }
   }
   await this.ac.resume();
   if(this.ac.state!=='running')throw Error('请再点一次播放来启用音频');
 }
 level(kind){
   const volume=this.cfg[kind]??this.cfg.fx;
   return volume/100*((this.cfg.master??100)/100)*(['music','ambient'].includes(kind)?this.duck:1);
 }
 levels(){
   for(const [kind,bus] of Object.entries(this.buses))fade(bus.gain,this.level(kind),this.ac.currentTime,.12);
 }
 source(c,clip,loop){
   const a=this.ac,src=a.createBufferSource(),bus=cueBus(c);
   src.buffer=clip.buffer;src.loop=loop;
   const start=a.currentTime+(loop?0:c.delay||0);
   const len=Math.max(.01,Math.min(clip.buffer.duration-clip.offset||3,c.seconds||Infinity));
   const {vol,pan,disconnect}=route(a,src,this.buses[bus],c,this.cfg,start,len);
   const level=clip.scale*c.gain*(clip.item?.volume??100)/100;
   vol.gain.value=0;
   fade(vol.gain,level,start,Math.min(timing(this.cfg,bus+'In'),loop?8:len*.4));
   if(!loop&&vol.gain.setValueAtTime){
     vol.gain.setValueAtTime(level,start+len-Math.min(len*.48,timing(this.cfg,bus+'Out')));
     vol.gain.linearRampToValueAtTime(0,start+len);
   }
   const item={c,clip,vol,src,pan,ends:start+len};
   src.onended=()=>{clearTimeout(item.timer);this.fx.delete(item);disconnect()};
   if(!loop&&c.seconds)src.start(start,clip.offset,c.seconds);
   else src.start(start,clip.offset);
   if(!loop&&this.cfg.vibration&&(c.vibrate??(clip.item?.vibration||/^(?:thunder|knock|lock|ping|doorClose_1)$/.test(c.id)))){
     const trigger=()=>{if(this.state==='playing')buzz(this.cfg,clip.item?.vibration||this.cfg.buzzMs||55)};
     if(c.delay)item.timer=setTimeout(trigger,c.delay*1000);else trigger();
   }
   return item;
 }
 stopItem(item,seconds){
   if(!item)return;
   clearTimeout(item.timer);
   fade(item.vol.gain,0,this.ac.currentTime,seconds);
   item.src.stop(this.ac.currentTime+seconds+.015);
 }
 silenceFx(){
   for(const v of this.fx)this.stopItem(v,.055);
   this.fx.clear();this.waitUntil=0;this.resumeAt=null;buzz(this.cfg);
 }
 syncLoops(){
   const wanted=finalBeds(this.cues,this.startState,this.position);
   for(const kind of ['music','ambient','ambient2']){
     const prev=this.loops[kind],c=wanted[kind],key=c&&keyOf(c);
     if(prev&&key&&keyOf(prev.c)===key&&['spatial','room','filter','pan'].every(k=>prev.c[k]===c[k])){
       if(prev.c!==c){
         fade(prev.vol.gain,prev.clip.scale*c.gain*(prev.clip.item?.volume??100)/100,this.ac.currentTime,.5);
         prev.c=c;
       }
       continue;
     }
     const clip=key&&this.clips.get(key);
     if(prev){this.stopItem(prev,timing(this.cfg,prev.c.kind+'Out'));delete this.loops[kind]}
     if(clip?.buffer)this.loops[kind]=this.source(c,clip,true);
   }
 }
 async preload(pos,signal){
   const wanted=Object.values(finalBeds(this.cues,this.startState,pos));
   const list=wanted.concat(this.cues.filter(c=>c.id!=='stop'&&c.at>=pos&&c.at<=pos+Math.max(this.cfg.speed*.55,160)));
   const needed=new Set(list.map(keyOf));
   for(const k of this.clips.keys())if(!needed.has(k))this.clips.delete(k);
   for(const cue of list){
     const k=keyOf(cue);
     if(this.clips.has(k))continue;
     const same=this.loops[cue.layer===2?'ambient2':cue.kind];
     if(same&&keyOf(same.c)===k){this.clips.set(k,same.clip);continue}
     const pending={};
     this.clips.set(k,pending);
     pending.ready=this.bank.resolve(cue,this.ac,signal).then(clip=>{
       if(signal.aborted||this.clips.get(k)!==pending)return;
       this.clips.set(k,clip);
       if(this.state==='playing'&&cue.kind!=='fx')this.syncLoops();
       this.paint('clip');
     }).catch(e=>{
       if(signal.aborted||this.clips.get(k)!==pending)return;
       pending.error=e.message;this.paint('clip');
     });
   }
 }
 async load(book,cues,previous,hold,signal,offset=0){
   this.interrupt(true);
   this.state='loading';this.position=clamp(offset,0,book.total);this.book=book;this.startState=previous;this.cues=cues;this.hold=hold;
   this.control=new AbortController();
   this.signal=AbortSignal.any([signal,this.control.signal]);
   const current=this.signal;
   this.paint('load');
   this.preload(this.position,current);
   const early=[...Object.values(finalBeds(cues,previous,this.position)),...cues.filter(c=>c.at>=this.position&&c.at<this.position+12)];
   let timeout;
   try{
     await Promise.race([Promise.all(early.map(c=>this.clips.get(keyOf(c))?.ready)),new Promise(f=>timeout=setTimeout(f,2400))]);
   }finally{clearTimeout(timeout)}
   current.throwIfAborted();
   this.state='playing';this.last=this.ac.currentTime;this.lastPreload=this.position;
   this.syncLoops();this.fire(this.position-1,this.position);
   this.timer=setInterval(()=>this.tick(),65);this.paint('play');
 }
 fire(start,end){
   for(const c of this.cues){
     if(c.kind!=='fx'||c.at<=start||c.at>end)continue;
     const clip=this.clips.get(keyOf(c));
     if(!clip?.buffer||end-c.at>this.cfg.speed/100){c.skipped=true;continue}
     delete c.skipped;
     if(this.fx.size>=4){
       const first=this.fx.values().next().value;this.stopItem(first,.07);this.fx.delete(first);
     }
     const item=this.source(c,clip,false);
     this.fx.add(item);
     if(c.wait&&Number.isFinite(item.ends))this.waitUntil=Math.max(this.waitUntil,item.ends);
   }
 }
 tick(){
   if(this.state!=='playing')return;
   const now=this.ac.currentTime,old=this.position;
   if(this.waitUntil>now){this.last=now;return}
   const delta=Math.max(0,now-Math.max(this.waitUntil,this.last));this.waitUntil=0;this.last=now;
   const next=Math.min(this.book.total,old+delta*(this.book.sleep?1:this.cfg.speed/60));
   const blocking=this.cues.find(c=>c.kind==='fx'&&c.wait&&c.at>old&&c.at<=next&&this.clips.get(keyOf(c))?.buffer);
   this.position=blocking?.at??next;
   if(this.position-this.lastPreload>Math.max(12,this.cfg.speed/10)){
     this.preload(this.position,this.signal);this.lastPreload=this.position;
   }
   this.syncLoops();this.fire(old,this.position);
   if(this.position>=this.book.total){
    this.state='ended';clearInterval(this.timer);
    if(!this.hold){
      for(const v of Object.values(this.loops))this.stopItem(v,timing(this.cfg,v.c.kind+'Out'));
      this.loops={};
    }
    this.paint('ended');return;
   }
   this.paint();
 }
 seek(pos,trigger=false){
   if(!['playing','paused'].includes(this.state))return;
   this.position=clamp(pos,0,this.book.total);this.last=this.ac.currentTime;
   this.silenceFx();this.lastPreload=this.position;
   this.preload(this.position,this.signal);
   this.syncLoops();
   if(trigger){
     if(this.state==='playing')this.fire(this.position-1,this.position);
     else this.resumeAt=this.position;
   }
   this.paint('seek');
 }
 pause(){
   if(this.state!=='playing')return;
   this.tick();if(this.state==='ended')return;
   this.state='paused';buzz(this.cfg);this.ac.suspend().catch(()=>{});this.paint('pause');
 }
 async resume(){
   if(this.state!=='paused')return;
   await this.unlock();
   if(this.state!=='paused')return;
   this.last=this.ac.currentTime;this.state='playing';
   if(this.resumeAt!=null){this.fire(this.resumeAt-1,this.resumeAt);this.resumeAt=null}
   this.paint('play');
 }
 interrupt(keep=false){
   clearInterval(this.timer);this.control?.abort();this.silenceFx();
   this.clips.clear();
   if(!keep){
     for(const v of Object.values(this.loops))this.stopItem(v,.14);
     this.loops={};
     if(this.ac?.state==='suspended'){this.ac.close().catch(()=>{});this.ac=null;this.buses={}}
   }
   this.position=0;this.cues=[];this.startState={};this.book=null;this.state='idle';
 }
}
