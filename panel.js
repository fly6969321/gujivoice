// Isolate the player from theme overrides, including range inputs and switches.
export const title='咕叽留声机';
export const art=`<svg viewBox="0 0 96 90" aria-hidden="true">
 <g stroke="#74609a" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
 <path fill="#b8a5e7" d="M23 66Q21 40 12 24L48 7C47 33 41 46 35 57L34 67Z"/>
 <ellipse cx="29" cy="16" rx="23" ry="9" fill="#ebe4ff" transform="rotate(-24 29 16)"/>
 <ellipse cx="29" cy="16" rx="14" ry="4" fill="#9380bc" stroke="none" transform="rotate(-24 29 16)"/>
 <rect x="10" y="59" rx="7" width="76" height="24" fill="#d3c5fa"/>
 <ellipse cx="51" cy="58" rx="32" ry="8" fill="#74609a"/>
 <ellipse cx="51" cy="58" rx="14" ry="3.5" fill="#eae2ff"/>
 <rect x="21" y="69" rx="2" width="25" height="5" fill="#fff"/>
 <circle cx="72" cy="72" r="5" fill="#fff"/>
 <path fill="#ffecae" d="M59 25q-7-10 1-10l5 5q3-9 8-4l-3 8C91 29 87 55 69 57H53C31 54 34 27 59 25Z"/>
 <path d="M51 39v2m17-2v2" stroke-width="4"/><path d="M56 44l4-2 4 2-4 3z" fill="#fab27f" stroke="#bc8557" stroke-width="1.2"/>
 <path d="M44 47h4m23 0h4" stroke="#f3aa99" stroke-width="4"/>
 <path d="M45 44q-3-24 15-24t17 23" fill="none" stroke-width="4"/>
 <g fill="#bdaaf0"><rect x="36" y="35" width="9" height="15" rx="4"/><rect x="77" y="35" width="9" height="15" rx="4"/></g></g></svg>`;
const paths={
 first:'M5 5V19M19 5L9 12 19 19Z',play:'M7 4L20 12 7 20Z',pause:'M8 5V19M16 5V19',close:'M5 5L19 19M19 5L5 19',stop:'M6 6H18V18H6Z',
 moon:'M21 14A9 9 0 0 1 10 3 9 9 0 1 0 21 14Z',sun:'M17 12A5 5 0 1 1 7 12 5 5 0 1 1 17 12M12 2V4M2 12H4M12 20V22M20 12H22M5 5L6 6M18 18L19 19M5 19L6 18M18 6L19 5',
 again:'M4 10A8 8 0 1 1 5 17M4 4V10H10',down:'M4 8L12 16 20 8',expand:'M5 9V5H9M15 5H19V9M19 15V19H15M9 19H5V15',
};
export const icon=name=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}" stroke="currentColor" stroke-width="${name==='pause'?4:2.1}" stroke-linejoin="round" stroke-linecap="round" fill="${/play|stop/.test(name)?'currentColor':'none'}"/></svg>`;
const button=(id,pic,text,cls='ico')=>`<button type="button" id="${id}" class="${cls}" title="${text}" aria-label="${text}">${icon(pic)}</button>`;
const toggle=(id,label)=>`<label class="row setting">${label}<input type="checkbox" id="${id}"></label>`;
const range=(id,label,max,min=0,step=1)=>`<label class="slider">${label}<input type="range" min="${min}" max="${max}" step="${step}" id="${id}"><output id="${id}Out"></output></label>`;
export function mount(){
 const entry=document.createElement('button');entry.id='guji-gramophone-open';entry.type='button';
 entry.innerHTML=art+'<strong>'+title+'</strong><span>›</span>';
 (document.querySelector('#extensions_settings2')||document.querySelector('#extensions_settings')||document.body).append(entry);
 const host=document.createElement('div');host.id='guji-gramophone';document.body.append(host);
 const root=host.attachShadow({mode:'open'});
 root.innerHTML=`<link rel="stylesheet" href="${new URL('./panel.css',import.meta.url).href}">
 <button type="button" id="orb" title="打开咕叽留声机" aria-label="打开咕叽留声机" hidden>${art}<span id="orbBadge" aria-hidden="true"></span></button>
 <div id="readMenu" role="dialog" aria-label="本楼随读" hidden>
   <button type="button" id="menuHere">${icon('play')}从这里播</button>
   <button type="button" id="menuStart">${icon('first')}从头播放</button>
   <button type="button" id="menuToggle"></button>
   <button type="button" id="menuStop">${icon('stop')}停止</button>
   <button type="button" id="menuFresh" title="忽略本楼提取记录，重新提取并播放">${icon('again')}重新提取</button>
   <button type="button" id="menuCancel">${icon('close')}取消</button>
 </div>
 <div id="layer" hidden>
 <section id="main" role="dialog" aria-modal="true" aria-label="${title}">
 <header class="row"><div class="brand">${art}</div><h1>${title}</h1>${button('theme','moon','切换日夜')}${button('close','close','收起')}</header>
 <nav><button data-tab="player" class="on">随读</button><button data-tab="voices">配音</button><button data-tab="sounds">素材库</button><button data-tab="settings">设置</button></nav>
 <div id="pages">
 <article id="player">
 <div class="card hero">
 <div class="row transport"><div class="disc" id="disc" aria-hidden="true"><b></b></div>
 <div class="controls">${button('redo','again','从头播放')}${button('play','play','播放当前回复','ico primary')}${button('stop','stop','停止')}</div></div>
 <div class="row" id="playInfo" hidden><small id="pos"></small><small id="time"></small></div>
 <div class="row pace"><label for="speed">阅读速度</label><div class="step"><button id="slower" aria-label="每分钟减少十字">−</button><input id="speed" type="number" inputmode="numeric" min="10" max="1500" step="1"><button id="faster" aria-label="每分钟增加十字">＋</button></div><small>字/分钟</small></div>
 <label class="row mode">正文效果<select id="readMode"><option value="highlight">只高亮当前字</option><option value="reveal">逐字显现</option></select></label>
 </div>
 <details class="card" id="mixer"><summary>混音</summary><div class="fold">
 ${range('master','总音量',100)}
 ${range('narratorVolume','旁白',100)}${range('dialogueVolume','台词',100)}
 ${range('music','纯音乐',100)}${range('ambient','环境音',100)}${range('fx','动作音',100)}
 <details><summary>淡入与淡出</summary><div class="fold">
 <div class="fade-grid"><small>单位 · 秒</small><small>淡入</small><small>淡出</small>
 ${[['narrator','旁白'],['dialogue','台词'],['music','纯音乐'],['ambient','环境音'],['fx','动作音']].map(([id,label])=>`<span>${label}</span><input type="number" id="fade${id}In" aria-label="${label}淡入" min="0" max="8" step="0.01"><input type="number" id="fade${id}Out" aria-label="${label}淡出" min="0" max="8" step="0.01">`).join('')}
 </div><button id="fadeReset">恢复默认淡入淡出</button></div></details></div></details>
 <button id="fresh">重新提取本楼</button>
 <p id="planSource" hidden></p>
 <div class="card" id="queue"><div class="row"><h3>本轮声音</h3><small id="floorPlan"></small></div>
 <small id="castNames" hidden></small>
 <details id="speechPlan" hidden><summary id="cast"></summary><div id="speechList"></div></details>
 <div id="list"></div></div>
 </article>
 <article id="voices" hidden>
 <div class="card">
 <div class="row"><h3>随读配音</h3><input type="checkbox" id="voiceOn" aria-label="启用随读配音"></div>
 <div class="voice-row">
 <div class="row"><strong>旁白</strong><select id="narratorService" aria-label="旁白服务"></select><button id="narratorListen">试听</button></div>
 <div id="narratorControls" class="voice-picker"><select id="narratorVoice" aria-label="旁白音色"></select>
 <input id="narratorId" aria-label="旁白音色 ID" placeholder="音色 ID" hidden></div></div>
 <div class="voice-row">
 <div class="row"><strong>台词</strong><select id="dialogueService" aria-label="台词服务"></select><button id="dialogueListen">试听</button></div>
 <div id="dialogueControls" class="voice-picker"><select id="dialogueVoice" aria-label="台词音色"></select>
 <input id="dialogueId" aria-label="台词音色 ID" placeholder="音色 ID" hidden></div></div>
 <div class="row"><input id="voiceLine" placeholder="自定义试听句（可选）" aria-label="自定义试听句"><button id="voiceStop">停止试听</button></div>
 <small>关闭配音后仍可提取配乐和音效。台词选「关闭」也会停用角色音色表。分句配音和试听可能计费。</small>
 </div>
 <div class="card">
 <h3>语音接口</h3>
 <div class="voice-tabs"><button data-voice-site="mimo">小米</button><button data-voice-site="doubao">豆包</button><button data-voice-site="fish">Fish Audio</button></div>
 <div id="voiceDoubao" class="row voice-catalog" hidden><label for="doubaoModel">合成模型</label>
 <select id="doubaoModel"><option value="seed-tts-2.0">豆包 2.0</option><option value="doubao-seed-tts-3.0">豆包 3.0</option></select></div>
 <input type="password" autocomplete="off" id="voiceKey" aria-label="配音接口密钥">
 <small id="doubaoHint" hidden>3.0 只用 API Key，支持直连和酒馆内置代理。</small>
 <div id="voiceApp" hidden><input id="voiceAppId" aria-label="豆包 App ID" placeholder="App ID（用 API Key 时留空）"></div>
 <div id="voiceFish" class="voice-picker" hidden>
 <div class="row duo"><select id="voiceModel" aria-label="Fish 合成模型"><option value="s3-pro-free">限免 · s3-pro-free</option><option value="s3-pro">付费 · s3-pro</option><option value="s2.1-pro">付费 · s2.1-pro</option><option value="s2-pro">付费 · s2-pro</option></select>
 <select id="voiceScope" aria-label="Fish 音色范围"><option value="licensed">授权中文音色</option><option value="public">公开中文音色</option><option value="mine">我的音色</option></select></div>
 <input id="voiceQuery" aria-label="搜索 Fish 音色" placeholder="输入音色名后拉取，可留空"></div>
 <div class="row"><small id="voiceStatus" role="status"></small><button id="voiceFetch" class="save">拉取音色</button><button id="voiceNext" hidden>更多</button></div>
 <div class="row voice-catalog"><label for="voiceCatalog">音色</label><select id="voiceCatalog"></select><button id="catalogListen">试听</button></div>
 <div class="row duo voice-assign"><button id="setNarrator">设为旁白</button><button id="setDialogue">默认台词</button><button id="addCast" class="save">加入音色表</button></div>
 ${toggle('voiceKeep','在本机记住配音密钥')}
 <small>自动保存。未勾选时密钥仅在当前标签页保留。</small>
 <details><summary>连接方式</summary><div class="fold"><select id="voiceRoute" aria-label="配音连接方式"><option value="direct">直连官方接口</option><option value="proxy">酒馆内置代理</option><option id="voiceRelay" value="relay">咕叽音乐服务端组件</option></select>
 <small>按接口分别保存。使用代理或组件时，密钥和文本会经你的酒馆服务器转发，需服务端已启用。</small></div></details>
 </div>
 <div class="card" id="castCard">
 <div class="row"><h3>角色音色表</h3><small id="castScope"></small></div>
 <small id="castHint"></small>
 <div id="castList"></div>
 <label>角色匹配规则<textarea id="castRules" rows="3" placeholder="例：阿宁用茉莉，其他人按性格和语气分配。"></textarea></label>
 </div>
 </article>
 <article id="sounds" hidden>
 <div class="card">
 <div class="row"><h3>素材音频</h3><button id="quiet">停止试听</button></div>
 <small id="libraryCount"></small>
 <div class="row library-find"><input id="localQuery" aria-label="搜索自定义素材" placeholder="搜索分类或素材">
 <label class="file-pick save" id="packFile">导入素材<input type="file" multiple id="packInput" aria-label="导入音频、ZIP 或声临其境预设"></label></div>
 <details id="imports"><summary>更多导入方式</summary><div class="fold">
 <div class="row duo import-tools">
 <label class="file-pick" id="folder">导入文件夹<input type="file" webkitdirectory multiple id="folderFiles" aria-label="导入文件夹"></label>
 <button id="fromST">读取已装插件</button><button id="pastePack" aria-expanded="false" aria-controls="packPaste">粘贴列表</button></div>
 <small>「导入素材」支持音频、ZIP、JSON 和 TXT。单独选音效设定可为已有素材更新分组。</small>
 <div id="packPaste" class="fold" hidden>
 <textarea id="packText" rows="4" aria-label="粘贴预设或链接" placeholder="粘贴预设 JSON，或每行一条 HTTPS 链接、名称=链接"></textarea>
 <button id="packLoad">检查列表</button></div>
 </div></details>
 <small id="packStatus" role="status" hidden></small>
 <div id="packReview" class="fold" hidden>
 <select id="packSelect" aria-label="资源预设" hidden></select>
 <div id="packItems"></div>
 <button id="groupApply" class="save" hidden>应用到已有素材</button>
 <div class="row duo"><button id="packLink" class="save" disabled>按需入库</button><button id="packFetch" disabled>离线入库</button><button id="packAbort" hidden>取消</button></div></div>
 <div id="importNotes" hidden></div>
 <div id="staging" hidden>
 <div class="row"><h3 id="stageCount">待确认</h3><button id="cancelImport">取消</button></div>
 <button id="commitImport" class="save">确认入库</button><div id="pending"></div>
 </div>
 <div id="mine"></div></div>
 <div class="card"><div class="row"><h3>在线搜索</h3><select id="kind" aria-label="素材类型"><option value="fx">动作音</option><option value="ambient">环境音</option><option value="music">纯音乐</option></select></div>
 <div class="row"><input id="query" placeholder="如 开门、轻柔钢琴" aria-label="搜索词"><button id="search">在线搜索</button></div>
 <p id="source"></p><div id="found"></div></div>

 <details id="cacheFold" class="card"><summary>在线缓存</summary><div class="fold"><div class="row"><small id="usage"></small><button id="clear">清空临时音频</button></div>
 ${range('mb','缓存上限',500,0,25)}<p>按需暂存七天，优先清理旧音频。手动收录与导入的素材会保留。</p>
 <div id="cached"></div><button id="unhide">解除全部屏蔽</button></div></details>
 </article>
 <article id="settings" hidden>
 <div class="card">${toggle('enabled','启用咕叽留声机')}${toggle('orbEnabled','显示悬浮小鸡')}${range('orbSize','图标大小',56,28)}
 <small>点小鸡打开面板，拖动换位置。双击正文打开随读菜单。</small>
 ${toggle('auto','新回复自动提取并接播')}
 <small>正文生成完就开始处理。副 API 和配音服务可能计费。若浏览器拦住声音，轻点播放。</small>
 </div>
 <div class="card"><h3>阅读习惯</h3>${toggle('doubleTap','双击正文打开随读菜单')}
 <small>播放时自动跟随高亮。手动滑动可自由翻看，点继续或重新选位置恢复跟随。</small>
 </div>
 <details class="card"><summary>高亮与正文过滤</summary><div class="fold">
 <div class="row duo"><label>高亮底色<input id="hiBg" type="color"></label><label>字色<input id="hiInk" type="color"></label></div>
 ${range('hiAlpha','不透明度',100)}
 <label>只读起止标记之间的内容<div class="row duo"><input id="readFrom" placeholder="开始标记"><input id="readTo" placeholder="结束标记"></div></label>
 <label>排除片段<textarea id="omitLines" rows="3" placeholder="每行一个词或起止标记，如【状态】…【结束】"></textarea></label>
 <p>也可写简单正则，如 /^状态栏.*$/gm。预览仅在本地处理。</p>
 <button id="testRead">预览过滤结果</button><pre id="cleanResult" hidden></pre>
 </div></details>
 <details class="card"><summary>空间音效与震动</summary><div class="fold">
 ${toggle('spatial','空间定位')}${toggle('musicSpace','配乐方位')}${toggle('ambientSpace','环境方位')}${toggle('fxSpace','动作方位')}${toggle('reverb','房间混响')}
 ${toggle('vibration','动作震动')}${range('buzzMs','震动时长',250,10,5)}<button id="buzzTest">测试震动</button>
 <p>建议戴耳机。震动需要浏览器和设备支持。</p></div></details>
 <div class="card"><h3>独立副 API</h3>${toggle('ai','由副 API 提取本轮声音')}
 <p>开启后将可见正文、素材名和播放状态发给副模型，提取失败就停下。关闭时只用已收录素材配乐和配音效。</p>
 <label>中转站<select id="site"></select></label>
 <p id="siteNote"></p>
 <div id="manual" hidden><label>中转地址（OpenAI 兼容）<input id="base" type="url" placeholder="https://…/v1" autocomplete="off"></label>
 <label>API 密钥<input id="key" type="password" placeholder="仅在本标签页会话中保留" autocomplete="off"></label>
 </div>
 <div class="row"><select id="modelList" aria-label="副模型"></select><button id="fetchModels">拉取模型</button></div>
 <input id="model" aria-label="手填副模型" placeholder="手动输入模型名">
 <button id="apiTest">用示例测试副 API</button>
 <label>提取提示词<textarea id="rules" rows="6" aria-label="提取提示词" placeholder="留空保存可恢复默认提示词"></textarea></label></div>
 <div class="card"><h3>在线音效库</h3>${toggle('net','按副 API 结果联网找音效')}${toggle('useOv','Openverse')}${toggle('useFs','Freesound')}
 <label>Freesound API Key<input id="fs" type="password" placeholder="填写 Freesound 的 API Key" autocomplete="off"></label>
 ${toggle('keepFs','在本机记住 Freesound Key')}
 <button id="testSound">测试音效库</button><small id="soundTest" role="status" hidden></small>
 </div>
 <button class="save" id="save">保存设置</button>
 <details class="card"><summary>设置备份与运行记录</summary><div class="fold">
 <div class="row duo"><button id="prefsOut">导出偏好</button><button id="prefsIn">导入偏好</button></div>
 <input id="prefsFile" type="file" accept=".json" hidden><p>仅备份阅读、声音设置与提示词。导入保留原有站点、模型及密钥。</p>
 <pre id="logs">暂无记录</pre><button id="clearLogs">清空记录</button></div></details>
 <p>酒馆站点沿用酒馆的密钥。手填模型密钥仅当前标签页有效。其他设置和素材独立保存。</p>
 <small>咕叽留声机 0.5.12</small>
 </article></div>
 <div id="notice" role="status">双击正文选择播放位置</div>
 </section></div>
`;
 const $=id=>root.getElementById(id);
 entry.onclick=()=>{$('layer').hidden=false;$('close').focus()};
 const close=()=>{$('layer').hidden=true;entry.blur?.()};
 $('close').onclick=close;
 $('layer').onclick=e=>{if(e.target===$('layer'))close()};
 root.addEventListener('keydown',e=>{if(e.key==='Escape')close();e.stopPropagation()});
 for(const tab of root.querySelectorAll('[data-tab]'))tab.onclick=()=>{
   for(const other of root.querySelectorAll('[data-tab]')){
     other.classList.toggle('on',other===tab);$(other.dataset.tab).hidden=other!==tab;
   }
   $('pages').scrollTop=0;
 };
 return {root,$,host,entry,close};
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
