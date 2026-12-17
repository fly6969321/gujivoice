import {rules} from './score.js';
import {parameters,tuning} from './parameters.js';
export {parameters,tuning};
const builtins=[
 {name:'自然随读',rules},
 {name:'安静陪读',rules:rules+' 保持长段安静，配乐、环境音量宜低，只为改变剧情的关键动作发声。'},
 {name:'空间场景',rules:rules+' 注意听者所在房间和人物走动。可叠加两个有明确依据的环境声部，优先匹配音源方向、距离变化、门窗遮挡和室内反射。'},
 {name:'只听现场',rules:rules+' 保留现场真实可听的环境和动作，不添加配乐，开场如有旧配乐则淡出。'},
];
export function bindPresets({$,cfg,guard,say,persist}){
 const list=$('promptList');
 function render(value=''){
   list.replaceChildren();
   for(const [i,p] of [...builtins,...cfg.promptPresets].entries()){
     const el=document.createElement('option');
     el.value=String(i);el.textContent=p.name;list.append(el);
   }
   list.value=String(value||0);$('dropPrompt').disabled=Number(list.value)<builtins.length;
 }
 list.onchange=()=>{$('dropPrompt').disabled=Number(list.value)<builtins.length};
 $('usePrompt').onclick=()=>{
   const p=[...builtins,...cfg.promptPresets][Number(list.value)];if(!p)return;
   $('rules').value=p.rules;
   for(const key of Object.keys(tuning))$(key).value=p[key]??'';
   say('已填入「'+p.name+'」，保存设置后用于剧情');
 };
 $('savePrompt').onclick=guard(()=>{
   const name=$('promptName').value.trim(),prompt=$('rules').value.trim();
   if(!name||!prompt)throw Error('请填写预设名称和提取提示词');
   if(builtins.some(v=>v.name===name))throw Error('请换一个预设名称');
   const data={name,rules:prompt,...parameters(Object.fromEntries(Object.keys(tuning).map(k=>[k,$(k).value])))};
   const next=cfg.promptPresets.filter(v=>v.name!==name);
   if(next.length!==cfg.promptPresets.length&&!confirm('覆盖预设「'+name+'」？'))return;
   cfg.promptPresets=[...next,data];persist();render(builtins.length+next.length);
   $('promptName').value='';say('已收录预设，保存设置后用于剧情');
 });
 $('dropPrompt').onclick=()=>{
   const i=Number(list.value)-builtins.length;
   if(i<0||!cfg.promptPresets[i]||!confirm('删除预设「'+cfg.promptPresets[i].name+'」？'))return;
   cfg.promptPresets.splice(i,1);persist();render();say('预设已删除，当前提示词不变');
 };
 render();
}
