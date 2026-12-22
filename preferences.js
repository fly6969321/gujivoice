import {buzz,testVibration,fadeDefaults,timing} from './acoustics.js';
import {clamp} from './score.js';
import {title} from './panel.js';

export const extras={...fadeDefaults,enabled:true,backgroundPlay:false,spatial:true,musicSpace:true,ambientSpace:true,fxSpace:true,
 reverb:true,vibration:false,buzzMs:55,master:90,narratorVolume:85,dialogueVolume:85,doubleTap:true,hiBg:'#357773',hiInk:'#ffffff',hiAlpha:100,
 orbEnabled:true,orbSize:38,orbX:1,orbY:.68,readFrom:'',readTo:'',omitLines:''};
export const flags=['enabled','backgroundPlay','doubleTap','spatial','musicSpace','ambientSpace','fxSpace','reverb','vibration','orbEnabled'];
export const texts=['hiBg','hiInk','readFrom','readTo','omitLines'];
const ranges={speed:[10,1500],master:[0,100],narratorVolume:[0,100],dialogueVolume:[0,100],music:[0,100],ambient:[0,100],fx:[0,100],
 hiAlpha:[0,100],orbSize:[28,56],buzzMs:[10,250]};
const keys=[...flags,...texts,...Object.keys(ranges),...Object.keys(fadeDefaults),'auto','readMode','night','rules'];
export function portable(cfg){
 return Object.fromEntries(keys.map(k=>[k,cfg[k]]));
}
export function readPrefs(obj,cfg){
 if(obj?.format!=='guji-audio-1'||!obj.settings)throw Error('请选择'+title+'的设置备份');
 const data=portable(cfg);
 for(const k of keys){
   const v=obj.settings[k];
   if(typeof v!==typeof data[k])continue;
   if(ranges[k])data[k]=Math.round(clamp(v,...ranges[k],cfg[k]));
   else if(Object.hasOwn(fadeDefaults,k))data[k]=timing(obj.settings,k);
   else if(k==='readMode'){if(['highlight','reveal'].includes(v))data[k]=v}
   else if(k==='hiInk'||k==='hiBg'){if(/^#[a-f0-9]{6}$/i.test(v))data[k]=v}
   else data[k]=v;
 }
 return data;
}
export function bindPreferences({$,cfg,persist,entry,guard,say,apply}){
 const orb=$('orb');
 let start,drag=false,ignoreClickUntil=0;
 const viewport=globalThis.visualViewport;
 function bounds(){
   const size=clamp(cfg.orbSize,28,56,38);
   const w=viewport?.width||globalThis.innerWidth||360,h=viewport?.height||globalThis.innerHeight||600;
   return {size,x:(viewport?.offsetLeft||0)+6,y:(viewport?.offsetTop||0)+6,
     dx:Math.max(1,w-size-12),dy:Math.max(1,h-size-12)};
 }
 function place(){
   if(orb.hidden)return;
   const {size,x,y,dx,dy}=bounds();
   orb.style.width=orb.style.height=size+'px';
   orb.style.left=(x+dx*clamp(cfg.orbX,0,1,1))+'px';
   orb.style.top=(y+dy*clamp(cfg.orbY,0,1,.68))+'px';
 }
 function syncOrb(){
   orb.hidden=!cfg.enabled||!cfg.orbEnabled;
   $('orbEnabled').checked=cfg.orbEnabled;
   const toggle=$('orbToggle');
   toggle.disabled=!cfg.enabled;
   toggle.setAttribute('aria-pressed',String(!orb.hidden));
   toggle.title=!cfg.enabled?'请先启用'+title:orb.hidden?'显示悬浮窗':'隐藏悬浮窗';
   place();
 }
 function refresh(){
   syncOrb();
   const chat=document.getElementById('chat');
   chat?.classList.toggle('guji-double-tap',cfg.enabled&&cfg.doubleTap);
   chat?.style.setProperty('--guji-hi',cfg.hiBg+Math.round(cfg.hiAlpha*2.55).toString(16).padStart(2,'0'));
   chat?.style.setProperty('--guji-ink',cfg.hiInk);
   for(const key of Object.keys(fadeDefaults))$('fade'+key).value=timing(cfg,key);
 }
 const tap=()=>{if($('layer').hidden)entry.click()};
 orb.oncontextmenu=e=>{
   e.preventDefault();
   if(e.pointerType==='mouse'&&!start)entry.click();
 };
 orb.onpointerdown=e=>{
   if(e.button!==0||e.isPrimary===false)return;
   const r=orb.getBoundingClientRect();
   start={id:e.pointerId,x:e.clientX,y:e.clientY,left:r.left,top:r.top};drag=false;
   try{orb.setPointerCapture?.(e.pointerId)}catch{}
 };
 orb.onpointermove=e=>{
   if(!start||start.id!==e.pointerId)return;
   const mx=e.clientX-start.x,my=e.clientY-start.y;
   if(!drag&&Math.hypot(mx,my)<7)return;
   drag=true;
   const {x,y,dx,dy}=bounds();
   cfg.orbX=clamp((start.left+mx-x)/dx,0,1);
   cfg.orbY=clamp((start.top+my-y)/dy,0,1);place();
 };
 orb.onpointerup=orb.onpointercancel=orb.onlostpointercapture=e=>{
   if(!start||start.id!==e.pointerId)return;
   start=null;
   ignoreClickUntil=performance.now()+650;
   if(drag)persist();
   else if(e.type==='pointerup')tap();
 };
 // Some Android WebViews emit only pointerup, others also synthesize click.
 // The panel may now cover the touch point. Suppress the synthetic click
 // before it can hit a newly revealed control such as "重新提取本楼".
 orb.addEventListener('touchend',e=>{
   if(e.cancelable&&performance.now()<ignoreClickUntil)e.preventDefault();
 },{passive:false});
 orb.onclick=()=>{
   if(performance.now()>=ignoreClickUntil&&$('layer').hidden)return tap();
 };
 orb.onkeydown=e=>{
   if(e.key==='ContextMenu'||e.key==='F10'&&e.shiftKey){e.preventDefault();entry.click()}
 };
 globalThis.addEventListener?.('resize',place);
 viewport?.addEventListener('resize',place);
 viewport?.addEventListener('scroll',place);
 for(const k of Object.keys(fadeDefaults)){
   const input=$('fade'+k);
   const update=()=>{if(input.value!=='')cfg[k]=timing({[k]:input.value},k)};
   input.oninput=update;
   input.onchange=()=>{update();input.value=cfg[k];persist()};
 }
 $('fadeReset').onclick=()=>{Object.assign(cfg,fadeDefaults);refresh();persist()};
 $('vibration').onchange=()=>{
   const enabled=$('vibration').checked;
   if(!enabled)buzz(cfg);
   cfg.vibration=enabled;
   persist();
 };
 $('buzzTest').onclick=()=>{
   const result=testVibration(cfg.buzzMs);
   say({
     accepted:'已请求震动两次，没震请检查静音或勿扰',
     unsupported:'当前浏览器不支持网页震动',
     hidden:'请在酒馆前台测试震动',
     denied:'浏览器拒绝了震动请求',
     failed:'震动请求失败，请检查浏览器限制'
   }[result]);
 };
 $('prefsOut').onclick=()=>{
   const file=new Blob([JSON.stringify({format:'guji-audio-1',settings:portable(cfg)},null,2)],{type:'application/json'});
   const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download=title+'-偏好.json';a.click();
   setTimeout(()=>URL.revokeObjectURL(a.href),2000);
 };
 $('prefsIn').onclick=()=>$('prefsFile').click();
 $('prefsFile').onchange=guard(async()=>{
   const file=$('prefsFile').files[0];$('prefsFile').value='';
   if(!file)return;
   if(file.size>1024*1024)throw Error('设置文件过大');
   const data=readPrefs(JSON.parse(await file.text()),cfg);
   $('rules').value=data.rules;
   if(!confirm('已将提示词放入设置供查看。现在也应用阅读和混音偏好吗？站点与密钥保持不变。'))return;
   delete data.rules;
   apply(data);refresh();persist();say('已导入偏好，确认提示词后请保存设置');
 });
 refresh();return {refresh,syncOrb};
}
