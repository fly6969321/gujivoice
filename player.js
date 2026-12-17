import {finalBeds,clamp} from './score.js';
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
   this.position=0;this.state='idle';this.hold=false;this.duck=1;
 }
 async unlock(){
   if(!this.ac){
    const a=this.ac=new AudioContext();
    const comp=a.createDynamicsCompressor();
    comp.threshold.value=-12;comp.ratio.value=5;comp.connect(a.destination);
    for(const kind of ['music','ambient','fx']){
      const bus=this.buses[kind]=a.createGain();bus.gain.value=this.cfg[kind]/100;bus.connect(comp);
    }
   }
   await this.ac.resume();
   if(this.ac.state!=='running')throw Error('请再点一次播放来启用音频');
 }
 levels(){
   for(const [kind,bus] of Object.entries(this.buses))fade(bus.gain,this.cfg[kind]/100*(kind==='fx'?1:this.duck),this.ac.currentTime,.12);
 }
 source(c,clip,loop){
   const a=this.ac,src=a.createBufferSource(),vol=a.createGain(),pan=a.createStereoPanner();
   pan.pan.value=c.pan||0;
   src.buffer=clip.buffer;src.loop=loop;
   src.connect(pan).connect(vol).connect(this.buses[c.kind]);
   vol.gain.value=0;
   const len=!loop?.009:c.kind==='music'?1.9:.8;
   const level=clip.scale*c.gain;
   const away=c.id==='walk'&&c.away&&!loop;
   fade(vol.gain,level*(away?1.32:1),a.currentTime,len);
   if(away){
     vol.gain.linearRampToValueAtTime(level*.49,a.currentTime+.95);
     vol.gain.linearRampToValueAtTime(level*.075,a.currentTime+2.5);
   }
   if(!loop&&c.id==='knock'&&c.seconds)src.start(0,clip.offset,c.seconds);
   else src.start(0,clip.offset);
   const item={c,clip,vol,src,pan};
   src.onended=()=>{this.fx.delete(item);src.disconnect();vol.disconnect();pan.disconnect()};
   return item;
 }
 stopItem(item,seconds){
   if(!item)return;
   fade(item.vol.gain,0,this.ac.currentTime,seconds);
   item.src.stop(this.ac.currentTime+seconds+.015);
 }
 silenceFx(){
   for(const v of this.fx)this.stopItem(v,.055);
   this.fx.clear();
 }
 syncLoops(){
   const wanted=finalBeds(this.cues,this.startState,this.position);
   for(const kind of ['music','ambient']){
     const prev=this.loops[kind],c=wanted[kind],key=c&&keyOf(c);
     if(prev&&key&&keyOf(prev.c)===key){
       if(prev.c!==c){
         fade(prev.vol.gain,prev.clip.scale*c.gain,this.ac.currentTime,.5);
         prev.pan.pan.setTargetAtTime(c.pan||0,this.ac.currentTime,.18);
         prev.c=c;
       }
       continue;
     }
     const clip=key&&this.clips.get(key);
     if(prev){this.stopItem(prev,kind==='music'?1.85:.8);delete this.loops[kind]}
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
     const same=this.loops[cue.kind];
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
   const early=[...Object.values(previous),...cues.filter(c=>c.at>=this.position&&c.at<this.position+12)];
   await Promise.race([Promise.all(early.map(c=>this.clips.get(keyOf(c))?.ready)),new Promise(f=>setTimeout(f,2400))]);
   current.throwIfAborted();
   this.state='playing';this.last=this.ac.currentTime;this.lastPreload=0;
   this.syncLoops();this.fire(this.position-1,this.position);
   this.timer=setInterval(()=>this.tick(),65);this.paint('play');
 }
 fire(start,end){
   for(const c of this.cues){
     if(c.kind!=='fx'||c.at<=start||c.at>end)continue;
     const clip=this.clips.get(keyOf(c));
     if(!clip?.buffer||end-c.at>this.cfg.speed/100){c.skipped=true;continue}
     if(this.fx.size>=4){
       const first=this.fx.values().next().value;this.stopItem(first,.07);this.fx.delete(first);
     }
     this.fx.add(this.source(c,clip,false));
   }
 }
 tick(){
   if(this.state!=='playing')return;
   const now=this.ac.currentTime,old=this.position;
   this.position=Math.min(this.book.total,old+(now-this.last)*this.cfg.speed/60);this.last=now;
   if(this.position-this.lastPreload>Math.max(12,this.cfg.speed/10)){
     this.preload(this.position,this.signal);this.lastPreload=this.position;
   }
   this.syncLoops();this.fire(old,this.position);
   if(this.position>=this.book.total){
    this.state='ended';clearInterval(this.timer);
    if(!this.hold){
      for(const v of Object.values(this.loops))this.stopItem(v,1.35);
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
   if(trigger&&this.state==='playing')this.fire(this.position-1,this.position);
   this.paint('seek');
 }
 pause(){
   if(this.state!=='playing')return;
   this.tick();if(this.state==='ended')return;
   this.state='paused';this.ac.suspend().catch(()=>{});this.paint('pause');
 }
 async resume(){
   if(this.state!=='paused')return;
   await this.unlock();
   if(this.state!=='paused')return;
   this.last=this.ac.currentTime;this.state='playing';this.paint('play');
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
