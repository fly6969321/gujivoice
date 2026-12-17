import {clean,story} from './score.js';

const omit='script,style,iframe,pre,code,svg,details,button,textarea,select,input,[hidden],[aria-hidden=true],.mes_reasoning,.mes_buttons,.sdg-slot,.sdg-marker,.mes_img_container,.statusbar,[data-status-bar],[data-jijiphone],.jijiphone-embed';
const blocks='p,div,li,blockquote,h1,h2,h3,h4,h5,h6,tr';
// The very same walk supplies both the sound cues and the on-screen letters.
// Offsets inside a DOM Text are UTF-16. The audio clock counts Unicode code points.
export function readFloor(node){
 if(!node||node.closest('[hidden],[aria-hidden=true]'))throw Error('该楼正文尚未显示，等加载完成再播放');
 const nodes=[],runs=[];
 const rootStyle=getComputedStyle(node);
 if(rootStyle.display==='none'||rootStyle.visibility==='hidden'||rootStyle.opacity==='0')throw Error('该楼正文暂时不可见');
 let raw='';
 function visit(parent){
   for(const child of parent.childNodes){
     if(child.nodeType===3){
       if(child.data){nodes.push({node:child,base:raw.length,text:child.data});raw+=child.data}
       continue;
     }
     if(child.nodeType!==1||child.matches(omit))continue;
     if(child.tagName==='BR'){raw+='\n';continue}
     const style=getComputedStyle(child);
     if(style.display==='none'||style.visibility==='hidden'||style.opacity==='0')continue;
     const block=child.matches(blocks);
     if(block)raw+='\n';
     visit(child);
     if(block)raw+='\n';
   }
 }
 visit(node);
 const masked=clean(raw,true);
 const book=story(masked.replaceAll('\0','').split(/\n+/));
 let n=0,pos=0,at=0,last;
 for(const row of book.rows){
   for(const ch of row.text){
     pos=masked.indexOf(ch,pos);
     if(pos<0)throw Error('正文位置发生变化，请重试');
     while(n<nodes.length&&nodes[n].base+nodes[n].text.length<=pos)n++;
     const source=nodes[n];
     if(!source||pos<source.base)throw Error('无法定位正文');
     const offset=pos-source.base;
     if(last?.node!==source.node||last.endOffset!==offset){
       last={node:source.node,parent:source.node.parentElement,row,start:at,offsets:[offset]};runs.push(last);
     }
     last.endOffset=offset+ch.length;
     last.offsets.push(last.endOffset);last.end=++at;
     pos+=ch.length;
   }
 }
 return {node,book,runs};
}

function rangeOf(node,a,b){
 const range=document.createRange();
 range.setStart(node,a);range.setEnd(node,b);return range;
}
function highlights(mode,night){
 const registry=globalThis.CSS.highlights,sets=new Map();
 for(const kind of ['done','current','unread']){
   const name='guji-'+kind+(night&&kind==='done'?'-night':'');
   const set=new Highlight();registry.set(name,set);sets.set(kind,{name,set});
 }
 return {
   draw(run,i){
     for(const [kind,range] of run.marks||[])sets.get(kind).set.delete(range);
     run.marks=[];
     const offsets=run.offsets;
     function add(kind,a,b){
       if(b<=a)return;
       const r=rangeOf(run.node,offsets[a],offsets[b]);
       sets.get(kind).set.add(r);run.marks.push([kind,r]);
       if(kind==='current')return r;
     }
     if(mode==='highlight')add('done',0,i);
     else add('unread',i+1,offsets.length-1);
     if(i>=0&&i<offsets.length-1)return add('current',i,i+1);
   },
   clear(){for(const {name,set} of sets.values())if(registry.get(name)===set)registry.delete(name)}
 };
}
// Older WebViews lack the CSS Highlight API. Only wrap the original Text nodes,
// group each run into three slices, and preserve the original inline elements.
function spans(runs,mode,night){
 const groups=new Map();
 for(const run of runs){
   let group=groups.get(run.node);
   if(!group){
     const el=document.createElement('span');
     el.className='guji-reading';
     group={el,original:run.node.data,end:0};
     groups.set(run.node,group);
   }
   const {el,original,end}=group;
   el.append(original.slice(end,run.offsets[0]));
   const [before,now,after]=run.parts=['guji-read','guji-now','guji-next'].map(cls=>{
     const span=document.createElement('span');span.className=cls;el.append(span);return span;
   });
   if(mode==='highlight')before.classList.add(night?'guji-done-night':'guji-done');
   else after.classList.add('guji-unread');
   run.content=original;group.end=run.endOffset;
 }
 for(const [node,group] of groups){
   group.el.append(group.original.slice(group.end));node.replaceWith(group.el);
 }
 return {
   draw(run,i){
     const offsets=run.offsets;
     const a=offsets[Math.max(0,i)],b=offsets[Math.min(offsets.length-1,i+1)];
     const [before,now,after]=run.parts;
     before.textContent=run.content.slice(offsets[0],a);
     now.textContent=run.content.slice(a,b);
     after.textContent=run.content.slice(b,offsets.at(-1));
     return now;
   },
   clear(){
     for(const [node,{el,original}] of groups){
       if(el.textContent===original)el.replaceWith(node);
       else el.replaceWith(document.createTextNode(el.textContent));
     }
   }
 };
}
export class Reader{
 attach(floor,cfg){
   this.clear();
   this.floor=floor;this.runs=floor.runs.map(run=>({...run}));
   this.view=globalThis.CSS?.highlights&&globalThis.Highlight?highlights(cfg.readMode,cfg.night):spans(this.runs,cfg.readMode,cfg.night);
   this.index=0;this.initialized=false;
 }
 lineAt(element){
   return this.floor?.runs.find(run=>run.parent&&element.contains(run.parent))?.row;
 }
 connected(){
   const run=this.runs[this.index];
   return this.floor?.node.isConnected&&this.floor.node.contains(run.parts?.[1]||run.node);
 }
 clear(){this.view?.clear();this.view=null;this.floor=null;this.runs=[];this.caret=null}
 draw(at,scroll=false){
   if(!this.view)return;
   const runs=this.runs;
   // Normal playback only touches the current text run. A jump also updates
   // the intervening runs, in either direction.
   const old=this.index;
   while(this.index>0&&runs[this.index].start>at)this.index--;
   while(this.index<runs.length-1&&runs[this.index].end<=at)this.index++;
   for(let j=this.initialized?Math.min(old,this.index):0;j<=(this.initialized?Math.max(old,this.index):runs.length-1);j++){
     const run=runs[j],i=Math.min(run.end-run.start,Math.max(-1,at-run.start));
     if(run.i===i)continue;
     run.i=i;
     const mark=this.view.draw(run,i);
     if(j===this.index)this.caret=mark;
   }
   this.initialized=true;
   if(!scroll||!this.caret?.getBoundingClientRect)return;
   const chat=this.floor.node.closest('#chat');
   if(!chat)return;
   const rect=this.caret.getBoundingClientRect(),box=chat.getBoundingClientRect();
   if(rect.height&&box.height&&(rect.top<box.top+8||rect.bottom>box.bottom-24)){
     chat.scrollTop+=rect.top-box.top-box.height*.36;
   }
 }
}
