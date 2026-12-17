import {buzz,fadeDefaults,timing} from './acoustics.js';
import {clamp} from './score.js';

export const extras={...fadeDefaults,enabled:true,spatial:true,musicSpace:true,ambientSpace:true,fxSpace:true,
 reverb:true,vibration:false,buzzMs:55,master:90,wait:55,doubleTap:true,hiBg:'#7653b2',hiInk:'#ffffff',hiAlpha:100,
 orbEnabled:false,orbSize:38,orbX:1,orbY:.68,readFrom:'',readTo:'',omitLines:''};
export const flags=['enabled','doubleTap','spatial','musicSpace','ambientSpace','fxSpace','reverb','vibration','orbEnabled'];
export const texts=['hiBg','hiInk','readFrom','readTo','omitLines'];
const ranges={speed:[10,1500],master:[0,100],music:[0,100],ambient:[0,100],fx:[0,100],wait:[0,100],
 hiAlpha:[0,100],orbSize:[28,56],buzzMs:[10,250]};
const keys=[...flags,...texts,...Object.keys(ranges),...Object.keys(fadeDefaults),'tap','follow','auto','readMode','night','rules'];
export function portable(cfg){
 return Object.fromEntries(keys.map(k=>[k,cfg[k]]));
}
export function readPrefs(obj,cfg){
 if(obj?.format!=='guji-audio-1'||!obj.settings)throw Error('请选择咕叽留声机的设置备份');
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
export function bindPreferences({$,cfg,persist,chat,entry,guard,say,apply}){
 const orb=$('orb');
 let start,drag=false;
 function place(){
   if(orb.hidden)return;
   const w=globalThis.innerWidth||360,h=globalThis.innerHeight||600,size=cfg.orbSize;
   orb.style.width=orb.style.height=size+'px';
   orb.style.left=(6+(w-size-12)*cfg.orbX)+'px';orb.style.top=(6+(h-size-12)*cfg.orbY)+'px';
 }
 function refresh(){
   orb.hidden=!cfg.enabled||!cfg.orbEnabled;place();
   chat?.style.setProperty('--guji-hi',cfg.hiBg+Math.round(cfg.hiAlpha*2.55).toString(16).padStart(2,'0'));
   chat?.style.setProperty('--guji-ink',cfg.hiInk);
   for(const key of Object.keys(fadeDefaults))$('fade'+key).value=timing(cfg,key);
 }
 orb.onpointerdown=e=>{
   const r=orb.getBoundingClientRect();start={x:e.clientX,y:e.clientY,left:r.left,top:r.top};drag=false;
   orb.setPointerCapture(e.pointerId);
 };
 orb.onpointermove=e=>{
   if(!start)return;
   const dx=e.clientX-start.x,dy=e.clientY-start.y;
   if(!drag&&Math.hypot(dx,dy)<6)return;
   drag=true;
   cfg.orbX=clamp((start.left+dx-6)/(innerWidth-cfg.orbSize-12),0,1);
   cfg.orbY=clamp((start.top+dy-6)/(innerHeight-cfg.orbSize-12),0,1);place();
 };
 orb.onpointerup=orb.onpointercancel=()=>{if(drag)persist();start=null};
 orb.onclick=()=>{if(!drag)entry.click();drag=false};
 globalThis.addEventListener?.('resize',place);
 for(const k of Object.keys(fadeDefaults)){
   const input=$('fade'+k);
   input.onchange=()=>{cfg[k]=timing({[k]:input.value},k);input.value=cfg[k];persist()};
 }
 $('fadeReset').onclick=()=>{Object.assign(cfg,fadeDefaults);refresh();persist()};
 $('buzzTest').onclick=()=>say(buzz({vibration:true},cfg.buzzMs)?'已发送测试震动':'浏览器或设备不支持震动');
 $('prefsOut').onclick=()=>{
   const file=new Blob([JSON.stringify({format:'guji-audio-1',settings:portable(cfg)},null,2)],{type:'application/json'});
   const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download='咕叽留声机-偏好.json';a.click();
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
 refresh();return {refresh};
}
