import {clean,story} from './score.js';

export const omit='script,style,iframe,pre,code,svg,details,button,textarea,select,input,draw,[hidden],[aria-hidden=true],.mes_reasoning,.mes_buttons,.sdg-slot,.sdg-marker,.mes_img_container,.statusbar,[data-status-bar],[data-jijiphone],.jijiphone-embed';
const blocks='p,div,li,blockquote,h1,h2,h3,h4,h5,h6,tr';
// The very same walk supplies both the sound cues and the on-screen letters.
// Offsets inside a DOM Text are UTF-16. The audio clock counts Unicode code points.
// Safe removal subset: literal runs, classes, anchors and one variable-length run.
// No dynamic expressions are evaluated from model output or from the text of a chat.
function excludePattern(text,source,flags){
 const atoms=source.replace(/\\[dDwWsSnrt\\.*+?()[\]{}|$^/]/g,'a').replace(/\[(?:\\.|[^\]\\])+\]/g,'a');
 if(!source||source.length>256||/[\\()[\]{}|]/.test(atoms)||((atoms.replace(/([+*])\?/g,'$1').match(/[+*?]/g)||[]).length>1)){
   throw Error('过滤正则仅支持字符、锚点、字符组及一个可变长度匹配');
 }
 let re;
 try{re=new RegExp(source,'g'+flags.replace(/g/g,''))}catch{throw Error('过滤正则格式不正确')}
 return text.replace(re,s=>'\0'.repeat(s.length));
}
export function maskStory(input,cfg={}){
 const from=String(cfg.readFrom||''),to=String(cfg.readTo||'');
 const mask=s=>'\0'.repeat(s.length);
 let a=from?input.indexOf(from):0;
 if(a<0)throw Error('未找到正文开始标记，请检查过滤设置');
 a+=from.length;
 const b=to?input.indexOf(to,a):input.length;
 if(b<0)throw Error('未找到正文结束标记，请检查过滤设置');
 let text=mask(input.slice(0,a))+input.slice(a,b)+mask(input.slice(b));
 for(const line of String(cfg.omitLines||'').split('\n')){
   const rule=line.trim();if(!rule)continue;
   const pattern=rule.match(/^\/(.+)\/([gimsu]*)$/);
   if(pattern){text=excludePattern(text,pattern[1],pattern[2]);continue}
   const cut=rule.indexOf('…');
   if(cut<=0||cut===rule.length-1){text=text.replaceAll(rule,mask(rule));continue}
   const left=rule.slice(0,cut),right=rule.slice(cut+1);
   let cursor=0,out='';
   while(cursor<text.length){
     const start=text.indexOf(left,cursor);
     if(start<0)break;
     const stop=text.indexOf(right,start+left.length);
     const end=stop<0?text.length:stop+right.length;
     out+=text.slice(cursor,start)+mask(text.slice(start,end));cursor=end;
   }
   text=out+text.slice(cursor);
 }
 return text;
}
export function positionAt(floor,node,offset){
 for(const run of floor.runs){
   if(run.node!==node)continue;
   const end=run.offsets.at(-1);
   if(offset<run.offsets[0]||offset>end)continue;
   const i=run.offsets.findIndex(v=>v>offset);
   return i<0?run.end-1:run.start+i-1;
 }
 return null;
}
export function pointInFloor(floor,event){
 const x=event.clientX,y=event.clientY;
 let caret;
 try{caret=document.caretPositionFromPoint?.(x,y)}catch{}
 if(caret?.offsetNode?.nodeType!==3){
   try{caret=document.caretRangeFromPoint?.(x,y)}catch{}
 }
 const node=caret?.offsetNode||caret?.startContainer;
 let offset=caret?.offset??caret?.startOffset;
 if(node?.nodeType===3&&floor.node.contains(node)){
   if(offset>0){
     const previous=offset-(node.data.charCodeAt(offset-1)>=0xdc00&&node.data.charCodeAt(offset-1)<=0xdfff?2:1);
     const box=rangeOf(node,Math.max(0,previous),offset).getBoundingClientRect?.();
     if(box&&box.left<=x&&box.right>=x&&box.top<=y&&box.bottom>=y)offset=Math.max(0,previous);
   }
   const at=positionAt(floor,node,offset);
   if(at!=null)return at;
   for(const run of floor.runs){
     const i=run.parts?.findIndex(part=>part.contains(node))??-1;
     if(i<0)continue;
     const extra=run.parts.slice(0,i).reduce((n,p)=>n+p.textContent.length,0);
     return positionAt(floor,run.node,run.offsets[0]+extra+offset);
   }
 }
 // Some mobile WebViews return the container or no caret for styled text.
 const p=event.target.closest(blocks);
 const block=p&&floor.node.contains(p)?p:floor.node;
 return floor.runs.find(r=>r.parent&&block.contains(r.parent))?.row.start??null;
}
export function readFloor(node,cfg,extra){
 if(!node||node.closest('[hidden],[aria-hidden=true]'))throw Error('该楼正文尚未显示，等加载完成再播放');
 const nodes=[],runs=[];
 const rootStyle=getComputedStyle(node);
 if(rootStyle.display==='none'||rootStyle.visibility==='hidden'||rootStyle.opacity==='0')throw Error('该楼正文暂时不可见');
 let raw='';
 const tilted=style=>/^(italic|oblique)/.test(style.fontStyle);
 function visit(parent,italic=false){
   for(const child of parent.childNodes){
     if(child.nodeType===3){
       if(!child.data)continue;
       // A streaming message may still contain literal Markdown. Do not
       // count bold markers or underscores inside identifiers as italics.
       const marks=[];
       if(!italic)for(const m of child.data.matchAll(/(?<!\*)\*(?![\s*])[^*\n]*?(?<!\s)\*(?!\*)|(?<![\w])_(?![\s_])[^_\n]*?(?<!\s)_(?!\w)/gu)){
         marks.push([m.index+1,m.index+m[0].length-1]);
       }
       nodes.push({node:child,base:raw.length,text:child.data,italic,marks});raw+=child.data;
       continue;
     }
     if(child.nodeType!==1||child.matches(omit))continue;
     if(typeof extra?.sdg_env==='string'&&child.localName===extra.sdg_env.toLowerCase()&&
       (extra.sdg_desc&&child.textContent.includes(extra.sdg_desc)||child.constructor.name==='HTMLUnknownElement'))continue;
     if(child.tagName==='BR'){raw+='\n';continue}
     const style=getComputedStyle(child);
     if(style.display==='none'||style.visibility==='hidden'||style.opacity==='0')continue;
     const block=child.matches(blocks);
     if(block)raw+='\n';
     visit(child,italic||child.matches('em,i')||(!tilted(rootStyle)&&tilted(style)));
     if(block)raw+='\n';
   }
 }
 visit(node);
 const masked=clean(raw,true,text=>maskStory(text,cfg),extra);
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
     // Only record positions after masking, in the same coordinates as
     // highlighting. Nested inline elements can belong to one thought.
     if(source.italic||source.marks.some(([a,b])=>offset>=a&&offset<b)){
       const spans=row.italics??=[],prior=spans.at(-1);
       if(prior?.end===at)prior.end++;
       else spans.push({start:at,end:at+1});
     }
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
function highlights(mode){
 const registry=globalThis.CSS.highlights,sets=new Map();
 for(const kind of mode==='reveal'?['current','unread']:['current']){
   const name='guji-'+kind;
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
     if(mode==='reveal')add('unread',i+1,offsets.length-1);
     if(i>=0&&i<offsets.length-1)return add('current',i,i+1);
   },
   clear(){for(const {name,set} of sets.values())if(registry.get(name)===set)registry.delete(name)}
 };
}
// Older WebViews lack the CSS Highlight API. Only wrap the original Text nodes,
// group each run into three slices, and preserve the original inline elements.
function spans(runs,mode){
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
   if(mode==='reveal')after.classList.add('guji-unread');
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
   this.view=globalThis.CSS?.highlights&&globalThis.Highlight?highlights(cfg.readMode):spans(this.runs,cfg.readMode);
   this.index=0;this.initialized=false;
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
