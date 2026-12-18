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
 play:'M7 4L20 12 7 20Z',pause:'M8 5V19M16 5V19',close:'M5 5L19 19M19 5L5 19',stop:'M6 6H18V18H6Z',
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
 <button type="button" id="orb" title="咕叽留声机" aria-label="打开咕叽留声机" hidden>${art}</button>
 <div id="layer" hidden>
 <section id="main" role="dialog" aria-modal="true" aria-label="${title}">
 <header class="row"><div class="brand">${art}</div><h1>${title}</h1>${button('theme','moon','切换日夜')}${button('close','close','收起')}</header>
 <nav><button data-tab="player" class="on">随读</button><button data-tab="edit">编排</button><button data-tab="sounds">声音库</button><button data-tab="settings">设置</button></nav>
 <div id="pages">
 <article id="player">
 <div class="card hero">
 <div class="row"><div class="disc" id="disc"><b></b></div><div class="grow"><h2 id="track">等你翻开故事</h2><p id="sub">随正文播放纯音乐、环境声和动作音</p></div></div>
 <div class="row"><small id="pos"></small><small id="time">尚未开始</small></div>
 <div class="controls">${button('redo','again','从头播放')}${button('play','play','播放当前回复','ico primary')}${button('stop','stop','停止')}</div>
 <div class="row pace"><label for="speed">阅读速度</label><div class="step"><button id="slower" aria-label="每分钟减少十字">−</button><input id="speed" type="number" inputmode="numeric" min="10" max="1500" step="1"><button id="faster" aria-label="每分钟增加十字">＋</button></div><small>字/分钟</small></div>
 <div class="presets"><button data-speed="10">10</button><button data-speed="30">30</button><button data-speed="60">60</button><button data-speed="100">100</button><button data-speed="180">180</button></div>
 <label class="row mode">正文效果<select id="readMode"><option value="highlight">只高亮当前字</option><option value="reveal">逐字显现</option></select></label>
 </div>
 <button id="fresh">重新提取本楼</button>
 <p id="planSource" role="status"></p>
 <div class="card"><div class="row"><h3>混音</h3><small>实时调节</small></div>
 ${range('master','总音量',100)}
 ${range('music','纯音乐',100)}${range('ambient','环境声',100)}${range('fx','动作音',100)}${range('wait','等待音',100)}
 <details><summary>淡入与淡出</summary><div class="fold">
 <div class="fade-grid"><small>单位 · 秒</small><small>淡入</small><small>淡出</small>
 ${[['music','纯音乐'],['ambient','环境声'],['fx','动作音'],['wait','等待音']].map(([id,label])=>`<span>${label}</span><input type="number" id="fade${id}In" aria-label="${label}淡入" min="0" max="8" step="0.01"><input type="number" id="fade${id}Out" aria-label="${label}淡出" min="0" max="8" step="0.01">`).join('')}
 </div><button id="fadeReset">恢复默认淡入淡出</button></div></details></div>
 <div class="card" id="queue"><div class="row"><h3>本轮声音</h3><button id="editCurrent">调整本楼</button></div><div id="list"></div></div>
 </article>
 <article id="edit" hidden>
 <div class="card">
 <div class="row"><h3>本楼编排</h3><button id="cueQuiet">停止试听</button></div>
 <p id="editHelp">选中正在随读的楼层，或最近一条角色回复。可先看方案再播放。</p>
 <div class="row duo"><button id="openPlan" class="save">查看配音方案</button><button id="emptyPlan">手动编排</button></div>
 </div>
 <div id="arranger" class="card" hidden>
 <div class="row"><h3 id="cueTitle"></h3><button id="cueClose">收起</button></div>
 <div class="row"><select id="cueFilter" aria-label="筛选声音"><option value="">全部声音</option><option value="music">纯音乐</option><option value="ambient">环境声</option><option value="fx">动作音</option></select><button id="cueNew">＋ 添加</button></div>
 <details id="cueReference"><summary>查看本楼正文 · 点段落添加声音</summary><div id="cueLines"></div></details>
 <div id="cueList"></div>
 <div id="cueForm" class="fold inset" hidden>
 <div class="row duo"><select id="cueKind" aria-label="类别"><option value="music">纯音乐</option><option value="ambient">环境声</option><option value="fx">动作音</option></select><select id="cueAsset" aria-label="素材"></select></div>
 <div class="row"><input id="cueQuote" placeholder="粘贴该楼原文定位" aria-label="触发原词"><button id="cueFind">定位</button></div>
 <div class="row duo"><label>起始字<input type="number" min="1" id="cueAt"></label>
 <label id="cueLoop">结束字<input type="number" min="1" id="cueEnd" placeholder="留空延续"></label>
 <label>音量 %<input type="number" min="0" max="100" id="cueGain"></label></div>
 <p id="cueText"></p>
 <label class="row mode" id="cueLayerRow">环境声部<select id="cueLayer"><option value="1">第一层</option><option value="2">第二层</option></select></label>
 <div class="row duo"><label>方位<select id="cueSpace"></select></label><label>混响<select id="cueRoom"></select></label></div>
 <div class="row duo"><label>滤镜<select id="cueEffect"></select></label><label>声像 ±100<input type="number" min="-100" max="100" id="cuePan"></label></div>
 <div id="cueFx" class="fold"><div class="row duo"><label>延迟秒数<input type="number" min="0" max="4" step="0.1" id="cueDelay"></label>
 <label>震动<select id="cueBuzz"><option value="auto">自动</option><option value="on">开启</option><option value="off">关闭</option></select></label></div>
 <div class="row duo"><label>从第几秒截取<input id="cueOffset" type="number" min="0" step="0.1" placeholder="自动"></label><label>播放秒数<input id="cueSeconds" type="number" min="0.1" max="600" step="0.1" placeholder="自动"></label></div>
 ${toggle('cueWait','等声音播完再继续读')}</div>
 <div class="row duo"><button id="cueListen">试听</button><button id="cueCancel">取消</button><button class="save" id="cueApply">应用</button></div>
 </div>
 <details><summary>编辑方案文本 · 导入标签</summary><div class="fold">
 <p>支持 cues JSON 或 Music、Ambiance、SFX、SFX_WAIT 标签。JSON 的 at 从 0 起算，标签用原词定位。</p>
 <textarea id="cueData" rows="8" aria-label="本楼方案"></textarea><button id="cueParse">解析到列表</button></div></details>
 <p>手动方案仅用于这一版正文。重新提取成功会替换它。</p>
 <button id="cueSave" class="save">保存本楼并播放</button>
 </div>
 <div class="card"><h3>方案缓存</h3><p id="planCount"></p>
 <div class="row duo"><button id="clearFloor">清除本楼</button><button id="clearPlans">清理自动缓存</button></div>
 <p>清理自动缓存会保留手动编排和素材。</p></div>
 </article>
 <article id="sounds" hidden>
 <div class="card">
 <div class="row"><h3>我的声音</h3><button id="quiet">停止试听</button></div>
 <small id="libraryCount"></small>
 <details id="imports"><summary>导入素材</summary><div class="fold">
 <div class="row duo">
 <label class="file-pick save" id="upload">导入音频 / ZIP<input type="file" multiple id="files" aria-label="导入音频或 ZIP"></label>
 <label class="file-pick save" id="packFile">导入预设<input type="file" multiple id="packInput" aria-label="导入声临其境预设"></label>
 </div>
 <div class="row duo import-tools">
 <label class="file-pick" id="folder">导入文件夹<input type="file" webkitdirectory multiple id="folderFiles" aria-label="导入文件夹"></label>
 <button id="fromST">读取已装插件</button><button id="pastePack" aria-expanded="false" aria-controls="packPaste">粘贴列表</button></div>
 <p>声临其境的资源列表和音效设定可以一起选。链接默认按需加载。</p>
 <div id="packPaste" class="fold" hidden>
 <textarea id="packText" rows="4" aria-label="粘贴预设或链接" placeholder="粘贴预设 JSON，或每行一条 HTTPS 链接、名称=链接"></textarea>
 <button id="packLoad">检查列表</button></div>
 <small id="packStatus" role="status" hidden></small>
 <div id="packReview" class="fold" hidden>
 <select id="packSelect" aria-label="资源预设" hidden></select>
 <div id="packItems"></div>
 <p>只导入你有权使用的素材。按需入库会保存链接，第一次播放时联网。</p>
 <div class="row duo"><button id="packLink" class="save" disabled>按需入库</button><button id="packFetch" disabled>离线入库</button><button id="packAbort" hidden>取消</button></div></div>
 <div id="importNotes" hidden></div>
 <div id="staging" hidden>
 <div class="row"><h3 id="stageCount">待确认</h3><button id="cancelImport">取消</button></div>
 <button id="commitImport" class="save">确认入库</button><div id="pending"></div>
 </div></div></details>
 <div class="row"><input id="localQuery" aria-label="搜索自定义素材" placeholder="搜索分类或素材"><select id="filterKind" aria-label="筛选素材"><option value="">全部分类</option><option value="music">纯音乐</option><option value="ambient">环境声</option><option value="fx">动作音</option></select></div>
 <div id="mine"></div></div>
 <div class="card"><div class="row"><h3>在线搜索</h3><select id="kind" aria-label="素材类型"><option value="fx">动作音</option><option value="ambient">环境声</option><option value="music">纯音乐</option></select></div>
 <div class="row"><input id="query" placeholder="如 开门、轻柔钢琴" aria-label="搜索词"><button id="search">在线搜索</button></div>
 <p id="source"></p><div id="found"></div></div>

 <div class="card"><h3>在线缓存</h3><div class="row"><small id="usage"></small><button id="clear">清空临时音频</button></div>
 ${range('mb','缓存上限',500,0,25)}<p>按需暂存七天，优先清理旧音频。手动收录与导入的素材会保留。</p>
 <div id="cached"></div><button id="unhide">解除全部屏蔽</button></div>
 </article>
 <article id="settings" hidden>
 <div class="card">${toggle('enabled','启用咕叽留声机')}${toggle('orbEnabled','显示悬浮小鸡')}${range('orbSize','图标大小',56,28)}
 </div>
 <div class="card"><h3>阅读习惯</h3>${toggle('doubleTap','双击正文从该字起读')}${toggle('auto','新回复自动接着播')}${toggle('tap','轻点正文段落定位')}${toggle('follow','滑动停下后校准进度')}
 <p>先点一次播放来启用声音。自动接播时，读到楼尾会保留音乐和环境声，停播可全部关闭。</p></div>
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
 <p>关闭时使用离线规则。开启后把当前所选楼层的可见正文、可用素材名和播放状态交给你配置的服务，不改主模型提示词。</p>
 <label>中转站<select id="site"></select></label>
 <p id="siteNote"></p>
 <div id="manual" hidden><label>中转地址（OpenAI 兼容）<input id="base" type="url" placeholder="https://…/v1" autocomplete="off"></label>
 <label>API 密钥<input id="key" type="password" placeholder="仅在本标签页会话中保留" autocomplete="off"></label>
 </div>
 <div class="row"><select id="modelList" aria-label="副模型"></select><button id="fetchModels">拉取模型</button></div>
 <input id="model" aria-label="手填副模型" placeholder="手动输入模型名">
 <button id="apiTest">用示例测试副 API</button>
 <label>提取提示词<textarea id="rules" rows="6" aria-label="提取提示词" placeholder="留空保存可恢复默认提示词"></textarea></label></div>
 <div class="card"><h3>剧情声音</h3>
 ${toggle('intimate','允许双方的亲密音效')}<p>仅用于成年双方自愿互动。此开关控制带成人标记的在线音效和自定义素材。</p></div>
 <div class="card"><h3>在线音效库</h3>${toggle('net','自动搜索缺少的音效')}${toggle('useOv','Openverse')}${toggle('useFs','Freesound')}
 <label>Freesound API Key<input id="fs" type="password" placeholder="填写 Freesound 的 API Key" autocomplete="off"></label>
 ${toggle('keepFs','在本机记住 Freesound Key')}
 <button id="testSound">测试音效库</button><small id="soundTest" role="status" hidden></small>
 <p>两站可以同时搜索，重复录音只显示一次。Freesound 需要 Key，Openverse 免填。</p>
 <p>未勾选记住时，Key 只在当前标签页保留。</p>
 <div class="row"><a href="https://freesound.org/apiv2/apply/" target="_blank" rel="noopener noreferrer">申请 Freesound 密钥 ↗</a>
 <a href="https://freesound.org/home/reactivate/" target="_blank" rel="noopener noreferrer">重发激活邮件 ↗</a></div>
 </div>
 <button class="save" id="save">保存设置</button>
 <details class="card"><summary>设置备份与运行记录</summary><div class="fold">
 <div class="row duo"><button id="prefsOut">导出偏好</button><button id="prefsIn">导入偏好</button></div>
 <input id="prefsFile" type="file" accept=".json" hidden><p>仅备份阅读、声音设置与提示词。导入保留原有站点、模型及密钥。</p>
 <pre id="logs">暂无记录</pre><button id="clearLogs">清空记录</button></div></details>
 <p>酒馆站点沿用酒馆的密钥。手填模型密钥仅当前标签页有效。其他设置和素材独立保存。</p>
 <small>咕叽留声机 0.3.2</small>
 </article></div>
 <div id="notice" role="status">点角色楼层的 ▶ 开始随读</div>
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
