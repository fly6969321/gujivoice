// Isolate the player from theme overrides, including range inputs and switches.
import {art,icon,arm,tape,titleNotes,deckNotes} from './art.js';
export {art,icon};
export const title='咕叽电台';
const version='0.5.60';
const button=(id,pic,text,cls='ico')=>`<button type="button" id="${id}" class="${cls}" title="${text}" aria-label="${text}">${icon(pic)}</button>`;
const expand=(id,name)=>button(id,'expand','放大编辑'+name,'expand');
const toggle=(id,label)=>`<label class="row setting">${label}<input type="checkbox" id="${id}"></label>`;
const range=(id,label,max,min=0,step=1)=>`<label class="slider">${label}<input type="range" min="${min}" max="${max}" step="${step}" id="${id}"><output id="${id}Out"></output></label>`;
const tuneButton=(role,label)=>`<button id="${role}Tune" class="voice-tune" aria-expanded="false" aria-controls="${role}Adjust" aria-label="${label}语速和音高">语速<span> · </span>音高</button>`;
const tunePanel=(role,label)=>`<div id="${role}Adjust" class="voice-adjust" role="group" aria-label="${label}调节" hidden>
 ${range(role+'Speed','语速',1.5,.75,.05)}
 ${range(role+'Pitch','音高',6,-6)}
 ${button('reset'+role[0].toUpperCase()+role.slice(1),'again','恢复'+label+'默认语速和音高')}
</div>`;
// A burst of warnings shares one card. The panel log keeps each full message.
function bindToast($){
 const card=$('radioToast'),label=$('toastSpeaker'),body=$('toastText');
 let timer;
 function hide(){
   clearTimeout(timer);
   card.hidden=true;
 }
 function schedule(){
   clearTimeout(timer);
   if(!card.hidden)timer=setTimeout(hide,4000);
 }
 function show(text,voice){
   label.hidden=!voice?.speaker;
   $('toastName').textContent=voice?.speaker||'';
   body.textContent=voice?.detail??text;
   card.hidden=false;
   body.scrollTop=0;
   schedule();
 }
 $('toastClose').onclick=hide;
 card.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse')clearTimeout(timer)});
 card.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse')schedule()});
 card.addEventListener('pointerdown',()=>clearTimeout(timer));
 for(const event of ['pointerup','pointercancel','lostpointercapture'])card.addEventListener(event,schedule);
 return {show,hide};
}

export function mount(){
 const extensions=document.querySelector('#extensions_settings2')||document.querySelector('#extensions_settings')||document.body;
 const wrapper=document.createElement('div'),drawer=document.createElement('div'),entry=document.createElement('div');
 wrapper.id='guji-gramophone-entry';wrapper.className='extension_settings guji-entry';
 drawer.className='inline-drawer';
 entry.id='guji-gramophone-open';entry.className='inline-drawer-header interactable';
 entry.setAttribute('role','button');entry.setAttribute('aria-label',title);entry.tabIndex=0;
 entry.innerHTML=`<b><span class="radio-mark">${art}</span><strong>${title}</strong><small>v${version}</small></b>
 <span class="radio-arrow" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></span>`;
 entry.onkeydown=e=>{
   if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();entry.click()}
 };
 drawer.append(entry);wrapper.append(drawer);
 const family=extensions.querySelectorAll?.(':scope > .guji-entry');
 if(family?.length)family[family.length-1].after(wrapper);
 else extensions.append(wrapper);
 const host=document.createElement('div');host.id='guji-gramophone';document.body.append(host);
 const root=host.attachShadow({mode:'open'});
 root.innerHTML=`<link rel="stylesheet" href="${new URL('./panel.css',import.meta.url).href}">
 <button type="button" id="orb" title="打开${title}" aria-label="打开${title}" hidden>${art}<span id="orbBadge" aria-hidden="true"></span></button>
 <div id="readMenu" role="dialog" aria-label="本楼随读" hidden>
   <button type="button" id="menuHere">${icon('play')}从这里播</button>
   <button type="button" id="menuStart">${icon('first')}从头播放</button>
   <button type="button" id="menuToggle"></button>
   <button type="button" id="menuStop">${icon('stop')}停止</button>
   <button type="button" id="menuFresh" title="忽略本楼提取记录，重新提取并播放">${icon('again')}重新提取</button>
   <button type="button" id="menuCancel">${icon('close')}取消</button>
 </div>
 <div id="layer" hidden>
 <section id="main" tabindex="-1" role="dialog" aria-modal="true" aria-label="${title}">
 <header class="row"><div class="brand">${art}</div>
 <div class="brand-title"><h1>${title}</h1><small>v${version}</small></div>${titleNotes}
 <button type="button" class="ico" id="orbToggle" aria-label="悬浮窗" aria-pressed="false">${art}</button>
 ${button('theme','moon','切换日夜')}${button('close','close','收起')}</header>
 <nav><button data-tab="player" class="on" aria-pressed="true">${icon('book')}随读</button><button data-tab="voices" aria-pressed="false">${icon('mic')}配音</button><button data-tab="sounds" aria-pressed="false">${icon('library')}素材库</button><button data-tab="settings" aria-pressed="false">${icon('settings')}设置</button></nav>
 <div id="pages">
 <article id="player">
 <div class="card hero">
 <div class="row transport"><div class="turntable" aria-hidden="true"><div class="disc" id="disc"><b></b></div>${arm}${deckNotes}</div>
 <div class="controls">${button('redo','again','从头播放')}${button('play','play','播放当前回复','ico primary')}${button('stop','stop','停止')}</div></div>
 <div class="row" id="playInfo" hidden><small id="pos"></small><small id="time"></small></div>
 <div class="row pace"><label for="speed">阅读速度</label><div class="step"><button id="slower" aria-label="每分钟减少十字">−</button><input id="speed" type="number" inputmode="numeric" min="10" max="1500" step="1"><button id="faster" aria-label="每分钟增加十字">＋</button></div><small>字/分钟</small></div>
 <label class="row mode">正文效果<select id="readMode"><option value="highlight">只高亮当前字</option><option value="reveal">逐字显现</option></select></label>
 </div>
 <details class="card" id="mixer"><summary>${icon('mixer')}混音</summary><div class="fold">
 ${range('master','总音量',100)}
 ${range('narratorVolume','旁白',100)}${range('dialogueVolume','台词',100)}
 ${range('music','纯音乐',100)}${range('ambient','环境音',100)}${range('fx','动作音',100)}
 <details><summary>淡入与淡出</summary><div class="fold">
 <div class="fade-grid"><small>单位 · 秒</small><small>淡入</small><small>淡出</small>
 ${[['narrator','旁白'],['dialogue','台词'],['music','纯音乐'],['ambient','环境音'],['fx','动作音']].map(([id,label])=>`<span>${label}</span><input type="number" id="fade${id}In" aria-label="${label}淡入" min="0" max="8" step="0.001" inputmode="decimal"><input type="number" id="fade${id}Out" aria-label="${label}淡出" min="0" max="8" step="0.001" inputmode="decimal">`).join('')}
 </div><button id="fadeReset">恢复默认淡入淡出</button></div></details></div></details>
 <div class="card empty" id="queue">
 <div class="row section-head queue-head"><h3>${icon('music')}本轮声音</h3>${button('fresh','reroll','重新提取本轮声音')}</div>
 <p id="planSource" hidden></p><small id="floorPlan"></small>
 <small id="castNames" hidden></small>
 <details id="speechPlan" hidden><summary id="cast"></summary><div id="speechList"></div></details>
 ${tape}<div id="list"></div>${expand('expandQueue','本轮声音')}</div>
 </article>
 <article id="voices" hidden>
 <div class="card">
 <div class="row section-head"><h3>${icon('mic')}随读配音</h3><input type="checkbox" id="voiceOn" aria-label="启用随读配音"></div>
 <div class="voice-row">
 <div class="row"><strong>${icon('book')}旁白</strong><select id="narratorService" aria-label="旁白服务"></select><button id="narratorListen">试听</button></div>
 <div id="narratorControls" class="voice-picker">
 <div class="row"><select id="narratorVoice" aria-label="旁白音色"></select>
 ${tuneButton('narrator','旁白')}</div>
 <input id="narratorId" aria-label="旁白音色 ID" placeholder="音色 ID" hidden>
 ${tunePanel('narrator','旁白')}</div></div>
 <div class="voice-row">
 <div class="row"><strong>${icon('mic')}台词</strong><select id="dialogueService" aria-label="台词服务"></select>
 ${tuneButton('dialogue','台词')}<button id="dialogueListen">试听</button></div>
 ${tunePanel('dialogue','台词')}
 </div>
 <div class="row"><input id="voiceLine" placeholder="自定义试听句（可选）" aria-label="自定义试听句"><button id="voiceStop">停止试听</button></div>
 </div>
 <div class="card" id="voiceInterface">
 <div class="row section-head"><h3>${icon('waves')}语音接口</h3><select id="voiceRoute" aria-label="配音连接方式"><option value="direct">直连官方接口</option><option value="proxy">酒馆内置代理</option><option id="voiceRelay" value="relay">咕叽服务端</option></select></div>
 <div class="voice-tabs"><button data-voice-site="mimo">小米</button><button data-voice-site="doubao">豆包</button><button data-voice-site="fish">Fish Audio</button></div>
 <div class="cluster voice-access">
 <small id="voiceRouteNote" hidden>密钥和文本将经酒馆服务器转发。</small>
 <div id="voiceDoubao" class="row voice-field" hidden><label for="doubaoModel">合成模型</label><select id="doubaoModel"><option value="seed-tts-2.0">豆包 2.0</option><option value="doubao-seed-tts-3.0">豆包 3.0</option></select></div>
 <div id="voiceFish" class="row voice-field" hidden><label for="voiceModel">合成模型</label><select id="voiceModel" aria-label="Fish 合成模型"><option value="s3-pro-free">限免 · s3-pro-free</option><option value="s3-pro">付费 · s3-pro</option><option value="s2.1-pro">付费 · s2.1-pro</option><option value="s2-pro">付费 · s2-pro</option></select></div>
 <div class="row voice-field"><label for="voiceKey">接口密钥</label><input type="password" autocomplete="off" id="voiceKey" aria-label="配音接口密钥"></div>
 <div id="voiceApp" class="row voice-field" hidden><label for="voiceAppId">App ID</label><input id="voiceAppId" aria-label="豆包 App ID" placeholder="使用 API Key 时留空"></div>
 </div>
 <div class="cluster voice-library">
 <div id="voiceFilters" class="row duo" hidden><select id="voiceScope" aria-label="Fish 音色范围">
 <option value="featured">中文配音</option><option value="public">中文热门</option><option value="male">中文男声</option><option value="female">中文女声</option>
 <option value="character-voice">中文角色</option><option value="narration">中文旁白</option>
 <option value="licensed">授权中文</option><option value="all">全部语种</option><option value="mine">我的音色</option></select>
 <input id="voiceQuery" aria-label="搜索 Fish 音色" placeholder="音色名称或 ID" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false"><button id="voiceNext" aria-label="加载更多音色" hidden>更多</button></div>
 <div id="voiceMatch" role="group" aria-label="Fish 搜索方式" hidden>
 <button data-match="exact" aria-pressed="true">精准名称</button><button data-match="contains" aria-pressed="false">名称包含</button><button data-match="keyword" aria-pressed="false">综合搜索</button></div>
 <div class="row voice-field"><label for="voiceCatalog">音色库</label>
 <div class="catalog-picker"><select id="voiceCatalog" aria-describedby="voiceCount"></select><small id="voiceCount"></small></div></div>
 <div class="row duo" id="customVoice" hidden>
 <input id="catalogId" aria-label="手动输入音色 ID" placeholder="音色 ID" autocomplete="off" autocapitalize="off" spellcheck="false">
 <input id="catalogName" aria-label="自定义音色名" placeholder="音色名（选填）" maxlength="48" autocomplete="off"></div>
 <div class="row duo voice-assign"><button id="voiceFetch">拉取音色</button><button id="catalogListen">试听</button><button id="addCast" class="save">加入音色表</button></div>
 </div>
 </div>
 <div class="card" id="castCard">
 <div class="row section-head"><h3>${icon('people')}角色音色表</h3><button id="saveCast" aria-label="保存角色音色表">保存</button></div>
 <div class="row cast-context"><span class="cast-owner">${icon('person')}<span id="castScope"></span></span><small id="castCount"></small>
 ${toggle('globalCast','全局通用')}</div>
 <div id="castList"></div>
 <div class="field-group cast-rules">
 <label for="castRules">${icon('marker')}角色匹配规则</label>
 <div class="text-box"><textarea id="castRules" rows="3" placeholder="选填"></textarea>${expand('expandCastRules','角色匹配规则')}</div>
 </div>
 </div>
 </article>
 <article id="sounds" hidden>
 <div class="card">
 <div class="row section-head"><h3>${icon('discs')}素材音频</h3><button id="quiet">停止试听</button></div>
 <div class="row library-stats"><small id="libraryCount"></small><button id="scanDurations" hidden>批量检测时长</button></div>
 <small id="durationStatus" role="status" hidden></small>
 <div class="row library-find"><input id="localQuery" aria-label="搜索自定义素材" placeholder="搜索分类或素材">
 <label class="file-pick save" id="packFile">导入素材<input type="file" multiple id="packInput" aria-label="导入音频、ZIP 或声临其境预设"></label></div>
 <details id="imports" class="subfold"><summary>更多导入方式</summary><div class="fold">
 <div class="row duo import-tools">
 <label class="file-pick" id="folder">导入文件夹<input type="file" webkitdirectory multiple id="folderFiles" aria-label="导入文件夹"></label>
 <button id="fromST">读取已装插件</button><button id="pastePack" aria-expanded="false" aria-controls="packPaste">粘贴列表</button></div>
 <div id="packPaste" class="fold" hidden>
 <textarea id="packText" rows="4" aria-label="粘贴预设或链接" placeholder="预设 JSON 或每行一条链接（名称=链接）"></textarea>
 <button id="packLoad">检查列表</button></div>
 </div></details>
 <small id="packStatus" role="status" hidden></small>
 <div id="packReview" class="cluster" hidden>
 <select id="packSelect" aria-label="资源预设" hidden></select>
 <div id="packItems"></div>
 <button id="groupApply" class="save" hidden>应用到已有素材</button>
 <div class="row duo"><button id="packLink" class="save" disabled>按需入库</button><button id="packFetch" disabled>离线入库</button><button id="packAbort" hidden>取消</button></div></div>
 <div id="importNotes" hidden></div>
 <div id="staging" class="cluster" hidden>
 <div class="row"><h3 id="stageCount">待确认</h3><button id="cancelImport">取消</button></div>
 <button id="commitImport" class="save">确认入库</button><div id="pending"></div>
 </div>
 <div id="mine"></div></div>
 <div class="card"><div class="row section-head"><h3>${icon('search')}在线搜索</h3><select id="kind" aria-label="素材类型"><option value="fx">动作音</option><option value="intimate">亲密音效</option><option value="ambient">环境音</option><option value="music">纯音乐</option></select></div>
 <div class="row"><input id="query" placeholder="搜索音效或音乐" aria-label="搜索词"><button id="search">在线搜索</button></div>
 <p id="source"></p><div id="found"></div></div>

 <details id="cacheFold" class="card"><summary>${icon('cache')}音频缓存</summary><div class="fold"><div class="row"><small id="usage"></small><button id="clear">清空临时音频</button></div>
 ${range('mb','在线上限',500,0,25)}
 <div class="row"><small id="speechUsage"></small><button id="clearSpeech">清空配音缓存</button></div>
 <div id="cached"></div><button id="unhide">解除全部屏蔽</button></div></details>
 </article>
 <article id="settings" hidden>
 <div class="card"><div class="section-head">${toggle('enabled','<span>'+icon('waves')+'启用'+title+'</span>')}</div>
 <div class="cluster">
 <div class="slider orb-settings"><label for="orbEnabled">悬浮窗</label>
 <input id="orbSize" type="range" aria-label="悬浮窗图标大小" min="28" max="56" step="1">
 <output for="orbSize" id="orbSizeOut"></output><input type="checkbox" id="orbEnabled"></div>
 </div>
 <div class="field-group">${toggle('auto','新回复自动提取并接播')}</div>
 <div class="field-group">${toggle('backgroundPlay','后台播放')}</div>
 <div class="field-group">${toggle('doubleTap','双击正文打开随读菜单')}</div>
 </div>
 <details class="card"><summary>${icon('marker')}高亮与正文过滤</summary><div class="fold">
 <div class="cluster"><div class="row duo"><label>高亮底色<input id="hiBg" type="color"></label><label>字色<input id="hiInk" type="color"></label></div>
 ${range('hiAlpha','不透明度',100)}</div>
 <label>只读起止标记之间的内容<div class="row duo"><input id="readFrom" placeholder="开始标记"><input id="readTo" placeholder="结束标记"></div></label>
 <label>排除片段<textarea id="omitLines" rows="3" placeholder="每行一个关键词、起止标记或正则"></textarea></label>
 <button id="testRead">预览过滤结果</button><pre id="cleanResult" hidden></pre>
 </div></details>
 <details class="card"><summary>${icon('headphones')}空间音效</summary><div class="fold">
 <div class="cluster switches">${toggle('spatial','空间定位')}${toggle('musicSpace','配乐方位')}${toggle('ambientSpace','环境方位')}${toggle('fxSpace','动作方位')}${toggle('reverb','房间混响')}</div>
 </div></details>
 <div class="card"><h3 class="section-head">${icon('cloud')}独立副 API</h3><div class="field-group">${toggle('ai','由副 API 提取本轮声音')}
 </div>
 <div class="cluster"><select id="site" aria-label="副 API 站点"></select>
 <p id="siteNote"></p>
 <div id="manual" hidden><label>中转地址（OpenAI 兼容）<input id="base" type="url" placeholder="https://…/v1" autocomplete="off"></label>
 <label>API 密钥<input id="key" type="password" placeholder="填写 API Key" autocomplete="off"></label>
 </div>
 <div class="row"><select id="modelList" aria-label="副模型"></select><button id="fetchModels">拉取模型</button></div>
 <input id="model" aria-label="手填副模型" placeholder="手动输入模型名">
 <button id="apiTest">用示例测试副 API</button></div>
 <div class="field-group"><label for="rules">配音提示词</label><div class="text-box"><textarea id="rules" rows="6" aria-label="配音提示词" placeholder="留空保存可恢复默认提示词"></textarea>${expand('expandRules','配音提示词')}</div></div></div>
 <div class="card"><h3 class="section-head">${icon('headphones')}在线音效库</h3><div class="cluster switches">${toggle('net','按副 API 结果联网找音效')}${toggle('useOv','Openverse')}${toggle('useFs','Freesound')}</div>
 <label>Freesound API Key<input id="fs" type="password" placeholder="填写 Freesound 的 API Key" autocomplete="off"></label>
 <div class="row duo sound-actions"><button id="testSound">测试音效库</button><button class="save" id="save">保存设置</button></div>
 <small id="soundTest" role="status" hidden></small>
 </div>
 <details class="card"><summary>${icon('history')}设置备份与运行记录</summary><div class="fold">
 <div class="row duo"><button id="prefsOut">导出偏好</button><button id="prefsIn">导入偏好</button></div>
 <input id="prefsFile" type="file" accept=".json" hidden>
 <pre id="logs">暂无记录</pre><button id="clearLogs">清空记录</button></div></details>
 </article></div>
 <footer>${icon('waves')}<div id="notice" role="status">待播放</div></footer>
 </section>
 <dialog id="editor" aria-labelledby="editorTitle">
 <div class="row editor-head"><h2 id="editorTitle"></h2>${button('editorClose','close','关闭编辑')}</div>
 <div id="editorBody"></div>
 <p id="editorError" role="alert" hidden></p>
 <div class="row duo editor-actions"><button id="editorCancel">取消</button><button id="editorSave" class="save">保存</button></div>
 </dialog></div>
 <div id="radioToast" hidden>
   <span class="toastMascot">${art}</span>
   <div class="toastHeading">
     <strong>${title}</strong>
     <span id="toastSpeaker" hidden>${icon('mic')}<span id="toastName"></span></span>
     ${titleNotes}
   </div>
   ${button('toastClose','close','关闭电台提示')}
   <div id="toastText" role="status" aria-atomic="true"></div>
 </div>
`;
 const $=id=>root.getElementById(id);
 const toast=bindToast($);
 entry.onclick=()=>{toast.hide();$('layer').hidden=false;$('main').focus()};
 const close=()=>{if(!$('editor').open){$('layer').hidden=true;entry.blur?.()}};
 $('close').onclick=close;
 $('layer').onclick=e=>{if(e.target===$('layer'))close()};
 root.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.isComposing){toast.hide();close()}e.stopPropagation()});
 for(const tab of root.querySelectorAll('[data-tab]'))tab.onclick=()=>{
   for(const other of root.querySelectorAll('[data-tab]')){
     other.classList.toggle('on',other===tab);
     other.setAttribute('aria-pressed',String(other===tab));
     $(other.dataset.tab).hidden=other!==tab;
   }
   $('pages').scrollTop=0;
 };
 return {root,$,host,entry,close,toast};
}

// Keep the menu close to the chosen character without covering the tap.
export function placeReadMenu(menu,{clientX:x,clientY:y}){
 const view=globalThis.visualViewport;
 const left=view?.offsetLeft||0,top=view?.offsetTop||0;
 const width=view?.width||globalThis.innerWidth||360,height=view?.height||globalThis.innerHeight||640;
 const pad=8,gap=23;
 menu.style.maxWidth=Math.max(0,width-pad*2)+'px';
 menu.style.maxHeight=Math.max(0,height-pad*2)+'px';
 menu.hidden=false;
 const box=menu.getBoundingClientRect();
 const above=y-gap-box.height;
 const preferred=above>=top+pad?above:y+gap;
 menu.style.left=Math.round(Math.max(left+pad,Math.min(x-box.width/2,left+width-box.width-pad)))+'px';
 menu.style.top=Math.round(Math.max(top+pad,Math.min(preferred,top+height-box.height-pad)))+'px';
}
