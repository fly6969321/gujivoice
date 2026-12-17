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
 <div id="layer" hidden>
 <section id="main" role="dialog" aria-modal="true" aria-label="${title}">
 <header class="row"><div class="brand">${art}</div><h1>${title}</h1>${button('theme','moon','切换日夜')}${button('close','close','收起')}</header>
 <nav><button data-tab="player" class="on">随读</button><button data-tab="sounds">声音库</button><button data-tab="settings">设置</button></nav>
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
 <div class="row duo"><button id="demo">试听 · 雨夜来信</button><button id="fresh">重新提取本楼</button></div>
 <p id="planSource" role="status"></p>
 <div class="card"><div class="row"><h3>混音</h3><small>各声部独立调节</small></div>
 ${range('music','纯音乐',100)}${range('ambient','环境声',100)}${range('fx','动作音',100)}</div>
 <div class="card" id="queue"><h3>本轮声音</h3><div id="list"></div></div>
 </article>
 <article id="sounds" hidden>
 <div class="card"><div class="row"><h3>自定义素材库</h3><button id="quiet">停止试听</button></div>
 <div class="row duo"><button class="save" id="upload">导入音频 / ZIP</button><button id="folder">导入文件夹</button></div>
 <input type="file" accept="audio/*,.mp3,.flac,.wav,.m4a,.aac,.ogg,.opus,.webm,.zip,application/zip" multiple hidden id="files">
 <input type="file" webkitdirectory multiple hidden id="folderFiles">
 <p>支持多选。按文件名、文件夹和时长自动分类，入库前可试听、改名或调整分类。</p>
 <div id="importNotes" hidden></div>
 <div id="staging" hidden>
 <div class="row"><h3 id="stageCount">待确认</h3><button id="cancelImport">取消</button></div>
 <div id="pending"></div><button id="commitImport" class="save">确认入库</button>
 </div>
 <div class="row"><input id="localQuery" aria-label="搜索自定义素材" placeholder="搜索我的声音"><select id="filterKind" aria-label="筛选素材"><option value="">全部分类</option><option value="music">纯音乐</option><option value="ambient">环境声</option><option value="fx">动作音</option></select></div>
 <div id="mine"></div></div>
 <div class="card"><div class="row"><h3>在线搜索</h3><select id="kind" aria-label="素材类型"><option value="music">纯音乐</option><option value="ambient">环境声</option><option value="fx">动作音</option></select></div>
 <div class="row"><input id="query" placeholder="英文关键词，如 soft piano" aria-label="英文搜索词"><button id="search">在线搜索</button></div>
 <p id="source"></p><div id="found"></div></div>
 <details class="card"><summary>内置声音</summary><div id="builtins"></div></details>
 <div class="card"><h3>在线缓存</h3><div class="row"><small id="usage"></small><button id="clear">清空临时音频</button></div>
 ${range('mb','缓存上限',500,0,25)}<p>按需暂存七天，优先清理旧音频。手动收录与导入的素材会保留。</p>
 <div id="cached"></div><button id="unhide">解除全部屏蔽</button></div>
 </article>
 <article id="settings" hidden>
 <div class="card"><h3>阅读习惯</h3>${toggle('auto','新回复自动接着播')}${toggle('tap','轻点正文段落定位')}${toggle('follow','滑动停下后校准进度')}
 <p>先点一次播放来启用声音。自动接播时，读到楼尾会保留音乐和环境声，停播可全部关闭。</p></div>
 <div class="card"><h3>独立副 API</h3>${toggle('ai','由副 API 提取本轮声音')}
 <p>关闭时使用离线规则。开启后把当前所选楼层的可见正文、可用素材名和播放状态交给你配置的服务，不改主模型提示词。</p>
 <label>中转站<select id="site"></select></label>
 <p id="siteNote"></p>
 <div id="manual" hidden><label>中转地址（OpenAI 兼容）<input id="base" type="url" placeholder="https://…/v1" autocomplete="off"></label>
 <label>API 密钥<input id="key" type="password" placeholder="仅在本标签页会话中保留" autocomplete="off"></label>
 </div>
 <div class="row"><select id="modelList" aria-label="副模型"></select><button id="fetchModels">拉取模型</button></div>
 <input id="model" aria-label="手填副模型" placeholder="手动输入模型名">
 <details><summary>提取提示词</summary><textarea id="rules" rows="6" aria-label="提取提示词"></textarea><button id="reset">恢复默认</button></details></div>
 <div class="card"><h3>在线音效库</h3>${toggle('net','自动搜索缺少的音效')}
 ${toggle('intimate','允许双方的亲密音效')}<p>开启后允许搜索带成人标记的动作音。标签可能不准，建议先试听再收录。</p><label>Freesound API Key<input id="fs" type="password" placeholder="留空使用 Openverse" autocomplete="off"></label>
 <p>留空即用 Openverse，免注册，有限流。Freesound 非商用免费，填入 Client secret/Api key 后保存，播放 MP3 预览版。</p>
 <p>自动补音效需要开启副 API。纯音乐请先试听再收录。</p>
 <a href="https://freesound.org/apiv2/apply/" target="_blank" rel="noopener noreferrer">申请 Freesound 密钥 ↗</a>
 </div>
 <button class="save" id="save">保存设置</button>
 <p>酒馆站点沿用酒馆的密钥。手填密钥保存在当前标签页的会话存储中。关闭标签页后可能需要重填。其他设置和素材独立保存。</p>
 <small>咕叽留声机 0.1.3 · 钢琴采样 Alexander Holm，CC BY 3.0</small>
 </article></div>
 <div id="notice" role="status">点角色楼层的 ▶ 开始随读，或先试听「雨夜来信」</div>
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
