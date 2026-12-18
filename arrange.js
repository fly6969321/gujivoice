import {validTraits} from './fit.js';
import {matchAsset} from './assets.js';
import {channels,clamp,lengthOf,queryText} from './score.js';
import {attributes,directions,rooms,filters} from './acoustics.js';

function anchor(book,word,line,from=0){
 if(!word)throw Error('请填写触发词或字位');
 const hits=[];
 for(const r of book.rows){
   if(line&&r.line!==Number(line))continue;
   let index=-1;
   while((index=r.text.indexOf(word,index+1))>=0){
     const at=r.start+lengthOf(r.text.slice(0,index));
     if(at>=from)hits.push(at);
     if(hits.length>1)throw Error('「'+word+'」出现多次，请用更长的原句或直接填字位');
   }
 }
 if(!hits.length)throw Error('正文找不到「'+word+'」');
 return hits[0];
}
function literal(s=''){
 const value=s.trim().replace(/^\/(.*)\/[gimuys]*$/,'$1').replace(/^\^|\$$/g,'');
 if(/(?<!\\)[*+?()[\]{}|]/.test(value))throw Error('请用正文原词替换复杂正则');
 return value.replace(/\\([/^$.*+?()[\]{}|\\])/g,'$1');
}
const kindMap={music:'music',ambiance:'ambient',sfx:'fx',sfx_wait:'fx'};
function preset(value,table){
 const aliases={'正前方站立':'center','正前方':'center','路过（左→右）':'ltr','路过（右→左）':'rtl','大房间':'hall','小房间':'indoors','左侧':'left','右侧':'right'};
 return aliases[value]||Object.keys(table).find(k=>table[k]===value||k===value);
}
function readTags(raw,book){
 const list=[];
 for(const block of raw.matchAll(/<(Music|Ambiance|SFX_WAIT|SFX)>\s*([\s\S]*?)<\/\1>/gi)){
   const kind=kindMap[block[1].toLowerCase()];
   for(const line of block[2].matchAll(/\[([\s\S]*?)\]/g)){
     const fields=Object.create(null);
     for(const pair of line[1].split(/[,，]\s*(?=\w+\s*[:=])/)){
       const m=pair.match(/^\s*(\w+)\s*[:=]\s*(.*)$/s);
       if(m)fields[m[1].toLowerCase()]=m[2].trim();
     }
     const start=literal(fields.regex_start||fields.regex);
     const at=start?anchor(book,start):kind==='fx'?null:0;
     if(at===null)throw Error('动作音缺少触发原词');
     const end=literal(fields.regex_end);
     list.push({kind,id:fields.src,at,until:end?anchor(book,end,0,at+1):undefined,
       wait:block[1].toLowerCase()==='sfx_wait',spatial:preset(fields.spatial,directions),
       room:preset(fields.ir_description,rooms),gain:fields.volume===undefined?.8:Number(fields.volume)/100});
   }
 }
 if(!list.length)throw Error('未识别到 Music、Ambiance、SFX 或 SFX_WAIT 标签');
 return list;
}
export function normalizeCue(raw,book,assets,online){
 if(!raw||!Object.hasOwn(channels,raw.kind))throw Error('请检查声音分类');
 const {kind}=raw;
 const at=raw.at!=null?Number(raw.at):raw.word?anchor(book,String(raw.word),raw.line):kind!=='fx'?book.rows[Number(raw.line)-1]?.start:undefined;
 if(!Number.isInteger(at)||at<0||at>=book.total)throw Error('触发字位超出正文');
 const line=book.rows.find(r=>r.end>at).line;
 let id=raw.id;
 const stop=id==='stop'&&kind!=='fx',net=id==='net';
 const q=net?queryText(raw.q||raw.query):'';
 if(net&&(!online||!q))throw Error('请开启在线搜索并检查英文搜索词');
 if(!stop&&!net){
   const set=assets.filter(v=>v.kind===kind);
   const item=matchAsset(set,kind,id)||set.find(v=>v.name.split(' · ')[0]===id);
   if(!item)throw Error('声音库中没有匹配的「'+String(id||'未选素材')+'」');
   id=item.id;
 }
 const cue={kind,id,line,at,q,gain:clamp(raw.gain,0,1,.8),pan:clamp(raw.pan,-1,1,0),...attributes(raw)};
 if(net&&validTraits(raw.traits))cue.traits=validTraits(raw.traits);
 if(!stop&&kind!=='fx'&&(raw.until!=null||raw.endLine!=null)){
   const until=raw.until!=null?Number(raw.until):book.rows[Number(raw.endLine)-1]?.end;
   if(!Number.isInteger(until)||until<=at||until>book.total)throw Error('结束位置应在触发位置之后，且不能超过本楼');
   cue.until=until;
 }
 if(kind==='fx'&&raw.seconds>0)cue.seconds=clamp(raw.seconds,.1,600);
 if(kind==='fx'&&raw.startSec!=null&&Number.isFinite(+raw.startSec)&&+raw.startSec>=0)cue.startSec=+raw.startSec;
 if(id==='knock'&&raw.seconds>0)cue.seconds=clamp(raw.seconds,.05,4);
 if(raw.away&&!cue.spatial)cue.spatial='away';
 if(raw.matched&&typeof raw.matched==='string')cue.matched=raw.matched;
 return cue;
}
export function readPlan(text,book,assets,online){
 const str=text.trim().replace(/^```(?:json|xml)?\s*|\s*```$/gi,'');
 const data=str.startsWith('<')?readTags(str,book):JSON.parse(str);
 const list=Array.isArray(data)?data:data?.cues;
 if(!Array.isArray(list))throw Error('请提供 cues 数组');
 return list.map(c=>normalizeCue(c,book,assets,online)).sort((a,b)=>a.at-b.at);
}
function options(select,items,value){
 select.replaceChildren();
 for(const [id,label] of items){
   const opt=document.createElement('option');opt.value=id;opt.textContent=label;select.append(opt);
 }
 if(value!==undefined)select.value=value;
}
export function bindArrangement({$,bank,cfg,say,guard,preview,quiet,commit,abandon}){
 let current,draft=[],editing=-1;
 const book=()=>current.goal.book;
 const active=()=>{if(!current?.goal.valid())throw Error('楼层已变化，请重新打开编排')};
 const name=c=>bank.assets.find(i=>i.id===c.id)?.name||c.q||'淡出';
 const atText=(at,len=10)=>{
   const r=book().rows.find(row=>row.end>at);
   return r?Array.from(r.text).slice(at-r.start,at-r.start+len).join(''):'';
 };
 function close(){
   quiet();current=null;draft=[];editing=-1;
   $('arranger').hidden=true;$('cueList').replaceChildren();$('cueLines').replaceChildren();$('cueReference').open=false;$('cueData').value='';$('cueText').textContent='';
   $('cueQuote').value='';$('cueForm').hidden=true;
 }
 function refresh(){
   $('cueList').replaceChildren();
   $('cueData').value=JSON.stringify({cues:draft},null,2);
   $('cueTitle').textContent=current.goal.id+' 楼 · '+draft.length+' 处声音';
   draft.forEach((c,i)=>{
     if($('cueFilter').value&&$('cueFilter').value!==c.kind)return;
     const line=document.createElement('div');line.className='sound';
     const text=document.createElement('div');text.className='grow';text.textContent=name(c);
     const sub=document.createElement('small');
     sub.textContent=channels[c.kind]+(c.wait?' · 等待':'')+' · 第 '+c.line+' 段 · '+(c.at+1)+(c.until?'–'+c.until:'')+' 字「'+atText(c.at)+'」';
     text.append(sub);line.append(text);
     function button(title,fn){const b=document.createElement('button');b.textContent=title;b.onclick=guard(fn);line.append(b)}
     if(c.id!=='stop')button('听',()=>preview(c));
     button('改',()=>edit(i));
     button('删',()=>{quiet();draft.splice(i,1);cancel();refresh()});
     $('cueList').append(line);
   });
   if(!$('cueList').childElementCount)$('cueList').textContent='暂无声音，可手动添加。';
 }
 function locate(){
   const at=Number($('cueAt').value)-1;
   $('cueText').textContent=Number.isInteger(at)&&at>=0&&at<book().total?
     '第 '+book().rows.find(r=>r.end>at).line+' 段 · '+atText(at,38):'请输入 1 到 '+book().total+' 之间的字位';
 }
 function source(c){
   const kind=$('cueKind').value;
   const items=bank.assets.filter(i=>i.kind===kind).map(i=>[i.id,i.group?i.group+' · '+i.name:i.name]);
   if(kind!=='fx')items.push(['stop','淡出本声部']);
   if(c?.id==='net')items.push(['net','在线 · '+c.q]);
   options($('cueAsset'),items,c?.id);
   $('cueFx').hidden=kind!=='fx';$('cueLoop').hidden=kind==='fx';$('cueLayerRow').hidden=kind!=='ambient';
 }
 function cancel(){editing=-1;$('cueForm').hidden=true}
 function edit(i){
   active();
   const c=draft[i]||{kind:'fx',at:Math.min(current.position,book().total-1),gain:.8};
   editing=i;
   $('cueForm').hidden=false;
   $('cueKind').value=c.kind;source(c);
   $('cueAt').max=$('cueEnd').max=book().total;
   $('cueAt').value=c.at+1;$('cueEnd').value=c.until||'';$('cueQuote').value='';
   $('cueLayer').value=c.layer||1;$('cueGain').value=Math.round(c.gain*100);
   $('cueSpace').value=c.spatial||'center';$('cueRoom').value=c.room||'dry';$('cueEffect').value=c.filter||'none';
   $('cuePan').value=Math.round((c.pan||0)*100);
   $('cueOffset').value=c.startSec??'';$('cueSeconds').value=c.seconds??'';
   $('cueWait').checked=!!c.wait;$('cueDelay').value=c.delay||0;
   $('cueBuzz').value=c.vibrate==null?'auto':c.vibrate?'on':'off';
   locate();$('cueForm').scrollIntoView?.({block:'nearest'});
 }
 function read(){
   active();
   const kind=$('cueKind').value,id=$('cueAsset').value,old=draft[editing];
   return normalizeCue({kind,id,at:Number($('cueAt').value)-1,until:kind!=='fx'&&$('cueEnd').value||undefined,
     layer:Number($('cueLayer').value),gain:Number($('cueGain').value)/100,pan:Number($('cuePan').value)/100,
     spatial:$('cueSpace').value,room:$('cueRoom').value,filter:$('cueEffect').value,
     delay:Number($('cueDelay').value),wait:$('cueWait').checked,vibrate:$('cueBuzz').value==='auto'?undefined:$('cueBuzz').value==='on',
     q:old?.q,traits:old?.traits,startSec:$('cueOffset').value||undefined,seconds:$('cueSeconds').value||undefined},book(),bank.assets,cfg.net);
 }
 function accept(){
   if($('cueForm').hidden)return;
   const cue=read();
   if(editing<0)draft.push(cue);else draft[editing]=cue;
   draft.sort((a,b)=>a.at-b.at);cancel();refresh();
 }
 function parse(){
   active();
   const parsed=readPlan($('cueData').value,book(),bank.assets,cfg.net);
   draft=parsed;cancel();refresh();say('已解析 '+draft.length+' 条，保存后生效');
 }
 options($('cueSpace'),Object.entries(directions));options($('cueRoom'),Object.entries(rooms));options($('cueEffect'),Object.entries(filters));
 $('cueKind').onchange=()=>source();
 $('cueFilter').onchange=refresh;$('cueAt').oninput=locate;
 $('cueFind').onclick=guard(()=>{$('cueAt').value=anchor(book(),$('cueQuote').value.trim())+1;locate()});
 $('cueNew').onclick=guard(()=>edit(-1));$('cueCancel').onclick=cancel;
 $('cueApply').onclick=guard(accept);$('cueListen').onclick=guard(()=>preview(read()));
 $('cueQuiet').onclick=quiet;$('cueParse').onclick=guard(parse);
 $('cueClose').onclick=()=>{close();abandon()};
 $('cueSave').onclick=guard(async()=>{
   active();
   if($('cueData').value!==JSON.stringify({cues:draft},null,2))parse();
   accept();quiet();
   await commit(current,draft);
 });
 close();
 return {close,valid:()=>!current||current.goal.valid(),open(session,cues){
   current=session;draft=cues.map(({skipped,...c})=>({...c}));
   $('arranger').hidden=false;$('cueFilter').value='';cancel();refresh();
   $('cueLines').replaceChildren();
   for(const line of book().rows){
     const el=document.createElement('button');
     el.textContent='第 '+line.line+' 段 · '+(line.start+1)+'–'+line.end+' 字\n'+line.text;
     el.onclick=guard(()=>{
       if($('cueForm').hidden)edit(-1);
       $('cueAt').value=line.start+1;locate();$('cueReference').open=false;
       $('cueForm').scrollIntoView?.({block:'nearest'});
     });
     $('cueLines').append(el);
   }
   $('arranger').scrollIntoView?.({block:'start'});
 }};
}
