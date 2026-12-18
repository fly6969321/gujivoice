// Capture on the document so a replacement chat or a theme's bubble handlers
// cannot eat the gesture. Pointer, touch and compatibility clicks can all come
// from the same pair of taps. Only one of them should open the menu.
const interval=420;
const near=(a,b,radius)=>a.id===b.id&&a.floor===b.floor&&Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)<=radius;

export function bindReadingGestures({cfg,eligible,double,single,dismiss}){
 let down,previous,mobile,matched,timer;
 function reset(){
   clearTimeout(timer);down=previous=mobile=matched=null;
 }
 function hit(e,point=e){
   if(!cfg.enabled||(!cfg.doubleTap&&!cfg.tap)||!point)return;
   const target=e.target?.nodeType===3?e.target.parentElement:e.target;
   const floor=target?.closest?.('#chat .mes[mesid] .mes_text');
   if(!floor||target.closest('a,summary,[contenteditable=true],[role=button],audio,video,label'))return;
   const id=Number(floor.closest('.mes[mesid]').getAttribute('mesid'));
   if(!eligible(id,target))return;
   return {id,target,floor,clientX:point.clientX,clientY:point.clientY,time:performance.now()};
 }
 function consume(e){
   if(e.cancelable)e.preventDefault();
   e.stopPropagation();
 }
 function tap(e,point,native=false){
   const pair=previous&&point.time-previous.time<=interval&&near(previous,point,38);
   clearTimeout(timer);
   // A tap outside the menu only dismisses it, even with paragraph seeking enabled.
   if(dismiss?.()){consume(e);previous=null;matched=point;return}
   if(cfg.doubleTap&&(native||pair)){
     consume(e);previous=null;matched=point;
     double(point,point.id);
     return;
   }
   previous=point;
   if(!cfg.tap||!document.getSelection()?.isCollapsed)return;
   const seek=()=>{if(cfg.enabled&&cfg.tap&&point.floor.isConnected&&eligible(point.id,point.target)&&document.getSelection()?.isCollapsed)single(point,point.id)};
   if(cfg.doubleTap&&(e.type!=='click'||e.detail))timer=setTimeout(seek,interval+10);
   else seek();
 }
 function begin(e){
   const touch=e.type==='touchstart';
   if(touch?e.touches.length!==1:e.isPrimary===false){reset();return}
   if(!touch&&(e.pointerType==='mouse'||e.button!==0))return;
   if(touch&&down?.source==='pointer')return;
   const p=touch?e.touches[0]:e,point=hit(e,p);
   if(!point){reset();return}
   down={...point,source:touch?'touch':'pointer',key:touch?p.identifier:p.pointerId};
 }
 function track(e){
   if(!down||!e.type.startsWith(down.source))return;
   const touch=down.source==='touch',end=e.type==='pointerup'||e.type==='touchend';
   const p=touch?e.changedTouches[0]:e;
   if(!p||down.key!==(touch?p.identifier:p.pointerId))return;
   if(Math.hypot(p.clientX-down.clientX,p.clientY-down.clientY)>14||performance.now()-down.time>450){
     reset();return;
   }
   if(!end)return;
   const point=hit(e,p),first=down;down=null;
   if(!point||first.floor!==point.floor){reset();return}
   mobile=point;
   tap(e,point);
 }
 function click(e){
   if(e.button!==0)return;
   const point=hit(e);if(!point)return;
   if(mobile&&point.time-mobile.time<750&&near(mobile,point,40)){
     if(matched===mobile)consume(e);
     return;
   }
   if(e.type==='dblclick'){
     if(!cfg.doubleTap)return;
     if(matched&&point.time-matched.time<200&&near(matched,point,40)){consume(e);return}
     tap(e,point,true);
   }else tap(e,point);
 }
 for(const type of ['pointerdown','touchstart'])document.addEventListener(type,begin,{capture:true,passive:true});
 for(const type of ['pointermove','touchmove','pointerup','touchend'])
   document.addEventListener(type,track,{capture:true,passive:type.endsWith('move')});
 for(const type of ['pointercancel','touchcancel'])document.addEventListener(type,reset,true);
 for(const type of ['click','dblclick'])document.addEventListener(type,click,true);
 return reset;
}
