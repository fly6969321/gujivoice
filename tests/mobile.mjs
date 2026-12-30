// Optional standalone Chromium test. All requests, including the MP3s, stay local.
import {createRequire} from 'node:module';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)('playwright');
const html=`<!doctype html>
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/style.css">
<style>body{margin:10px} .mes_text{font:22px/2 sans-serif}#chat{height:92vh;overflow:auto}</style>
<div id="extensions_settings2"></div>
<div id="chat">
 <div class="mes" mesid="0"><div class="mes_buttons"></div><div class="mes_text">
   <p>窗外下雨。<b>有人敲门。</b></p><p>她走近了，抬起手。</p><button>不读按钮</button>
 </div></div>
</div>
<script>
const cfg=JSON.parse(localStorage.getItem('preferences')||'{"orbEnabled":false,"speed":10}');
const ctx={extensionSettings:{gujiGramophone:cfg},chatId:'fixture',characterId:1,
 chat:[{mes:'窗外下雨。有人敲门。她走近了，抬起手。'}],
 saveSettingsDebounced(){localStorage.setItem('preferences',JSON.stringify(ctx.extensionSettings.gujiGramophone))}};
window.hooks={};
ctx.eventTypes=new Proxy({},{get:(_,k)=>k});
ctx.eventSource={on(k,fn){hooks[k]=fn}};
window.SillyTavern={getContext:()=>ctx};
for(const type of ['click','dblclick','touchend','pointerup'])
 document.querySelector('#chat').addEventListener(type,e=>e.stopPropagation());
window.played=[];
const orig=AudioBufferSourceNode.prototype.start;
AudioBufferSourceNode.prototype.start=function(...args){played.push(this.buffer.duration);return orig.apply(this,args)};
</script>
<script type="module" src="/index.js"></script>`;
function wav(){
 const size=16000,buf=Buffer.alloc(44+size);
 buf.write('RIFF');buf.writeUInt32LE(size+36,4);buf.write('WAVEfmt ',8);buf.writeUInt32LE(16,16);
 buf.writeUInt16LE(1,20);buf.writeUInt16LE(1,22);buf.writeUInt32LE(8000,24);buf.writeUInt32LE(16000,28);
 buf.writeUInt16LE(2,32);buf.writeUInt16LE(16,34);buf.write('data',36);buf.writeUInt32LE(size,40);
 for(let k=0;k<size/2;k++)buf.writeInt16LE(Math.round(4000*Math.sin(k*.16)),44+2*k);
 return buf;
}
async function withPanel(run){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined});
 try{
   const page=await browser.newPage({viewport:{width:390,height:804},hasTouch:true,isMobile:true,locale:'zh-CN'});
   const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.setDefaultTimeout(4600);
   await page.route('**/*',route=>{
     const url=new URL(route.request().url());
     if(url.origin!=='https://guji.test')return route.abort();
     if(url.pathname.startsWith('/audio/'))return route.fulfill({contentType:'audio/wav',body:wav()});
     if(url.pathname==='/')return route.fulfill({contentType:'text/html;charset=utf-8',body:html});
     if(!/^\/(?:[\w.-]+\.(?:js|css)|audio\/[\w.-]+\.mp3)$/.test(url.pathname))return route.abort();
     return route.fulfill({path:fileURLToPath(new URL('..'+url.pathname,import.meta.url))});
   });
   const el=id=>page.locator('#guji-gramophone').locator('#'+id);
   await page.goto('https://guji.test/');
   await el('orb').waitFor({state:'visible'});
   await run(page,el);
   assert.deepEqual(errors,[]);
 }finally{await browser.close()}
}

async function openMenu(page,el,id=0){
 const text=page.locator('.mes[mesid="'+id+'"] .mes_text');
 for(let i=0;i<2;i++)await text.tap({position:{x:13,y:17}});
 await el('readMenu').waitFor({state:'visible'});
}
async function menuAction(page,el,action,id=0){
 await openMenu(page,el,id);await el(action).tap();
}
test('小鸡只打开面板，双击正文选择指定字，暂停、继续和跳读均需明确点按',()=>withPanel(async(page,el)=>{
   const status=()=>page.evaluate(()=>GujiGramophone.getProgress());
   const current=()=>page.evaluate(()=>[...CSS.highlights.get('guji-current')].join(''));
   const point=async(selector,n)=>page.locator(selector).evaluate((el,n)=>{
     const r=document.createRange();r.setStart(el.firstChild,n);r.setEnd(el.firstChild,n+1);
     const b=r.getBoundingClientRect();return [b.left+b.width*.68,b.top+b.height/2];
   },n);
   const pair=async xy=>{await page.touchscreen.tap(...xy);await page.touchscreen.tap(...xy)};
   const box=await el('orb').boundingBox();
   assert.equal(box.width,38);assert.ok(box.x>300&&box.x+box.width<=390&&box.y<766);
   await page.mouse.move(box.x+19,box.y+19);
   await page.mouse.down();await page.mouse.move(80,440,{steps:6});await page.mouse.up();
   assert.equal(await el('layer').isVisible(),false);
   const moved=await el('orb').boundingBox();assert.ok(moved.x<90&&moved.y<445);
   await page.reload();await el('orb').waitFor({state:'visible'});
   assert.ok(Math.abs((await el('orb').boundingBox()).x-moved.x)<2);
   assert.equal(await page.locator('.guji-floor').count(),0);
   // At this position the tap would land on the extraction button as the panel opens.
   await el('layer').evaluate(layer=>{
     window.panelClicks=[];
     layer.addEventListener('click',e=>window.panelClicks.push(e.target.id),true);
   });
   await el('orb').tap();assert.equal((await status()).state,'idle');
   assert.deepEqual(await page.evaluate(()=>window.panelClicks),[]);
   await el('layer').waitFor({state:'visible'});await el('close').tap();
   await page.locator('.mes_text button').tap();await page.locator('.mes_text button').tap();
   assert.equal((await status()).state,'idle');
   const knock=await point('.mes_text b',2);
   await pair(knock);
   assert.equal((await status()).state,'idle');assert.equal(await el('menuToggle').isVisible(),false);
   const boxMenu=await el('readMenu').boundingBox();
   assert.ok(boxMenu.width<=200&&boxMenu.height<=105&&boxMenu.x>=0&&boxMenu.y>=0);
   await el('menuHere').tap();assert.equal(await el('readMenu').isVisible(),false);
   await page.waitForFunction(()=>GujiGramophone.getProgress().state==='playing');
   assert.equal(await current(),'敲');
   await page.waitForTimeout(520);
   assert.equal(await current(),'敲');
   assert.equal(Math.floor((await status()).position),7);
   assert.equal(await page.evaluate(()=>played.length),0);
   await pair(knock);assert.equal((await status()).state,'playing');
   await el('menuToggle').tap();assert.equal((await status()).state,'paused');
   const held=(await status()).position;
   await pair(knock);assert.equal((await status()).state,'paused');await el('menuToggle').tap();await page.waitForFunction(()=>GujiGramophone.getProgress().state==='playing');
   assert.ok((await status()).position>=held);
   await el('orb').tap();assert.equal((await status()).state,'playing');await el('close').tap();
   await pair(knock);await el('menuToggle').tap();
   assert.equal((await status()).state,'paused');
   const next=await point('.mes_text p:nth-child(2)',2);
   await pair(next);await page.touchscreen.tap(...next);await page.waitForTimeout(470);
   assert.equal(await el('readMenu').isVisible(),false);assert.equal(await current(),'敲');
   await pair(next);await el('menuHere').tap();
   await page.waitForFunction(()=>GujiGramophone.getProgress().state==='playing');
   assert.equal(await current(),'近');
   await pair(next);await el('menuStart').tap();assert.equal(await current(),'窗');
   await pair(knock);await el('menuStop').tap();assert.equal((await status()).state,'idle');
   await page.mouse.dblclick(...knock);assert.equal((await status()).state,'idle');await el('menuHere').click();
   await page.waitForFunction(()=>GujiGramophone.getProgress().state==='playing');
   assert.equal(await current(),'敲');
   await page.evaluate(()=>GujiGramophone.stop());
   await page.evaluate(()=>GujiGramophone.open());await page.locator('[data-tab=settings]').tap();
   await el('orbEnabled').uncheck();await el('save').tap();
   await page.reload();
   await page.waitForFunction(()=>!!window.GujiGramophone);
   assert.equal(await el('orb').isVisible(),false);
   assert.equal(await page.locator('.guji-floor').count(),1);
}));

test('旧版定位偏好失效，轻点不跳段，滚动后不拉回，继续和双击选位置恢复跟随',()=>withPanel(async(page,el)=>{
 await page.evaluate(()=>localStorage.setItem('preferences',JSON.stringify({tap:true,follow:true,speed:120})));
 await page.reload();await el('orb').tap();await page.locator('[data-tab=settings]').tap();
 for(const id of ['tap','follow'])assert.equal(await el(id).count(),0);
 assert.ok(await el('doubleTap').isChecked());
 await el('save').tap();
 const saved=await page.evaluate(()=>JSON.parse(localStorage.preferences));
 assert.ok(!('tap' in saved||'follow' in saved));
 await page.evaluate(()=>{
   const msg=document.querySelector('.mes_text'),chat=document.getElementById('chat');
   chat.style.height='320px';
   msg.innerHTML=Array.from({length:80},(_,i)=>'<p>这是第'+i+'段正文。</p>').join('');
   SillyTavern.getContext().chat[0].mes=msg.innerText;
 });
 const progress=()=>page.evaluate(()=>GujiGramophone.getProgress());
 const y=()=>page.locator('#chat').evaluate(v=>v.scrollTop);
 const swipe=async()=>{
   const session=await page.context().newCDPSession(page);
   const touch=(type,y)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:y?[{x:130,y}]:[]});
   await touch('touchStart',350);
   for(let i=1;i<=12;i++){
     await touch('touchMove',350-i*22);await page.waitForTimeout(18);
   }
   await page.waitForTimeout(180);await touch('touchEnd');await session.detach();
 };
 await page.locator('[data-tab=player]').tap();await el('play').tap();
 await page.waitForFunction(()=>GujiGramophone.getProgress().state==='playing');
 await page.locator('.mes_text p').nth(3).tap();await page.waitForTimeout(520);
 assert.ok((await progress()).position<5);
 await swipe();const manual=await y(),before=await progress();
 assert.ok(manual>150);
 await page.waitForTimeout(1950);
 const after=await progress();
 assert.equal(await y(),manual);assert.ok(after.position>before.position&&after.position<before.position+8);
 await el('orb').tap();await el('play').tap();
 assert.equal((await progress()).state,'paused');await el('play').tap();
 await page.waitForFunction(()=>document.querySelector('#chat').scrollTop<100);
 await swipe();assert.ok(await y()>150);
 const para=page.locator('.mes_text p').nth(5);
 await para.tap();await para.tap();await el('menuStart').tap();
 await page.waitForFunction(()=>document.querySelector('#chat').scrollTop<100);
 assert.ok((await progress()).position<4);
}));
test('正常播放跨过可见区底部时继续自动跟随高亮',()=>withPanel(async(page,el)=>{
 await page.evaluate(()=>{
   const msg=document.querySelector('.mes_text');
   document.querySelector('#chat').style.height='190px';
   msg.innerHTML='<p>看。</p>'.repeat(100);SillyTavern.getContext().chat[0].mes=msg.innerText;
 });
 await el('orb').tap();await el('speed').fill('480');await el('speed').blur();await el('play').tap();
 await page.waitForFunction(()=>document.querySelector('#chat').scrollTop>100);
 const visible=await page.evaluate(()=>{
   const chat=document.querySelector('#chat').getBoundingClientRect();
   const r=[...CSS.highlights.get('guji-current')][0].getBoundingClientRect();
   return r.top>=chat.top&&r.bottom<=chat.bottom;
 });
 assert.ok(visible);
}));

test('手机原生选文件支持声临其境预设、列表和重新选同一份文件，下载确认后刷新仍可试听',()=>withPanel(async(page,el)=>{
   const audio=[];
   page.on('request',r=>{if(r.url().includes('/audio/'))audio.push(r.url())});
   await page.evaluate(()=>GujiGramophone.open());
   await page.locator('[data-tab=sounds]').tap();
   await el('imports').locator('summary').tap();
   // A native input still works when a WebView suppresses scripted clicks.
   await page.evaluate(()=>{HTMLInputElement.prototype.click=function(){throw Error('脚本点击已被拦截')}});
   const pick=async(button,files)=>{
     const [chooser]=await Promise.all([page.waitForEvent('filechooser'),el(button).tap()]);
     assert.equal(await chooser.element().getAttribute('accept'),null);
     assert.ok(chooser.isMultiple());
     await chooser.setFiles(files);
   };
   const fixture=(name,body)=>({name,mimeType:'application/octet-stream',buffer:Buffer.from(body)});
   const src='SFX_敲门=https://guji.test/audio/knock.mp3=作者=65=0';
   const single=fixture('st-is-audio-asset-动作.json','\uFEFF'+JSON.stringify({content:src,enabled:true}));
   await pick('packFile',single);
   await el('packItems').getByText('敲门',{exact:false}).waitFor();
   assert.match(await el('packStatus').innerText(),/动作.json.*可导入 1/);
   assert.equal(audio.length,0);
   await pick('packFile',fixture('损坏.json','{'));
   await page.waitForFunction(()=>document.querySelector('#guji-gramophone').shadowRoot.getElementById('packStatus').textContent.includes('格式不完整'));
   assert.ok(await el('packFetch').isDisabled());
   assert.equal(await el('packItems').locator('label').count(),0);
   await pick('packFile',single);
   await el('packItems').getByText('敲门',{exact:false}).waitFor();
   const multi=fixture('st-is-audio-asset-all.json',JSON.stringify({下雨:{content:'Ambiance_雨=https://guji.test/audio/rain.mp3',enabled:false},门:{enabled:true,content:src}}));
   await pick('packFile',[multi,fixture('链接.txt','https://guji.test/audio/walk.mp3?key=a=b')]);
   await el('packSelect').waitFor();
   assert.equal(await el('packSelect').locator('option').count(),3);
   await el('packSelect').selectOption('2');
   assert.match(await el('packItems').textContent(),/walk/);
   await el('packSelect').selectOption('1');
   assert.match(await el('packItems').textContent(),/敲门/);
   assert.equal(audio.length,0);
   await el('packFetch').tap();
   await el('packStatus').filter({hasText:'新增 1'}).waitFor();
   assert.deepEqual(audio,['https://guji.test/audio/knock.mp3']);
   await el('mine').getByText('敲门',{exact:false}).waitFor();
   await el('close').tap();
   await page.reload();
   await page.evaluate(()=>GujiGramophone.open());await page.locator('[data-tab=sounds]').tap();
   await el('mine').getByText('敲门',{exact:false}).waitFor();
   await el('mine').getByText('试听',{exact:true}).tap();
   await page.waitForFunction(()=>played.length===1);
   assert.equal(audio.length,1);
   await el('imports').locator('summary').tap();
   await el('pastePack').tap();
   await el('packText').fill('https://guji.test/audio/walk.mp3\n新提示=https://guji.test/audio/ping.mp3');
   await el('packLoad').tap();
   assert.equal(await el('packItems').locator('input').count(),0);assert.match(await el('packItems').textContent(),/新提示/);
   assert.equal(audio.length,1);
   assert.ok(await page.locator('#guji-gramophone').locator('#pages').evaluate(x=>x.scrollWidth<=x.clientWidth));
}));

test('测试音效库独立验证本次输入的密钥和 MP3 解码，不发剧情、不播放、密钥仅存本机',()=>withPanel(async(page,el)=>{
   const headers={'access-control-allow-origin':'*','access-control-allow-headers':'Authorization'};
   const calls=[];
   await page.route('https://freesound.org/**',route=>{
     const req=route.request();
     if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
     const url=new URL(req.url());calls.push([url.searchParams.get('query'),req.headers().authorization]);
     assert.equal(req.postData(),null);
     assert.ok(!req.url().includes('demo-token'));
     if(calls.length===1)return route.fulfill({headers,status:401,body:'invalid'});
     return route.fulfill({headers,json:{results:[{id:7,name:'knock',duration:2,license:'https://creativecommons.org/publicdomain/zero/1.0/',
       previews:{'preview-hq-mp3':'https://cdn.freesound.org/knock.mp3'}}]}});
   });
   await page.route('https://cdn.freesound.org/**',route=>{
     assert.equal(route.request().headers().authorization,undefined);
     return route.fulfill({headers,contentType:'audio/wav',body:wav()});
   });
   await page.evaluate(()=>GujiGramophone.open());await page.locator('[data-tab=settings]').tap();
   await el('fs').fill('wrong');await el('testSound').tap();
   await el('soundTest').filter({hasText:'密钥无效'}).waitFor();
   await el('fs').fill('demo-token');await el('testSound').tap();
   await el('soundTest').filter({hasText:'解码正常'}).waitFor();
   assert.deepEqual(calls,[['knock','Token wrong'],['knock','Token demo-token']]);
   assert.equal(await page.evaluate(()=>played.length),0);
   assert.doesNotMatch(await page.evaluate(()=>JSON.stringify([SillyTavern.getContext().extensionSettings,sessionStorage])),/demo-token/);
   assert.ok(await page.evaluate(()=>Object.values(localStorage).includes('demo-token')));
}));

test('手填密钥自动在本机保存，清空可删除，更换中转地址不带出原密钥',()=>withPanel(async(page,el)=>{
 const tab=name=>page.locator('[data-tab='+name+']').tap();
 const site=name=>page.locator('[data-voice-site='+name+']').tap();
 await el('orb').tap();await tab('settings');
 await el('site').selectOption('manual');await el('base').fill('https://relay.test/v1');
 await el('key').fill('sample-relay');await el('fs').fill('sample-fs');
 await tab('voices');
 for(const provider of ['mimo','fish','doubao']){
   await site(provider);await el('voiceKey').fill('sample-'+provider);
 }
 await el('doubaoModel').selectOption('doubao-seed-tts-3.0');
 await el('voiceKey').fill('sample-doubao3');
 assert.doesNotMatch(await page.evaluate(()=>JSON.stringify([SillyTavern.getContext().extensionSettings,sessionStorage])),/sample-/);
 assert.doesNotMatch(await el('logs').textContent(),/sample-/);
 await page.reload();await el('orb').tap();await tab('settings');
 assert.equal(await el('key').inputValue(),'sample-relay');assert.equal(await el('fs').inputValue(),'sample-fs');
 await el('base').fill('https://different.test/v1');await el('base').blur();
 assert.equal(await el('key').inputValue(),'');
 await el('fs').fill('');await tab('voices');await site('doubao');
 assert.equal(await el('voiceKey').inputValue(),'sample-doubao3');await el('voiceKey').fill('');
 await el('doubaoModel').selectOption('seed-tts-2.0');
 for(const provider of ['doubao','fish','mimo']){
   await site(provider);assert.equal(await el('voiceKey').inputValue(),'sample-'+provider);
   await el('voiceKey').fill('');
 }
 await page.reload();
 assert.doesNotMatch(await page.evaluate(()=>JSON.stringify([sessionStorage,localStorage])),/sample-/);
}));

test('旧版标签页中的手填密钥升级后可沿用，已保存的 Freesound 密钥优先',()=>withPanel(async(page,el)=>{
 await page.evaluate(()=>{
   const cfg=JSON.parse(localStorage.preferences);
   cfg.base='https://relay.test/v1';cfg.site='manual';localStorage.preferences=JSON.stringify(cfg);
   const slot='gujiAudio.session.'+cfg.scope;
   sessionStorage.setItem(slot,JSON.stringify({base:cfg.base,key:'prior-key',fs:'prior-fs'}));
   localStorage.setItem(slot+'.freesound','saved-fs');
   sessionStorage.setItem('gujiAudio.voice.'+cfg.scope+'.keys',JSON.stringify({mimo:'prior-mimo'}));
 });
 await page.reload();await el('orb').waitFor({state:'visible'});
 assert.doesNotMatch(await page.evaluate(()=>JSON.stringify(sessionStorage)),/prior-/);
 await page.reload();await el('orb').tap();await page.locator('[data-tab=settings]').tap();
 assert.equal(await el('key').inputValue(),'prior-key');assert.equal(await el('fs').inputValue(),'saved-fs');
 await page.locator('[data-tab=voices]').tap();
 assert.equal(await el('voiceKey').inputValue(),'prior-mimo');
}));

test('双文件入库、分组与单条开关、编辑、重载、试听和删除',()=>withPanel(async(page,el)=>{
 const show=async()=>{await page.evaluate(()=>GujiGramophone.open());await page.locator('[data-tab=sounds]').tap()};
 const library=el('mine'),group=library.locator('.group-head input'),use=library.locator('.clip-ops input');
 await show();
 assert.equal(await el('packCard').count(),0);
 assert.match(await el('libraryCount').textContent(),/共 0/);
 const file=(name,obj)=>({name:name+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(obj))});
 const list=file('素材',{content:'SFX_敲门_L=https://guji.test/audio/knock.mp3'});
 const settings=file('分组',{entries:[{name:'门窗',enabled:true,content:'SFX_敲门_L'}]});
 await el('imports').locator('summary').tap();
 await el('packInput').setInputFiles([settings,list]);
 await el('packLink').tap();
 await el('packStatus').filter({hasText:'新增 1'}).waitFor();
 assert.match(await library.textContent(),/门窗/);
 assert.ok(await library.locator('.sound-group').evaluate(v=>{
   const css=getComputedStyle(v);
   return css.borderTopWidth==='1px'&&css.borderInlineStartWidth==='0px'&&css.borderInlineEndWidth==='0px';
 }));
 await group.uncheck();await page.reload();await show();
 assert.equal(await group.isChecked(),false);assert.match(await el('libraryCount').textContent(),/启用 0/);
 await library.getByText('试听',{exact:true}).tap();
 await page.waitForFunction(()=>played.length===1);
 await group.check();await use.uncheck();
 await el('libraryCount').filter({hasText:'启用 0'}).waitFor();
 await page.reload();await show();
 assert.equal(await use.isChecked(),false);await use.check();
 await el('libraryCount').filter({hasText:'启用 1'}).waitFor();
 await library.getByText('编辑',{exact:true}).tap();
 await library.getByLabel('素材名称').fill('新名字');
 await library.getByLabel('素材分组').fill('室内');
 await library.getByText('保存',{exact:true}).tap();
 await library.getByText('新名字',{exact:true}).waitFor();
 await page.reload();await show();
 assert.match(await library.textContent(),/室内/);assert.match(await library.textContent(),/新名字/);
 for(const width of [320,390,430]){
   await page.setViewportSize({width,height:780});
   assert.ok(await el('pages').evaluate(v=>v.scrollWidth<=v.clientWidth));
 }
 page.once('dialog',dlg=>dlg.accept());
 await library.getByText('删除',{exact:true}).tap();
 await el('libraryCount').filter({hasText:'共 0'}).waitFor();
 await page.reload();await show();
 assert.equal(await library.locator('.sound-group').count(),0);
}));

test('素材库剪辑收录可拖动和精调，清缓存后两个选段仍能独立播放',()=>withPanel(async(page,el)=>{
 await page.evaluate(async raw=>{
   const {Bank}=await import('/library.js');
   const bank=new Bank({scope:JSON.parse(localStorage.preferences).scope,mb:10});
   await bank.init();
   const data=new Uint8Array(raw).buffer;
   const item={kind:'fx',name:'Soft Kiss 01.wav',source:'Freesound',ref:'Freesound/22',link:'https://cdn.freesound.org/kiss.wav',
     duration:1,license:'CC BY 4.0',credit:'demo',homepage:'https://freesound.org/people/demo/sounds/22/'};
   await bank.add(item,data,'temp-22',true);
 },Array.from(wav()));
 const show=async()=>{
   await page.reload();await page.evaluate(()=>GujiGramophone.open());
   await page.locator('[data-tab=sounds]').filter({hasText:'素材库'}).tap();
   assert.match(await el('sounds').textContent(),/素材音频/);
 };
 await show();await el('cacheFold').locator('summary').tap();
 const area=el('cached'),cut=area.getByText('剪辑收录',{exact:true}),box=area.locator('.cut-editor');
 const start=box.locator('[type=number]').first(),end=box.locator('[type=number]').last();
 const save=box.getByText('保存选段'),preview=box.locator('[data-play]');
 await cut.tap();await start.waitFor();
 for(const width of [320,390,430]){
   await page.setViewportSize({width,height:805});
   assert.ok(await el('pages').evaluate(v=>v.scrollWidth<=v.clientWidth+1));
 }
 await box.locator('.cut-wave').tap({position:{x:60,y:22}});
 assert.ok(+await start.inputValue()>0);
 await start.fill('0.75');await end.fill('0.25');
 assert.ok(await save.isDisabled());assert.ok(await preview.isDisabled());
 await box.getByText('重置').tap();
 assert.equal(+await start.inputValue(),0);assert.equal(+await end.inputValue(),1);
 await box.getByText('取消').tap();assert.equal(await box.count(),0);
 assert.match(await el('libraryCount').textContent(),/共 0 条/);
 await page.evaluate(()=>{
   window.cuts=[];
   const fn=AudioBufferSourceNode.prototype.start;
   AudioBufferSourceNode.prototype.start=function(...args){
     cuts.push(args);return fn.apply(this,args);
   };
 });
 await cut.tap();await start.fill('0.12');await end.fill('0.66');
 await box.locator('[type=text]').fill('轻吻');
 await preview.tap();await page.waitForFunction(()=>cuts.length===1);
 const [at,offset,duration]=await page.evaluate(()=>cuts[0]);
 assert.equal(at,0);assert.equal(offset,.12);assert.equal(duration,.54);
 await save.tap();await el('libraryCount').filter({hasText:'共 1 条'}).waitFor();
 assert.match(await el('mine').textContent(),/亲密 · 音效列表.*轻吻.*0.54 秒.*demo.*CC BY 4.0/);
 await cut.tap();await start.fill('0.12');await end.fill('0.66');await save.tap();
 await el('notice').filter({hasText:'已收录相同选段'}).waitFor();
 await end.fill('0.42');await save.tap();
 await el('libraryCount').filter({hasText:'共 2 条'}).waitFor();
 await el('clear').tap();await el('usage').filter({hasText:'0 条'}).waitFor();
 await show();assert.equal(await el('cached').locator('.sound').count(),0);
 const saved=el('mine').locator('.library-item');
 assert.equal(await saved.count(),2);
 for(const row of await saved.all())await row.getByText('试听',{exact:true}).tap();
 await page.waitForFunction(()=>played.length===2);
 // Web Audio may resample a stored WAV one frame short at the device rate.
 assert.deepEqual(await page.evaluate(()=>played.map(d=>Math.round(d*1000)).sort()),[300,540]);
}));

test('匿名检索用正确页长与中文关键词，不强制试听，可直接收录并显示来源',()=>withPanel(async(page,el)=>{
 const queries=[],headers={'access-control-allow-origin':'*'};
 await page.route('https://api.openverse.org/**',r=>{
   queries.push(new URL(r.request().url()).searchParams);
   return r.fulfill({headers,json:{results:[{id:'x',title:'Door opening',url:'https://cdn.freesound.org/door.wav',duration:1000,license:'by',license_version:'4.0'}]}});
 });
 await page.route('https://cdn.freesound.org/**',r=>r.fulfill({headers,contentType:'audio/wav',body:wav()}));
 await page.evaluate(()=>GujiGramophone.open());await page.locator('[data-tab=sounds]').tap();
 await el('kind').selectOption('fx');await el('query').fill('开门');await el('search').tap();
 await el('found').getByText('收录',{exact:true}).tap();
 await el('libraryCount').filter({hasText:'共 1 条'}).waitFor();
 assert.equal(queries[0].get('q'),'door open');assert.equal(queries[0].get('page_size'),'20');
 assert.ok(!queries[0].has('category')&&!queries[0].has('license'));
 assert.match(await el('mine').textContent(),/CC BY 4\.0/);assert.equal(await page.evaluate(()=>played.length),0);
}));

test('手机双站测试分开显示，保存后同时搜索，关闭单站仍保留密钥',()=>withPanel(async(page,el)=>{
 const calls=[];
 const headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization'};
 const url='https://cdn.freesound.org/previews/2/23_45-hq.mp3';
 await page.route('https://freesound.org/**',r=>{
   if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});
   assert.equal(r.request().headers().authorization,'Token mock-key');calls.push('fs');
   return r.fulfill({headers,json:{results:[{id:23,name:'knock',duration:1,previews:{'preview-hq-mp3':url}}]}});
 });
 await page.route('https://api.openverse.org/**',r=>{
   assert.equal(r.request().headers().authorization,undefined);calls.push('ov');
   return r.fulfill({headers,json:{results:[{id:'track',title:'knock',duration:1000,url}]}});
 });
 await page.route('https://cdn.freesound.org/**',r=>r.fulfill({headers,contentType:'audio/wav',body:wav()}));
 const settings=async()=>{await page.evaluate(()=>GujiGramophone.open());await page.locator('[data-tab=settings]').tap()};
 await settings();assert.ok(await el('useFs').isChecked());assert.ok(await el('useOv').isChecked());
 await el('fs').fill('mock-key');await el('testSound').tap();
 await el('soundTest').filter({hasText:/Freesound.*解码正常\s*Openverse.*解码正常/}).waitFor();
 await el('save').tap();await page.locator('[data-tab=sounds]').tap();
 assert.match(await el('source').textContent(),/Freesound \+ Openverse/);
 await el('query').fill('knock');await el('search').tap();
 await el('source').filter({hasText:/Freesound 1 条.*Openverse 1 条/}).waitFor();
 assert.equal(await el('found').locator('.sound').count(),1);assert.deepEqual(calls.sort(),['fs','fs','ov','ov']);
 await page.locator('[data-tab=settings]').tap();await el('useFs').uncheck();await el('save').tap();
 await page.reload();await settings();assert.equal(await el('fs').inputValue(),'mock-key');
 assert.ok(!await el('useFs').isChecked());assert.ok(await el('useOv').isChecked());
 await page.locator('[data-tab=sounds]').tap();await el('query').fill('knock');await el('search').tap();
 await el('source').filter({hasText:/Openverse 1 条/}).waitFor();assert.equal(calls.at(-1),'ov');
}));

test('豆包 2.0 已废弃的台词备用不参与试听和合成，离线也能识别绑定角色',()=>withPanel(async(page,el)=>{
 const calls=[],headers={'access-control-allow-origin':'*'};
 await page.route('https://openspeech.bytedance.com/**',r=>{
   const req=r.request();
   if(req.method()==='OPTIONS')return r.fulfill({status:204,headers:{...headers,'access-control-allow-methods':'POST','access-control-allow-headers':req.headers()['access-control-request-headers']}});
   const p=req.postDataJSON().req_params;
   calls.push([req.headers()['x-api-resource-id'],p.speaker,p.text]);
   return r.fulfill({headers,body:wav(),contentType:'audio/wav'});
 });
 await page.evaluate(()=>{
   const cfg=JSON.parse(localStorage.preferences);
   localStorage.setItem('gujiAudio.voice.'+cfg.scope+'.settings',JSON.stringify({enabled:true,narrator:'doubao',dialogue:'doubao',voices:{dialogue:{doubao:'zh_male_old_mars_bigtts'}}}));
 });
 await page.reload();await page.evaluate(()=>GujiGramophone.open());await page.locator('[data-tab=voices]').tap();
 assert.equal(await el('narratorService').locator('option:checked').textContent(),'豆包 2.0');
 await el('voiceKey').fill('fixture-doubao');
 await el('voiceCatalog').selectOption('zh_male_m191_uranus_bigtts');
 await el('dialogueListen').tap();await page.waitForFunction(()=>played.length===1);
 assert.equal(calls[0][1],'zh_male_m191_uranus_bigtts');calls.length=0;
 await el('addCast').tap();await el('castList').locator('input').first().fill('林舟');
 await page.reload();await page.evaluate(()=>{
   const text='林舟说：“早安。”';
   document.querySelector('.mes_text').textContent=text;SillyTavern.getContext().chat[0].mes=text;
   GujiGramophone.open();
 });
 await page.locator('[data-tab=player]').tap();await el('play').tap();
 await page.waitForFunction(()=>played.length===2);
 assert.deepEqual(calls,[['seed-tts-2.0','zh_female_vv_uranus_bigtts','林舟说：'],['seed-tts-2.0','zh_male_m191_uranus_bigtts','早安。']]);
}));

test('豆包 3.0 切换音色库，保留两版角色和密钥，刷新后试听与正文走新版接口',()=>withPanel(async(page,el)=>{
 const model2='seed-tts-2.0',model3='doubao-seed-tts-3.0',calls=[];
 const old='zh_male_m191_uranus_bigtts',n='multi_female_zhixingnv_v3_uranus_bigtts',d='multi_male_taocheng_v3_uranus_bigtts';
 const headers={'access-control-allow-origin':'*'},audio=wav();
 await page.route('https://voice.cn-beijing.volces.com/**',r=>{
   const req=r.request();
   if(req.method()==='OPTIONS')return r.fulfill({status:204,headers:{...headers,'access-control-allow-methods':'POST','access-control-allow-headers':req.headers()['access-control-request-headers']}});
   const body=req.postDataJSON();
   calls.push([new URL(req.url()).pathname,req.headers()['x-api-key'],body.model_id,body.text]);
   const events=[{event:'ready'},...[audio.subarray(0,1234),audio.subarray(1234)].map(v=>({event:'audio',audio:v.toString('base64')})),
     {event:'final',is_final:true,reason:'TTS_STREAM_FINAL_REASON_CLOSED'}];
   return r.fulfill({headers,contentType:'application/x-ndjson',body:events.map(v=>JSON.stringify(v)).join('\n')});
 });
 const tab=async()=>{await el('orb').tap();await page.locator('[data-tab=voices]').tap()};
 const select=model=>el('doubaoModel').selectOption(model),list=el('voiceCatalog'),name=el('castList').locator('input').first();
 await tab();await el('voiceOn').check();
 for(const role of ['narrator','dialogue'])await el(role+'Service').selectOption('doubao');
 assert.equal(await el('doubaoModel').inputValue(),model2);
 await el('voiceAppId').fill('app2');await el('voiceKey').fill('token2');
 await el('narratorVoice').selectOption(old);await el('addCast').tap();await name.fill('旧角色');
 await select(model3);
 assert.equal(await el('voiceKey').inputValue(),'');
 assert.ok(await el('voiceApp').isHidden());assert.ok(await el('voiceRelay').isDisabled());
 assert.equal(await el('castList').locator('strong').count(),0);
 assert.equal(await list.locator('optgroup option').count(),69);
 for(const id of ['voiceCatalog','narratorVoice']){
   assert.equal(await el(id).locator('option[value="'+old+'"]').count(),0);
 }
 assert.equal(await el('dialogueService').locator('option:checked').textContent(),'豆包 3.0');
 await el('voiceKey').fill('key3');await el('narratorVoice').selectOption(n);
 await list.selectOption(d);await el('addCast').tap();await name.fill('新角色');
 for(const width of [320,390,430]){
   await page.setViewportSize({width,height:780});
   assert.ok(await el('pages').evaluate(v=>v.scrollWidth<=v.clientWidth));
 }
 await select(model2);
 assert.equal(await el('voiceAppId').inputValue(),'app2');assert.equal(await el('voiceKey').inputValue(),'token2');
 assert.equal(await name.inputValue(),'旧角色');assert.equal(await el('narratorVoice').inputValue(),old);
 assert.equal(await list.locator('option[value="'+n+'"]').count(),0);
 await select(model3);await page.reload();await tab();
 assert.equal(await el('doubaoModel').inputValue(),model3);
 assert.equal(await el('narratorVoice').inputValue(),n);assert.equal(await el('castList').locator('select').inputValue(),d);
 assert.equal(await name.inputValue(),'新角色');assert.equal(await el('voiceKey').inputValue(),'key3');
 await el('voiceLine').fill('试听。');await el('narratorListen').tap();await page.waitForFunction(()=>played.length===1);
 await page.reload();await page.evaluate(()=>{
   const text='新角色说：“早安。”';
   document.querySelector('.mes_text').textContent=text;SillyTavern.getContext().chat[0].mes=text;GujiGramophone.open();
 });
 await page.locator('[data-tab=player]').tap();await el('play').tap();await page.waitForFunction(()=>played.length===2);
 const expected=(id,text)=>['/api/v3/text-to-speech/'+id+'/streaming','key3',model3,text];
 assert.deepEqual(calls,[expected(n,'试听。'),expected(n,'新角色说：'),expected(d,'早安。')]);
}));

test('豆包 3.0 可沿用 API Key，刷新音色只更新当前模型，不改变其他服务',()=>withPanel(async(page,el)=>{
 const urls=[],id='multi_female_example_v3_uranus_bigtts',old='zh_female_example_uranus_bigtts';
 await page.route('https://docs.volcengine.com/**',r=>{
   urls.push(r.request().url());
   return r.fulfill({headers:{'access-control-allow-origin':'*'},body:'|新声音 |'+id+' |中文|\n|旧声音 |'+old+' |中文|'});
 });
 await el('orb').tap();await page.locator('[data-tab=voices]').tap();
 await el('addCast').tap();await el('dialogueService').selectOption('doubao');
 await el('voiceKey').fill('shared-key');await el('doubaoModel').selectOption('doubao-seed-tts-3.0');
 assert.equal(await el('voiceKey').inputValue(),'shared-key');
 await el('voiceFetch').tap();await el('notice').filter({hasText:'豆包 3.0 · 已拉取'}).waitFor();
 assert.match(urls[0],/voice-list-3-0-1/);
 const count=(list,v)=>el(list).locator('option[value="'+v+'"]').count();
 assert.equal(await count('voiceCatalog',id),1);assert.equal(await count('voiceCatalog',old),0);
 assert.equal(await el('narratorVoice').inputValue(),'茉莉');
 assert.match(await el('castList').textContent(),/小米/);
 await el('doubaoModel').selectOption('seed-tts-2.0');
 assert.equal(await count('voiceCatalog',id),0);
 await el('voiceFetch').tap();await el('notice').filter({hasText:'豆包 2.0 · 已拉取'}).waitFor();
 assert.match(urls[1],/tone-list-3/);
 assert.equal(await count('voiceCatalog',old),1);assert.equal(await count('voiceCatalog',id),0);
 await el('doubaoModel').selectOption('doubao-seed-tts-3.0');
 assert.equal(await count('voiceCatalog',id),1);assert.equal(await count('voiceCatalog',old),0);
}));

test('Fish 音色数量只统计已载入的不重复音色，错误和空结果在底栏显示',()=>withPanel(async(page,el)=>{
 await page.setViewportSize({width:320,height:710});
 await page.route('https://api.fish.audio/**',r=>{
   const req=r.request(),params=new URL(req.url()).searchParams;
   const headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization'};
   if(req.method()==='OPTIONS')return r.fulfill({status:204,headers});
   const items=params.has('title')?[]:params.get('page_number')==='2'?
     [{_id:'b',title:'乙'},{_id:'c',title:'丙'}]:[{_id:'a',title:'很长的音色名'.repeat(6)},{_id:'b',title:'乙'}];
   return r.fulfill({headers,json:{items,total:101}});
 });
 await el('orb').tap();await page.locator('[data-tab=voices]').tap();await page.locator('[data-voice-site=fish]').tap();
 const count=el('voiceCount'),notice=el('notice'),list=el('voiceCatalog');
 await el('voiceFetch').tap();await notice.filter({hasText:'请先填写 Fish Audio API Key'}).waitFor();
 assert.equal(await count.textContent(),'0 项');
 await el('voiceKey').fill('test-fish');await el('voiceFetch').tap();
 await count.filter({hasText:'2 项'}).waitFor();
 assert.ok(await el('voiceNext').isVisible());
 assert.ok(await el('voiceInterface').evaluate(e=>e.scrollWidth<=e.clientWidth));
 await list.selectOption('a');await el('voiceNext').tap();
 await count.filter({hasText:'3 项'}).waitFor();
 assert.ok(await el('voiceNext').isHidden());assert.equal(await list.inputValue(),'a');
 await el('voiceQuery').fill('nohit');await el('voiceMatch').locator('[data-match=keyword]').tap();
 await notice.filter({hasText:'没有匹配音色'}).waitFor();
 assert.equal(await count.textContent(),'3 项');assert.equal(await list.inputValue(),'a');
}));

test('Fish 旧版默认模型升级为限免，手动选择付费后刷新保留',()=>withPanel(async(page,el)=>{
 const openFish=async()=>{
   await page.reload();await page.evaluate(()=>GujiGramophone.open());
   await page.locator('[data-tab=voices]').tap();await page.locator('[data-voice-site=fish]').tap();
 };
 await page.evaluate(()=>{
   const cfg=JSON.parse(localStorage.preferences);
   localStorage.setItem('gujiAudio.voice.'+cfg.scope+'.settings',JSON.stringify({model:'s3-pro',dialogue:'fish',voices:{dialogue:{fish:'kept-id'}}}));
 });
 await openFish();
 assert.equal(await el('voiceModel').inputValue(),'s3-pro-free');
 assert.equal(await el('dialogueService').inputValue(),'fish');
 assert.equal(await el('voiceCatalog').inputValue(),'');
 await el('voiceModel').selectOption('s3-pro');await openFish();
 assert.equal(await el('voiceModel').inputValue(),'s3-pro');
}));

test('配音页跨服务拉取、试听、刷新和正文播放，暂停、恢复和停止与高亮同步',()=>withPanel(async(page,el)=>{
 const calls=[],headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
 const audio=wav();
 await page.route(/^https:\/\/(?:api\.fish\.audio|api\.xiaomimimo\.com|openspeech\.bytedance\.com)\//,r=>{
   const req=r.request(),host=new URL(req.url()).hostname;
   if(req.method()==='OPTIONS')return r.fulfill({status:204,headers:{...headers,'access-control-allow-methods':'GET, POST','access-control-allow-headers':req.headers()['access-control-request-headers']||'*'}});
   if(req.method()==='GET')return r.fulfill({headers,json:{items:[{_id:'fish-1',title:'测试一'},{_id:'fish-2',title:'测试二'}],total:2}});
   const body=req.postDataJSON();calls.push([host,body,req.headers().model,req.headers()['x-api-resource-id']]);
   if(host==='api.fish.audio')return r.fulfill({headers,body:audio,contentType:'audio/wav'});
   if(host==='api.xiaomimimo.com')return r.fulfill({headers,json:{choices:[{message:{audio:{data:audio.toString('base64')}}}]}});
   return r.fulfill({headers,contentType:'text/event-stream',body:'data: '+JSON.stringify({code:0,data:audio.toString('base64')})+'\n\ndata: {"code":20000000}\n\n'});
 });
 const open=async()=>{await page.evaluate(()=>GujiGramophone.open());await page.locator('[data-tab=voices]').tap()};
 await open();
 assert.equal(await el('voiceOn').isChecked(),false);
 await el('voiceKey').fill('fixture-xiaomi');
 await el('dialogueService').selectOption('doubao');
 await el('voiceKey').fill('fixture-doubao');
 await el('voiceCatalog').selectOption('zh_male_m191_uranus_bigtts');
 await el('dialogueListen').tap();
 await page.waitForFunction(()=>played.length===1);
 assert.equal(calls[0][1].req_params.speaker,'zh_male_m191_uranus_bigtts');
 assert.equal(calls[0][3],'seed-tts-2.0');
 await el('voiceStop').tap();
 await el('dialogueService').selectOption('fish');
 await el('voiceKey').fill('fixture-fish');
 await el('voiceFetch').tap();await el('notice').filter({hasText:'已拉取 2'}).waitFor();
 await el('voiceCatalog').selectOption('fish-2');
 await el('voiceLine').fill('一次测试');await el('dialogueListen').tap();
 await page.waitForFunction(()=>played.length===2);
 assert.equal(calls[1][1].reference_id,'fish-2');assert.equal(calls[1][1].text,'一次测试');
 assert.equal(calls[1][2],'s3-pro-free');
 await el('voiceStop').tap();await el('voiceOn').check();
 await el('addCast').tap();await el('castList').locator('input').first().fill('林舟');
 for(const width of [320,390,430]){
   await page.setViewportSize({width,height:780});
   assert.ok(await el('pages').evaluate(v=>v.scrollWidth<=v.clientWidth));
 }
 await page.reload();await open();
 assert.equal(await el('voiceKey').inputValue(),'fixture-xiaomi');
 assert.equal(await el('castList').locator('select').inputValue(),'fish-2');
 assert.equal(await el('narratorVoice').inputValue(),'茉莉');
 assert.equal(await el('voiceOn').isChecked(),true);
 assert.doesNotMatch(await page.evaluate(()=>JSON.stringify(SillyTavern.getContext().extensionSettings)),/fixture-xiaomi|fixture-fish/);
 await page.evaluate(()=>{
   const text='林舟说：“我来了。”';
   const msg=document.querySelector('.mes_text');msg.innerHTML='<p>'+text+'</p>';
   SillyTavern.getContext().chat[0].mes=text;
 });
 await page.locator('[data-tab=player]').tap();await el('play').tap();
 await page.waitForFunction(()=>played.length===2&&GujiGramophone.getProgress().position>0);
 const status=()=>page.evaluate(()=>GujiGramophone.getProgress());
 await menuAction(page,el,'menuToggle');
 const paused=await status();assert.equal(paused.state,'paused');
 await page.waitForTimeout(200);assert.equal((await status()).position,paused.position);
 await menuAction(page,el,'menuToggle');
 await page.waitForFunction(()=>GujiGramophone.getProgress().state==='ended');
 assert.equal(await page.evaluate(()=>played.length),2);
 assert.equal(calls[2][1].messages.at(-1).content,'林舟说：');
 assert.equal(calls[3][1].text,'我来了。');assert.equal(calls.length,4);
 assert.equal(calls[3][2],'s3-pro-free');
 await page.evaluate(()=>GujiGramophone.stop());assert.equal((await status()).state,'idle');
}));

test('三个接口共用一排拉取、试听和加入音色表，操作不改变旁白或台词服务',()=>withPanel(async(page,el)=>{
 const calls=[],headers={'access-control-allow-origin':'*'};
 const sites=['mimo','doubao','fish'];
 const ids=['新音色','zh_female_test_uranus_bigtts','f2'];
 await page.route(/^https:\/\/(?:mimo\.mi\.com|docs\.volcengine\.com|api\.fish\.audio|api\.xiaomimimo\.com|openspeech\.bytedance\.com)\//,r=>{
   const req=r.request(),host=new URL(req.url()).hostname;
   if(req.method()==='OPTIONS')return r.fulfill({status:204,headers:{...headers,'access-control-allow-methods':'GET, POST','access-control-allow-headers':req.headers()['access-control-request-headers']}});
   if(req.method()==='GET'){
     if(host==='api.fish.audio')return r.fulfill({headers,json:{items:[{_id:'f1',title:'甲'},{_id:'f2',title:'乙'}],total:2}});
     return r.fulfill({headers,body:host==='mimo.mi.com'?'<li><code>mimo_default</code></li><li><code>mimo_default</code>、<code>新音色</code></li>':'|新豆包 |zh_female_test_uranus_bigtts |中文|'});
   }
   const body=req.postDataJSON();
   calls.push(body.req_params?.speaker||body.audio?.voice||body.reference_id);
   return r.fulfill({headers,body:wav(),contentType:'audio/wav'});
 });
 const show=async()=>{await page.evaluate(()=>GujiGramophone.open());await page.locator('[data-tab=voices]').tap()};
 await show();
 await el('narratorService').selectOption('');await el('dialogueService').selectOption('');
 for(const [i,site] of sites.entries()){
   await page.locator('[data-voice-site="'+site+'"]').tap();
   await el('voiceKey').fill('test-'+site);
   await el('voiceFetch').tap();await el('notice').filter({hasText:'已拉取'}).waitFor();
   const list=el('voiceCatalog');
   assert.equal(await list.isVisible(),true);await list.selectOption(ids[i]);
   await el('catalogListen').tap();await page.waitForFunction(n=>played.length===n,i+1);
   assert.equal(calls[i],ids[i]);
   await el('catalogListen').tap();
   await el('addCast').tap();
   assert.equal(await el('narratorService').inputValue(),'');
   assert.equal(await el('dialogueService').inputValue(),'');
   const buttons=el('voiceInterface').locator('.voice-assign button');
   assert.deepEqual(await buttons.allTextContents(),['拉取音色','试听','加入音色表']);
   assert.equal(await el('voiceFetch').locator('svg').count(),0);
   assert.doesNotMatch(await el('voiceInterface').textContent(),/设为旁白|台词备用/);
   for(const width of [320,367,430]){
     await page.setViewportSize({width,height:780});
     assert.ok(await el('pages').evaluate(v=>v.scrollWidth<=v.clientWidth));
     const [left,middle,right]=await Promise.all([0,1,2].map(k=>buttons.nth(k).boundingBox()));
     const select=await list.boundingBox();
     assert.ok(left.y===middle.y&&middle.y===right.y&&select.y+select.height<left.y);
     assert.ok(left.x+left.width<middle.x&&middle.x+middle.width<right.x);
     const [label,count]=await Promise.all([el('voiceInterface').locator('label[for=voiceCatalog]').boundingBox(),el('voiceCount').boundingBox()]);
     for(const cell of [label,count])assert.ok(Math.abs(cell.y+cell.height/2-select.y-select.height/2)<1);
     const field=await el('voiceKey').boundingBox();
     assert.ok(label.x+label.width<=select.x&&count.x>select.x&&count.x+count.width<select.x+select.width-20);
     assert.ok(Math.abs(select.x-field.x)<1&&Math.abs(select.width-field.width)<1);
     assert.ok(Math.abs(select.x+select.width-right.x-right.width)<1);
     assert.ok(Math.abs(left.width-middle.width)<1&&Math.abs(right.width-middle.width)<1);
     assert.equal(left.height,middle.height);assert.equal(right.height,middle.height);
     assert.equal(await el('voiceCount').textContent(),(await list.locator('option:not([value="!custom"])').count())+' 项');
     assert.ok(await buttons.evaluateAll(bs=>bs.every(b=>b.scrollWidth<=b.clientWidth)));
   }
 }
 await page.reload();await show();
 assert.deepEqual(await el('castList').locator('select').evaluateAll(xs=>xs.map(x=>x.value)),ids);
 assert.equal(await el('narratorService').inputValue(),'');
 assert.equal(await el('dialogueService').inputValue(),'');
 assert.equal(await el('voiceOn').isChecked(),false);
 assert.deepEqual(calls,ids);
}));

test('正文到五路声音同场播放，一次提取，两句配音，双层底声和失效链接在线替补',()=>withPanel(async(page,el)=>{
 const calls=[],scripts=[],searches=[],assets=[],headers={'access-control-allow-origin':'*'};
 const text='窗外雨声不断，传来敲门声。“请进。”';
 await page.evaluate(t=>{
   const ctx=SillyTavern.getContext();ctx.chat[0].mes=t;
   document.querySelector('.mes_text').innerHTML='<p>'+t+'</p><details>不要发送状态栏</details>';
   window.starts=[];
   const orig=AudioBufferSourceNode.prototype.start;
   AudioBufferSourceNode.prototype.start=function(...args){
     starts.push([this.loop,GujiGramophone.getProgress().position,args[0],this.buffer.duration]);return orig.apply(this,args);
   };
 },text);
 await page.route(/^https:\/\/(?:api\.fish\.audio|api\.xiaomimimo\.com|relay\.test|api\.openverse\.org|cdn\.freesound\.org|guji\.test\/audio)\//,r=>{
   const req=r.request(),url=new URL(req.url()),host=url.hostname;
   if(req.method()==='OPTIONS')return r.fulfill({status:204,headers:{...headers,'access-control-allow-methods':'GET, POST','access-control-allow-headers':req.headers()['access-control-request-headers']}});
   if(host==='api.fish.audio'&&req.method()==='GET')return r.fulfill({headers,json:{items:[{_id:'speaker',title:'清风'}],total:1}});
   if(host==='relay.test'){
     const data=JSON.parse(req.postDataJSON().messages[1].content);
     scripts.push(data);
     const cues=data.available.map(({kind,id})=>({line:1,id,kind,word:kind==='music'?'窗外':kind==='ambient'?'雨声':'敲门',query:kind==='fx'?'door knock':''}));
     return r.fulfill({headers,json:{choices:[{message:{content:JSON.stringify({cues,voices:[{line:1,quote:1,speaker:'v1'}]})}}]}});
   }
   if(host==='api.openverse.org'){
     searches.push(url.searchParams.get('q'));
     return r.fulfill({headers,json:{results:[{id:'1',title:'Door knock',url:'https://cdn.freesound.org/knock.wav',duration:1000,license:'cc0'}]}});
   }
   if(host==='guji.test'||host==='cdn.freesound.org'){
     assets.push(url.pathname);
     if(url.pathname.includes('expired'))return r.fulfill({status:404,headers});
   }else{
     const data=req.postDataJSON();
     calls.push([data.audio?.voice||data.reference_id,data.messages?.[0]?.content||data.text]);
   }
   return r.fulfill({headers,contentType:'audio/wav',body:wav()});
 });
 const tab=name=>page.locator('[data-tab="'+name+'"]').tap();
 await page.evaluate(()=>GujiGramophone.open());await tab('sounds');
 const items=['music','ambient','fx'].map((kind,i)=>({kind,name:['静夜','窗外雨','叩门'][i],url:'https://guji.test/audio/'+['quiet','rain','expired'][i]+'.wav'}));
 await el('packInput').setInputFiles({name:'测试.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({format:'guji-library-1',items}))});
 await el('packLink').tap();await el('packStatus').filter({hasText:'新增 3'}).waitFor();
 await tab('voices');await el('voiceKey').fill('test-mimo');
 await el('dialogueService').selectOption('fish');await el('voiceKey').fill('test-fish');
 await el('voiceFetch').tap();await el('notice').filter({hasText:'已拉取 1'}).waitFor();
 await el('addCast').tap();await el('voiceOn').check();
 await tab('settings');await el('ai').check();
 await el('site').selectOption('manual');await el('base').fill('https://relay.test/v1');
 await el('model').fill('test-model');await el('net').check();await el('useFs').uncheck();await el('save').tap();
 await tab('player');await el('fresh').tap();
 await page.waitForFunction(()=>GujiGramophone.getProgress().state==='ended',null,{timeout:9000});
 assert.equal(scripts.length,1);assert.equal(scripts[0].paragraphs[0].text,text);
 assert.equal(scripts[0].available.length,3);
 assert.doesNotMatch(JSON.stringify(scripts[0]),/test-mimo|test-fish|guji\.test|不要发送状态栏/);
 assert.deepEqual(calls,[['茉莉','窗外雨声不断，传来敲门声。'],['speaker','请进。']]);
 assert.deepEqual(searches,['door knock']);
 assert.deepEqual(assets.sort(),['/audio/expired.wav','/audio/quiet.wav','/audio/rain.wav','/knock.wav']);
 const starts=await page.evaluate(()=>window.starts);
 assert.equal(starts.filter(([loop])=>loop).length,2);
 // start(when) queues future voices immediately. Assert the Web Audio
 // times rather than the cursor when the JS calls happened.
 const nonLoops=starts.filter(([loop])=>!loop).sort((a,b)=>a[2]-b[2]);
 assert.equal(nonLoops.length,3);assert.equal(nonLoops[0][1],0);
 assert.ok(nonLoops[1][1]>=text.indexOf('敲门')&&nonLoops[1][1]<text.indexOf('“'));
 assert.equal(nonLoops[2][2],nonLoops[0][2]+nonLoops[0][3]);
 assert.match(await el('list').textContent(),/已替补 · Openverse/);
 assert.equal(await el('cast').textContent(),'旁白 1 句 · 台词 1 句');
}));

test('角色音色表跨三家服务，同一句分给两人，刷新和换卡时隔离，重放复用本楼分角',()=>withPanel(async(page,el)=>{
 const calls=[],scripts=[],headers={'access-control-allow-origin':'*'};
 const resources=[];
 const tab=name=>page.locator('[data-tab="'+name+'"]').tap();
 const site=name=>page.locator('[data-voice-site="'+name+'"]').tap();
 const reset=async()=>page.evaluate(()=>{
   const ctx=SillyTavern.getContext();
   ctx.name2='林舟';ctx.name1='许宁';ctx.characters=[null,{avatar:'a.png'},{avatar:'b.png'}];
   const text='他们同时点头。“好。”“好。”';
   ctx.chat[0].mes=text;document.querySelector('.mes_text').textContent=text;
 });
 await page.route(/^https:\/\/(?:api\.fish\.audio|openspeech\.bytedance\.com|api\.xiaomimimo\.com|relay\.test)\//,r=>{
   const req=r.request(),host=new URL(req.url()).hostname;
   if(req.method()==='OPTIONS')return r.fulfill({status:204,headers:{...headers,'access-control-allow-methods':'GET, POST','access-control-allow-headers':req.headers()['access-control-request-headers']}});
   if(req.method()==='GET')return r.fulfill({headers,json:{items:[{_id:'fish-private-id',title:'风铃'}],total:1}});
   const body=req.postDataJSON();
   if(host==='relay.test'){
     scripts.push(JSON.parse(body.messages[1].content));
     const voices=[{line:1,quote:1,character:'林舟',speaker:'v1'},{line:1,quote:2,character:'许宁',speaker:'v2'}];
     return r.fulfill({headers,json:{choices:[{message:{content:JSON.stringify({cues:[],voices})}}]}});
   }
   if(host==='openspeech.bytedance.com')resources.push(req.headers()['x-api-resource-id']);
   calls.push([body.req_params?.speaker||body.audio?.voice||body.reference_id,body.req_params?.text||body.messages?.[0]?.content||body.text]);
   return r.fulfill({headers,contentType:'audio/wav',body:wav()});
 });
 await reset();await page.evaluate(()=>GujiGramophone.open());await tab('voices');
 await el('voiceKey').fill('fixture-mimo');await el('voiceOn').check();
 await site('doubao');await el('voiceKey').fill('fixture-doubao');
 await el('voiceCatalog').selectOption('zh_male_m191_uranus_bigtts');await el('addCast').tap();
 const fields=el('castList').locator('input');
 await fields.nth(0).fill('林舟、林先生');
 await site('fish');await el('voiceKey').fill('fixture-fish');await el('voiceFetch').tap();
 await el('notice').filter({hasText:'已拉取 1'}).waitFor();
 await el('addCast').tap();await el('addCast').tap();
 assert.equal(await fields.count(),4);
 await fields.nth(3).fill('清亮女声');
 await el('castRules').fill('许宁用风铃');
 await tab('settings');await el('ai').check();
 await el('site').selectOption('manual');await el('base').fill('https://relay.test/v1');
 await el('model').fill('test-model');await el('save').tap();
 await page.reload();await reset();await page.evaluate(()=>GujiGramophone.open());await tab('voices');
 assert.equal(await fields.nth(0).inputValue(),'林舟、林先生');
 assert.equal(await el('castRules').inputValue(),'许宁用风铃');
 for(const width of [320,390,430]){
   await page.setViewportSize({width,height:780});
   assert.ok(await el('pages').evaluate(v=>v.scrollWidth<=v.clientWidth));
 }
 await tab('player');await el('fresh').tap();
 const ended=()=>page.waitForFunction(()=>GujiGramophone.getProgress().state==='ended',null,{timeout:8500});
 await ended();
 const expected=[['茉莉','他们同时点头。'],['zh_male_m191_uranus_bigtts','好。'],['fish-private-id','好。']];
 assert.deepEqual(calls,expected);
 assert.equal(scripts.length,1);
 assert.deepEqual(scripts[0].cast.speakers.map(v=>v.name),['云舟','风铃']);
 assert.equal(scripts[0].cast.speakers[1].description,'清亮女声');
 assert.equal(scripts[0].cast.rules,'许宁用风铃');
 assert.doesNotMatch(JSON.stringify(scripts),/fixture-|fish-private-id|bigtts/);
 assert.match(await el('castNames').textContent(),/林舟 · 云舟.*许宁 · 风铃/);
 await menuAction(page,el,'menuStart');
 await page.waitForFunction(()=>played.length>3);await ended();
 assert.equal(scripts.length,1);
 assert.equal(await page.evaluate(()=>played.length),6);
 assert.deepEqual(calls,expected);
 assert.deepEqual(resources,['seed-tts-2.0']);
 const labels=await page.evaluate(()=>['林先生','许宁','旁白'].map(name=>GujiGramophone.resolveCharacterVoice(name)?.label));
 assert.deepEqual(labels,['豆包 2.0 · 云舟','Fish Audio · 风铃',undefined]);
 assert.equal(scripts.length,1);
 assert.equal(calls.length,3);
 await page.evaluate(()=>SillyTavern.getContext().characterId=2);
 assert.equal(await page.evaluate(()=>GujiGramophone.resolveCharacterVoice('许宁')?.label),undefined);
 await page.evaluate(()=>GujiGramophone.open());await tab('voices');
 assert.equal(await fields.count(),0);
 assert.equal(await el('castRules').inputValue(),'');
 await tab('player');await page.evaluate(()=>SillyTavern.getContext().characterId=1);
 await tab('voices');
 assert.equal(await fields.count(),4);
 await el('castList').locator('button').filter({hasText:'移除'}).first().tap();
 assert.equal(await fields.count(),2);
}));

test('空表分角沿用模型最后一次有效选择，重摇旧楼后移除过期分配',()=>withPanel(async(page,el)=>{
 const calls=[],casts=[],headers={'access-control-allow-origin':'*'};
 const tab=name=>page.locator('[data-tab="'+name+'"]').tap();
 await page.route(/^https:\/\/(?:api\.xiaomimimo\.com|relay\.test)\//,r=>{
   const req=r.request();
   if(req.method()==='OPTIONS')return r.fulfill({status:204,headers:{...headers,'access-control-allow-methods':'GET, POST','access-control-allow-headers':req.headers()['access-control-request-headers']}});
   const body=req.postDataJSON();
   if(req.url().includes('relay.test')){
     const {cast}=JSON.parse(body.messages[1].content);
     casts.push(cast);
     const voice=cast.speakers.find(v=>v.name===(casts.length===1?'苏打':'冰糖'));
     const voices=[{line:1,quote:1,character:'小许',speaker:voice.id}];
     return r.fulfill({headers,json:{choices:[{message:{content:JSON.stringify({cues:[],voices})}}]}});
   }
   calls.push(body.audio.voice);
   return r.fulfill({headers,contentType:'audio/wav',body:wav()});
 });
 const add=async i=>page.evaluate(i=>{
   const ctx=SillyTavern.getContext(),text='“第'+i+'句。”';
   if(i===2)ctx.chat[0].swipe_id=1;
   ctx.chat[i]={mes:text};
   const node=document.querySelector('.mes');
   const next=i?node.cloneNode(true):node;
   next.setAttribute('mesid',String(i));next.querySelector('.mes_text').textContent=text;
   if(i)document.querySelector('#chat').append(next);
 },i);
 await add(0);await page.evaluate(()=>GujiGramophone.open());await tab('voices');
 await el('voiceKey').fill('fixture-mimo');await el('voiceOn').check();
 await tab('settings');await el('ai').check();
 await el('site').selectOption('manual');await el('base').fill('https://relay.test/v1');
 await el('model').fill('test-model');await el('save').tap();
 await tab('player');
 for(let i=0;i<3;i++){
   if(i){await add(i);await page.evaluate(()=>GujiGramophone.open())}
   await el('play').tap();
   await page.waitForFunction(n=>played.length===n&&GujiGramophone.getProgress().state==='ended',i+1);
 }
 assert.deepEqual(calls,['苏打','冰糖','冰糖']);
 assert.deepEqual(casts[1].previous,[{character:'小许',speaker:casts[0].speakers.find(v=>v.name==='苏打').id}]);
 assert.deepEqual(casts[2].previous,[{character:'小许',speaker:casts[1].speakers.find(v=>v.name==='冰糖').id}]);
 assert.equal(await page.evaluate(()=>GujiGramophone.resolveCharacterVoice('小许').label),'小米 MiMo · 冰糖');
 await page.evaluate(()=>SillyTavern.getContext().chat[2].swipe_id=1);
 assert.equal(await page.evaluate(()=>GujiGramophone.resolveCharacterVoice('小许').label),'小米 MiMo · 冰糖');
 await page.evaluate(()=>SillyTavern.getContext().chat[1].swipe_id=1);
 assert.equal(await page.evaluate(()=>GujiGramophone.resolveCharacterVoice('小许')?.label),undefined);
 assert.equal(casts.length,3);
}));

async function startVoiceSession(page,el,{initial=true,auto=true,delay,clip=wav,lines}={}){
 const voices=[],plans=[],prompts=[];
 await page.evaluate(()=>{
   const t='天亮了。“第一句。”“还有一句。”';
   SillyTavern.getContext().chat[0].mes=t;document.querySelector('.mes_text').textContent=t;
   window.started=[];
   const orig=AudioBufferSourceNode.prototype.start;
   AudioBufferSourceNode.prototype.start=function(...args){started.push(GujiGramophone.getProgress().messageId);return orig.apply(this,args)};
   window.reply=(t)=>{
     const ctx=SillyTavern.getContext(),i=ctx.chat.length;
     hooks.GENERATION_STARTED('normal');
     ctx.chat.push({mes:t});
     document.querySelector('#chat').insertAdjacentHTML('beforeend','<div class="mes" mesid="'+i+'"><div class="mes_buttons"></div><div class="mes_text">'+t+'</div></div>');
     hooks.MESSAGE_RECEIVED(i);hooks.CHARACTER_MESSAGE_RENDERED(i);hooks.GENERATION_ENDED();
   };
 });
 await page.route(/^https:\/\/(?:api\.xiaomimimo\.com|relay\.test)\//,async r=>{
   const req=r.request(),headers={'access-control-allow-origin':'*'};
   if(req.method()==='OPTIONS')return r.fulfill({status:204,headers:{...headers,'access-control-allow-methods':'GET, POST','access-control-allow-headers':req.headers()['access-control-request-headers']}});
   const body=req.postDataJSON();
   if(req.url().includes('relay.test')){
     const plan=JSON.parse(body.messages[1].content);plans.push(plan);prompts.push(body.messages[0].content);
     if(delay)await delay;
     const voices=lines??Array.from(plan.paragraphs[0].text.matchAll(/“/g),(_,i)=>({line:1,quote:i+1,character:i?'林月':'叶申',speaker:i?'v2':'v1'}));
     return r.fulfill({headers,json:{choices:[{message:{content:JSON.stringify({cues:[],voices})}}]}});
   }
   voices.push([body.audio.voice,body.messages[0].content]);
   return r.fulfill({headers,contentType:'audio/wav',body:clip(voices.length)});
 });
 const tab=id=>page.locator('[data-tab='+id+']').tap();
 await page.evaluate(()=>GujiGramophone.open());await tab('voices');
 await el('voiceKey').fill('test-mock');await el('voiceOn').check();
 for(const voice of ['白桦','苏打']){await el('voiceCatalog').selectOption(voice);await el('addCast').tap()}
 await tab('settings');await el('ai').check();if(auto)await el('auto').check();
 await el('site').selectOption('manual');await el('base').fill('https://relay.test/v1');
 await el('model').fill('test-model');await el('save').tap();await tab('player');
 if(!initial){await el('close').tap();return {voices,plans,prompts}}
 await el('play').tap();
 await page.waitForFunction(()=>started.length>0);
 return {voices,plans,prompts};
}
test('关闭的声道不重播，新增声道等重新提取才合成',()=>withPanel(async(page,el)=>{
 const {voices,plans,prompts}=await startVoiceSession(page,el,{initial:false,auto:false});
 const setup=async()=>{
   await el('orb').tap();await page.locator('[data-tab=voices]').tap();
   assert.equal(await el('castList').locator('.voice-row').count(),2);
 };
 const play=async()=>{
   await page.locator('[data-tab=player]').tap();await el('redo').tap();
   await page.waitForFunction(()=>GujiGramophone.getProgress().state==='playing');
 };
 await setup();await el('dialogueService').selectOption('');
 await play();
 assert.deepEqual(voices,[['茉莉','天亮了。']]);
 assert.equal(plans[0].cast,undefined);assert.doesNotMatch(prompts[0],/voices|speaker/);
 assert.equal(await el('cast').textContent(),'旁白 1 句');
 await setup();await el('narratorService').selectOption('');
 await play();
 assert.equal(voices.length,1);assert.equal(await el('speechList').textContent(),'');
 assert.ok(plans.every(p=>!p.cast));
 await setup();await el('dialogueService').selectOption('mimo');
 await play();
 assert.equal(voices.length,1);assert.equal(plans.length,1);
 // At 10 chars/min the silent narrator text is still on screen when both
 // dialogue recordings should already be back.
 const replies=['白桦','苏打'].map(voice=>page.waitForResponse(r=>r.url().includes('api.xiaomimimo.com')&&
   r.request().method()==='POST'&&r.request().postDataJSON().audio.voice===voice));
 await el('orb').tap();await el('fresh').tap();
 await page.waitForFunction(()=>GujiGramophone.getProgress().state==='playing');
 await Promise.all(replies);
 assert.equal(voices.length,3);
 assert.deepEqual(new Map(voices.slice(1)),new Map([['白桦','第一句。'],['苏打','还有一句。']]));
 assert.equal(await el('cast').textContent(),'台词 2 句');
 await setup();await el('voiceOn').uncheck();await play();
 assert.equal(voices.length,3);assert.equal(await el('cast').textContent(),'');assert.equal(plans.length,2);
 await page.reload();await setup();assert.equal(await el('voiceOn').isChecked(),false);
 await play();assert.equal(voices.length,3);assert.equal(plans.at(-1).cast,undefined);
}));
test('旧版仅音色表恢复台词服务，按本卡规则选音色，未匹配时不用旧备用，关闭仍生效',()=>withPanel(async(page,el)=>{
 const {voices,plans}=await startVoiceSession(page,el,{initial:false,auto:false});
 const setup=async()=>{await el('orb').tap();await page.locator('[data-tab=voices]').tap()};
 await setup();await el('narratorService').selectOption('');
 await el('castList').locator('button').filter({hasText:'移除'}).last().tap();
 await el('castRules').fill('未绑定的人物用白桦');
 await page.evaluate(()=>{
   const key='gujiAudio.voice.'+JSON.parse(localStorage.preferences).scope+'.settings';
   const settings=JSON.parse(localStorage.getItem(key));
   settings.voices.dialogue={mimo:'冰糖'};
   localStorage.setItem(key,JSON.stringify({...settings,dialogue:'',rosterOnly:true}));
 });
 await page.reload();await setup();
 assert.equal(await el('dialogueService').inputValue(),'mimo');
 assert.deepEqual(await el('dialogueService').locator('option').evaluateAll(list=>list.map(o=>o.value)),['','mimo','doubao','fish']);
 assert.match(await el('castList').locator('.cast-voice small').first().textContent(),/小米/);
 await page.evaluate(()=>{
   const text='天亮了。“有音色。”“无音色。”';
   SillyTavern.getContext().chat[0].mes=text;document.querySelector('.mes_text').textContent=text;
 });
 const play=async()=>{
   await page.locator('[data-tab=player]').tap();await el('play').tap();
   await page.waitForFunction(()=>GujiGramophone.getProgress().state==='playing');
 };
 const line=page.waitForResponse(r=>r.url().includes('api.xiaomimimo.com')&&r.request().method()==='POST');
 await play();await line;
 assert.equal(plans[0].cast.rules,'未绑定的人物用白桦');
 assert.deepEqual(voices,[['白桦','有音色。']]);
 await setup();await el('dialogueService').selectOption('');
 await page.reload();await setup();assert.equal(await el('dialogueService').inputValue(),'');
 await play();
 assert.equal(voices.length,1);assert.equal(plans.at(-1).cast,undefined);
}));
test('电台总开关无需点保存，关闭后新楼、同楼重生成和手动重提均不发请求，刷新保持关闭',()=>withPanel(async(page,el)=>{
 const {plans,voices}=await startVoiceSession(page,el,{initial:false});
 const tab=id=>page.locator('[data-tab='+id+']').tap();
 await el('orb').tap();await tab('settings');await el('enabled').uncheck();await el('close').tap();
 await page.evaluate(()=>reply('有人敲门。“请进。”'));
 await page.waitForTimeout(800);
 assert.deepEqual([plans.length,voices.length],[0,0]);
 assert.equal(await el('orb').isVisible(),false);
 assert.equal(await page.locator('.guji-floor').count(),0);
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.preferences).enabled),false);
 await page.evaluate(()=>{
   hooks.GENERATION_STARTED('regenerate');
   const msg=SillyTavern.getContext().chat[1];
   msg.mes='...';hooks.GENERATION_ENDED();
   document.querySelector('[mesid="1"] .mes_text').textContent=msg.mes='“重写。”';
   hooks.MESSAGE_UPDATED(1);hooks.CHARACTER_MESSAGE_RENDERED(1);
   GujiGramophone.open();
 });
 await tab('player');await el('fresh').evaluate(b=>b.click());await el('play').evaluate(b=>b.click());
 await page.waitForTimeout(520);
 assert.equal(await el('speechList').textContent(),'');
 assert.deepEqual([plans.length,voices.length],[0,0]);
 await page.reload();await page.waitForFunction(()=>!!window.GujiGramophone);
 await page.evaluate(()=>{hooks.MESSAGE_RECEIVED(0);GujiGramophone.open()});
 await tab('settings');assert.equal(await el('enabled').isChecked(),false);
 assert.equal(await el('auto').isChecked(),true);assert.equal(await el('ai').isChecked(),true);
 await page.waitForTimeout(450);assert.equal(plans.length,0);
 await el('enabled').check();await el('close').tap();
 assert.ok(await el('orb').isVisible());
 await page.evaluate(()=>{
   hooks.GENERATION_STARTED('normal');
   document.querySelector('.mes_text').textContent=SillyTavern.getContext().chat[0].mes='“新的回复。”';
   hooks.MESSAGE_RECEIVED(0);hooks.GENERATION_ENDED();
 });
 await page.waitForFunction(()=>played.length===1);
 assert.equal(plans.length,1);assert.deepEqual(voices,[['白桦','新的回复。']]);
}));

test('电台总开关关闭会中止在途副 API，迟到结果不能生成方案、合成或接播',()=>withPanel(async(page,el)=>{
 const {plans,voices}=await startVoiceSession(page,el,{initial:false});
 await page.evaluate(()=>{
   const orig=fetch;
   window.fetch=(url,opts)=>{
     if(!String(url).includes('relay.test'))return orig(url,opts);
     window.fetch=orig;window.inflight=opts.signal;
     return new Promise(done=>window.releasePlan=()=>done(Response.json({content:JSON.stringify({
       cues:[],voices:[{line:1,quote:1,speaker:'v1'}]
     })})));
   };
   reply('“先别播。”');
 });
 await page.waitForFunction(()=>!!window.inflight);
 await el('orb').tap();await page.locator('[data-tab=settings]').tap();await el('enabled').uncheck();
 assert.ok(await page.evaluate(()=>inflight.aborted));
 await page.evaluate(()=>{releasePlan();hooks.CHARACTER_MESSAGE_RENDERED(1);reply('“这楼也不播。”')});
 await page.waitForTimeout(560);
 assert.equal(await el('planSource').textContent(),'');
 assert.equal(await el('speechList').textContent(),'');
 assert.equal(await el('floorPlan').textContent(),'');
 assert.equal(await page.evaluate(()=>GujiGramophone.getProgress().state),'idle');
 assert.deepEqual([plans.length,voices.length],[0,0]);
}));

test('提前播放也要等下一句，迟到的台词不会被后句和读速跳过',()=>withPanel(async(page,el)=>{
 const {plans,voices}=await startVoiceSession(page,el,{initial:false,auto:false});
 await page.evaluate(()=>{
   const orig=window.fetch;
   window.fetch=async(url,opts)=>{
     if(String(url).startsWith('https://api.xiaomimimo.com')&&JSON.parse(opts.body).audio.voice==='白桦'){
       await new Promise(done=>window.releaseLine=done);
     }
     return orig(url,opts);
   };
 });
 await el('orb').tap();await el('play').tap();
 await page.waitForFunction(()=>!!window.releaseLine);
 await el('orb').tap();await el('time').filter({hasText:'已备好'}).waitFor();
 assert.equal(await el('play').getAttribute('aria-label'),'提前播放');
 assert.equal(await page.evaluate(()=>started.length),0);
 await el('play').tap();
 await page.waitForFunction(()=>GujiGramophone.getProgress().position===4);
 await page.waitForTimeout(300);
 assert.deepEqual(await page.evaluate(()=>[started.length,GujiGramophone.getProgress().position]),[1,4]);
 await page.evaluate(()=>releaseLine());
 await page.waitForFunction(()=>started.length===3&&GujiGramophone.getProgress().state==='ended');
 assert.equal(plans.length,1);assert.equal(voices.length,3);
}));

test('合成失败停在该句，点击重试只补这一句，不重新提取',()=>withPanel(async(page,el)=>{
 const {plans,voices}=await startVoiceSession(page,el,{initial:false,auto:false});
 await page.evaluate(()=>{
   const orig=window.fetch;
   window.fetch=async(url,opts)=>{
     if(String(url).startsWith('https://api.xiaomimimo.com')&&JSON.parse(opts.body).audio.voice==='白桦'){
       window.fetch=orig;
       return new Response(null,{status:504});
     }
     return orig(url,opts);
   };
 });
 await el('orb').tap();await el('play').tap();
 await page.waitForFunction(()=>GujiGramophone.getProgress().state==='paused');
 assert.deepEqual(await page.evaluate(()=>[started.length,GujiGramophone.getProgress().position]),[1,4]);
 await el('orb').tap();
 assert.equal(await el('play').getAttribute('aria-label'),'重试本句');
 assert.match(await el('notice').textContent(),/504.*重试/);
 await el('play').tap();
 await page.waitForFunction(()=>started.length===3&&GujiGramophone.getProgress().state==='ended');
 assert.equal(plans.length,1);assert.equal(voices.length,3);
 assert.deepEqual(voices.map(v=>v[1]).sort(),['天亮了。','第一句。','还有一句。'].sort());
}));

test('语音下载跨过五十秒后切回前台，继续等原请求并播放同角色的下一句',()=>withPanel(async(page,el)=>{
 const {plans,voices}=await startVoiceSession(page,el,{initial:false});
 await page.evaluate(()=>{
   const orig=window.fetch;
   window.fetch=async(url,opts)=>{
     if(!String(url).startsWith('https://api.xiaomimimo.com'))return orig(url,opts);
     window.fetch=orig;
     const res=await orig(url,opts);
     const read=res.arrayBuffer.bind(res);
     res.arrayBuffer=()=>{
       window.waitingSpeech=opts.signal;
       return new Promise(resolve=>window.completeSpeech=()=>resolve(read()));
     };
     return res;
   };
   reply('接通了。听得到。');
 });
 await page.waitForFunction(()=>!!window.waitingSpeech);
 const aborted=await page.evaluate(()=>{
   const now=Date.now;
   try{
     Date.now=()=>now()+180000;
     document.dispatchEvent(new Event('visibilitychange'));
     return waitingSpeech.aborted;
   }finally{Date.now=now}
 });
 assert.equal(aborted,false);
 assert.equal(await page.evaluate(()=>played.length),0);
 await page.evaluate(()=>completeSpeech());
 await page.waitForFunction(()=>played.length===2&&GujiGramophone.getProgress().state==='ended');
 assert.equal(plans.length,1);assert.deepEqual(voices.map(v=>v[1]),['接通了。','听得到。']);
 assert.doesNotMatch(await el('notice').textContent(),/超时/);
}));

test('电台总开关中止全部并行合成，清空排队楼层，重新开启不补播',()=>withPanel(async(page,el)=>{
 const {plans,voices}=await startVoiceSession(page,el,{initial:false});
 await page.evaluate(()=>{
   const orig=window.fetch;
   window.fetch=(url,opts)=>{
     if(!String(url).startsWith('https://api.xiaomimimo.com'))return orig(url,opts);
     (window.inFlight??=[]).push(opts.signal);
     return new Promise(done=>(window.completeLate??=[]).push(()=>done(new Response('late'))));
   };
   reply('雨停了。“第一楼。”');
 });
 await page.waitForFunction(()=>window.inFlight?.length>=2);
 await el('orb').tap();await page.locator('[data-tab=settings]').tap();
 await page.evaluate(()=>reply('“排队的第二楼。”'));
 await el('enabled').uncheck();
 assert.ok(await page.evaluate(()=>inFlight.every(s=>s.aborted)));
 await page.evaluate(()=>completeLate.forEach(fn=>fn()));
 await el('enabled').check();
 await page.evaluate(()=>hooks.CHARACTER_MESSAGE_RENDERED(2));
 await page.waitForTimeout(600);
 assert.equal(plans.length,1);assert.deepEqual(voices,[]);
 assert.equal(await page.evaluate(()=>GujiGramophone.getProgress().state),'idle');
 assert.equal(await el('speechList').textContent(),'');
}));

test('电台总开关在流式回复中关闭再开启，迟到的结束和渲染事件不重启旧楼',()=>withPanel(async(page,el)=>{
 const {plans,voices}=await startVoiceSession(page,el,{initial:false});
 await el('orb').tap();await page.locator('[data-tab=settings]').tap();
 await page.evaluate(()=>{hooks.GENERATION_STARTED('regenerate');hooks.MESSAGE_RECEIVED(0)});
 await el('enabled').uncheck();await el('enabled').check();
 await page.evaluate(()=>{
   document.querySelector('.mes_text').textContent=SillyTavern.getContext().chat[0].mes='“旧的回复。”';
   hooks.GENERATION_ENDED();hooks.CHARACTER_MESSAGE_RENDERED(0);
 });
 await page.waitForTimeout(520);
 assert.equal(plans.length,0);assert.deepEqual(voices,[]);
 await page.evaluate(()=>reply('“下一楼。”'));
 await page.waitForFunction(()=>started.length>0);
 assert.equal(plans.length,1);assert.deepEqual(voices,[['白桦','下一楼。']]);
}));

test('关闭随读配音会中止所有在途请求，不再预合成后续台词',()=>withPanel(async(page,el)=>{
 const {voices,plans}=await startVoiceSession(page,el,{initial:false,auto:false});
 await page.evaluate(()=>{
   const orig=window.fetch;
   window.fetch=(url,opts)=>{
     if(!String(url).startsWith('https://api.xiaomimimo.com'))return orig(url,opts);
     (window.inFlight??=[]).push(opts.signal);
     return new Promise(done=>(window.completeLate??=[]).push(()=>done(new Response('late'))));
   };
 });
 await el('orb').tap();await el('play').tap();
 await page.waitForFunction(()=>window.inFlight?.length>=2);
 await el('orb').tap();await page.locator('[data-tab=voices]').tap();
 await el('voiceOn').uncheck();
 assert.equal(await page.evaluate(()=>inFlight.every(s=>s.aborted)),true);
 await page.evaluate(()=>completeLate.forEach(fn=>fn()));
 assert.equal(await page.evaluate(()=>GujiGramophone.getProgress().state),'idle');
 await page.locator('[data-tab=player]').tap();await el('play').tap();
 await page.waitForFunction(()=>GujiGramophone.getProgress().state==='playing');
 assert.deepEqual(voices,[]);assert.equal(plans.length,1);
 assert.equal(await el('speechList').textContent(),'');
}));
test('关闭随读配音会取消在途分角，自动接播和重新提取均只请求音效',()=>withPanel(async(page,el)=>{
 let release;
 const delay=new Promise(done=>release=done);
 const {voices,plans,prompts}=await startVoiceSession(page,el,{initial:false,delay});
 const first=page.waitForRequest(r=>r.method()==='POST'&&r.url().includes('relay.test'));
 await page.evaluate(()=>reply('夜深了。“等等。”'));await first;
 await el('orb').tap();await page.locator('[data-tab=voices]').tap();
 await el('voiceOn').uncheck();release();await el('close').tap();
 await page.evaluate(()=>reply('天亮了。“走吧。”'));
 await page.waitForFunction(()=>GujiGramophone.getProgress().messageId===2&&GujiGramophone.getProgress().state==='playing');
 await menuAction(page,el,'menuFresh',2);
 await page.waitForFunction(()=>GujiGramophone.getProgress().state==='playing');
 assert.equal(plans.length,3);assert.ok(plans[0].cast);
 assert.ok(plans.slice(1).every(p=>!p.cast));
 assert.deepEqual(voices,[]);assert.equal(await el('speechList').textContent(),'');
 assert.match(await el('notice').textContent(),/仅配乐和音效/);
 for(const text of prompts.slice(1))assert.doesNotMatch(text,/voices|speaker|旁白与台词由插件另行朗读/);
}));
for(const [mode,title] of Object.entries({early:'下一楼早到不截断当前配音',pause:'暂停时收到下一楼，恢复后播完本楼再接播',
 normal:'楼尾等待新回复，接播时保持音色',stop:'停止后不再提取排队的楼层',switch:'切换聊天后不接播旧楼层'})){
 test(title,()=>withPanel(async(page,el)=>{
   const {voices,plans}=await startVoiceSession(page,el);
   const toggle=()=>menuAction(page,el,'menuToggle');
   if(mode==='pause')await toggle();
   if(mode==='normal')await page.waitForFunction(()=>GujiGramophone.getProgress().state==='ended');
   await page.evaluate(()=>reply('“第二楼。”'));
   if(mode==='pause'){
     await page.waitForTimeout(480);
     assert.equal(plans.length,1);await toggle();
   }
   if(mode==='stop'||mode==='switch'){
     if(mode==='stop')await page.evaluate(()=>GujiGramophone.stop());
     else await page.evaluate(()=>{SillyTavern.getContext().chatId='other';hooks.CHAT_CHANGED()});
     await page.waitForTimeout(530);assert.equal(plans.length,1);
     assert.equal(await page.evaluate(()=>GujiGramophone.getProgress().state),'idle');return;
   }
   await page.waitForFunction(()=>{const p=GujiGramophone.getProgress();return p.state==='ended'&&p.messageId===1},null,{timeout:7500});
   assert.deepEqual(await page.evaluate(()=>started),[0,0,0,1]);
   assert.equal(plans.length,2);
   assert.deepEqual(voices.map(([v])=>v),['茉莉','白桦','苏打','白桦']);
 }));
}

test('自动关闭时小鸡、双击、取消均不请求，菜单播放只提取一次，重新提取只针对所选楼层',()=>withPanel(async(page,el)=>{
 const {voices,plans}=await startVoiceSession(page,el,{initial:false,auto:false});
 await page.evaluate(()=>reply('“手动。”'));
 await el('orb').tap();await el('layer').waitFor({state:'visible'});await el('close').tap();
 await menuAction(page,el,'menuCancel',1);
 await page.waitForTimeout(480);assert.equal(plans.length,0);assert.equal(voices.length,0);
 await menuAction(page,el,'menuStart',1);await page.waitForFunction(()=>started.length===1);
 assert.equal(await el('orb').getAttribute('data-state'),'playing');
 await menuAction(page,el,'menuToggle',1);assert.equal(await el('orb').getAttribute('data-state'),'paused');
 assert.ok(await el('orbBadge').isHidden());
 await menuAction(page,el,'menuToggle',1);await page.waitForFunction(()=>GujiGramophone.getProgress().state==='ended');
 assert.equal(await el('layer').isVisible(),false);
 assert.equal(plans.length,1);assert.deepEqual(voices,[['白桦','手动。']]);
 await page.evaluate(()=>reply('“下一楼。”'));
 await menuAction(page,el,'menuFresh',1);await page.waitForFunction(()=>started.length===2);
 assert.equal(plans.length,2);assert.equal(plans[1].paragraphs[0].text,'“手动。”');
 assert.deepEqual(await page.evaluate(()=>started),[1,1]);
}));

test('新标签页没有点过播放，流式回复结束后自动提取并播放，重复通知只发一次',()=>withPanel(async(page,el)=>{
 const {voices,plans}=await startVoiceSession(page,el,{initial:false});
 await page.reload();await el('orb').waitFor({state:'visible'});
 await page.evaluate(()=>{
   const c=SillyTavern.getContext();
   hooks.CHARACTER_MESSAGE_RENDERED(0,'first_message');
   hooks.GENERATION_STARTED('normal');
   c.chat.push({mes:'没有写完'});hooks.MESSAGE_RECEIVED(1);
 });
 await page.waitForTimeout(430);assert.equal(plans.length,0);
 await page.evaluate(()=>{
   const c=SillyTavern.getContext();c.chat[1].mes='“写完了。”';
   hooks.GENERATION_ENDED(2);hooks.MESSAGE_RECEIVED(1,'normal');
   setTimeout(()=>{
     document.querySelector('#chat').insertAdjacentHTML('beforeend','<div class="mes" mesid="1"><div class="mes_text">“写完了。”<details>不读</details></div></div>');
     hooks.CHARACTER_MESSAGE_RENDERED(1,'normal');
   },400);
 });
 await page.waitForFunction(()=>played.length===1);
 await page.evaluate(()=>hooks.CHARACTER_MESSAGE_RENDERED(1,'normal'));
 await page.waitForFunction(()=>GujiGramophone.getProgress().state==='ended');
 assert.equal(plans.length,1);assert.equal(plans[0].paragraphs[0].text,'“写完了。”');
 assert.deepEqual(voices,[['白桦','写完了。']]);
}));

test('自动提取时菜单播放沿用同一次请求，不允许重复提取',()=>withPanel(async(page,el)=>{
 let release;
 const delay=new Promise(resolve=>release=resolve);
 const {voices,plans}=await startVoiceSession(page,el,{initial:false,delay});
 await page.evaluate(()=>reply('“等等。”'));
 await page.waitForFunction(()=>document.querySelector('#guji-gramophone').shadowRoot.querySelector('#orb').dataset.state==='working');
 await openMenu(page,el,1);assert.equal(await el('menuFresh').isDisabled(),true);
 await el('menuStart').tap();await page.waitForTimeout(120);release();
 await page.waitForFunction(()=>started.length===1);
 assert.equal(plans.length,1);assert.deepEqual(voices,[['白桦','等等。']]);
}));

test('浏览器阻止出声仍自动提取和合成首句，从菜单解锁不重复合成',()=>withPanel(async(page,el)=>{
 const {voices,plans}=await startVoiceSession(page,el,{initial:false});
 await page.evaluate(()=>{
   const real=AudioContext.prototype.resume;
   AudioContext.prototype.resume=function(){return window.okToPlay?real.call(this):new Promise(()=>{})};
   reply('“收到。”');
 });
 await page.waitForFunction(()=>document.querySelector('#guji-gramophone').shadowRoot.querySelector('#orb').dataset.state==='ready');
 const badge=el('orbBadge');
 const ready=await badge.evaluate(b=>[getComputedStyle(b).backgroundColor,getComputedStyle(b).animationName]);
 assert.deepEqual(ready,['rgb(237, 146, 57)','none']);
 await page.waitForTimeout(380);
 assert.equal(await page.evaluate(()=>started.length),0);assert.equal(voices.length,1);
 await page.evaluate(()=>window.okToPlay=true);
 await menuAction(page,el,'menuStart',1);await page.waitForFunction(()=>started.length===1);
 const pulse=await badge.evaluate(b=>{
   const animation=b.getAnimations()[0];
   return {name:getComputedStyle(b).animationName,colors:animation.effect.getKeyframes().map(k=>k.backgroundColor)};
 });
 assert.equal(pulse.name,'broadcast');
 assert.ok(new Set(pulse.colors).size>1);assert.ok(!pulse.colors.includes(ready[0]));
 assert.equal(plans.length,1);assert.deepEqual(voices,[['白桦','收到。']]);
}));

for(const mode of ['swipe','switch','stop']){
 const name={swipe:'重摇只播放新版本',switch:'切聊天后不播放旧结果',stop:'停止后迟到的渲染事件不重启'}[mode];
 test('自动提取中'+name,()=>withPanel(async(page,el)=>{
   let release;
   const delay=new Promise(resolve=>release=resolve);
   const {voices,plans}=await startVoiceSession(page,el,{initial:false,delay});
   const first=page.waitForRequest(r=>r.method()==='POST'&&r.url().includes('relay.test'));
   await page.evaluate(()=>reply('“原来的回复。”'));await first;
   await page.evaluate(mode=>{
     const c=SillyTavern.getContext();
     if(mode==='swipe'){
       hooks.GENERATION_STARTED('swipe');
       c.chat[1]={mes:'“新的回复。”',swipe_id:1};
       document.querySelector('[mesid="1"] .mes_text').textContent=c.chat[1].mes;
       hooks.MESSAGE_RECEIVED(1,'swipe');hooks.CHARACTER_MESSAGE_RENDERED(1,'swipe');hooks.GENERATION_ENDED(2);
     }else if(mode==='switch'){
       c.chatId='another';hooks.CHAT_CHANGED();
     }else{
       GujiGramophone.stop();hooks.CHARACTER_MESSAGE_RENDERED(1,'normal');
     }
   },mode);
   release();
   if(mode==='swipe'){
     await page.waitForFunction(()=>started.length===1);
     assert.equal(plans.length,2);assert.deepEqual(voices,[['白桦','新的回复。']]);
   }else{
     await page.waitForTimeout(550);
     assert.equal(plans.length,1);assert.deepEqual(voices,[]);
     assert.equal(await el('orb').getAttribute('data-state'),'idle');
   }
 }));
}

test('画室在副 API 请求中注入、随读中重画不重复提取，重播用原声，改台词仍停止',()=>withPanel(async(page,el)=>{
 let release;
 const delay=new Promise(r=>{release=r});
 const {plans,voices}=await startVoiceSession(page,el,{initial:false,delay});
 const sent=page.waitForRequest(r=>r.method()==='POST'&&r.url().includes('relay.test'));
 await page.evaluate(()=>reply('“等我回来。”'));
 await sent;
 const inject=tag=>page.evaluate(tag=>{
   const msg=SillyTavern.getContext().chat[1];
   msg.mes='“等我回来。”\n\n'+tag;
   msg.extra={sdg_tag:tag,sdg_desc:'画面'};
   document.querySelector('[mesid="1"] .mes_text').innerHTML='<p>“等我回来。”</p><div class="sdg-slot">重画图片</div>';
   hooks.MESSAGE_UPDATED(1);
 },tag);
 await inject('image###插图描述###');release();
 await page.waitForFunction(()=>started.length===1);
 await inject('image###换画风###');
 await page.waitForTimeout(380);
 assert.equal(await page.evaluate(()=>GujiGramophone.getProgress().state),'playing');
 assert.equal(await page.evaluate(()=>Array.from(CSS.highlights.get('guji-current')||[]).join('').length),1);
 await page.waitForFunction(()=>GujiGramophone.getProgress().state==='ended');
 await inject('【构图】自定义模板【结束】');
 await el('orb').tap();await el('play').tap();
 await page.waitForFunction(()=>started.length===2);
 assert.equal(plans.length,1);
 assert.deepEqual(voices,[['白桦','等我回来。']]);
 await page.evaluate(()=>{
   SillyTavern.getContext().chat[1].mes='“改了台词。”\n\n【构图】自定义模板【结束】';
   hooks.MESSAGE_UPDATED(1);
 });
 assert.notEqual(await page.evaluate(()=>GujiGramophone.getProgress().state),'playing');
}));

test('画室直接修改消息不发通知也不丢分角、队列或高亮',()=>withPanel(async(page,el)=>{
 const {plans,voices}=await startVoiceSession(page,el,{initial:false});
 await page.evaluate(()=>{
   reply('“留在这里。”');
   SillyTavern.getContext().chat[1].mes+='\n\nimage###场景###';
 });
 await page.waitForFunction(()=>started.length===1);
 await page.evaluate(()=>{
   const msg=SillyTavern.getContext().chat[1];
   msg.mes='“留在这里。”\n\n<scene>新画面</scene>';
   msg.extra={sdg_env:'scene',sdg_desc:'新画面'};
   document.querySelector('[mesid="1"] .mes_text').innerHTML='<p>“留在这里。”</p><div class="sdg-slot">图片</div>';
 });
 await page.waitForFunction(()=>GujiGramophone.getProgress().state==='ended');
 await page.evaluate(()=>reply('“好。”'));
 await page.waitForFunction(()=>started.length===2);
 assert.equal(plans.length,2);
 assert.deepEqual(plans[1].cast.previous,[{character:'叶申',speaker:'v1'}]);
 assert.deepEqual(voices,[['白桦','留在这里。'],['白桦','好。']]);
}));

test('同楼重新生成先删旧楼再写入，渲染后替换消息对象或修订正文仍只播最终版',()=>withPanel(async(page,el)=>{
 const {voices,plans}=await startVoiceSession(page,el,{initial:false});
 await page.evaluate(()=>reply('“第一版。”'));
 await page.waitForFunction(()=>started.length===1);
 for(const [i,text] of ['“第二版。”','“定稿。”'].entries()){
   await page.evaluate(({i,text})=>{
     const c=SillyTavern.getContext();
     hooks.GENERATION_STARTED('regenerate',{},false);
     c.chat.pop();hooks.MESSAGE_DELETED(c.chat.length);
     const node=document.querySelector('[mesid="1"] .mes_text');
     node.textContent='...';c.chat.push({mes:'...'});
     const draft=i?'“校对中。”':text;
     c.chat[1].mes=node.textContent=draft;
     if(!i)hooks.GENERATION_ENDED(2);
     hooks.MESSAGE_RECEIVED(1,'regenerate');hooks.CHARACTER_MESSAGE_RENDERED(1,'regenerate');
     if(i)hooks.GENERATION_ENDED(2);
     c.chat[1]={mes:text,swipe_id:0};node.textContent=text;
     hooks.MESSAGE_UPDATED(1);
   },{i,text});
   await page.waitForFunction(n=>started.length===n,i+2);
   await page.evaluate(()=>hooks.CHARACTER_MESSAGE_RENDERED(1,'regenerate'));
 }
 await page.waitForTimeout(420);
 assert.deepEqual(plans.map(p=>p.paragraphs[0].text),['“第一版。”','“第二版。”','“定稿。”']);
 assert.deepEqual(voices.map(v=>v[1]),['第一版。','第二版。','定稿。']);
 assert.deepEqual(await page.evaluate(()=>started),[1,1,1]);
}));

test('同楼重新生成开关即时生效，先收到占位结束通知再更新正文也能播放',()=>withPanel(async(page,el)=>{
 const {voices,plans}=await startVoiceSession(page,el,{initial:false,auto:false});
 await el('orb').tap();await page.locator('[data-tab=settings]').tap();
 await el('auto').check();await el('close').tap();
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.preferences).auto),true);
 await page.evaluate(()=>{
   const c=SillyTavern.getContext();
   hooks.GENERATION_STARTED('regenerate');
   c.chat[0]={mes:'...'};hooks.GENERATION_ENDED(1);
 });
 await page.waitForTimeout(400);assert.equal(plans.length,0);
 await page.evaluate(()=>{
   const c=SillyTavern.getContext();
   c.chat[0].mes=document.querySelector('.mes_text').textContent='“换了正文。”';
   hooks.MESSAGE_UPDATED(0);
 });
 await page.waitForFunction(()=>started.length===1);
 await el('orb').tap();await el('auto').uncheck();await el('close').tap();
 await page.evaluate(()=>reply('“已经关闭。”'));await page.waitForTimeout(500);
 assert.equal(plans.length,1);assert.deepEqual(voices,[['白桦','换了正文。']]);
}));

test('中止生成后不自动发送半条正文，下一条完整回复仍能自动提取',()=>withPanel(async(page,el)=>{
 const {voices,plans}=await startVoiceSession(page,el,{initial:false});
 await page.evaluate(()=>{
   const c=SillyTavern.getContext();
   hooks.GENERATION_STARTED('normal');
   c.chat.push({mes:'只写了一半'});
   document.querySelector('#chat').insertAdjacentHTML('beforeend','<div class="mes" mesid="1"><div class="mes_text">只写了一半</div></div>');
   hooks.MESSAGE_RECEIVED(1);hooks.GENERATION_STOPPED();hooks.GENERATION_ENDED(2);hooks.CHARACTER_MESSAGE_RENDERED(1);
 });
 await page.waitForTimeout(480);assert.equal(plans.length,0);
 await page.evaluate(()=>reply('“完整的回答。”'));
 await page.waitForFunction(()=>started.length===1);
 assert.equal(plans.length,1);assert.deepEqual(voices,[['白桦','完整的回答。']]);
}));

test('窄屏、深色和四角定位不越界，返回、滚动或切换聊天均收起菜单',()=>withPanel(async(page,el)=>{
 await el('orb').tap();await el('theme').tap();await el('close').tap();
 await page.evaluate(()=>{
   const t='她抬起头。'.repeat(100);
   document.querySelector('.mes_text').textContent=t;
   SillyTavern.getContext().chat[0].mes=t;
   document.querySelector('#extensions_settings2').hidden=true;
 });
 for(const width of [320,430]){
   await page.setViewportSize({width,height:690});
   for(const [x,y] of [[18,24],[width-20,615]]){
     for(let i=0;i<2;i++)await page.touchscreen.tap(x,y);
     const box=await el('readMenu').boundingBox();
     assert.ok(box&&box.x>=6&&box.x+box.width<=width-6&&box.y>=6&&box.y+box.height<=684);
     assert.ok(box.y>y||box.y+box.height<y);
     assert.ok(await el('readMenu').evaluate(m=>m.scrollWidth<=m.clientWidth));
     await page.keyboard.press('Escape');assert.equal(await el('readMenu').isVisible(),false);
   }
 }
 await openMenu(page,el);
 await page.evaluate(()=>document.querySelector('#chat').scrollTop=60);
 await el('readMenu').waitFor({state:'hidden'});
 await page.evaluate(()=>document.querySelector('#chat').scrollTop=0);
 await openMenu(page,el);
 await page.evaluate(()=>{SillyTavern.getContext().chatId='another';hooks.CHAT_CHANGED()});
 assert.equal(await el('readMenu').isVisible(),false);
 assert.equal(await page.evaluate(()=>GujiGramophone.getProgress().state),'idle');
}));

for(const auto of [false,true]){
 test((auto?'自动':'手动')+'提取遇到 429 停在本楼，零搜音、零合成、零播放，手动重试可恢复',()=>withPanel(async(page,el)=>{
   const {voices}=await startVoiceSession(page,el,{initial:false,auto});
   await el('orb').tap();await page.locator('[data-tab=settings]').tap();
   await el('net').check();await el('fs').fill('mock-fs');await el('save').tap();await el('close').tap();
   const sounds=[];
   let requests=0;
   page.on('request',req=>{
     if(/freesound|openverse|wikimedia|\/audio\//i.test(req.url()))sounds.push(req.url());
   });
   await page.route('https://relay.test/**',async r=>{
     const headers={'access-control-allow-origin':'*'};
     if(r.request().method()==='OPTIONS')return r.fallback();
     requests++;
     if(requests===1)return r.fulfill({status:429,headers,body:'Too Many Requests'});
     const reply={cues:[],voices:[{line:1,quote:1,character:'叶申',speaker:'v1'}]};
     return r.fulfill({headers,json:{choices:[{message:{content:JSON.stringify(reply)}}]}});
   });
   await page.evaluate(()=>reply('窗外雨声不断，有人敲门。孩子们拍手欢呼。“请进。”'));
   if(!auto)await menuAction(page,el,'menuStart',1);
   await page.waitForFunction(()=>document.querySelector('#guji-gramophone').shadowRoot.querySelector('#notice').textContent.includes('429'));
   await page.evaluate(()=>hooks.CHARACTER_MESSAGE_RENDERED(1,'normal'));
   await page.waitForTimeout(550);
   const note=await el('notice').textContent();
   assert.match(note,/1 楼.*副 API.*限流.*429/);
   assert.doesNotMatch(note,/匹配|检索|处声音|使用本楼记录/);
   assert.equal(await page.evaluate(()=>GujiGramophone.getProgress().state),'idle');
   assert.equal(await el('orb').getAttribute('data-state'),'idle');
   assert.equal(await el('fresh').isEnabled(),true);
   assert.deepEqual(await page.evaluate(()=>started),[]);
   assert.equal(requests,1);assert.deepEqual(voices,[]);assert.deepEqual(sounds,[]);
   await menuAction(page,el,'menuStart',1);
   await page.waitForFunction(()=>started.length>0);
   assert.equal(requests,2);assert.ok(voices.length>0);assert.deepEqual(sounds,[]);
   assert.match(await el('list').textContent(),/本楼暂无配乐或音效/);
 }));
}

test('下一楼预提取被限流，不打断当前楼的台词，面板重试指向失败楼层',()=>withPanel(async(page,el)=>{
 const {plans}=await startVoiceSession(page,el);
 let refused=false;
 await page.route('https://relay.test/**',r=>{
   if(refused||r.request().method()==='OPTIONS')return r.fallback();
   refused=true;return r.fulfill({status:429,headers:{'access-control-allow-origin':'*'}});
 });
 await page.evaluate(()=>reply('“下一楼。”'));
 await page.waitForFunction(()=>document.querySelector('#guji-gramophone').shadowRoot.querySelector('#notice').textContent.includes('429'));
 await page.waitForFunction(()=>GujiGramophone.getProgress().state==='ended',null,{timeout:6500});
 assert.deepEqual(await page.evaluate(()=>started),[0,0,0]);
 await el('orb').tap();await el('fresh').tap();
 await page.waitForFunction(()=>started.length===4);
 assert.equal(plans.length,2);assert.equal(plans[1].paragraphs[0].text,'“下一楼。”');
 assert.deepEqual(await page.evaluate(()=>started),[0,0,0,1]);
}));

function visibility(page,hidden){
 return page.evaluate(value=>{
   Object.defineProperty(document,'hidden',{configurable:true,value});
   document.dispatchEvent(new Event('visibilitychange'));
 },hidden);
}
async function backgroundSetting(page,el,enabled=true){
 await el('orb').tap();await page.locator('[data-tab=settings]').tap();
 await el('backgroundPlay').setChecked(enabled);
 await el('close').tap();
}
test('后台播放默认关闭，可立即保存，切换开关不干预手动暂停',()=>withPanel(async(page,el)=>{
 const state=()=>page.evaluate(()=>GujiGramophone.getProgress().state);
 assert.equal(await el('backgroundPlay').isChecked(),false);
 await el('orb').tap();await el('play').tap();
 await page.waitForFunction(()=>GujiGramophone.getProgress().state==='playing');
 await visibility(page,true);await visibility(page,false);
 assert.equal(await state(),'paused');
 await backgroundSetting(page,el);
 await visibility(page,true);await visibility(page,false);
 assert.equal(await state(),'paused');
 await page.reload();await el('orb').waitFor({state:'visible'});
 assert.equal(await el('backgroundPlay').isChecked(),true);
 assert.equal(await el('auto').isChecked(),false);
 await el('orb').tap();await el('play').tap();
 await page.waitForFunction(()=>GujiGramophone.getProgress().state==='playing');
 await backgroundSetting(page,el,false);
 assert.equal(await state(),'playing');
 await visibility(page,true);
 assert.equal(await state(),'paused');
}));
test('后台播放继续当前配音和自动接播，回前台不重复合成',()=>withPanel(async(page,el)=>{
 await backgroundSetting(page,el);
 const {plans,voices}=await startVoiceSession(page,el);
 await visibility(page,true);
 await page.evaluate(()=>reply('“下一楼。”'));
 await page.waitForFunction(()=>started.length===4&&GujiGramophone.getProgress().state==='ended',null,{timeout:9500});
 await visibility(page,false);await page.waitForTimeout(450);
 assert.deepEqual(await page.evaluate(()=>started),[0,0,0,1]);
 assert.equal(plans.length,2);assert.equal(voices.length,4);
}));
test('后台播放允许已手动发起的提取完成后播放，不擅自开启新楼接播',()=>withPanel(async(page,el)=>{
 await backgroundSetting(page,el);
 let release;
 const delay=new Promise(done=>release=done);
 const {plans,voices}=await startVoiceSession(page,el,{initial:false,auto:false,delay});
 const first=page.waitForRequest(r=>r.method()==='POST'&&r.url().includes('relay.test'));
 await page.evaluate(()=>reply('“听我说。”'));
 await menuAction(page,el,'menuStart',1);await first;
 await visibility(page,true);release();
 await page.waitForFunction(()=>started.length===1&&GujiGramophone.getProgress().state==='ended');
 await page.evaluate(()=>reply('“不接播。”'));
 await page.waitForTimeout(550);await visibility(page,false);
 assert.deepEqual(await page.evaluate(()=>started),[1]);
 assert.equal(plans.length,1);assert.deepEqual(voices,[['白桦','听我说。']]);
}));
test('后台播放在首句合成期间切出，首句就绪后照常播放',()=>withPanel(async(page,el)=>{
 await backgroundSetting(page,el);
 const {plans,voices}=await startVoiceSession(page,el,{initial:false,auto:false});
 let release;
 const delay=new Promise(done=>release=done);
 await page.route('https://api.xiaomimimo.com/**',async r=>{
   if(r.request().method()==='POST')await delay;
   return r.fallback();
 });
 const first=page.waitForRequest(r=>r.method()==='POST'&&r.url().includes('xiaomimimo'));
 await page.evaluate(()=>reply('“等你。”'));
 await menuAction(page,el,'menuStart',1);await first;
 await visibility(page,true);release();
 await page.waitForFunction(()=>started.length===1);
 assert.equal(await page.evaluate(()=>GujiGramophone.getProgress().state),'playing');
 await visibility(page,false);
 assert.equal(plans.length,1);assert.deepEqual(voices,[['白桦','等你。']]);
}));
test('后台播放遇浏览器挂起音频，回前台提示继续并沿用原进度',()=>withPanel(async(page,el)=>{
 await backgroundSetting(page,el);
 await page.evaluate(()=>{
   const original=AudioBufferSourceNode.prototype.start;
   AudioBufferSourceNode.prototype.start=function(...args){window.testAudio=this.context;return original.apply(this,args)};
 });
 const {plans}=await startVoiceSession(page,el,{auto:false});
 await visibility(page,true);await page.evaluate(()=>testAudio.suspend());
 await visibility(page,false);
 assert.equal(await page.evaluate(()=>GujiGramophone.getProgress().state),'paused');
 assert.match(await el('notice').textContent(),/点播放继续/);
 await menuAction(page,el,'menuToggle');
 await page.waitForFunction(()=>started.length>=2);
 assert.equal(plans.length,1);
}));
for(const auto of [false,true]){
 test((auto?'自动':'手动')+'提取转后台不丢结果，主动播放沿用同一次分角',()=>withPanel(async(page,el)=>{
   let release;
   const delay=new Promise(r=>release=r);
   const {plans,voices}=await startVoiceSession(page,el,{initial:false,auto,delay});
   const first=page.waitForRequest(r=>r.method()==='POST'&&r.url().includes('relay.test'));
   assert.equal(await el('planSource').textContent(),'');
   await page.evaluate(()=>reply('“回来了。”'));
   if(!auto)await menuAction(page,el,'menuStart',1);
   await first;
   assert.match(await el('planSource').textContent(),/^正在提取 · test-model · \d+\.\d 秒$/);
   assert.equal(await el('planSource').evaluate(el=>el.hidden),false);
   assert.equal(await el('orb').getAttribute('data-state'),'working');
   await visibility(page,true);release();
   await page.waitForFunction(()=>document.querySelector('#guji-gramophone').shadowRoot.querySelector('#orb').dataset.state==='ready');
   await visibility(page,false);await page.waitForTimeout(390);
   assert.equal(voices.length,0);
   assert.match(await el('notice').textContent(),/已提取/);
   assert.equal(await el('planSource').textContent(),'');
   assert.equal(await el('planSource').evaluate(el=>el.hidden),true);
   assert.match(await el('castNames').textContent(),/叶申 · 白桦/);
   assert.match(await el('speechList').textContent(),/第 1–6 字.*\s+回来了。/);
   assert.equal(await el('fresh').isEnabled(),true);
   await menuAction(page,el,'menuStart',1);
   await page.waitForFunction(()=>started.length===1);
   assert.equal(plans.length,1);assert.deepEqual(voices,[['白桦','回来了。']]);
 }));
}
test('提取超过三分钟不提示、不截断，可从面板停止，迟到结果不覆盖重试',()=>withPanel(async(page,el)=>{
 const {voices,plans}=await startVoiceSession(page,el,{initial:false,auto:false});
 await page.evaluate(()=>{
   const orig=window.fetch;
   window.fetch=(url,opts)=>{
     if(!String(url).startsWith('https://relay.test'))return orig(url,opts);
     window.fetch=orig;window.oldSignal=opts.signal;
     return new Promise(done=>window.releaseApi=()=>done(Response.json({content:'{"cues":[]}'})));
   };
   reply('“可以了。”');
 });
 await menuAction(page,el,'menuStart',1);
 await page.waitForFunction(()=>!!window.oldSignal);
 await page.evaluate(()=>{
   const now=Date.now;
   Date.now=()=>now()+181000;
   document.dispatchEvent(new Event('visibilitychange'));
 });
 await page.waitForFunction(()=>/^正在提取 · test-model · 18[1-9]\.\d 秒$/.test(document.querySelector('#guji-gramophone').shadowRoot.querySelector('#planSource').textContent));
 assert.equal(await page.evaluate(()=>oldSignal.aborted),false);
 assert.equal(await el('orb').getAttribute('data-state'),'working');
 assert.doesNotMatch(await el('notice').textContent(),/超时|提醒|仍在等待|可随时停止/);
 await el('orb').tap();
 assert.ok(await el('redo').isDisabled());
 assert.equal(await el('fresh').getAttribute('aria-label'),'停止提取');
 await el('fresh').tap();
 assert.equal(await page.evaluate(()=>oldSignal.aborted),true);
 assert.equal(await el('planSource').textContent(),'');
 assert.equal(await el('fresh').getAttribute('aria-label'),'重新提取本轮声音');
 assert.match(await el('notice').textContent(),/已取消提取/);
 assert.ok(await el('redo').isEnabled());
 await el('close').tap();
 assert.equal(await el('fresh').isEnabled(),true);
 assert.equal(await el('orb').getAttribute('data-state'),'idle');
 assert.deepEqual(voices,[]);
 await menuAction(page,el,'menuStart',1);await page.waitForFunction(()=>started.length===1);
 const current=await el('planSource').textContent();
 await page.evaluate(()=>releaseApi());await page.waitForTimeout(190);
 assert.equal(await el('planSource').textContent(),current);
 assert.deepEqual(voices,[['白桦','可以了。']]);assert.equal(plans.length,1);
}));
test('手动接管自动提取时保留原请求和停止按钮，取消后不合成',()=>withPanel(async(page,el)=>{
 let release;
 const delay=new Promise(r=>release=r);
 const {plans,voices}=await startVoiceSession(page,el,{initial:false,delay});
 const first=page.waitForRequest(r=>r.method()==='POST'&&r.url().includes('relay.test'));
 await page.evaluate(()=>reply('“等一等。”'));await first;
 await menuAction(page,el,'menuStart',1);
 await el('orb').tap();
 assert.equal(await el('fresh').getAttribute('aria-label'),'停止提取');
 assert.equal(await el('fresh').isEnabled(),true);
 await el('fresh').tap();release();
 await page.evaluate(()=>hooks.CHARACTER_MESSAGE_RENDERED(1,'normal'));
 await page.waitForTimeout(420);
 assert.equal(plans.length,1);assert.deepEqual(voices,[]);
 assert.equal(await el('orb').getAttribute('data-state'),'idle');
 assert.match(await el('notice').textContent(),/已取消提取/);
}));
test('提取期间正文变更且没有事件，提示与小鸡同时结束',()=>withPanel(async(page,el)=>{
 let release;
 const delay=new Promise(r=>release=r);
 const {voices}=await startVoiceSession(page,el,{initial:false,auto:false,delay});
 const first=page.waitForRequest(r=>r.method()==='POST'&&r.url().includes('relay.test'));
 await page.evaluate(()=>reply('“旧句。”'));
 await menuAction(page,el,'menuStart',1);await first;
 await page.evaluate(()=>SillyTavern.getContext().chat[1].mes='新内容');
 release();
 await page.waitForFunction(()=>document.querySelector('#guji-gramophone').shadowRoot.querySelector('#orb').dataset.state==='idle');
 assert.match(await el('notice').textContent(),/正文已变化/);
 assert.match(await el('notice').textContent(),/已取消/);
 assert.equal(await el('fresh').isEnabled(),true);
 assert.deepEqual(voices,[]);
}));
test('手动播放受阻仍先提取，重新允许出声后不再请求副 API',()=>withPanel(async(page,el)=>{
 const {voices,plans}=await startVoiceSession(page,el,{initial:false,auto:false});
 await page.evaluate(()=>{
   const real=AudioContext.prototype.resume,timer=window.setTimeout;
   window.setTimeout=(fn,ms,...args)=>timer(fn,ms===5000?500:ms,...args);
   AudioContext.prototype.resume=function(){return window.permit?real.call(this):new Promise(()=>{})};
   reply('“收到。”');
 });
 await menuAction(page,el,'menuStart',1);
 await page.waitForFunction(()=>document.querySelector('#guji-gramophone').shadowRoot.querySelector('#orb').dataset.state==='ready');
 assert.equal(plans.length,1);assert.equal(voices.length,0);
 assert.match(await el('notice').textContent(),/已提取.*浏览器启动音频超时/);
 await page.evaluate(()=>window.permit=true);await el('orb').tap();await el('play').tap();
 await page.waitForFunction(()=>started.length===1);
 assert.equal(plans.length,1);assert.deepEqual(voices,[['白桦','收到。']]);
}));

test('两段剧情只提取一次，分角并行合成，按浏览器音频时钟无间隔排期',()=>withPanel(async(page,el)=>{
 await startVoiceSession(page,el,{initial:false,auto:false});
 const requests=[],plans=[];
 await page.evaluate(()=>{
   window.schedule=[];
   const orig=AudioBufferSourceNode.prototype.start;
   AudioBufferSourceNode.prototype.start=function(at,...rest){
     schedule.push({at,duration:this.buffer.duration,scheduled:this.context.currentTime});
     return orig.call(this,at,...rest);
   };
   reply('<p>林舟说：“慢点走。”</p><p>“我知道。”</p>');
 });
 await page.route(/^https:\/\/(?:api\.xiaomimimo\.com|relay\.test)\//,async r=>{
   const req=r.request(),headers={'access-control-allow-origin':'*'};
   if(req.method()==='OPTIONS')return r.fallback();
   const body=req.postDataJSON();
   if(req.url().includes('relay.test')){
     plans.push(JSON.parse(body.messages[1].content));
     const output={cues:[],voices:[{line:1,quote:1,character:'林舟',speaker:'v1',tone:'低声，克制'},
       {line:2,quote:1,character:'林月',speaker:'v2',tone:'调侃'}]};
     return r.fulfill({headers,json:{choices:[{message:{content:JSON.stringify(output)}}]}});
   }
   requests.push([body.audio.voice,body.messages.at(-1).content,body.messages.find(v=>v.role==='user')?.content,await page.evaluate(()=>schedule.length)]);
   // Return the first line last. No line may play before it.
   if(requests.length===3)await page.evaluate(()=>window.allRequested=true);
   if(body.audio.voice==='茉莉')await page.waitForFunction(()=>window.allRequested);
   return r.fulfill({headers,contentType:'audio/wav',body:wav()});
 });
 await menuAction(page,el,'menuStart',1);
 await page.waitForFunction(()=>GujiGramophone.getProgress().state==='ended',null,{timeout:6500});
 assert.equal(plans.length,1);assert.equal(plans[0].paragraphs.length,2);
 assert.equal(requests.length,3);
 const entries=new Map(requests.map(([voice,...rest])=>[voice,rest]));
 assert.equal(entries.get('茉莉')[0],'林舟说：');
 assert.equal(entries.get('白桦')[0],'慢点走。');assert.match(entries.get('白桦')[1],/低声，克制/);
 assert.equal(entries.get('苏打')[0],'我知道。');assert.match(entries.get('苏打')[1],/调侃/);
 assert.ok(requests.every(r=>r[3]===0));
 const times=await page.evaluate(()=>schedule);
 assert.equal(times.length,3);
 for(let i=1;i<times.length;i++){
   assert.equal(times[i].at,times[i-1].at+times[i-1].duration);
   assert.ok(times[i].scheduled<times[i].at);
 }
}));

test('手机切换酒馆站点后直接测试、提取，不沿用旧站点，日志区分酒馆响应和模型失败',()=>withPanel(async(page,el)=>{
 const calls=[];
 await page.evaluate(()=>{
   const ctx=SillyTavern.getContext();
   ctx.getRequestHeaders=()=>({'Content-Type':'application/json','X-CSRF-Token':'demo-csrf'});
   ctx.extensionSettings.connectionManager={profiles:['first','second'].map(id=>({
     mode:'cc',id,name:'同名站',api:'custom',model:id+'-model','secret-id':id+'-slot','api-url':'https://'+id+'.example.org/private/v1'
   }))};
   ctx.ChatCompletionService={sendRequest:()=>new Promise(()=>{})};
 });
 await page.route('**/api/backends/chat-completions/generate',async r=>{
   const req=r.request();
   calls.push({body:req.postDataJSON(),csrf:req.headers()['x-csrf-token']});
   return r.fulfill({json:{choices:[{message:{content:'{"cues":[]}'}}]}});
 });
 await el('orb').tap();await page.locator('[data-tab=settings]').tap();
 await el('ai').check();await el('site').selectOption('profile:first');
 await el('site').selectOption('profile:second');await el('apiTest').tap();
 await page.waitForFunction(()=>document.querySelector('#guji-gramophone').shadowRoot.querySelector('#notice').textContent.includes('测试成功'));
 await page.locator('[data-tab=player]').tap();await el('fresh').tap();
 await page.waitForFunction(()=>GujiGramophone.getProgress().state==='playing');
 assert.equal(calls.length,2);
 for(const {body,csrf} of calls){
   assert.equal(body.custom_url,'https://second.example.org/private/v1');
   assert.equal(body.secret_id,'second-slot');assert.equal(body.model,'second-model');assert.equal(csrf,'demo-csrf');
 }
 assert.match(calls[1].body.messages[1].content,/有人敲门/);
 const logs=await el('logs').textContent();
 assert.match(logs,/已调用酒馆接口.*second.example.org.*second-model/);
 assert.match(logs,/酒馆响应 HTTP 200/);
 assert.doesNotMatch(logs,/first.example.org|demo-csrf|second-slot|private\/v1|有人敲门/);
}));

test('双击正文能单独停止未返回的自动提取，不重试、不合成',()=>withPanel(async(page,el)=>{
 let release;
 const delay=new Promise(r=>release=r);
 const {plans,voices}=await startVoiceSession(page,el,{initial:false,delay});
 const first=page.waitForRequest(r=>r.method()==='POST'&&r.url().includes('relay.test'));
 await page.evaluate(()=>reply('“原句。”'));await first;
 await menuAction(page,el,'menuStop',1);release();
 await page.evaluate(()=>hooks.CHARACTER_MESSAGE_RENDERED(1,'normal'));
 await page.waitForTimeout(410);
 assert.equal(plans.length,1);assert.deepEqual(voices,[]);
 assert.match(await el('notice').textContent(),/已取消/);
 assert.equal(await el('orb').getAttribute('data-state'),'idle');
 assert.equal(await el('fresh').isEnabled(),true);
}));

test('首段合成时切后台，准备好后等点播放，已合成的句子不重复请求',()=>withPanel(async(page,el)=>{
 const {plans,voices}=await startVoiceSession(page,el,{initial:false,auto:false});
 let release;
 const delay=new Promise(done=>release=done);
 await page.route('https://api.xiaomimimo.com/**',async r=>{
   if(r.request().method()==='POST')await delay;
   return r.fallback();
 });
 const first=page.waitForRequest(r=>r.method()==='POST'&&r.url().includes('xiaomimimo'));
 await page.evaluate(()=>reply('“等你。”'));
 await menuAction(page,el,'menuStart',1);await first;
 await visibility(page,true);release();
 await page.waitForFunction(()=>GujiGramophone.getProgress().state==='paused');
 await visibility(page,false);
 assert.deepEqual(await page.evaluate(()=>started),[]);
 assert.match(await el('notice').textContent(),/已备好/);
 await menuAction(page,el,'menuToggle',1);
 await page.waitForFunction(()=>started.length===1);
 assert.equal(plans.length,1);assert.deepEqual(voices,[['白桦','等你。']]);
}));

test('副 API 结束立即列出整楼配音方案，首句未合成也能看到后面的音效与音色',()=>withPanel(async(page,el)=>{
 const {voices}=await startVoiceSession(page,el,{initial:false,auto:false});
 const tab=name=>page.locator('[data-tab='+name+']').tap();
 const text='雨声淅沥，他敲门。“请进。”';
 let release;
 const wait=new Promise(done=>release=done);
 await page.route('https://api.xiaomimimo.com/**',async r=>{
   if(r.request().method()==='POST')await wait;
   return r.fallback();
 });
 await page.route('https://relay.test/**',r=>{
   if(r.request().method()==='OPTIONS')return r.fallback();
   const cues=[
     {line:1,kind:'music',id:'net',query:'soft piano'},
     {line:1,kind:'ambient',id:'net',query:'light rain',word:'雨声'},
     {line:1,kind:'fx',id:'net',query:'door knock',word:'敲门',seconds:1.2},
     {line:1,kind:'ambient',id:'stop',word:'他敲门'}];
   const voices=[{line:1,quote:1,speaker:'v1',character:'林舟',tone:'低声'}];
   return r.fulfill({headers:{'access-control-allow-origin':'*'},json:{content:JSON.stringify({cues,voices})}});
 });
 await page.route('https://api.openverse.org/**',r=>r.fulfill({headers:{'access-control-allow-origin':'*'},json:{results:[]}}));
 await el('orb').tap();await tab('settings');await el('net').check();await el('save').tap();await tab('player');
 await el('speed').fill('180');await el('speed').blur();
 await el('close').tap();
 await page.evaluate(t=>reply(t),text);
 await menuAction(page,el,'menuStart',1);
 try{
   await page.waitForFunction(()=>GujiGramophone.getProgress().state==='loading');
   await el('orb').tap();
   assert.deepEqual(voices,[]);assert.deepEqual(await page.evaluate(()=>started),[]);
   assert.equal(await el('planSource').textContent(),'');
   assert.equal(await el('planSource').evaluate(el=>el.hidden),true);
   assert.match(await el('floorPlan').textContent(),/1 楼 · 3 处声音/);
   const list=await el('list').textContent();
   assert.match(list,/纯音乐 · soft piano.*第 1–14 字/);
   assert.match(list,/环境音 · light rain.*第 1–5 字/);
   assert.match(list,/动作音 · door knock.*第 7–10 字.*1.2 秒/);
   assert.match(await el('castNames').textContent(),/旁白 · 茉莉.*林舟 · 白桦/);
   assert.match(await el('speechList').textContent(),/林舟 · 白桦.*第 10–14 字.*低声\s+请进。/);
   await el('cast').tap();
   for(const width of [390,320]){
     await page.setViewportSize({width,height:800});
     assert.equal(await el('queue').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
   }
 }finally{release()}
}));

test('顶栏小鸡与设置双向同步，刷新后保留位置，播放中切换不中断',()=>withPanel(async(page,el)=>{
 const pref=()=>page.evaluate(()=>JSON.parse(localStorage.preferences));
 const toggle=el('orbToggle'),entry=page.locator('#guji-gramophone-open');
 await el('orb').tap();
 assert.equal(await toggle.getAttribute('aria-pressed'),'true');
 await toggle.tap();assert.ok(await el('orb').isHidden());assert.ok(!await el('orbEnabled').isChecked());
 assert.equal((await pref()).orbEnabled,false);assert.equal(await page.locator('.guji-floor').count(),1);
 await page.reload();await entry.tap();assert.equal(await toggle.getAttribute('aria-pressed'),'false');
 await page.locator('[data-tab=settings]').tap();await el('orbEnabled').check();
 assert.equal(await toggle.getAttribute('aria-pressed'),'true');assert.equal((await pref()).orbEnabled,true);
 assert.equal(await page.locator('.guji-floor').count(),0);
 await page.locator('[data-tab=player]').tap();await el('play').tap();
 await page.waitForFunction(()=>GujiGramophone.getProgress().state==='playing');
 const pos=await el('orb').boundingBox();
 await el('orb').tap();await toggle.tap();await toggle.tap();await el('close').tap();
 assert.deepEqual(await el('orb').boundingBox(),pos);
 assert.equal(await el('orb').getAttribute('data-state'),'playing');
 assert.equal(await page.evaluate(()=>GujiGramophone.getProgress().state),'playing');
 await page.emulateMedia({reducedMotion:'reduce'});
 assert.equal(await el('orbBadge').evaluate(b=>getComputedStyle(b).animationName),'none');
 assert.ok(await el('orbBadge').isVisible());
 await page.evaluate(()=>GujiGramophone.stop());assert.ok(await el('orbBadge').isHidden());
}));

test('面板上下各收 35px，版本号紧贴顶栏名称下方',()=>withPanel(async(page,el)=>{
 const {version}=createRequire(import.meta.url)('../manifest.json');
 await el('orb').tap();
 const main=el('main'),title=main.locator('header h1'),label=main.locator('header small');
 assert.equal(await label.textContent(),'v'+version);
 assert.doesNotMatch(await main.textContent(),/关闭配音后仍可|支持音频、ZIP|按需暂存七天|建议戴耳机|仅备份阅读|也可写简单正则/);
 await el('expandQueue').tap();
 assert.equal(await el('editorBody').textContent(),'尚未提取');
 assert.ok(await el('editorSave').isHidden());
 await el('editorCancel').tap();
 for(const [width,height] of [[320,710],[367,735],[430,930],[1024,900]]){
   await page.setViewportSize({width,height});
   const box=await main.boundingBox(),gap=(height-Math.min(740,height*.89))/2+35;
   assert.ok(Math.abs(box.y-gap)<1&&Math.abs(height-box.y-box.height-gap)<1);
   assert.ok(Math.abs(box.width-Math.min(430,width*.94))<1);
   const queue=await el('queue').boundingBox(),footer=await main.locator('footer').boundingBox();
   assert.ok(Math.abs(footer.y-queue.y-queue.height-9)<1);
   const tape=await el('queue').locator('.tape').boundingBox(),head=await el('queue').locator('.queue-head').boundingBox();
   assert.ok(tape.y>=head.y+head.height&&tape.y+tape.height<=queue.y+queue.height);
   const name=await title.boundingBox(),v=await label.boundingBox();
   assert.ok(v.y>=name.y+name.height&&v.y+v.height<=(await el('main').locator('nav').boundingBox()).y);
   assert.ok(Math.abs(v.x-name.x)<1&&v.height<name.height);
 }
}));

test('小鸡图标统一，日夜配色下各分页可用，缩小播放图标仍保留点按范围',()=>withPanel(async(page,el)=>{
 const name='咕叽电台';
 assert.equal(await page.locator('#guji-gramophone-open strong').textContent(),name);
 assert.equal(await el('orb').getAttribute('aria-label'),'打开'+name);
 assert.equal(await el('main').locator('h1').textContent(),name);
 assert.equal(await el('enabled').locator('..').textContent(),'启用'+name);
 const art=await el('orb').locator('svg').evaluate(v=>v.outerHTML);
 assert.equal(art,await page.locator('#guji-gramophone-open .radio-mark svg').evaluate(v=>v.outerHTML));
 await el('orb').tap();
 assert.equal(art,await page.locator('#guji-gramophone .brand svg').evaluate(v=>v.outerHTML));
 assert.ok(await el('queue').locator('.tape').isVisible());
 const tone=()=>el('main').evaluate(v=>getComputedStyle(v).backgroundColor);
 const day=await tone();
 for(const night of [false,true]){
   if(night)await el('theme').tap();
   assert.equal((await tone())===day,!night);
   for(const width of [320,360,366,390,430]){
     await page.setViewportSize({width,height:780});
     for(const tab of ['voices','sounds','settings','player']){
       const btn=page.locator('[data-tab='+tab+']');
       await btn.tap();
       assert.equal(await btn.getAttribute('aria-pressed'),'true');
       assert.ok(await el(tab).isVisible());
       assert.ok(await el('pages').evaluate(v=>v.scrollWidth<=v.clientWidth),tab+' '+width);
     }
     assert.ok(await el('main').locator('header').evaluate(v=>v.scrollWidth<=v.clientWidth));
     for(const selector of ['.title-notes','.deck-notes']){
       const notes=el('main').locator(selector);
       assert.ok(await notes.isVisible());
       assert.equal(await notes.evaluate(v=>getComputedStyle(v).pointerEvents),'none');
     }
     for(const id of ['redo','play','stop']){
       const box=await el(id).boundingBox(),svg=await el(id).locator('svg').boundingBox();
       assert.ok(box.height>=40&&box.width>=40);
       assert.ok(svg.width<=(id==='play'?19:16));
     }
   }
 }
 await el('play').tap({position:{x:4,y:24}});
 await page.waitForFunction(()=>GujiGramophone.getProgress().state==='playing');
 await el('orb').tap();assert.ok(await el('queue').locator('.tape').isHidden());
 await el('stop').tap({position:{x:3,y:21}});
 assert.equal(await page.evaluate(()=>GujiGramophone.getProgress().state),'idle');
}));

test('唱片与三个按钮在同一行，空闲无说明，混音默认收起且可展开',()=>withPanel(async(page,el)=>{
 await el('orb').tap();
 assert.equal(await el('playInfo').isVisible(),false);
 assert.doesNotMatch(await el('player').textContent(),/等你翻开故事|随正文播放纯音乐|尚未开始|实时调节/);
 const fold=el('mixer').locator(':scope > summary');
 for(const id of ['narratorVolume','dialogueVolume','music','ambient','fx'])assert.equal(await el(id).inputValue(),'85');
 for(const width of [320,375,430]){
   await page.setViewportSize({width,height:780});
   const boxes=await Promise.all(['disc','redo','play','stop'].map(id=>el(id).boundingBox()));
   const mid=b=>b.y+b.height/2;
   for(let i=1;i<boxes.length;i++){
     assert.ok(boxes[i].x>boxes[i-1].x+boxes[i-1].width);
     assert.ok(Math.abs(mid(boxes[i])-mid(boxes[0]))<1);
   }
   assert.ok(await el('pages').evaluate(v=>v.scrollWidth<=v.clientWidth));
   assert.equal(await el('master').isVisible(),false);
   await fold.tap();
   for(const id of ['master','narratorVolume','dialogueVolume','music','ambient','fx'])assert.ok(await el(id).isVisible());
   await fold.tap();
   assert.equal(await el('master').isVisible(),false);
 }
 await el('play').tap();await page.waitForFunction(()=>GujiGramophone.getProgress().state==='playing');
 await el('orb').tap();await el('play').tap();
 assert.ok(await el('playInfo').isVisible());assert.equal(await el('time').textContent(),'已暂停');
 assert.match(await el('pos').textContent(),/楼 · 第 1 段 · \d+\/\d+ 字/);
 await el('stop').tap();assert.equal(await el('playInfo').isVisible(),false);
}));

test('持续环境音和配乐在离场时才开始淡出，打断淡入也不跳变',()=>withPanel(async page=>{
 const samples=await page.evaluate(async()=>{
   const {Player}=await import('/player.js');
   const rate=48000,ac=new OfflineAudioContext(2,rate*5,rate);
   const p=new Player({ambientIn:.5,ambientOut:2,musicIn:4,musicOut:1},null,()=>{});
   const out=ac.createChannelMerger(2);out.connect(ac.destination);
   const buffer=ac.createBuffer(1,rate,rate);buffer.getChannelData(0).fill(1);
   p.ac=ac;
   for(const [i,kind] of ['ambient','music'].entries()){
     const bus=p.buses[kind]=ac.createGain();bus.connect(out,0,i);
     p.clips.set(kind,{buffer,scale:1,offset:0});
     p.cues.push({kind,id:kind,at:0,until:2});
   }
   p.syncLoops();
   const edge=ac.suspend(2),done=ac.startRendering();
   await edge;p.syncLoops(2);await ac.resume();
   const audio=await done;
   return [0,1].map(ch=>[.25,1.98,2.1,2.5,3,3.5,3.9,4.1].map(t=>audio.getChannelData(ch)[Math.round(t*rate)]));
 });
 const expected=[[.5,1,.993,.844,.5,.156,.007,0],[.0625,.495,.45,.25,0,0,0,0]];
 samples.forEach((row,i)=>row.forEach((v,j)=>assert.ok(Math.abs(v-expected[i][j])<.012,JSON.stringify(samples))));
}));

test('楼尾环境音按最新秒数收尾，双层同步淡至静音',()=>withPanel(async page=>{
 const result=await page.evaluate(async()=>{
   const {Player}=await import('/player.js');
   const rate=48000,ac=new OfflineAudioContext(1,rate*9,rate);
   const p=new Player({speed:60,ambientIn:1,ambientOut:1},null,()=>{});
   const buffer=ac.createBuffer(1,rate*9,rate);buffer.getChannelData(0).fill(.5);
   p.ac=ac;p.buses.ambient=ac.destination;
   p.cues=[1,2].map(layer=>({id:'rain',at:0,kind:'ambient',layer}));
   p.clips.set('rain',{buffer,scale:1,offset:0});
   p.book={total:6};p.begin();clearInterval(p.timer);
   const edge=ac.suspend(6),done=ac.startRendering();
   await edge;p.cfg.ambientOut=2.5;p.tick();await ac.resume();
   const wave=(await done).getChannelData(0);
   return [5.98,6.05,7.25,8.25,8.45,8.55].map(t=>wave[Math.round(t*rate)]);
 });
 const [before,start,mid,tail,last,after]=result;
 assert.ok(before>.99&&start>.99&&Math.abs(mid-.5)<.005);
 assert.ok(tail>.02&&tail<.04&&last>0&&last<.003);
 assert.equal(after,0);
}));

test('同一段正常人声在音色试听、正文和原声重播都保留原音量',()=>withPanel(async(page,el)=>{
 const clip=()=>{
   const b=wav();
   for(let i=44;i<b.length;i+=2)b.writeInt16LE(b.readInt16LE(i)*3,i);
   return b;
 };
 const {voices}=await startVoiceSession(page,el,{initial:false,auto:false,clip});
 await page.evaluate(()=>{
   const connect=AudioNode.prototype.connect;
   AudioNode.prototype.connect=function(dest,...args){
     if(dest===this.context.destination){
       const meter=this.context.createAnalyser();meter.fftSize=2048;connect.call(this,meter);
       const data=new Float32Array(meter.fftSize);
       // Compare steady output, after both the analyser window and the
       // initial gain ramp. The 1 s test clip is constant throughout.
       let onset;
       window.readVoice=()=>{
         meter.getFloatTimeDomainData(data);
         const level=Math.sqrt(data.reduce((sum,x)=>sum+x*x,0)/data.length);
         if(level>0)onset??=meter.context.currentTime;
         return meter.context.currentTime-onset>=Math.max(.25,data.length/meter.context.sampleRate)?level:0;
       };
     }
     return connect.call(this,dest,...args);
   };
 });
 await el('orb').tap();
 const tab=id=>page.locator('[data-tab='+id+']').tap();
 await tab('player');await el('mixer').locator(':scope > summary').tap();
 for(const id of ['master','narratorVolume','dialogueVolume']){
   await el(id).fill('100');await el(id).dispatchEvent('change');
 }
 await tab('voices');await el('dialogueListen').tap();
 await page.waitForFunction(()=>window.readVoice?.()>.25);
 const preview=await page.evaluate(()=>readVoice());
 await el('voiceStop').tap();
 for(const count of [4,7]){
   await tab('player');await el('play').tap();
   await page.waitForFunction(()=>GujiGramophone.getProgress().state==='playing');
   await page.waitForFunction(v=>Math.abs(readVoice()-v)<.01,preview);
   await page.waitForFunction(n=>played.length===n&&GujiGramophone.getProgress().state==='ended',count,{timeout:8500});
   if(count===4)await el('orb').tap();
 }
 assert.equal(voices.length,4);
}));

test('随读中拖动环境音和总音量直接改变输出，松手也同步且不重播',()=>withPanel(async(page,el)=>{
 await page.evaluate(()=>{
   const connect=AudioNode.prototype.connect;
   AudioNode.prototype.connect=function(dest,...args){
     if(dest===this.context.destination){
       const meter=this.context.createAnalyser();meter.fftSize=512;connect.call(this,meter);
       const data=new Float32Array(meter.fftSize);
       window.rms=()=>{
         meter.getFloatTimeDomainData(data);
         return Math.sqrt(data.reduce((sum,x)=>sum+x*x,0)/data.length);
       };
     }
     return connect.call(this,dest,...args);
   };
 });
 await el('orb').tap();await page.locator('[data-tab=sounds]').tap();
 const items=[{name:'窗外雨声',kind:'ambient',url:'https://guji.test/audio/rain.mp3'}];
 await el('packInput').setInputFiles({name:'雨声.json',mimeType:'application/json',
   buffer:Buffer.from(JSON.stringify({format:'guji-library-1',items}))});
 await el('packLink').tap();await el('libraryCount').filter({hasText:'共 1 条'}).waitFor();
 await page.locator('[data-tab=player]').tap();await el('play').tap();
 await page.waitForFunction(()=>window.rms?.()>.08);
 await el('orb').tap();await el('mixer').locator(':scope > summary').tap();
 const set=(id,v,event='input')=>el(id).evaluate((input,[value,type])=>{
   input.value=value;input.dispatchEvent(new Event(type,{bubbles:true}));
 },[v,event]);
 await set('ambient',0);
 await page.waitForFunction(()=>rms()<.0001);
 await set('ambient',100);
 await page.waitForFunction(()=>rms()>.08);
 await set('master',0,'change');
 await page.waitForFunction(()=>rms()<.0001);
 await set('master',100);
 await page.waitForFunction(()=>rms()>.08);
 assert.equal(await page.evaluate(()=>played.length),1);
}));

test('旧配音音量同时迁入两路，独立滑杆和淡入淡出刷新后保留',()=>withPanel(async(page,el)=>{
 await page.evaluate(()=>{
   const cfg=JSON.parse(localStorage.preferences);
   delete cfg.narratorVolume;delete cfg.dialogueVolume;
   localStorage.preferences=JSON.stringify(cfg);
   localStorage.setItem('gujiAudio.voice.'+cfg.scope+'.settings',JSON.stringify({volume:43}));
 });
 await page.reload();await el('orb').tap();
 for(const role of ['narrator','dialogue'])assert.equal(await el(role+'Volume').inputValue(),'43');
 await el('mixer').locator(':scope > summary').tap();
 for(const [key,value] of [['narratorVolume','23'],['dialogueVolume','79']]){
   await el(key).fill(value);await el(key).dispatchEvent('change');
 }
 await el('mixer').getByText('淡入与淡出',{exact:true}).tap();
 await el('fadenarratorIn').fill('0.04');await el('fadenarratorIn').blur();
 await el('fadedialogueOut').fill('0.08');await el('fadedialogueOut').blur();
 await page.reload();await el('orb').tap();
 for(const [id,value] of [['narratorVolume','23'],['dialogueVolume','79'],['fadenarratorIn','0.04'],['fadedialogueOut','0.08']]){
   assert.equal(await el(id).inputValue(),value);
 }
}));

test('搜索结果可另存选段且不重复下载，整段收录不会误存为剪辑',()=>withPanel(async(page,el)=>{
 const headers={'access-control-allow-origin':'*'};
 let downloads=0;
 await page.route('https://api.openverse.org/**',r=>r.fulfill({headers,json:{results:[
   {id:'bell',title:'Door bell',url:'https://cdn.freesound.org/bell.wav',duration:1000,license:'cc0'}]}}));
 await page.route('https://cdn.freesound.org/**',r=>{downloads++;return r.fulfill({headers,contentType:'audio/wav',body:wav()})});
 await page.evaluate(()=>GujiGramophone.open());await page.locator('[data-tab=sounds]').tap();
 await el('kind').selectOption('fx');await el('query').fill('bell');await el('search').tap();
 const found=el('found'),cut=found.getByText('剪辑收录'),box=found.locator('.cut-editor');
 await found.getByText('试听',{exact:true}).tap();await page.waitForFunction(()=>played.length===1);
 await cut.tap();await box.locator('[type=number]').last().fill('0.6');
 await box.locator('[data-save]').tap();
 await el('libraryCount').filter({hasText:'共 1 条'}).waitFor();
 await el('mine').getByText('试听',{exact:true}).tap();
 await page.waitForFunction(()=>played.length===2);
 await found.getByText('收录',{exact:true}).tap();await el('libraryCount').filter({hasText:'共 2 条'}).waitFor();
 assert.equal(downloads,1);
 await el('mine').locator('.library-item').filter({hasText:'1 秒'}).getByText('试听',{exact:true}).tap();
 await page.waitForFunction(()=>played.length===3);
 assert.deepEqual(await page.evaluate(()=>played.map(d=>Math.round(d*1000))),[1000,600,1000]);
}));

test('四页使用系统字体且不下载字库，展开配音、素材库、设置后窄屏仍无横向滚动',()=>withPanel(async(page,el)=>{
 await page.setViewportSize({width:320,height:710});
 await el('orb').tap();
 for(const tab of ['player','voices','sounds','settings']){
   await page.locator('[data-tab='+tab+']').tap();
   const layout=await el(tab).evaluate(async article=>{
     for(const node of article.querySelectorAll('details'))node.open=true;
     await document.fonts.ready;
     const family=getComputedStyle(article).fontFamily;
     return {
       same:family.startsWith('system-ui')&&[...article.querySelectorAll('input,select,textarea,button,summary,small,label,h3,pre')].every(v=>getComputedStyle(v).fontFamily===family),
       cards:[...article.querySelectorAll(':scope > .card')].every(v=>getComputedStyle(v).borderLeftWidth==='1px'),
       flat:[...article.querySelectorAll('.cluster,.subfold,.voice-row,.voice-tabs')].every(v=>{
         const css=getComputedStyle(v);
         return css.borderLeftWidth==='0px'&&css.borderRightWidth==='0px'&&css.borderRadius==='0px';
       }),
       fit:article.scrollWidth<=article.clientWidth,
     };
   });
   assert.ok(layout.same&&layout.cards&&layout.flat&&layout.fit,tab+' '+JSON.stringify(layout));
 }
 assert.equal(await page.evaluate(()=>document.fonts.size),0);
}));

test('放大配音提示词单独保存，取消和返回保留原草稿，窄屏键盘高度仍可操作',()=>withPanel(async(page,el)=>{
 const open=async()=>{await el('orb').tap();await page.locator('[data-tab=settings]').tap()};
 await open();
 assert.equal(await el('site').getAttribute('aria-label'),'副 API 站点');
 assert.equal(await el('site').evaluate(v=>v.closest('label')===null),true);
 assert.equal(await el('settings').locator('label[for=rules]').textContent(),'配音提示词');
 const original=await el('rules').inputValue();
 await el('rules').fill('尚未保存的草稿');
 const more=el('expandRules'),draft=el('rulesDraft');
 await more.tap();
 assert.equal(await el('editorTitle').textContent(),'配音提示词');
 assert.equal(await draft.inputValue(),'尚未保存的草稿');
 await draft.fill('不要保存');await el('editorCancel').tap();
 assert.equal(await el('rules').inputValue(),'尚未保存的草稿');
 await more.tap();await page.keyboard.press('Escape');
 await el('editor').waitFor({state:'hidden'});assert.ok(await el('main').isVisible());
 await more.tap();
 await page.setViewportSize({width:320,height:345});
 await draft.fill('只在场景需要时配乐。\n保留环境音。');
 const save=await el('editorSave').boundingBox();
 assert.ok(save.y>=0&&save.y+save.height<=345);
 await el('editorSave').tap();await el('editor').waitFor({state:'hidden'});
 assert.equal(await el('rules').inputValue(),'只在场景需要时配乐。\n保留环境音。');
 await page.reload();await open();
 assert.equal(await el('rules').inputValue(),'只在场景需要时配乐。\n保留环境音。');
 await more.tap();await draft.fill('');await el('editorSave').tap();
 assert.equal(await el('rules').inputValue(),original);
}));

test('配音改稿只在重新提取时合成，普通重播仍用原声，聊天原文和高亮字位不变',()=>withPanel(async(page,el)=>{
 const {voices,plans}=await startVoiceSession(page,el,{auto:false});
 const original=await page.locator('.mes_text').textContent();
 await el('orb').tap();await el('expandQueue').tap();
 const inputs=el('editorBody').locator('textarea');
 assert.equal(await inputs.count(),3);
 assert.equal(await inputs.nth(1).inputValue(),'第一句。');
 await inputs.nth(1).fill('未保存');await el('editorClose').tap();
 await el('expandQueue').tap();
 assert.equal(await inputs.nth(1).inputValue(),'第一句。');
 await inputs.nth(0).fill('天已经亮了。');await inputs.nth(1).fill('');
 await el('editorSave').tap();assert.ok(await el('editorError').isVisible());
 await inputs.nth(1).fill('早上好！');await el('editorSave').tap();
 await el('editor').waitFor({state:'hidden'});
 assert.equal(voices.length,3);assert.equal(plans.length,1);
 assert.match(await el('notice').textContent(),/改稿已保存.*重新提取/);
 assert.match(await el('speechList').textContent(),/第 1–4 字.*\s+天亮了。.*叶申.*第 5–10 字.*\s+第一句。/);
 assert.equal(await page.locator('.mes_text').textContent(),original);
 assert.equal(await page.evaluate(()=>SillyTavern.getContext().chat[0].mes),original);
 await el('redo').tap();await page.waitForFunction(()=>started.length>3);
 assert.equal(voices.length,3);
 assert.equal(plans.length,1);
 await el('orb').tap();await el('expandQueue').tap();
 assert.equal(await inputs.nth(1).inputValue(),'早上好！');
 await el('editorClose').tap();await el('fresh').tap();await page.waitForFunction(()=>started.length>6);
 assert.equal(plans.length,2);assert.deepEqual(voices.slice(3),[['茉莉','天已经亮了。'],['白桦','早上好！'],['苏打','还有一句。']]);
 assert.match(await el('speechList').textContent(),/天已经亮了。.*早上好！/s);
 // A second re-extraction (e.g. after changing a voice) must not undo the edit.
 await el('orb').tap();await el('fresh').tap();await page.waitForFunction(()=>started.length>9);
 assert.deepEqual(voices.slice(6),voices.slice(3,6));
 await el('orb').tap();await el('expandQueue').tap();
 await el('editorBody').getByText('恢复原句',{exact:true}).first().tap();
 await el('editorSave').tap();await el('editor').waitFor({state:'hidden'});
 await el('fresh').tap();await page.waitForFunction(()=>started.length>12);
 assert.deepEqual(voices.slice(9),[['茉莉','天亮了。'],['白桦','早上好！'],['苏打','还有一句。']]);
}));

test('本轮声音去掉单条音量后仍能调整联网搜索词，旧草稿不会写入新楼',()=>withPanel(async(page,el)=>{
 await startVoiceSession(page,el,{initial:false,auto:false});
 let requests=0;
 await page.route('https://relay.test/**',r=>{
   if(r.request().method()==='OPTIONS')return r.fallback();
   requests++;
   const cues=[{line:1,kind:'ambient',id:'net',query:'night rain',gain:.8},{line:1,kind:'ambient',word:'停了',id:'stop'}];
   return r.fulfill({headers:{'access-control-allow-origin':'*'},json:{content:JSON.stringify({cues})}});
 });
 await page.route('https://api.openverse.org/**',r=>r.fulfill({headers:{'access-control-allow-origin':'*'},json:{results:[]}}));
 await el('orb').tap();await page.locator('[data-tab=settings]').tap();await el('net').check();await el('save').tap();
 await page.locator('[data-tab=player]').tap();await el('close').tap();
 await page.evaluate(()=>reply('雨声停了。'));
 await menuAction(page,el,'menuStart',1);await page.waitForFunction(()=>started.length>0);
 await el('orb').tap();await el('expandQueue').tap();
 const body=el('editorBody'),term=body.locator('input[aria-label="环境音英文搜索词"]'),levels=body.locator('input[type=range]');
 assert.equal(await levels.count(),0);
 await term.fill('light drizzle');await el('editorSave').tap();
 await el('editor').waitFor({state:'hidden'});
 await el('redo').tap();await page.waitForFunction(()=>started.length>1);
 assert.equal(requests,1);assert.match(await el('list').textContent(),/light drizzle.*第 1–2 字/);
 await el('orb').tap();await el('expandQueue').tap();
 assert.equal(await levels.count(),0);assert.equal(await term.inputValue(),'light drizzle');
 await term.fill('old floor');
 await page.evaluate(()=>{SillyTavern.getContext().chat[1].mes='新的正文';hooks.MESSAGE_UPDATED(1)});
 await el('editorSave').tap();assert.match(await el('editorError').textContent(),/楼层或声音已变化/);
 await el('editorCancel').tap();assert.doesNotMatch(await el('list').textContent(),/old floor/);
}));

test('大清单短编号只用于副 API，刷新仍沿用原素材、配音提示词和已缓存的楼层方案',()=>withPanel(async(page,el)=>{
 const calls=[],headers={'access-control-allow-origin':'*'};
 await page.route('https://relay.test/**',r=>{
   const req=r.request();
   if(req.method()==='OPTIONS')return r.fulfill({status:204,headers:{...headers,'access-control-allow-methods':'GET, POST','access-control-allow-headers':req.headers()['access-control-request-headers']}});
   const [sys,data]=req.postDataJSON().messages;
   const {available}=JSON.parse(data.content);
   const ids=Object.entries(available.find(g=>g.kind==='ambient').items);
   calls.push({sys:sys.content,ids});
   const id=ids.find(([,name])=>name==='窗外雨声')[0];
   const content=JSON.stringify({cues:[{kind:'ambient',line:1,word:'窗外',id}]});
   return r.fulfill({headers,json:{usage:{prompt_tokens:1832},choices:[{message:{content}}]}});
 });
 const tab=name=>page.locator('[data-tab='+name+']').tap();
 const items=Array.from({length:14},(_,i)=>({kind:'ambient',name:i===9?'窗外雨声':'海浪'+i,url:'https://guji.test/audio/'+i+'.wav'}));
 await el('orb').tap();await tab('sounds');
 await el('packInput').setInputFiles({name:'环境音.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({format:'guji-library-1',items}))});
 await el('packLink').tap();await el('packStatus').filter({hasText:'新增 14'}).waitFor();
 await tab('settings');await el('ai').check();await el('site').selectOption('manual');
 await el('base').fill('https://relay.test/v1');await el('model').fill('test-model');
 const rules='保留这句自定义配音要求。';
 await el('rules').fill(rules);await el('save').tap();
 for(let i=0;i<2;i++){
   if(i){await page.reload();await el('orb').tap()}
   await tab('player');await el('play').tap();
   await page.waitForFunction(()=>played.length>0);
   await el('orb').tap();
   assert.match(await el('list').textContent(),/窗外雨声/);
   if(!i)assert.match(await el('logs').textContent(),/副 API 输入 1832 tokens.*14 条/);
   assert.equal(await el('rules').inputValue(),rules);
   assert.equal(await el('model').inputValue(),'test-model');
   assert.equal(calls.length,1);
 }
 assert.equal(calls[0].ids.length,14);
 assert.equal(calls[0].sys.split(rules).length,2);
}));

test('本轮声音替换同类素材，刷新仍用新素材，素材库条目保持原样',()=>withPanel(async(page,el)=>{
 await el('orb').tap();await page.locator('[data-tab=sounds]').tap();
 const content='SFX_敲门=https://guji.test/audio/knock.mp3\nSFX_风铃=https://guji.test/audio/bell.mp3';
 await el('packInput').setInputFiles({name:'声音.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({content}))});
 await el('packLink').tap();await el('packStatus').filter({hasText:'新增 2'}).waitFor();
 const play=async()=>{
   await page.locator('[data-tab=player]').tap();await el('play').tap();
   await page.waitForFunction(()=>GujiGramophone.getProgress().state==='playing');await el('orb').tap();
 };
 await play();assert.match(await el('list').textContent(),/敲门/);
 await el('expandQueue').tap();
 const source=el('editorBody').getByLabel('动作音素材').first();
 await source.focus();
 const bell=await source.locator('option').filter({hasText:'风铃'}).getAttribute('value');
 await source.selectOption(bell);
 await el('editorSave').tap();await el('editor').waitFor({state:'hidden'});
 await page.reload();await el('orb').tap();await play();
 assert.match(await el('list').textContent(),/风铃/);
 await page.locator('[data-tab=sounds]').tap();
 assert.match(await el('libraryCount').textContent(),/共 2 条/);
}));

test('扩展入口与咕叽系列统一，展示版本、图标圆底，键盘也能打开',()=>withPanel(async(page,el)=>{
 const entry=page.locator('#extensions_settings2 > .guji-entry > .inline-drawer > #guji-gramophone-open');
 const {version}=createRequire(import.meta.url)('../manifest.json');
 assert.equal(await entry.locator('small').textContent(),'v'+version);
 assert.equal((await entry.boundingBox()).height,48);
 const mark=entry.locator('.radio-mark');
 assert.equal((await mark.boundingBox()).width,42);
 assert.equal(await mark.evaluate(v=>getComputedStyle(v).borderRadius),'50%');
 for(const key of ['Enter','Space']){
   await entry.press(key);await el('layer').waitFor({state:'visible'});
   await el('close').tap();await el('layer').waitFor({state:'hidden'});
 }
}));

test('混音与其他页签统一标题配色，窄屏角色名与音色分行，匹配规则在同一卡片内分行',()=>withPanel(async(page,el)=>{
 await page.setViewportSize({width:320,height:720});
 await page.evaluate(()=>{SillyTavern.getContext().name2='超长的角色名字'.repeat(4)});
 await el('orb').tap();
 for(const night of [false,true]){
   if(night)await el('theme').tap();
   let heading;
   for(const tab of ['settings','sounds','voices']){
     await page.locator('[data-tab='+tab+']').tap();
     const heads=await el(tab).evaluate(v=>[...v.querySelectorAll(':scope > .card > :is(.section-head,summary)')].map(h=>{
       const css=getComputedStyle(h),icon=getComputedStyle(h.querySelector('svg'));
       return {background:css.backgroundImage,ink:css.color,icon:icon.color,edge:getComputedStyle(h.parentElement).borderColor,size:parseFloat(css.fontSize)};
     }));
     assert.ok(heads.length>0&&heads.every(h=>h.size<=14),tab);
     heading??=heads[0];
     for(const head of heads)assert.deepEqual(head,heading,tab);
   }
   assert.match(heading.background,/radial-gradient/);
   assert.match(heading.background,/linear-gradient/);
   assert.notEqual(heading.icon,heading.ink);
   assert.equal(await el('mixer').locator(':scope > summary').evaluate(v=>getComputedStyle(v).backgroundImage),heading.background);
   assert.equal(await el('queue').locator('.queue-head').evaluate(v=>getComputedStyle(v).backgroundImage),heading.background);
   const arrow=await el('mixer').locator('summary').first().evaluate(v=>getComputedStyle(v,'::after').color);
   assert.equal(await el('fresh').locator('svg').evaluate(v=>getComputedStyle(v).color),arrow);
   assert.ok(await el('fresh').evaluate(v=>{
     const s=getComputedStyle(v);
     return s.borderTopWidth==='0px'&&s.backgroundColor==='rgba(0, 0, 0, 0)'&&s.boxShadow==='none';
   }));
   const colors=id=>el(id).evaluate(v=>[getComputedStyle(v).backgroundColor,getComputedStyle(v).color]);
   assert.deepEqual(await colors('voiceStop'),await colors('quiet'));
   assert.deepEqual(await colors('narratorListen'),await colors('apiTest'));
 }
 await el('voiceCatalog').selectOption('白桦');await el('addCast').tap();
 assert.equal(await el('castCount').textContent(),'1 个音色');
 assert.equal(await el('castList').locator('label input').count(),2);
 const name=await el('castScope').boundingBox(),top=await el('castCard').locator('h3').boundingBox();
 assert.ok(name.y>=top.y+top.height&&name.y+name.height<=(await el('castList').boundingBox()).y);
 assert.ok(name.x<top.x+top.width/3);
 assert.ok(await el('castRules').evaluate(v=>v.closest('.card').id==='castCard'));
 assert.equal(await el('castCard').locator('.section-head').count(),1);
 assert.ok(await el('pages').evaluate(v=>v.scrollWidth<=v.clientWidth));
}));

test('旁白关闭、台词选 Fish Audio 时按行分隔，切换接口保留音色归属',()=>withPanel(async(page,el)=>{
 await page.setViewportSize({width:320,height:720});
 await el('orb').tap();await page.locator('[data-tab=voices]').tap();
 await el('narratorVoice').selectOption('白桦');
 assert.equal(await el('narratorVoice').inputValue(),'白桦');
 await el('narratorService').selectOption('');
 await el('dialogueService').selectOption('fish');
 assert.ok(await el('narratorControls').isHidden());
 assert.equal(await el('dialogueControls').count(),0);
 assert.ok(await el('narratorListen').isDisabled());
 const rows=el('voices').locator('.card > .voice-row');
 assert.equal(await rows.count(),2);
 assert.equal(await rows.nth(1).evaluate(v=>getComputedStyle(v).borderTopWidth),'1px');
 assert.equal(await rows.nth(1).locator('select').count(),1);
 assert.equal(await el('dialogueVoice').count(),0);
 assert.ok(await el('settings').locator('.cluster + .field-group').first().evaluate(v=>getComputedStyle(v).borderTopWidth==='1px'));
 for(const site of ['fish','doubao','mimo']){
   const button=page.locator('[data-voice-site='+site+']');
   await button.tap();
   assert.equal(await button.getAttribute('aria-pressed'),'true');
   assert.equal(await el('voiceFilters').isVisible(),site==='fish');
   assert.equal(await el('voiceApp').isVisible(),site==='doubao');
   assert.ok(await el('voiceRouteNote').isHidden());
   await el('voiceRoute').selectOption('proxy');assert.ok(await el('voiceRouteNote').isVisible());
   await el('voiceRoute').selectOption('direct');
   assert.equal(await button.evaluate(v=>getComputedStyle(v,'::after').height),'3px');
   assert.equal(await el('dialogueService').inputValue(),'fish');
   assert.equal(await el('narratorService').inputValue(),'');
   assert.ok(await el('pages').evaluate(v=>v.scrollWidth<=v.clientWidth));
 }
}));

test('跨卡按规则切换旁白，试听和实际合成一致，关闭优先，原默认音色不串写',()=>withPanel(async(page,el)=>{
 const calls=[],headers={'access-control-allow-origin':'*'};
 await page.route(/^https:\/\/(?:api\.xiaomimimo\.com|openspeech\.bytedance\.com)\//,r=>{
   const req=r.request();
   if(req.method()==='OPTIONS')return r.fulfill({status:204,headers:{...headers,'access-control-allow-methods':'GET, POST','access-control-allow-headers':req.headers()['access-control-request-headers']}});
   const body=req.postDataJSON();
   calls.push([body.req_params?.speaker||body.audio.voice,body.req_params?.text||body.messages[0].content]);
   return r.fulfill({headers,contentType:'audio/wav',body:wav()});
 });
 const setCard=id=>page.evaluate(id=>{
   const c=SillyTavern.getContext(),t='已经天黑了。';
   c.characters=[{avatar:'one.png',name:'甲'},{avatar:'two.png',name:'乙'}];c.characterId=id;
   c.chat[0].mes=t;document.querySelector('.mes_text').textContent=t;hooks.CHAT_CHANGED();
 },id);
 const tab=name=>page.locator('[data-tab='+name+']').tap();
 const open=async()=>{await el('orb').tap();await tab('voices')};
 const voice=el('narratorVoice'),service=el('narratorService'),db='zh_male_m191_uranus_bigtts';
 const verify=async(provider,id)=>{
   assert.equal(await service.inputValue(),provider);assert.equal(await voice.inputValue(),id);
 };
 await setCard(0);await open();
 await el('voiceOn').check();await el('voiceKey').fill('demo-xiaomi');
 await voice.selectOption('苏打');await el('dialogueService').selectOption('');
 await page.locator('[data-voice-site=doubao]').tap();await el('voiceKey').fill('demo-db');
 await el('voiceCatalog').selectOption(db);await el('addCast').tap();
 await el('castRules').fill('旁白用云舟。');await el('saveCast').tap();
 await verify('doubao',db);
 await el('doubaoModel').selectOption('doubao-seed-tts-3.0');await verify('mimo','苏打');
 await el('doubaoModel').selectOption('seed-tts-2.0');await verify('doubao',db);
 await el('voiceLine').fill('试听旁白');await el('narratorListen').tap();
 await page.waitForFunction(()=>played.length===1);await el('voiceStop').tap();
 await tab('player');await el('play').tap();await page.waitForFunction(()=>played.length===2);
 assert.deepEqual(calls,[[db,'试听旁白'],[db,'已经天黑了。']]);
 await setCard(1);await open();await verify('mimo','苏打');
 await page.locator('[data-voice-site=mimo]').tap();
 await el('voiceCatalog').selectOption('白桦');await el('addCast').tap();
 await el('castList').locator('input').first().fill('旁白');await verify('mimo','白桦');
 await page.reload();await setCard(0);await open();await verify('doubao',db);
 await setCard(1);await verify('mimo','白桦');
 await tab('player');await el('play').tap();await page.waitForFunction(()=>played.length===1);
 assert.deepEqual(calls.at(-1),['白桦','已经天黑了。']);
 await open();await service.selectOption('');await setCard(0);assert.equal(await service.inputValue(),'');
 await tab('player');await el('play').tap();
 await page.waitForFunction(()=>GujiGramophone.getProgress().state==='playing');
 assert.equal(calls.length,3);
}));

test('按角色卡切换音色表，跨聊天沿用，换音色保留别名和特点，同名卡和群聊隔离',()=>withPanel(async(page,el)=>{
 await page.setViewportSize({width:320,height:710});
 const change=(id,chatId,signal=true,groupId=null)=>page.evaluate(({id,chatId,signal,groupId})=>{
   Object.assign(SillyTavern.getContext(),{characterId:id,chatId,groupId,
     characters:[{name:'同名',avatar:'a.png'},{name:'同名',avatar:'b.png'}],
     groups:[{id:'g',name:'同名群'}]});
   if(signal)hooks.CHAT_CHANGED();
 },{id,chatId,signal,groupId});
 const open=async()=>{await el('orb').tap();await page.locator('[data-tab=voices]').tap()};
 const row=el('castList').locator('.voice-row').first(),fields=row.locator('input'),voice=row.locator('select');
 const add=async(name,person)=>{
   await el('voiceCatalog').selectOption(name);await el('addCast').tap();
   await fields.first().fill(person);
 };
 const expectA=async()=>{
   assert.equal(await el('castCount').textContent(),'1 个音色');
   assert.equal(await voice.inputValue(),'zh_male_m191_uranus_bigtts');
   assert.match(await row.locator('.cast-voice small').textContent(),/豆包 2/);
   assert.equal(await fields.first().inputValue(),'林舟、阿舟');
   assert.equal(await fields.last().inputValue(),'平静温和');
   assert.equal(await el('castRules').inputValue(),'沿用别名');
 };
 await change(0,'first');await open();
 await add('白桦','林舟、阿舟');await fields.last().fill('平静温和');
 await el('castRules').fill('沿用别名');
 await voice.focus();await voice.selectOption('zh_male_m191_uranus_bigtts');
 await el('saveCast').tap();assert.match(await el('notice').textContent(),/已保存 · 同名/);
 await expectA();assert.ok(await el('pages').evaluate(v=>v.scrollWidth<=v.clientWidth));
 await change(0,'other');await expectA();
 await change(1,'first');assert.equal(await el('castCount').textContent(),'0 个音色');
 assert.equal(await el('castRules').inputValue(),'');
 await add('苏打','新人物');await el('castRules').fill('独立规则');
 await change(1,'room',true,'g');
 assert.equal(await el('castScope').textContent(),'同名群');assert.equal(await row.count(),0);
 await add('冰糖','群成员');
 await change(1,'second');assert.equal(await voice.inputValue(),'苏打');
 assert.equal(await el('castRules').inputValue(),'独立规则');
 await el('close').tap();await change(0,'first',false);
 await el('orb').tap();await expectA();
 await page.reload();await change(0,'third',false);await open();await expectA();
 await voice.focus();assert.equal(await voice.inputValue(),'zh_male_m191_uranus_bigtts');
 await change(1,'room',true,'g');assert.equal(await voice.inputValue(),'冰糖');
}));

test('角色匹配规则放大后可取消、保存、清空，刷新保留且换卡不串写',()=>withPanel(async(page,el)=>{
 const open=async()=>{await el('orb').tap();await page.locator('[data-tab=voices]').tap()};
 const change=id=>page.evaluate(id=>{SillyTavern.getContext().characterId=id;hooks.CHAT_CHANGED()},id);
 const rules=el('castRules'),more=el('expandCastRules'),draft=el('castRulesDraft');
 const text='阿宁用茉莉。\n其他人按语气分配。';
 await open();await rules.fill('原规则');
 await more.tap();assert.equal(await draft.inputValue(),'原规则');
 await draft.fill('临时修改');await el('editorCancel').tap();
 assert.equal(await rules.inputValue(),'原规则');
 await more.tap();await draft.fill(text);await el('editorSave').tap();
 assert.equal(await rules.inputValue(),text);
 await page.reload();await open();
 assert.equal(await rules.inputValue(),text);
 await more.tap();await draft.fill('不应写入新角色');
 await change(2);await el('editorSave').tap();
 assert.match(await el('editorError').textContent(),/角色或规则已变化/);
 await el('editorCancel').tap();assert.equal(await rules.inputValue(),'');
 await change(1);assert.equal(await rules.inputValue(),text);
 await more.tap();await draft.fill('');await el('editorSave').tap();
 await page.reload();await open();assert.equal(await rules.inputValue(),'');
}));

test('日常分组统一显示，兼容旧名搜索、编辑和分类开关',()=>withPanel(async(page,el)=>{
 await page.setViewportSize({width:320,height:710});
 const show=async()=>{await el('orb').tap();await page.locator('[data-tab=sounds]').tap()};
 await show();
 const items=[
   {name:'敲门',kind:'fx',group:'日常 · 音效列表',url:'https://guji.test/audio/knock.mp3'},
   {name:'门铃',kind:'fx',url:'https://guji.test/audio/bell.mp3'},
   {name:'雨声',kind:'ambient',url:'https://guji.test/audio/rain.mp3'},
   {name:'钢琴',kind:'music',url:'https://guji.test/audio/piano.mp3'}];
 await el('imports').locator('summary').tap();
 await el('packInput').setInputFiles({name:'日常.json',mimeType:'application/json',
   buffer:Buffer.from(JSON.stringify({format:'guji-library-1',items}))});
 await el('packItems').filter({hasText:'日常 · 环境音列表 · 1'}).waitFor();
 assert.match(await el('packItems').textContent(),/日常 · 动作音效列表 · 2/);
 await el('packLink').tap();await el('libraryCount').filter({hasText:'共 4 条'}).waitFor();
 const titles=el('mine').locator('.group-head button');
 const names=['日常 · 背景音乐列表 · 1','日常 · 动作音效列表 · 2','日常 · 环境音列表 · 1'];
 assert.deepEqual(await titles.allTextContents(),names);
 const toggle=el('mine').getByLabel('启用分类 日常 · 动作音效列表');
 await toggle.uncheck();await page.reload();await show();
 await el('libraryCount').filter({hasText:'共 4 条 · 启用 2 条'}).waitFor();
 assert.equal(await toggle.isChecked(),false);
 for(const [q,index] of [['日常环境音',2],['日常 · 环境音列表',2],['日常 · 音效列表',1],['日常动作音效列表',1]]){
   await el('localQuery').fill(q);assert.deepEqual(await titles.allTextContents(),[names[index]]);
 }
 await el('mine').locator('.library-item').filter({hasText:'敲门'}).getByText('编辑').tap();
 assert.equal(await el('mine').getByLabel('素材分组').inputValue(),'日常 · 动作音效列表');
 await el('mine').getByText('保存',{exact:true}).tap();
 await el('mine').locator('.sound-editor').waitFor({state:'hidden'});
 await el('localQuery').fill('');
 assert.deepEqual(await titles.allTextContents(),names);
 assert.equal(await toggle.isChecked(),false);
 assert.ok(await el('pages').evaluate(v=>v.scrollWidth<=v.clientWidth));
}));

test('亲密音效可单独检索，整段和剪辑都进亲密列表，切换搜索类型清空候选',()=>withPanel(async(page,el)=>{
 const headers={'access-control-allow-origin':'*'};
 let q;
 await page.route('https://api.openverse.org/**',r=>{
   q=new URL(r.request().url()).searchParams.get('q');
   return r.fulfill({headers,json:{results:[
     {id:'i',title:'Foley 03',tags:[{name:'intimacy'}],url:'https://cdn.freesound.org/x.wav',duration:1000,license:'cc0'},
     {id:'k',title:'Door knock',url:'https://cdn.freesound.org/y.wav',duration:1000}]}});
 });
 await page.route('https://cdn.freesound.org/**',r=>r.fulfill({headers,contentType:'audio/wav',body:wav()}));
 await el('orb').tap();await page.locator('[data-tab=sounds]').tap();
 await el('kind').selectOption({label:'亲密音效'});await el('query').fill('轻吻');await el('search').tap();
 const found=el('found'),box=found.locator('.cut-editor');
 await found.getByText('Foley 03').waitFor();
 assert.equal(q,'kiss');assert.doesNotMatch(await found.textContent(),/Door knock/);
 await found.getByText('剪辑收录').tap();await box.locator('[type=number]').last().fill('0.6');
 await box.locator('[data-save]').tap();await el('libraryCount').filter({hasText:'共 1 条'}).waitFor();
 await found.getByText('收录',{exact:true}).tap();await el('libraryCount').filter({hasText:'共 2 条'}).waitFor();
 await el('localQuery').fill('亲密音效');
 assert.equal(await el('mine').locator('.group-head button').textContent(),'亲密 · 音效列表 · 2');
 assert.equal(await el('mine').locator('.library-item').count(),2);
 await el('kind').selectOption('ambient');assert.equal(await found.textContent(),'');
}));

test('窄屏本轮声音标题同行分隔，双击随读与自动接播同卡，测试和保存并排',()=>withPanel(async(page,el)=>{
 await page.setViewportSize({width:320,height:710});await el('orb').tap();
 assert.equal(await el('fresh').textContent(),'');
 assert.equal(await el('fresh').locator('svg').count(),1);
 assert.equal(await el('fresh').getAttribute('aria-label'),'重新提取本轮声音');
 assert.equal(await el('player').locator('.mode').evaluate(v=>getComputedStyle(v).borderTopWidth),'1px');
 const title=el('queue').locator('h3');
 const [t,b]=await Promise.all([title.boundingBox(),el('fresh').boundingBox()]);
 assert.ok(t.x+t.width<b.x&&Math.abs(t.y+t.height/2-b.y-b.height/2)<1);
 assert.equal(await el('queue').locator('.queue-head').evaluate(v=>getComputedStyle(v).borderBottomWidth),'1px');
 await page.locator('[data-tab=settings]').tap();
 assert.ok(await el('doubleTap').evaluate(v=>v.closest('.card').contains(v.getRootNode().querySelector('#auto'))));
 const [left,right]=await Promise.all([el('testSound').boundingBox(),el('save').boundingBox()]);
 assert.ok(left.x+left.width<right.x&&left.y===right.y&&left.height===right.height&&Math.abs(left.width-right.width)<1);
}));

test('悬浮小鸡大小、数值与开关同排，滑动独立保存，精简说明不影响音色表编辑',()=>withPanel(async(page,el)=>{
 await el('orb').tap();await page.locator('[data-tab=settings]').tap();
 assert.doesNotMatch(await el('settings').textContent(),/正文生成后开始处理|播放时自动跟随高亮|点小鸡打开电台|开启后将可见正文|手填模型密钥|在本机记住|咕叽电台 0[.]/);
 assert.equal(await el('settings').locator('label[for=orbEnabled]').textContent(),'悬浮窗');
 const size=el('orbSize'),toggle=el('orbEnabled');
 for(const width of [320,367,430]){
   await page.setViewportSize({width,height:730});
   const cells=[el('settings').locator('label[for=orbEnabled]'),size,el('orbSizeOut'),toggle];
   const boxes=await Promise.all(cells.map(v=>v.boundingBox()));
   for(const [i,b] of boxes.entries()){
     assert.ok(Math.abs(b.y+b.height/2-boxes[0].y-boxes[0].height/2)<1);
     if(i)assert.ok(b.x>=boxes[i-1].x+boxes[i-1].width);
   }
   assert.ok(boxes[1].width>65);
 }
 await size.focus();await size.press('End');
 assert.equal(await el('orbSizeOut').textContent(),'56 px');
 assert.ok(await toggle.isChecked());
 assert.equal((await el('orb').boundingBox()).width,56);
 await page.reload();await el('orb').tap();await page.locator('[data-tab=settings]').tap();
 assert.equal(await size.inputValue(),'56');
 await el('settings').locator('label[for=orbEnabled]').tap();
 assert.equal(await toggle.isChecked(),false);
 assert.equal(await size.inputValue(),'56');
 await page.locator('[data-tab=voices]').tap();
 assert.doesNotMatch(await el('voices').textContent(),/未勾选时密钥|在上方选好音色/);
 assert.equal(await el('castHint').count(),0);assert.ok(await el('castRules').isVisible());
 await el('addCast').tap();assert.equal(await el('castList').locator('input').count(),2);
 await el('castList').getByText('移除').tap();assert.equal(await el('castCount').textContent(),'0 个音色');
}));

test('Fish 按规则分角，漏标不强制使用首项，个人列表和手填 ID 不进入自动选角',()=>withPanel(async(page,el)=>{
 const calls=[],plans=[],headers={'access-control-allow-origin':'*'};
 await page.route(/^https:\/\/(api\.fish\.audio|relay\.test)\//,r=>{
   const req=r.request(),url=new URL(req.url());
   if(req.method()==='OPTIONS')return r.fulfill({status:204,headers:{...headers,'access-control-allow-methods':'GET, POST','access-control-allow-headers':req.headers()['access-control-request-headers']||'*'}});
   if(req.method()==='GET'){
     const items=url.searchParams.has('self')?[{_id:'mine-id',title:'私人音色'}]:
       [{_id:'fish-a',title:'声线甲'},{_id:'fish-b',title:'声线乙'}];
     return r.fulfill({headers,json:{items,total:items.length}});
   }
   const body=req.postDataJSON();
   if(url.hostname==='relay.test'){
     const plan=JSON.parse(body.messages[1].content);plans.push(plan);
     const voices=(plan.cast?.speakers||[]).map((v,i)=>({line:1,quote:i+1,character:['甲','乙'][i],speaker:v.id}));
     return r.fulfill({headers,json:{choices:[{message:{content:JSON.stringify({cues:[],voices})}}]}});
   }
   calls.push([body.reference_id,body.text]);
   return r.fulfill({headers,contentType:'audio/wav',body:wav()});
 });
 await page.evaluate(()=>{
   const t='“第一句。”“第二句。”“漏标。”';
   SillyTavern.getContext().chat[0].mes=t;document.querySelector('.mes_text').textContent=t;
 });
 const tab=name=>page.locator('[data-tab='+name+']').tap();
 await el('orb').tap();await el('speed').fill('1200');await el('speed').blur();await tab('voices');
 await el('voiceOn').check();await el('narratorService').selectOption('');
 await el('dialogueService').selectOption('fish');await el('voiceKey').fill('test-fish');
 await el('voiceFetch').tap();await el('notice').filter({hasText:'已拉取 2'}).waitFor();
 await tab('settings');await el('ai').check();await el('site').selectOption('manual');
 await el('base').fill('https://relay.test/v1');await el('model').fill('test-model');await el('save').tap();
 await tab('player');await el('fresh').tap();
 await page.waitForFunction(()=>played.length===2&&GujiGramophone.getProgress().state==='ended');
 assert.deepEqual(calls,[['fish-a','第一句。'],['fish-b','第二句。']]);
 assert.deepEqual(plans[0].cast.speakers.map(v=>v.name),['声线甲','声线乙']);
 await el('orb').tap();await tab('voices');
 await el('voiceScope').selectOption('mine');await el('voiceFetch').tap();
 await el('notice').filter({hasText:'已拉取 1'}).waitFor();
 await el('voiceCatalog').selectOption('!custom');await el('catalogId').fill('private-backup');
 assert.ok(await el('addCast').isEnabled());
 await tab('player');await el('fresh').tap();
 await page.waitForFunction(()=>GujiGramophone.getProgress().state==='playing');
 assert.equal(plans.length,2);assert.equal(plans[1].cast,undefined);
 assert.equal(calls.length,2);
 assert.doesNotMatch(JSON.stringify(plans),/私人音色|private-backup|mine-id|fish-a|fish-b|test-fish/);
}));

test('接播等待时重提取只重做显示楼层，上一楼继续读且不重复合成',()=>withPanel(async(page,el)=>{
 const {voices,plans}=await startVoiceSession(page,el);
 const next='“下一楼的台词。”';
 await page.evaluate(t=>reply(t),next);
 await el('orb').tap();
 await el('notice').filter({hasText:'等待接播'}).waitFor();
 assert.match(await el('floorPlan').textContent(),/^1 楼/);
 await el('play').tap();
 assert.equal(await page.evaluate(()=>GujiGramophone.getProgress().state),'paused');
 const sent=page.waitForRequest(r=>r.method()==='POST'&&r.url().includes('relay.test'));
 await el('fresh').tap();
 assert.equal(JSON.parse((await sent).postDataJSON().messages[1].content).paragraphs[0].text,next);
 await el('notice').filter({hasText:'等待接播'}).waitFor();
 assert.equal(await page.evaluate(()=>GujiGramophone.getProgress().state),'paused');
 assert.equal(voices.length,3);
 await el('play').tap();
 await page.waitForFunction(()=>started.includes(1),null,{timeout:6500});
 assert.deepEqual(await page.evaluate(()=>started),[0,0,0,1]);
 assert.deepEqual(plans.slice(1).map(p=>p.paragraphs[0].text),[next,next]);
 assert.equal(voices.length,4);
}));

test('改稿后从正文菜单从头播放仍用旧录音，沿用本楼分角',()=>withPanel(async(page,el)=>{
 const {voices,plans}=await startVoiceSession(page,el,{auto:false});
 await page.waitForFunction(()=>started.length===3);
 await el('orb').tap();await el('play').tap();await el('expandQueue').tap();
 await el('editorBody').locator('textarea').first().fill('改好的旁白。');
 await el('editorSave').tap();await el('editor').waitFor({state:'hidden'});
 await el('close').tap();await menuAction(page,el,'menuStart');
 await page.waitForFunction(()=>started.length>=6);
 assert.equal(voices.length,3);assert.equal(await page.evaluate(()=>started.length),6);
 assert.equal(plans.length,1);
}));

test('已建音频通道导入静音偏好后，五路增益同步归零',()=>withPanel(async(page,el)=>{
 await page.evaluate(()=>{
   window.buses=[];
   const orig=AudioContext.prototype.createGain;
   AudioContext.prototype.createGain=function(...args){const bus=orig.apply(this,args);buses.push(bus);return bus};
 });
 await startVoiceSession(page,el,{auto:false});
 await el('orb').tap();await el('stop').tap();
 const levels=()=>page.evaluate(()=>buses.slice(1,6).map(b=>b.gain.value));
 assert.ok((await levels()).every(v=>v>0));
 await page.locator('[data-tab=settings]').tap();
 page.once('dialog',d=>d.accept());
 const buffer=Buffer.from(JSON.stringify({format:'guji-audio-1',settings:{master:0}}));
 await el('prefsFile').setInputFiles({name:'静音.json',mimeType:'application/json',buffer});
 await el('notice').filter({hasText:'已导入偏好'}).waitFor();
 assert.deepEqual(await levels(),[0,0,0,0,0]);
 await page.locator('[data-tab=player]').tap();await el('play').tap();
 await page.waitForFunction(()=>started.length>3);
 assert.equal(await el('master').inputValue(),'0');
 assert.deepEqual(await levels(),[0,0,0,0,0]);
}));

test('列表刷新后旧模型失效，真实提取与测试都必须等重新选择',()=>withPanel(async(page,el)=>{
 const {plans}=await startVoiceSession(page,el,{auto:false,initial:false});
 await page.route('https://relay.test/**',r=>r.request().method()==='GET'?
   r.fulfill({headers:{'access-control-allow-origin':'*'},json:{data:[{id:'new1'},{id:'new2'}]}}):r.fallback());
 await el('orb').tap();await page.locator('[data-tab=settings]').tap();
 await el('fetchModels').tap();await el('notice').filter({hasText:'已拉取 2'}).waitFor();
 assert.equal(await el('modelList').inputValue(),'');
 assert.equal(await page.evaluate(()=>SillyTavern.getContext().extensionSettings.gujiGramophone.model),'');
 await el('apiTest').tap();await el('notice').filter({hasText:'请先选好'}).waitFor();
 await page.locator('[data-tab=player]').tap();await el('play').tap();
 await el('notice').filter({hasText:'请先选择'}).waitFor({state:'attached'});
 assert.equal(plans.length,0);
 await el('orb').tap();await page.locator('[data-tab=settings]').tap();await el('modelList').selectOption('new2');
 await page.locator('[data-tab=player]').tap();
 const sent=page.waitForRequest(r=>r.method()==='POST'&&r.url().includes('relay.test'));
 await el('play').tap();assert.equal((await sent).postDataJSON().model,'new2');
 await page.waitForFunction(()=>started.length>0);
}));

test('手机端首区收紧，保留分隔线及按钮尺寸，不波及素材库',()=>withPanel(async(page,el)=>{
 await el('orb').tap();
 for(const width of [320,390]){
   await page.setViewportSize({width,height:805});
   for(const id of ['player','voices','settings','sounds']){
     await page.locator('[data-tab='+id+']').tap();
     const card=el(id).locator('.card').first();
     const height=(await card.boundingBox()).height;
     if(id==='sounds'){
       assert.equal(await card.evaluate(e=>getComputedStyle(e).rowGap),'10px');continue;
     }
     // One extra settings row for background playback, with the same compact spacing.
     assert.ok(height<=({player:195,voices:237,settings:211})[id],id+' '+height);
     const line=card.locator('.mode,.voice-row + .voice-row,.field-group').first();
     assert.deepEqual(await line.evaluate(e=>[getComputedStyle(e).paddingTop,getComputedStyle(e).borderTopWidth]),['6px','1px']);
     const control=el(({player:'play',voices:'narratorListen',settings:'doubleTap'})[id]);
     assert.ok((await control.boundingBox()).height>=({player:40,voices:34,settings:17})[id]);
   }
 }
}));

test('关闭旁白后跨段发言不多读一句，排除片段不会发到副 API',()=>withPanel(async(page,el)=>{
 const lines=[1,2].map(line=>({line,quote:1,speaker:'v1',character:'叶申'}));
 const {voices,plans}=await startVoiceSession(page,el,{initial:false,auto:false,lines});
 await page.evaluate(()=>{
   const t='“早安！\n“明天见！”她转身离开。\n夜色渐深。<状态>隐藏的内容</状态>';
   SillyTavern.getContext().chat[0].mes=t;document.querySelector('.mes_text').textContent=t;
 });
 await el('orb').tap();await el('speed').fill('1200');await el('speed').blur();
 await page.locator('[data-tab=voices]').tap();await el('narratorService').selectOption('');
 await page.locator('[data-tab=settings]').tap();
 await el('settings').locator('details').first().locator('summary').first().tap();
 await el('omitLines').fill('<状态>…</状态>');await el('save').tap();
 await page.locator('[data-tab=player]').tap();await el('play').tap();
 await page.waitForFunction(()=>GujiGramophone.getProgress().state==='ended',null,{timeout:7500});
 assert.deepEqual(plans[0].paragraphs.map(r=>r.text),['“早安！','“明天见！”她转身离开。','夜色渐深。']);
 assert.deepEqual(voices,[['白桦','早安！'],['白桦','明天见！']]);
}));

test('副 API 根据正文逐句给出自由语气，配音、显示、缓存重播使用相同指导',()=>withPanel(async(page,el)=>{
 await startVoiceSession(page,el,{initial:false,auto:false});
 const tones=['勉强笑着装出轻松，语速略快','突然压低声音，尾音带着一点哭腔'];
 const speech=[],prompts=[];
 await page.evaluate(()=>reply('叶申勉强挤出笑，话说到一半，声音却发起了颤。“我没事。再陪我一会儿，好吗？”'));
 await page.route(/^https:\/\/(?:api\.xiaomimimo\.com|relay\.test)\//,async r=>{
   const req=r.request(),headers={'access-control-allow-origin':'*'};
   if(req.method()==='OPTIONS')return r.fallback();
   const body=req.postDataJSON();
   if(req.url().includes('relay.test')){
     prompts.push(body.messages);
     const output={cues:[],voices:[{line:1,quote:1,character:'叶申',speaker:'v1',tone:'强装镇定',tones}]};
     return r.fulfill({headers,json:{choices:[{message:{content:JSON.stringify(output)}}]}});
   }
   speech.push(body.messages);
   return r.fulfill({headers,contentType:'audio/wav',body:wav()});
 });
 await menuAction(page,el,'menuStart',1);
 await page.waitForFunction(()=>started.length>=3);
 const prompt=prompts[0][0].content;
 assert.match(prompt,/每组对白.*tone/);assert.match(prompt,/正文.*动作.*语气/);
 assert.doesNotMatch(prompt,/选 1~3 个词|可选 平静、温柔/);
 assert.match(prompts[0][1].content,/勉强挤出笑/);
 assert.equal(speech[0].length,1);
 await el('orb').tap();
 for(const [i,text] of ['我没事。','再陪我一会儿，好吗？'].entries()){
   const messages=speech[i+1];
   assert.equal(messages[0].role,'user');assert.ok(messages[0].content.includes(tones[i]));
   assert.deepEqual(messages[1],{role:'assistant',content:text});
   assert.ok((await el('speechList').textContent()).includes(tones[i]));
 }
 await el('redo').tap();await page.waitForFunction(()=>started.length>=6);
 assert.equal(prompts.length,1);
 assert.equal(speech.length,3);
}));

test('Fish 手填音色无需拉取即可添加，别名与角色随卡保存，试听与正文只向 Fish 传真实 ID',()=>withPanel(async(page,el)=>{
 const plans=[],ids=[],id='1234567890abcdeffedcba0987654321',alias='松间';
 const tab=name=>page.locator('[data-tab='+name+']').tap();
 const swap=i=>page.evaluate(i=>{SillyTavern.getContext().characterId=i;hooks.CHAT_CHANGED()},i);
 const row=el('castList').locator('.voice-row').first();
 await page.route(/^https:\/\/(api\.fish\.audio|relay\.test)\//,r=>{
   const req=r.request(),headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET, POST','access-control-allow-headers':req.headers()['access-control-request-headers']||'authorization'};
   if(req.method()==='OPTIONS')return r.fulfill({status:204,headers});
   assert.equal(req.method(),'POST');
   const body=req.postDataJSON();
   if(req.url().includes('relay.test')){
     plans.push(JSON.parse(body.messages[1].content));
     const data={cues:[],voices:[{line:1,quote:1,character:'林舟',speaker:'v1'}]};
     return r.fulfill({headers,json:{choices:[{message:{content:JSON.stringify(data)}}]}});
   }
   ids.push(body.reference_id);
   return r.fulfill({headers,contentType:'audio/wav',body:wav()});
 });
 await page.setViewportSize({width:320,height:730});
 await el('orb').tap();await tab('voices');await el('narratorService').selectOption('');
 await el('dialogueService').selectOption('fish');await el('voiceOn').check();
 await el('voiceCatalog').selectOption('!custom');
 await el('catalogId').fill('   ');assert.ok(await el('addCast').isDisabled());
 await el('catalogId').fill('  '+id+'  ');
 assert.ok(await el('addCast').isEnabled());
 await el('catalogName').fill(alias);
 assert.ok(await el('voiceInterface').evaluate(e=>e.scrollWidth<=e.clientWidth));
 await el('addCast').tap();await row.locator('input').first().fill('林舟');
 await el('addCast').tap();assert.equal(await el('castCount').textContent(),'1 个音色');
 assert.equal(await row.locator('select').inputValue(),id);
 assert.equal(await row.locator('option:checked').textContent(),alias);
 await el('voiceKey').fill('fake-fish');
 await el('catalogListen').tap();await page.waitForFunction(()=>played.length===1);
 await el('voiceStop').tap();
 await swap(2);assert.equal(await el('castCount').textContent(),'0 个音色');
 await swap(1);assert.equal(await row.locator('input').first().inputValue(),'林舟');
 await page.reload();await el('orb').tap();await tab('voices');
 assert.equal(await row.locator('option:checked').textContent(),alias);
 await row.locator('.listen').tap();await page.waitForFunction(()=>played.length===1);await el('voiceStop').tap();
 await tab('settings');await el('ai').check();await el('site').selectOption('manual');
 await el('base').fill('https://relay.test/v1');await el('model').fill('test-model');await el('save').tap();
 await page.evaluate(()=>{
   const text='林舟说：“回来啦。”';document.querySelector('.mes_text').textContent=text;
   SillyTavern.getContext().chat[0].mes=text;
 });
 await tab('player');await el('speed').fill('1200');await el('speed').blur();
 await el('fresh').tap();await page.waitForFunction(()=>played.length===2);
 assert.deepEqual(ids,[id,id,id]);assert.equal(plans.length,1);
 assert.equal(plans[0].cast.speakers[0].name,alias);
 assert.ok(!JSON.stringify(plans).includes(id));assert.ok(!JSON.stringify(plans).includes('fake-fish'));
}));

test('Fish 中文筛选与名称匹配分组，未训练页仍能加载下一页，输入链接只提取 ID',()=>withPanel(async(page,el)=>{
 const requests=[];
 await page.route('https://api.fish.audio/**',r=>{
   const req=r.request(),headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization'};
   if(req.method()==='OPTIONS')return r.fulfill({status:204,headers});
   const params=new URL(req.url()).searchParams;
   requests.push(params);
   const first=params.get('page_number')==='1';
   const items=first?[{_id:'skip',state:'training'}]:[
     {_id:'misc',title:'其他'}, {_id:'book',title:'沉稳',tags:['narration']},
     {_id:'teal',title:'小满',tags:['character-voice']},{_id:'match',title:'温柔男声'}
   ];
   return r.fulfill({headers,json:{items,total:1,total_is_exact:false,has_more:first,window_limited:!first}});
 });
 await el('orb').tap();await page.locator('[data-tab=voices]').tap();await page.locator('[data-voice-site=fish]').tap();
 await el('voiceKey').fill('fake-key');await el('voiceScope').selectOption('male');
 const query=el('voiceQuery'),list=el('voiceCatalog'),count=el('voiceCount');
 await query.fill('温柔');await el('voiceMatch').locator('[data-match=keyword]').tap();await el('voiceNext').waitFor();
 assert.equal(await count.textContent(),'0 项');
 await el('voiceNext').tap();await count.filter({hasText:'4 项'}).waitFor();
 assert.equal(await list.inputValue(),'match');
 assert.deepEqual(await list.locator('optgroup').evaluateAll(groups=>groups.map(g=>g.label)),['名称匹配','角色对白','旁白朗读','其他音色']);
 assert.ok(await el('voiceNext').isHidden());
 assert.deepEqual(requests.map(p=>[p.get('page_number'),p.get('tag'),p.get('title')]),[['1','male','温柔'],['2','male','温柔']]);
 const id='abcde12345abcde12345abcde12345aa';
 await query.fill('https://fish.audio/zh-CN/m/'+id+'/?a=2');
 assert.equal(await list.inputValue(),'!custom');assert.equal(await el('catalogId').inputValue(),id);
 await el('addCast').tap();
 const cast=el('castList').locator('select');
 assert.equal(await cast.inputValue(),id);assert.equal(await cast.locator('option:checked').textContent(),'自定义音色 1');
 await el('catalogId').fill('https://example.org/m/'+id);
 assert.ok(await el('addCast').isDisabled());
 await el('catalogId').fill(id.toUpperCase());await el('addCast').tap();
 assert.equal(await el('castCount').textContent(),'1 个音色');
 await el('catalogId').fill('another-voice');await el('addCast').tap();
 assert.equal(await cast.last().locator('option:checked').textContent(),'自定义音色 2');
 assert.equal(requests.length,2);
}));

test('Fish 搜索默认精准名称，同名按作者区分，未命中不误加，包含模式仍只看名称',()=>withPanel(async(page,el)=>{
 await page.setViewportSize({width:320,height:710});
 const pages=[];
 await page.route('https://api.fish.audio/**',r=>{
   const req=r.request(),headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization'};
   if(req.method()==='OPTIONS')return r.fulfill({status:204,headers});
   const p=new URL(req.url()).searchParams,n=Number(p.get('page_number'));
   pages.push(n);
   const items=n===1?[{_id:'noise',title:'轻柔',tags:['梓轩']},{_id:'long',title:'梓轩2.0'}]:
     n===2?[{_id:'one',title:'梓轩',author:{nickname:'小明'}},{_id:'two',title:'梓轩',author:{nickname:'小云'}}]:
     [{_id:'three',title:'梓轩',author:{nickname:'小云'}}];
   return r.fulfill({headers,json:{items,has_more:n<3}});
 });
 await el('orb').tap();await page.locator('[data-tab=voices]').tap();await page.locator('[data-voice-site=fish]').tap();
 await el('voiceKey').fill('test-fish');
 const query=el('voiceQuery'),list=el('voiceCatalog'),mode=el('voiceMatch'),count=el('voiceCount');
 assert.ok(await mode.isHidden());
 await query.fill('梓轩');
 assert.equal(await mode.locator('[aria-pressed=true]').textContent(),'精准名称');
 assert.equal(await el('voiceFetch').textContent(),'搜索音色');
 await query.press('Enter');await count.filter({hasText:'2 项'}).waitFor();
 assert.equal(await list.inputValue(),'one');
 assert.ok(await el('voiceInterface').evaluate(e=>e.scrollWidth<=e.clientWidth));
 await list.selectOption('two');await el('voiceNext').tap();await count.filter({hasText:'3 项'}).waitFor();
 assert.deepEqual(pages,[1,2,3]);
 assert.deepEqual(await list.locator('optgroup option').evaluateAll(opts=>opts.map(o=>o.label)),['梓轩 · 小明','梓轩 · 小云','梓轩 · 小云 · 2']);
 assert.equal(await list.inputValue(),'two');
 await el('addCast').tap();
 const cast=el('castList').locator('select');
 assert.equal(await cast.inputValue(),'two');
 assert.equal(await cast.locator('option:checked').textContent(),'梓轩');
 assert.equal(await cast.locator('option:checked').evaluate(o=>o.label),'梓轩 · 小云');
 await query.fill('梓');assert.ok(await el('addCast').isDisabled());
 await el('voiceFetch').tap();await el('notice').filter({hasText:'未找到同名音色'}).waitFor();
 assert.equal(await count.textContent(),'0 项');
 assert.ok(await el('addCast').isDisabled());assert.ok(await el('catalogListen').isDisabled());
 assert.equal(await cast.inputValue(),'two');
 await mode.locator('[data-match=contains]').tap();await count.filter({hasText:'1 项'}).waitFor();
 assert.equal(await list.inputValue(),'long');
 await el('voiceNext').tap();await count.filter({hasText:'3 项'}).waitFor();
 assert.deepEqual(await list.locator('optgroup option').evaluateAll(opts=>opts.map(o=>o.value)),['long','one','two']);
 await query.fill('');assert.ok(await mode.isHidden());assert.ok(await el('voiceNext').isHidden());
 assert.equal(await el('voiceFetch').textContent(),'拉取音色');
}));

test('角色名可直接绑定 NPC 分类，副 API 决定音色、插件按返回值播放，保留音色特点和跨楼人名',()=>withPanel(async(page,el)=>{
 const {voices}=await startVoiceSession(page,el,{initial:false,auto:false});
 const tab=id=>page.locator('[data-tab='+id+']').tap();
 const requests=[];
 await page.route('https://relay.test/**',r=>{
   const req=r.request();
   if(req.method()==='OPTIONS')return r.fallback();
   const {messages}=req.postDataJSON(),cast=JSON.parse(messages[1].content).cast;
   requests.push({cast,system:messages[0].content});
   // The model initially knows only the name. It later identifies the type
   // while intentionally choosing a voice that conflicts with the roster.
   const result={cues:[],voices:[{line:1,quote:1,character:'老周',speaker:'v1'}]};
   if(requests.length===2){
     result.voices[0].npcType='年长男NPC';
     result.voices.push({line:1,quote:2,character:'林月',npcType:'年长男NPC',speaker:'v2'});
   }
   return r.fulfill({headers:{'access-control-allow-origin':'*'},json:{choices:[{message:{content:JSON.stringify(result)}}]}});
 });
 await el('orb').tap();await el('speed').fill('1200');await el('speed').blur();await tab('voices');
 await el('narratorService').selectOption('');
 const fields=el('castList').locator('input');
 await fields.nth(0).fill('林月、月儿、年轻女npc');
 await fields.nth(2).fill('年长的男npc');await fields.nth(3).fill('沙哑、有颗粒感');
 await el('saveCast').tap();await page.reload();await el('orb').tap();await tab('voices');
 assert.equal(await fields.nth(2).inputValue(),'年长的男npc');
 assert.equal(await fields.nth(3).inputValue(),'沙哑、有颗粒感');
 assert.equal(await el('castRules').inputValue(),'');
 await tab('player');
 for(const [i,text] of ['“等等。”','老人老周说：“当心。”月儿说：“好。”','“回去吧。”'].entries()){
   await page.evaluate(({i,text})=>{
     const ctx=SillyTavern.getContext();
     ctx.chat[i]={mes:text};
     const first=document.querySelector('.mes'),node=i?first.cloneNode(true):first;
     node.setAttribute('mesid',String(i));node.querySelector('.mes_text').textContent=text;
     if(i)document.querySelector('#chat').append(node);
   },{i,text});
   if(i)await page.evaluate(()=>GujiGramophone.open());
   await el('play').tap();
   await page.waitForFunction(n=>played.length===n&&GujiGramophone.getProgress().state==='ended',[1,3,4][i],{timeout:8000});
 }
 assert.equal(requests.length,3);
 const {cast,system}=requests[0];
 assert.match(system,/npcType/);
 assert.equal(cast.speakers[0].characters,'林月、月儿');
 assert.deepEqual(cast.speakers[0].npcTypes,['年轻女NPC']);
 assert.equal(cast.speakers[1].characters,undefined);
 assert.deepEqual(cast.speakers[1].npcTypes,['年长男NPC']);
 assert.equal(cast.speakers[1].description,'沙哑、有颗粒感');
 assert.equal(cast.rules,'');
 assert.deepEqual(requests[1].cast.previous,[{character:'老周',speaker:'v1'}]);
 assert.deepEqual(requests[2].cast.previous,[{character:'老周',speaker:'v1'},{character:'林月',speaker:'v2'}]);
 assert.deepEqual(voices,[['白桦','等等。'],['白桦','当心。'],['苏打','好。'],['白桦','回去吧。']]);
}));

test('手机斜体心声保留格式线索，按副 API 指定的不同音色和原始语气播放，缓存和台词开关有效',()=>withPanel(async(page,el)=>{
 await startVoiceSession(page,el,{initial:false,auto:false});
 const speech=[],prompts=[];
 await page.route(/^https:\/\/(?:api\.xiaomimimo\.com|relay\.test)\//,r=>{
   const req=r.request(),headers={'access-control-allow-origin':'*'};
   if(req.method()==='OPTIONS')return r.fallback();
   const body=req.postDataJSON();
   if(req.url().includes('relay.test')){
     const [system,message]=body.messages,plan=JSON.parse(message.content);
     prompts.push({system:system.content,plan});
     const voices=plan.cast?[
       {line:1,italic:1,inner:true,character:'叶申',speaker:'v2',tone:'心虚，气息不稳'},
       {line:1,quote:1,character:'叶申',speaker:'v1',tone:'故作轻松'}
     ]:[];
     return r.fulfill({headers,json:{choices:[{message:{content:JSON.stringify({cues:[],voices})}}]}});
   }
   speech.push([body.audio.voice,body.messages.at(-1).content,body.messages.length>1?body.messages[0].content:'']);
   return r.fulfill({headers,contentType:'audio/wav',body:wav()});
 });
 await page.evaluate(()=>reply('叶申愣住了。<em>没<b>事</b>。<span hidden>不要发送</span></em>他笑了笑。“没事。”'));
 await el('orb').tap();await el('speed').fill('1200');await el('speed').blur();
 await page.locator('[data-tab=voices]').tap();await el('castList').locator('input').first().fill('叶申');
 await el('narratorTune').tap();await el('narratorSpeed').fill('1.25');
 await page.locator('[data-tab=player]').tap();await el('play').tap();
 const ended=n=>page.waitForFunction(n=>played.length===n&&GujiGramophone.getProgress().state==='ended',n,{timeout:8500});
 await ended(4);
 assert.deepEqual(await page.evaluate(()=>played.map(d=>Math.round(d*1000))),[800,1000,800,1000]);
 assert.equal(prompts.length,1);assert.match(prompts[0].system,/italic.*内心|内心.*italic/);
 assert.deepEqual(prompts[0].plan.paragraphs,[{line:1,text:'叶申愣住了。没事。他笑了笑。“没事。”',italics:['没事。']}]);
 assert.deepEqual(speech.map(v=>v.slice(0,2)),[['茉莉','叶申愣住了。'],['苏打','没事。'],['茉莉','他笑了笑。'],['白桦','没事。']]);
 assert.match(speech[1][2],/心虚，气息不稳/);assert.doesNotMatch(speech[1][2],/内心|轻声内收/);assert.match(speech[3][2],/故作轻松/);assert.doesNotMatch(speech[3][2],/内心/);
 await el('orb').tap();assert.match(await el('speechList').textContent(),/叶申（心声） · 苏打/);
 assert.equal(await el('cast').textContent(),'旁白 2 句 · 台词 1 句 · 心声 1 句');
 await page.locator('[data-tab=voices]').tap();
 await el('dialogueTune').tap();await el('dialogueSpeed').fill('0.8');
 await page.locator('[data-tab=player]').tap();
 await el('redo').tap();await ended(8);assert.equal(prompts.length,1);
 assert.deepEqual(await page.evaluate(()=>played.slice(4).map(d=>Math.round(d*1000))),[800,1250,800,1250]);
 assert.equal(speech.length,4);
 await el('orb').tap();await page.locator('[data-tab=voices]').tap();
 await el('dialogueService').selectOption('');
 await page.locator('[data-tab=player]').tap();await el('fresh').tap();await ended(10);
 assert.deepEqual(speech.slice(4),[speech[0],speech[2]]);
 assert.equal(prompts.at(-1).plan.cast,undefined);assert.equal(prompts.at(-1).plan.paragraphs[0].italics,undefined);
}));

test('本轮声音只用混音滑杆，旧自动和已编辑方案都忽略单条音量并保留空间与时机',()=>withPanel(async(page,el)=>{
 await el('orb').tap();
 const sliders={music:79,ambient:61,fx:48,narratorVolume:0,dialogueVolume:72};
 await el('mixer').locator(':scope > summary').tap();
 for(const [id,value] of Object.entries(sliders)){
   await el(id).fill(String(value));await el(id).dispatchEvent('change');
 }
 await page.locator('[data-tab=sounds]').tap();
 const content='SFX_敲门=https://guji.test/audio/knock.mp3';
 await el('packInput').setInputFiles({name:'声音.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({content}))});
 await el('packLink').tap();await el('packStatus').filter({hasText:'新增 1'}).waitFor();
 const play=async()=>{
   await page.locator('[data-tab=player]').tap();await el('play').tap();
   await page.waitForFunction(()=>GujiGramophone.getProgress().state==='playing');
   await el('orb').tap();await el('expandQueue').tap();
 };
 await play();
 const levels=el('editorBody').locator('input[type=range]');
 assert.equal(await levels.count(),0);
 for(const edited of [false,true]){
   const expected=await page.evaluate(async edited=>{
     const {Bank}=await import('/library.js');
     const bank=new Bank({scope:JSON.parse(localStorage.preferences).scope,mb:10});
     await bank.init();
     const [key]=await bank.planKeys(),stored=await bank.getScore(key);
     stored.edited=edited;
     const cue=stored.plan[0];
     Object.assign(cue,{gain:edited?0:.78,volume:60,pan:-.25,seconds:1.5});
     await bank.saveScore(key,stored);
     const {gain,volume,...rest}=cue;
     return rest;
   },edited);
   await page.reload();await el('orb').tap();await play();
   assert.equal(await levels.count(),0);
   assert.match(await el('editorBody').textContent(),/敲门/);
   await el('editorSave').tap();await el('editor').waitFor({state:'hidden'});
   const cue=await page.evaluate(async()=>{
     const {Bank}=await import('/library.js');
     const bank=new Bank({scope:JSON.parse(localStorage.preferences).scope,mb:10});
     await bank.init();
     return (await bank.getScore((await bank.planKeys())[0])).plan[0];
   });
   assert.deepEqual(cue,expected);
 }
 for(const [id,value] of Object.entries(sliders))assert.equal(await el(id).inputValue(),String(value));
}));

test('听完点播放、换音色和刷新均复用原声，只有重新提取才换整楼，清空临时音频不影响配音',()=>withPanel(async(page,el)=>{
 // Record different durations for the two takes of exactly the same lines.
 const {voices,plans}=await startVoiceSession(page,el,{auto:false,clip(n){
   const buf=wav();
   if(n>3){buf.writeUInt32LE(16000,24);buf.writeUInt32LE(32000,28)}
   return buf;
 }});
 const ended=n=>page.waitForFunction(n=>played.length===n&&GujiGramophone.getProgress().state==='ended',n,{timeout:8500});
 const tab=id=>page.locator('[data-tab='+id+']').tap();
 const play=async(id='play')=>{await el('orb').tap();await tab('player');await el(id).tap()};
 await ended(3);assert.equal(plans.length,1);assert.equal(voices.length,3);
 await play();await ended(6);
 assert.equal(plans.length,1);assert.equal(voices.length,3);
 await el('orb').tap();await tab('sounds');await el('cacheFold').locator('summary').tap();
 await el('speechUsage').filter({hasText:'MB'}).waitFor();
 assert.ok(await el('clearSpeech').isEnabled());
 await el('clear').tap();await tab('voices');
 await el('narratorVoice').selectOption('冰糖');await el('castRules').fill('新规则');
 await el('saveCast').tap();
 await page.reload();await el('orb').waitFor({state:'visible'});
 await page.evaluate(()=>{
   const text='天亮了。“第一句。”“还有一句。”';
   SillyTavern.getContext().chat[0].mes=text;document.querySelector('.mes_text').textContent=text;
 });
 await play();await ended(3);
 assert.equal(plans.length,1);assert.equal(voices.length,3);
 assert.match(await el('castNames').textContent(),/旁白 · 茉莉/);
 await play('fresh');await ended(6);
 assert.equal(plans.length,2);assert.equal(voices.length,6);
 assert.equal(plans[1].cast.rules,'新规则');
 assert.deepEqual(voices[3],['冰糖','天亮了。']);
 await play();await ended(9);
 assert.equal(plans.length,2);assert.equal(voices.length,6);
 assert.deepEqual(await page.evaluate(()=>played),[1,1,1,.5,.5,.5,.5,.5,.5]);
 assert.match(await el('castNames').textContent(),/旁白 · 冰糖/);
 await el('orb').tap();await tab('sounds');await el('cacheFold').locator('summary').tap();
 page.once('dialog',d=>d.accept());await el('clearSpeech').tap();
 await el('notice').filter({hasText:'已清空配音缓存'}).waitFor();
 await tab('player');await el('play').tap();await ended(12);
 assert.equal(plans.length,2);assert.equal(voices.length,9);
}));

test('相同正文不同楼层各存原声，回到旧楼听完点播放仍是旧楼，重提取失败保留原声',()=>withPanel(async(page,el)=>{
 const {voices,plans}=await startVoiceSession(page,el,{auto:false,initial:false});
 await page.evaluate(()=>reply(SillyTavern.getContext().chat[0].mes));
 const ended=n=>page.waitForFunction(n=>started.length===n&&GujiGramophone.getProgress().state==='ended',n,{timeout:8500});
 await menuAction(page,el,'menuStart',1);await ended(3);
 await menuAction(page,el,'menuStart',0);await ended(6);
 assert.equal(voices.length,6);assert.equal(plans.length,2);
 await el('orb').tap();await el('play').tap();await ended(9);
 assert.deepEqual(await page.evaluate(()=>started),[1,1,1,0,0,0,0,0,0]);
 assert.equal(voices.length,6);assert.equal(plans.length,2);
 await page.route('https://relay.test/**',r=>r.request().method()==='POST'?
   r.fulfill({status:429,headers:{'access-control-allow-origin':'*'}}):r.fallback());
 await menuAction(page,el,'menuFresh',0);
 await el('notice').filter({hasText:'限流'}).waitFor({state:'attached'});
 await menuAction(page,el,'menuStart',0);await ended(12);
 assert.equal(voices.length,6);assert.equal(plans.length,2);
}));

test('新配置从新楼开始，删掉旧音色后旧楼仍然用之前的原声和分角，关闭的声道保持静音',()=>withPanel(async(page,el)=>{
 const {voices,plans}=await startVoiceSession(page,el,{auto:false});
 const tab=id=>page.locator('[data-tab='+id+']').tap();
 const ended=n=>page.waitForFunction(n=>started.length===n&&GujiGramophone.getProgress().state==='ended',n,{timeout:8000});
 await ended(3);
 await el('orb').tap();await el('speed').fill('1200');await el('speed').blur();
 await tab('voices');await el('narratorVoice').selectOption('冰糖');
 await el('castList').locator('button').filter({hasText:'移除'}).first().tap();
 await el('castRules').fill('叶申用苏打');await el('saveCast').tap();
 await el('close').tap();await page.evaluate(()=>reply('入夜了。“晚上好。”'));
 await menuAction(page,el,'menuStart',1);await ended(5);
 assert.deepEqual(voices.slice(3),[['冰糖','入夜了。'],['苏打','晚上好。']]);
 assert.equal(plans[1].cast.rules,'叶申用苏打');
 await menuAction(page,el,'menuStart',0);await ended(8);
 assert.match(await el('castNames').textContent(),/旁白 · 茉莉.*叶申 · 白桦.*林月 · 苏打/);
 await el('orb').tap();await tab('voices');await el('dialogueService').selectOption('');
 await tab('player');await el('close').tap();await menuAction(page,el,'menuStart',0);await ended(9);
 assert.equal(await el('cast').textContent(),'旁白 1 句');
 assert.equal(voices.length,5);assert.equal(plans.length,2);
}));

test('小米旧 WAV 刷新后复用，重新提取换为 MP3，缓存保留原始压缩字节',()=>withPanel(async(page,el)=>{
 const {plans}=await startVoiceSession(page,el,{initial:false,auto:false});
 // Valid silent MPEG-1 Layer III frames, 64 kbps at 32 kHz. No external audio.
 const frame=Buffer.alloc(288);frame.writeUInt32BE(0xfffb58c0);
 const mp3=Buffer.concat(Array(12).fill(frame));
 const formats=[];
 await page.route('https://api.xiaomimimo.com/**',r=>{
   if(r.request().method()!=='POST')return r.fallback();
   formats.push(r.request().postDataJSON().audio.format);
   const data=(formats.length<=3?wav():mp3).toString('base64');
   return r.fulfill({headers:{'access-control-allow-origin':'*'},json:{choices:[{message:{audio:{data}}}]}});
 });
 const play=async(n,id='play')=>{
   await el('orb').tap();await page.locator('[data-tab=player]').tap();await el(id).tap();
   await page.waitForFunction(n=>played.length===n&&GujiGramophone.getProgress().state==='ended',n,{timeout:8000});
 };
 await play(3);
 await page.reload();await el('orb').waitFor({state:'visible'});
 await page.evaluate(()=>{
   const text='天亮了。“第一句。”“还有一句。”';
   SillyTavern.getContext().chat[0].mes=text;document.querySelector('.mes_text').textContent=text;
 });
 await play(3);
 assert.deepEqual(await page.evaluate(()=>played),[1,1,1]);
 assert.equal(formats.length,3);assert.equal(plans.length,1);
 await play(6,'fresh');await play(9);
 assert.deepEqual(formats,Array(6).fill('mp3'));assert.equal(plans.length,2);
 const durations=await page.evaluate(()=>played.slice(3));
 assert.ok(durations.every(s=>s>.35&&s<.5));
 assert.deepEqual(durations.slice(3),durations.slice(0,3));
 const size=await page.evaluate(async()=>{
   const {SpeechCache}=await import('/speech-cache.js');
   return new SpeechCache(JSON.parse(localStorage.preferences).scope).usage();
 });
 assert.equal(size,mp3.length*3);
}));

test('旁白调节与音色同行，按卡保存并支持关闭、复位和窄屏',()=>withPanel(async(page,el)=>{
 const setCard=id=>page.evaluate(id=>{
   const c=SillyTavern.getContext();
   c.characters=[{avatar:'a.png',name:'甲'},{avatar:'b.png',name:'乙'}];
   c.characterId=id;hooks.CHAT_CHANGED();
 },id);
 const open=async()=>{
   await page.evaluate(()=>GujiGramophone.open());
   await page.locator('[data-tab=voices]').tap();
 };
 const values=async(speed,pitch)=>{
   assert.equal(await el('narratorSpeed').inputValue(),String(speed));
   assert.equal(await el('narratorPitch').inputValue(),String(pitch));
 };
 await setCard(0);await open();
 assert.ok(await el('narratorAdjust').isHidden());
 await el('narratorTune').tap();await values(1,0);
 await el('narratorSpeed').fill('1.15');await el('narratorPitch').fill('-2');
 assert.equal(await el('narratorSpeedOut').textContent(),'1.15×');
 assert.equal(await el('narratorPitchOut').textContent(),'-2 半音');
 for(const width of [390,320]){
   await page.setViewportSize({width,height:755});
   const select=await el('narratorVoice').boundingBox(),button=await el('narratorTune').boundingBox();
   assert.ok(button.x>=select.x+select.width&&Math.abs(button.y-select.y)<3);
   assert.ok(await el('narratorAdjust').evaluate(e=>e.scrollWidth<=e.clientWidth));
   assert.ok(await el('pages').evaluate(e=>e.scrollWidth<=e.clientWidth));
 }
 await el('castRules').fill('旁白用茉莉');await el('saveCast').tap();
 await setCard(1);await values(1,0);
 await setCard(0);await values(1.15,-2);
 await page.reload();await setCard(0);await open();await values(1.15,-2);
 await el('narratorTune').tap();await el('resetNarrator').tap();await values(1,0);
 await el('narratorService').selectOption('');
 assert.ok(await el('narratorTune').isHidden());
 await el('narratorService').selectOption('doubao');
 assert.equal(await el('narratorTune').getAttribute('aria-expanded'),'false');
 await setCard(1);await setCard(0);await values(1,0);
 assert.equal(await el('castRules').inputValue(),'旁白用茉莉');
}));

async function trackVoiceFrequencies(page){
 await page.evaluate(()=>{
   window.hz=[];
   const original=AudioBufferSourceNode.prototype.start;
   AudioBufferSourceNode.prototype.start=function(...args){
     const wave=this.buffer.getChannelData(0);
     let count=0;
     for(let i=1;i<wave.length;i++)if(wave[i-1]<0&&wave[i]>=0)count++;
     hz.push(Math.round(count/this.buffer.duration));
     return original.apply(this,args);
   };
 });
}

test('旁白调节只处理 Fish 旁白，试听实时调整和旧楼重播复用原声，台词保持原速',()=>withPanel(async(page,el)=>{
 const {voices,plans}=await startVoiceSession(page,el,{initial:false,auto:false});
 const fish=[];
 await page.route('https://api.fish.audio/**',r=>{
   const req=r.request(),headers={'access-control-allow-origin':'*'};
   if(req.method()==='OPTIONS')return r.fulfill({status:204,headers:{...headers,'access-control-allow-methods':'GET, POST','access-control-allow-headers':req.headers()['access-control-request-headers']}});
   if(req.method()==='GET')return r.fulfill({headers,json:{items:[{_id:'roy',title:'Roy叙述者'}],total:1}});
   fish.push(req.postDataJSON());
   return r.fulfill({headers,contentType:'audio/wav',body:wav()});
 });
 await trackVoiceFrequencies(page);
 const tab=id=>page.locator('[data-tab='+id+']').tap();
 const open=async()=>{await el('orb').tap();await tab('voices')};
 await open();await el('narratorService').selectOption('fish');
 await el('voiceKey').fill('test-fish');await el('voiceFetch').tap();
 await el('narratorVoice').selectOption('roy');
 await el('narratorTune').tap();await el('narratorSpeed').fill('0.75');
 await el('narratorListen').tap();await page.waitForFunction(()=>played.length===1);
 await el('narratorPitch').fill('3');await page.waitForFunction(()=>played.length===2);
 await el('voiceStop').tap();
 assert.equal(fish.length,1);
 assert.ok(await page.evaluate(()=>played.every(d=>Math.abs(d-1/.75)<.001)&&Math.abs(hz[0]-204)<3&&Math.abs(hz[1]-242)<3));
 await el('narratorSpeed').fill('1.25');
 const play=async n=>{
   await tab('player');await el('play').tap();
   await page.waitForFunction(n=>played.length===n&&GujiGramophone.getProgress().state==='ended',n);
 };
 await play(5);
 const result=await page.evaluate(()=>({durations:played.slice(2),tones:hz.slice(2)}));
 assert.ok(Math.abs(result.durations[0]-.8)<.001&&result.durations.slice(1).every(d=>Math.abs(d-1)<.001));
 assert.ok(Math.abs(result.tones[0]-242)<3&&result.tones.slice(1).every(h=>Math.abs(h-204)<3));
 await open();
 if(await el('narratorAdjust').isHidden())await el('narratorTune').tap();
 await el('resetNarrator').tap();await play(8);
 assert.ok(await page.evaluate(()=>played.slice(5).every(d=>Math.abs(d-1)<.001)&&hz.slice(5).every(h=>Math.abs(h-204)<3)));
 assert.equal(fish.length,2);assert.equal(voices.length,2);assert.equal(plans.length,1);
}));

test('同楼翻页只浏览已有回复，手动播放可复用录音，滑到新回复仍能接播',()=>withPanel(async(page,el)=>{
 const {plans,voices}=await startVoiceSession(page,el,{initial:false});
 const flip=(index,generate=false)=>page.evaluate(({index,generate})=>{
   const c=SillyTavern.getContext(),m=c.chat[0],node=document.querySelector('.mes_text');
   m.swipes??=['“第一版。”','“第二版。”'];
   m.swipe_id=index;
   node.textContent=generate?'...':(m.mes=m.swipes[index]);
   hooks.MESSAGE_SWIPED(0);
   if(generate){
     hooks.GENERATION_STARTED('swipe');
     m.swipes.push('“新的第三版。”');node.textContent=m.mes=m.swipes[index];
     hooks.MESSAGE_RECEIVED(0,'swipe');hooks.CHARACTER_MESSAGE_RENDERED(0,'swipe');hooks.GENERATION_ENDED(1);
   }
 },{index,generate});
 await flip(1);await page.waitForTimeout(600);
 assert.equal(plans.length,0);assert.deepEqual(voices,[]);
 await menuAction(page,el,'menuStart');
 await page.waitForFunction(()=>started.length===1);
 await flip(0);
 await page.evaluate(()=>{hooks.CHARACTER_MESSAGE_RENDERED(0,'swipe');hooks.MESSAGE_UPDATED(0)});
 await page.waitForTimeout(500);
 assert.equal(await page.evaluate(()=>GujiGramophone.getProgress().state),'idle');
 assert.equal(plans.length,1);
 await flip(1);await page.waitForTimeout(500);
 assert.deepEqual(await page.evaluate(()=>started),[0]);
 await menuAction(page,el,'menuStart');await page.waitForFunction(()=>started.length===2);
 assert.equal(plans.length,1);assert.equal(voices.length,1);
 await flip(2,true);
 await page.waitForFunction(()=>started.length===3);
 assert.deepEqual(voices.map(v=>v[1]),['第二版。','新的第三版。']);
 assert.equal(plans.length,2);
}));

test('同楼翻页取消未完成的旧版提取，迟到的渲染和更新不触发新请求',()=>withPanel(async(page,el)=>{
 let release;
 const delay=new Promise(done=>release=done);
 const {plans,voices}=await startVoiceSession(page,el,{initial:false,delay});
 const first=page.waitForRequest(r=>r.method()==='POST'&&r.url().includes('relay.test'));
 await page.evaluate(()=>reply('“旧版本。”'));await first;
 await page.evaluate(()=>{
   const c=SillyTavern.getContext();
   c.chat[1]={swipe_id:1,mes:'“翻到的版本。”'};
   document.querySelector('[mesid="1"] .mes_text').textContent=c.chat[1].mes;
   hooks.MESSAGE_SWIPED('1');hooks.MESSAGE_UPDATED(1);hooks.CHARACTER_MESSAGE_RENDERED(1,'swipe');
 });
 release();await page.waitForTimeout(650);
 assert.equal(plans.length,1);assert.deepEqual(voices,[]);
 assert.deepEqual(await page.evaluate(()=>started),[]);
 await page.evaluate(()=>reply('“下一楼。”'));
 await page.waitForFunction(()=>started.length===1);
 assert.deepEqual(voices,[['白桦','下一楼。']]);
}));

test('全局音色表仅首次复制，跨卡和群聊共用，关闭恢复原表，语速音高按卡保存',()=>withPanel(async(page,el)=>{
 const change=(id,groupId=null)=>page.evaluate(({id,groupId})=>{
   Object.assign(SillyTavern.getContext(),{characterId:id,groupId,characters:[
     {name:'林舟',avatar:'a.png'},{name:'许宁',avatar:'b.png'}],groups:[{id:3,name:'同学群'}]});
   hooks.CHAT_CHANGED();
 },{id,groupId});
 const open=async()=>{await el('orb').tap();await page.locator('[data-tab=voices]').tap()};
 const share=el('globalCast'),rules=el('castRules'),row=el('castList').locator('.voice-row');
 const fields=row.locator('input'),choice=row.locator('select');
 const add=async(name,person,rule)=>{
   await el('voiceCatalog').selectOption(name);await el('addCast').tap();
   await fields.first().fill(person);await rules.fill(rule);
 };
 const expect=async(name,person,rule)=>{
   assert.equal(await row.count(),1);
   assert.equal(await choice.inputValue(),name);
   assert.equal(await fields.first().inputValue(),person);
   assert.equal(await rules.inputValue(),rule);
 };
 await change(1);await open();assert.equal(await share.isChecked(),false);
 await add('苏打','小许','给许宁的规则');
 await change(0);await add('白桦','林舟、阿舟','旁白用白桦');
 await el('narratorTune').tap();await el('narratorSpeed').fill('1.2');
 await share.check();
 await expect('白桦','林舟、阿舟','旁白用白桦');
 assert.match(await el('narratorVoice').locator('option:checked').textContent(),/全局/);
 await fields.first().fill('年长男NPC');await fields.last().fill('稳重');
 await el('expandCastRules').tap();await el('castRulesDraft').fill('共用规则');await el('editorSave').tap();
 await change(1);
 await expect('白桦','年长男NPC','共用规则');
 assert.equal(await fields.last().inputValue(),'稳重');
 assert.equal(await el('narratorSpeed').inputValue(),'1');
 await el('narratorTune').tap();await el('narratorPitch').fill('-3');
 await change(1,3);await expect('白桦','年长男NPC','共用规则');
 await fields.last().fill('沉稳');await el('saveCast').tap();
 await page.reload();await change(0);await open();
 assert.equal(await share.isChecked(),true);
 assert.equal(await el('narratorSpeed').inputValue(),'1.2');
 assert.equal(await fields.last().inputValue(),'沉稳');
 await share.uncheck();await expect('白桦','林舟、阿舟','旁白用白桦');
 assert.equal(await fields.last().inputValue(),'');
 await change(1);await expect('苏打','小许','给许宁的规则');
 assert.equal(await el('narratorPitch').inputValue(),'-3');
 await share.check();await expect('白桦','年长男NPC','共用规则');
 await row.locator('.remove').tap();await rules.fill('');
 await share.uncheck();await change(0);await share.check();
 assert.equal(await row.count(),0);assert.equal(await rules.inputValue(),'');
 await share.uncheck();await change(1,3);
 assert.equal(await row.count(),0);assert.equal(await el('castScope').textContent(),'同学群');
 await page.reload();await change(1);await open();
 assert.equal(await share.isChecked(),false);await expect('苏打','小许','给许宁的规则');
}));

test('全局音色表切换豆包版本后保留两套音色，窄屏开关与数量同排',()=>withPanel(async(page,el)=>{
 await page.setViewportSize({width:320,height:740});
 await el('orb').tap();await page.locator('[data-tab=voices]').tap();
 await page.locator('[data-voice-site=doubao]').tap();
 const old='zh_male_m191_uranus_bigtts',next='multi_male_taocheng_v3_uranus_bigtts';
 const add=async id=>{await el('voiceCatalog').selectOption(id);await el('addCast').tap()};
 await add(old);
 await el('doubaoModel').selectOption('doubao-seed-tts-3.0');await add(next);
 await el('globalCast').check();
 await page.evaluate(()=>{SillyTavern.getContext().characterId=4;hooks.CHAT_CHANGED()});
 const list=el('castList').locator('select');
 assert.equal(await list.inputValue(),next);
 await el('doubaoModel').selectOption('seed-tts-2.0');
 assert.equal(await list.inputValue(),old);
 for(const mode of [true,false]){
   await el('globalCast').setChecked(mode);
   assert.ok(await el('pages').evaluate(e=>e.scrollWidth<=e.clientWidth));
   const [left,right]=await Promise.all([el('castCount').boundingBox(),el('globalCast').boundingBox()]);
   assert.ok(left.x+left.width<right.x&&Math.abs(left.y+left.height/2-right.y-right.height/2)<2);
 }
 assert.equal(await list.count(),0);
}));

test('全局音色表用于新楼实际合成，跨卡不沿用上一张卡的自动分角',()=>withPanel(async(page,el)=>{
 const {plans,voices}=await startVoiceSession(page,el,{initial:false,auto:true});
 await el('orb').tap();await page.locator('[data-tab=voices]').tap();
 await el('globalCast').check();
 await el('castRules').fill('旁白用苏打。');
 await el('castList').locator('input').first().fill('叶申');
 await el('close').tap();
 await page.evaluate(()=>reply('“早安。”'));
 await page.waitForFunction(()=>started.length===1);
 await page.evaluate(()=>{
   SillyTavern.getContext().characterId=2;hooks.CHAT_CHANGED();
   reply('天黑了。“晚安。”');
 });
 await page.waitForFunction(()=>started.length===3);
 assert.deepEqual(voices,[['白桦','早安。'],['苏打','天黑了。'],['白桦','晚安。']]);
 assert.equal(plans[1].cast.rules,'旁白用苏打。');
 assert.deepEqual(plans[1].cast.speakers.map(s=>s.name),['白桦']);
 assert.deepEqual(plans[1].cast.previous,[]);
}));

test('全局音色表无法写入时开关回退，不覆盖本卡规则',()=>withPanel(async(page,el)=>{
 await el('orb').tap();await page.locator('[data-tab=voices]').tap();
 await el('castRules').fill('原规则');
 await page.evaluate(()=>{
   const set=Storage.prototype.setItem;
   Storage.prototype.setItem=function(k,v){
     if(k.endsWith('.cast.global'))throw new Error('quota');
     return set.call(this,k,v);
   };
 });
 await el('globalCast').click();
 assert.equal(await el('globalCast').isChecked(),false);
 assert.match(await el('notice').textContent(),/无法保存全局音色表/);
 assert.equal(await el('castRules').inputValue(),'原规则');
}));

test('微信手动合成只用台词接口，切卡、全局通用、换音色和关闭台词即时生效',()=>withPanel(async(page,el)=>{
 const calls=[];
 await page.route('https://guji.test/proxy/**',async route=>{
   const req=route.request();
   calls.push([req.headers()['api-key'],req.postDataJSON()]);
   await route.fulfill({contentType:'audio/mpeg',body:Buffer.from([1,2,3])});
 });
 await el('orb').tap();await page.locator('[data-tab=voices]').tap();
 assert.equal(await el('voiceOn').isChecked(),false);
 await el('voiceKey').fill('test-mimo-key');await el('voiceRoute').selectOption('proxy');
 await el('voiceCatalog').selectOption('白桦');await el('addCast').tap();
 await el('castList').locator('input').first().fill('林舟、林先生');
 const get=()=>page.evaluate(()=>GujiGramophone.resolveCharacterVoice('林先生')?.label);
 const ref=await page.evaluate(()=>{
   window.savedVoice=GujiGramophone.resolveCharacterVoice('林先生');
   return JSON.parse(JSON.stringify(savedVoice));
 });
 assert.deepEqual(Object.keys(ref).sort(),['id','label']);
 assert.equal(ref.label,'小米 MiMo · 白桦');
 assert.equal(calls.length,0);
 const output=await page.evaluate(async()=>{
   const data=await savedVoice.synthesize('到家啦。',new AbortController().signal);
   return [data.type,data.size,played.length];
 });
 assert.deepEqual(output,['audio/mpeg',3,0]);
 assert.equal(calls.length,1);
 assert.equal(calls[0][0],'test-mimo-key');
 assert.deepEqual(calls[0][1].messages,[{role:'assistant',content:'到家啦。'}]);
 assert.equal(calls[0][1].audio.voice,'白桦');
 await el('globalCast').check();
 await page.evaluate(()=>SillyTavern.getContext().characterId=2);
 assert.equal(await get(),ref.label);
 await assert.rejects(page.evaluate(()=>savedVoice.synthesize('失效')),/电台音色已变化/);
 const select=el('castList').locator('select').first();
 await select.focus();await select.selectOption('苏打');
 assert.equal(await get(),'小米 MiMo · 苏打');
 await el('globalCast').uncheck();assert.equal(await get(),undefined);
 await page.evaluate(()=>SillyTavern.getContext().characterId=1);
 assert.equal(await get(),ref.label);
 await el('dialogueService').selectOption('');assert.equal(await get(),undefined);
 assert.equal(calls.length,1);
}));

test('台词调节和服务、试听同排，开关和重置不影响旁白，共用音色表仍按卡保存',()=>withPanel(async(page,el)=>{
 const change=id=>page.evaluate(id=>{
   const c=SillyTavern.getContext();
   c.characters=[{avatar:'a.png',name:'甲'},{avatar:'b.png',name:'乙'}];
   c.characterId=id;hooks.CHAT_CHANGED();
 },id);
 const values=async()=>Promise.all(['dialogueSpeed','dialoguePitch','narratorSpeed','narratorPitch'].map(id=>el(id).inputValue()));
 const open=async()=>{await el('orb').tap();await page.locator('[data-tab=voices]').tap()};
 await change(0);await open();
 await el('dialogueService').selectOption('fish');
 assert.ok(await el('dialogueAdjust').isHidden());
 await el('dialogueTune').tap();
 for(const width of [320,361,390]){
   await page.setViewportSize({width,height:755});
   const [service,button,listen]=await Promise.all(['dialogueService','dialogueTune','dialogueListen'].map(id=>el(id).boundingBox()));
   assert.ok(button.x>=service.x+service.width&&listen.x>=button.x+button.width);
   assert.ok(Math.abs(button.y-service.y)<3&&Math.abs(button.y-listen.y)<3);
   assert.ok(await el('dialogueAdjust').evaluate(e=>e.scrollWidth<=e.clientWidth));
   assert.ok(await el('pages').evaluate(e=>e.scrollWidth<=e.clientWidth));
 }
 await el('dialogueSpeed').fill('1.15');await el('dialoguePitch').fill('-2');
 assert.equal(await el('dialogueSpeedOut').textContent(),'1.15×');
 assert.equal(await el('dialoguePitchOut').textContent(),'-2 半音');
 await el('dialogueService').selectOption('');
 assert.ok(await el('dialogueAdjust').isHidden()&&await el('dialogueTune').isHidden());
 await el('dialogueService').selectOption('doubao');
 assert.equal(await el('dialogueTune').getAttribute('aria-expanded'),'false');
 await el('narratorTune').tap();await el('narratorPitch').fill('3');
 await el('saveCast').tap();await el('globalCast').check();
 await change(1);assert.deepEqual(await values(),['1','0','1','0']);
 await el('dialogueTune').tap();await el('dialogueSpeed').fill('0.9');
 await change(0);assert.deepEqual(await values(),['1.15','-2','1','3']);
 await el('globalCast').uncheck();await change(1);
 assert.deepEqual(await values(),['0.9','0','1','0']);
 await page.reload();await change(0);await open();
 assert.deepEqual(await values(),['1.15','-2','1','3']);
 await el('dialogueTune').tap();await el('resetDialogue').tap();
 assert.deepEqual(await values(),['1','0','1','3']);
}));

test('台词调节试听实时变调，重播两名角色原录音无需再次提取或合成',()=>withPanel(async(page,el)=>{
 const {voices,plans}=await startVoiceSession(page,el,{initial:false,auto:false});
 await trackVoiceFrequencies(page);
 const tab=id=>page.locator('[data-tab='+id+']').tap();
 const open=async()=>{await el('orb').tap();await tab('voices')};
 await open();await el('dialogueTune').tap();await el('dialogueSpeed').fill('0.8');
 await el('dialogueListen').tap();await page.waitForFunction(()=>played.length===1);
 await el('dialoguePitch').fill('-3');await page.waitForFunction(()=>played.length===2);
 await el('voiceStop').tap();
 assert.equal(voices.length,1);
 assert.ok(await page.evaluate(()=>played.every(d=>Math.abs(d-1.25)<.001)&&Math.abs(hz[0]-204)<3&&Math.abs(hz[1]-172)<3));
 await el('dialogueSpeed').fill('1.25');
 const play=async n=>{
   await tab('player');await el('play').tap();
   await page.waitForFunction(n=>played.length===n&&GujiGramophone.getProgress().state==='ended',n,{timeout:8500});
 };
 await play(5);
 assert.deepEqual(await page.evaluate(()=>played.slice(2).map(d=>Math.round(d*1000))),[1000,800,800]);
 assert.ok(await page.evaluate(()=>Math.abs(hz[2]-204)<3&&hz.slice(3).every(h=>Math.abs(h-172)<3)));
 await open();
 if(await el('dialogueAdjust').isHidden())await el('dialogueTune').tap();
 await el('resetDialogue').tap();await play(8);
 assert.ok(await page.evaluate(()=>played.slice(5).every(d=>Math.abs(d-1)<.001)&&hz.slice(5).every(h=>Math.abs(h-204)<3)));
 assert.equal(voices.length,4);assert.equal(plans.length,1);
}));

test('台词调节用于角色音色表试听，音色库试听保持原声',()=>withPanel(async(page,el)=>{
 const {voices}=await startVoiceSession(page,el,{initial:false,auto:false});
 await el('orb').tap();await page.locator('[data-tab=voices]').tap();
 await el('dialogueTune').tap();await el('dialogueSpeed').fill('1.25');
 await el('catalogListen').tap();await page.waitForFunction(()=>played.length===1);
 await el('voiceStop').tap();
 await el('castList').locator('.listen').first().tap();await page.waitForFunction(()=>played.length===2);
 assert.deepEqual(await page.evaluate(()=>played.map(d=>Math.round(d*1000))),[1000,800]);
 assert.equal(voices.length,2);
}));

test('手机震动音随读、试听和重播正常发声，旧设置不再操作马达',()=>withPanel(async(page,el)=>{
 await page.evaluate(()=>localStorage.setItem('preferences',JSON.stringify({...JSON.parse(localStorage.preferences),vibration:true,buzzMs:180})));
 await page.reload();
 await page.evaluate(()=>{
   const text='手机突然震了两下。他望了眼窗外，又低头看了看桌上的手机。';
   SillyTavern.getContext().chat[0].mes=text;
   document.querySelector('.mes_text').textContent=text;
   window.pulses=[];
   Object.defineProperty(navigator,'vibrate',{value:ms=>{pulses.push(ms);return true}});
 });
 await el('orb').tap();await page.locator('[data-tab=sounds]').tap();
 const content='SFX_手机振动_O=https://guji.test/audio/buzz.mp3=作者=80=90';
 await el('packInput').setInputFiles({name:'声音.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({content}))});
 await el('packLink').tap();await el('packStatus').filter({hasText:'新增 1'}).waitFor();
 await page.locator('[data-tab=settings]').tap();
 await el('settings').locator('summary').filter({hasText:'空间音效'}).tap();
 for(const id of ['vibration','buzzMs','buzzTest'])assert.equal(await el(id).count(),0);
 for(const id of ['spatial','musicSpace','ambientSpace','fxSpace','reverb'])assert.ok(await el(id).isVisible());
 const prefs=await page.evaluate(()=>JSON.parse(localStorage.preferences));
 assert.ok(!Object.hasOwn(prefs,'vibration')&&!Object.hasOwn(prefs,'buzzMs'));
 const play=async (button,n)=>{
   await page.locator('[data-tab=player]').tap();await el(button).tap();
   await page.waitForFunction(n=>played.length===n,n);
   await el('orb').tap();
 };
 await play('play',1);
 assert.deepEqual(await page.evaluate(()=>pulses),[]);
 await el('list').getByRole('button',{name:'试听',exact:true}).tap();
 await page.waitForFunction(()=>played.length===2);
 assert.deepEqual(await page.evaluate(()=>pulses),[]);
 await play('redo',3);
 assert.deepEqual(await page.evaluate(()=>pulses),[]);
}));

test('持续动作从副 API 到正文跨段循环，显示真实字位，旧楼重播复用范围',()=>withPanel(async(page,el)=>{
 const {voices}=await startVoiceSession(page,el,{initial:false,auto:false});
 const text=['脚步响起。','穿过长廊。','走到门前。','停了下来。'];
 const prompts=[];
 await page.evaluate(rows=>{
   SillyTavern.getContext().chat[0].mes=rows.join('\n');
   document.querySelector('.mes_text').innerHTML=rows.map(s=>'<p>'+s+'</p>').join('');
   window.effects=[];
   const start=AudioBufferSourceNode.prototype.start,stop=AudioBufferSourceNode.prototype.stop;
   AudioBufferSourceNode.prototype.start=function(...args){
     if(this.loop)effects.push({n:args.length,start:this.context.currentTime,at:GujiGramophone.getProgress().position});
     return start.apply(this,args);
   };
   AudioBufferSourceNode.prototype.stop=function(...args){
     if(this.loop)Object.assign(effects.at(-1),{stop:this.context.currentTime,until:GujiGramophone.getProgress().position});
     return stop.apply(this,args);
   };
 },text);
 await page.route('https://relay.test/**',r=>{
   if(r.request().method()==='OPTIONS')return r.fallback();
   const [system,data]=r.request().postDataJSON().messages;
   prompts.push(system.content);
   const [{id}]=JSON.parse(data.content).available;
   const cues=[{id,kind:'fx',line:1,word:'脚步',endLine:3,endWord:'门前',seconds:.2}];
   return r.fulfill({headers:{'access-control-allow-origin':'*'},json:{content:JSON.stringify({cues,voices:[]})}});
 });
 await el('orb').tap();await page.locator('[data-tab=sounds]').tap();
 const items=[{kind:'fx',name:'脚步',url:'https://guji.test/audio/steps.wav'}];
 await el('packInput').setInputFiles({name:'test.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({format:'guji-library-1',items}))});
 await el('packLink').tap();await el('packStatus').filter({hasText:'新增 1'}).waitFor();
 await page.locator('[data-tab=player]').tap();
 for(const count of [1,2]){
   await el('play').tap();
   await page.waitForFunction(()=>GujiGramophone.getProgress().state==='ended',null,{timeout:10000});
   const effects=await page.evaluate(()=>window.effects);
   assert.equal(effects.length,count);
   const last=effects.at(-1);
   // A clip can join after the speech clock starts. The test fixture must
   // still land within the first character and cover the full action.
   assert.equal(last.n,2);assert.equal(Math.floor(last.at),0);
   assert.ok(last.until>=14&&last.until<=15,JSON.stringify(last));
   assert.ok(last.stop-last.start>2.6,JSON.stringify(last));
   await el('orb').tap();
   assert.match(await el('list').textContent(),/第 1–14 字.*约 2.8 秒.*持续/);
 }
 assert.equal(prompts.length,1);assert.match(prompts[0],/endWord/);
 assert.equal(voices.length,4);
 await el('list').getByText('试听',{exact:true}).first().tap();
 await page.waitForFunction(()=>effects.length===3);
 assert.equal(await page.evaluate(()=>effects.at(-1).n),3);
}));

test('无循环标记的短音频在六路重叠下无缺口，过终点后静音',()=>withPanel(async page=>{
 const result=await page.evaluate(async()=>{
   const {Player,keyOf}=await import('/player.js');
   const rate=48000,ac=new OfflineAudioContext(1,rate*4,rate);
   const p=new Player({fxIn:0,fxOut:0},null,()=>{});
   p.ac=ac;p.buses.fx=ac.destination;
   const buffer=ac.createBuffer(1,rate/4,rate);
   buffer.getChannelData(0).fill(.05,rate/8);
   for(let i=0;i<6;i++){
     const c={at:0,kind:'fx',id:'sample'+i,until:i<4?2:3};
     p.cues.push(c);
     p.clips.set(keyOf(c),{item:{loop:false},buffer,scale:1,offset:.125});
   }
   p.syncLoops(0);
   const first=ac.suspend(2),second=ac.suspend(3),done=ac.startRendering();
   await first;p.syncLoops(2);await ac.resume();
   await second;p.syncLoops(3);await ac.resume();
   const data=(await done).getChannelData(0);
   const check=(start,end,v)=>data.slice(rate*start,rate*end).every(x=>Math.abs(x-v)<1e-5);
   return [check(0,1.99,.3),check(2.01,2.99,.1),check(3.01,4,0)];
 });
 assert.deepEqual(result,[true,true,true]);
}));

test('旧版手改配音提示词原样升级，默认分段只在确认后加入，测试请求只带返回格式',()=>withPanel(async(page,el)=>{
 const old='  只保留我的内容。\n\n动作随我写的节奏。  \n';
 await page.evaluate(rules=>localStorage.setItem('preferences',JSON.stringify({
   controlsVersion:1,orbEnabled:true,site:'manual',base:'https://relay.test/v1',model:'fixture',rules,
   promptPresets:[{name:'旧版',rules:'存档'}]
 })),old);
 const sent=[];
 await page.route('https://relay.test/**',r=>{
   const req=r.request(),headers={'access-control-allow-origin':'*'};
   if(req.method()==='OPTIONS')return r.fulfill({status:204,headers:{...headers,'access-control-allow-methods':'GET, POST','access-control-allow-headers':req.headers()['access-control-request-headers']}});
   sent.push(req.postDataJSON().messages[0].content);
   return r.fulfill({headers,json:{content:'{"cues":[]}'}});
 });
 const open=async()=>{await page.reload();await el('orb').tap();await page.locator('[data-tab=settings]').tap()};
 await open();assert.equal(await el('rules').inputValue(),old);
 await el('save').tap();await open();assert.equal(await el('rules').inputValue(),old);
 await el('apiTest').tap();
 await page.waitForFunction(()=>document.querySelector('#guji-gramophone').shadowRoot.getElementById('notice').textContent.includes('测试成功'));
 assert.equal(sent[0].split('\n\n【返回格式】')[0],old);
 assert.doesNotMatch(sent[0],/只选符合|跨句|已绑定的人|双[方]|模板/);
 const draft=el('rulesDraft'),ref=el('editorBody').locator('.rule-reference');
 const toggle=ref.locator('summary'),pick=ref.locator('select'),append=ref.locator('button');
 const openRef=async()=>{await el('expandRules').tap();await toggle.tap()};
 await page.setViewportSize({width:320,height:640});
 await openRef();assert.equal(await pick.inputValue(),'持续动作');
 assert.equal(await draft.inputValue(),old);
 assert.ok(await ref.evaluate(v=>v.scrollWidth<=v.clientWidth));
 await pick.selectOption('人物分角');assert.equal(await draft.inputValue(),old);
 await append.tap();assert.ok((await draft.inputValue()).includes('【人物分角】'));
 await el('editorCancel').tap();assert.equal(await el('rules').inputValue(),old);
 await openRef();await append.tap();
 const merged=await draft.inputValue();
 assert.ok(merged.startsWith(old+'\n\n【持续动作】'));
 assert.doesNotMatch(merged,/【人物分角】|【选音与定位】/);
 await toggle.tap();assert.ok(await append.isDisabled());
 await el('editorSave').tap();await open();
 assert.equal(await el('rules').inputValue(),merged);
 const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('preferences')));
 assert.equal(stored.rules,merged);
 assert.deepEqual(stored.promptPresets,[{name:'旧版',rules:'存档'}]);
}));

test('段末动作和环境音收尾，自动接播等候期间只留配乐',()=>withPanel(async page=>{
 const result=await page.evaluate(async()=>{
   const {Player,keyOf}=await import('/player.js');
   const {story,parsePlan}=await import('/score.js');
   const rate=48000,ac=new OfflineAudioContext(1,rate*5,rate);
   const p=new Player({fxIn:0,fxOut:0,ambientIn:0,ambientOut:0,musicIn:0,musicOut:0,speed:60},null,()=>{});
   p.ac=ac;
   const make=(kind,id)=>({kind,id,name:id,loop:true,preset:true});
   const assets=[make('fx','hit'),make('fx','steps'),make('ambient','wind'),make('music','bed')];
   const book=story(['响走','静']);
   const plan=parsePlan({cues:[
     {kind:'fx',id:'hit',word:'响',wait:true,line:1},
     {kind:'fx',id:'steps',word:'走',endLine:1,line:1},
     {kind:'ambient',id:'wind',endLine:1,line:1},
     {kind:'music',id:'bed',line:1}
   ]},book,assets,false);
   p.state='playing';p.book=book;p.last=0;p.hold=true;p.cues=plan;p.lastPreload=0;
   for(const c of plan){
     const item=assets.find(it=>it.id===c.id);
     p.buses[c.kind]=ac.destination;
     const buf=ac.createBuffer(1,rate*(item.id==='steps'?4:.25),rate);
     buf.getChannelData(0).fill(.05);
     p.clips.set(keyOf(c),{buffer:buf,item,scale:1,offset:0});
   }
   p.syncLoops(0);p.fire(-1,0);
   const wait=p.waitUntil;
   const ticks=[1.25,2.25,3.25].map(t=>ac.suspend(t)),done=ac.startRendering();
   for(const tick of ticks){await tick;p.tick();await ac.resume()}
   const data=(await done).getChannelData(0);
   const sample=t=>Math.round(data[Math.round(t*rate)]*100);
   return [wait,p.state,...[.15,.5,1.5,2.5,3.5,4.9].map(sample)];
 });
 assert.deepEqual(result,[.25,'ended',15,10,15,5,5,5]);
}));

test('段间缓冲只听到配乐，浏览器推迟刷新也按语音时钟停下动作和环境音',()=>withPanel(async page=>{
 const runs=await page.evaluate(async()=>{
   const {Player}=await import('/player.js');
   const {story}=await import('/score.js');
   const run=async mode=>{
     const rate=48000,ac=new OfflineAudioContext(1,rate*5,rate);
     const book=story(['起步。','走到窗边。']);
     const plan=[{kind:'music',id:'music',at:0},{kind:'ambient',id:'wind',at:0,until:3},
       {kind:'ambient',id:'street',layer:2,at:0},{kind:'fx',id:'long',at:0,wait:true},
       {kind:'fx',id:'short',at:0,until:3},{kind:'fx',id:'steps',at:0,until:6}];
     const bank={async resolve(item){
       const buffer=ac.createBuffer(1,item.id==='long'?rate*5:rate/8,rate);
       buffer.getChannelData(0).fill(.01*2**plan.indexOf(item));
       return {buffer,item,offset:0,scale:1};
     }};
     const p=new Player({speed:60,musicIn:0,musicOut:0,fxIn:0,fxOut:.05,ambientIn:0,ambientOut:.1},bank,()=>{});
     p.ac=ac;
     for(const key of ['music','fx','ambient','narrator'])p.buses[key]=ac.destination;
     // Distinct test levels above identify every track. The silent voice
     // still uses the real scheduler and a controlled second cache read.
     ac.decodeAudioData=async()=>ac.createBuffer(1,rate,rate);
     let reads=0,resume;
     const pending=new Promise(r=>resume=r);
     const cache={async get(){if(++reads===2&&mode!=='ready')await pending;return new ArrayBuffer(1)}};
     await p.load(book,plan,{},false,new AbortController().signal,0,{narrator:{},cache});
     p.begin();clearInterval(p.timer);
     const next=p.nextBlock;
     if(mode==='ready')await next.job;
     const t={ready:1,late:2,pending:3}[mode];
     const first=ac.suspend(Math.min(t,2)),second=mode==='pending'?ac.suspend(t):null;
     const middle=ac.suspend(t+.65),last=ac.suspend(t+1);
     const done=ac.startRendering();
     await first;
     if(mode==='late'){resume();await next.job}
     p.tick();
     await ac.resume();
     if(mode==='pending'){
       await second;resume();await next.job;p.tick();await ac.resume();
     }
     await middle;p.tick();await ac.resume();
     await last;p.tick();await ac.resume();
     const data=(await done).getChannelData(0);
     const sample=t=>Math.round(data[Math.round(t*rate)]*100);
     return [sample(.5),sample(1.2),sample(t+.25),sample(t+.9),sample(4.8),p.state];
   };
   return [await run('pending'),await run('ready'),await run('late')];
 });
 // 63 = all tracks, 1 = music only, 37 = music + street + steps, 5 = music + street.
 assert.deepEqual(runs,[[63,1,37,5,0,'ended'],[63,37,37,5,0,'ended'],[63,1,37,5,0,'ended']]);
}));

test('等新楼正文和首句配音时同一首配乐不重启，关闭接播立即停止',()=>withPanel(async(page,el)=>{
 await startVoiceSession(page,el,{initial:false});
 await page.evaluate(()=>{
   SillyTavern.getContext().chat[0].mes=document.querySelector('.mes_text').textContent='雨停了。';
   window.musicEvents=[];
   for(const name of ['start','stop']){
     const orig=AudioBufferSourceNode.prototype[name];
     AudioBufferSourceNode.prototype[name]=function(...args){
       if(this.loop)musicEvents.push(name);
       return orig.apply(this,args);
     };
   }
 });
 const plans=[];
 await page.route('https://relay.test/**',async r=>{
   if(r.request().method()==='OPTIONS')return r.fallback();
   const plan=JSON.parse(r.request().postDataJSON().messages[1].content);
   plans.push(plan);
   const cues=plans.length===1?[{line:1,kind:'music',id:plan.available[0].id}]:[];
   return r.fulfill({headers:{'access-control-allow-origin':'*'},json:{content:JSON.stringify({cues,voices:[]})}});
 });
 await el('orb').tap();await page.locator('[data-tab=sounds]').tap();
 const items=[{kind:'music',name:'背景测试',url:'https://guji.test/audio/bed.wav'}];
 await el('packInput').setInputFiles({name:'test.json',mimeType:'application/json',
   buffer:Buffer.from(JSON.stringify({format:'guji-library-1',items}))});
 await el('packLink').tap();await el('packStatus').filter({hasText:'新增 1'}).waitFor();
 await page.locator('[data-tab=player]').tap();await el('play').tap();
 const waitForEnd=id=>page.waitForFunction(id=>{
   const p=GujiGramophone.getProgress();return p.state==='ended'&&p.messageId===id;
 },id);
 const events=()=>page.evaluate(()=>musicEvents);
 await waitForEnd(0);
 assert.deepEqual(await events(),['start']);
 let release;
 const pending=new Promise(done=>release=done);
 await page.route('https://api.xiaomimimo.com/**',async r=>{
   if(r.request().method()==='POST')await pending;
   return r.fallback();
 });
 try{
   const request=page.waitForRequest(r=>r.url().includes('api.xiaomimimo.com')&&r.method()==='POST');
   await page.evaluate(()=>reply('他推开了窗。'));
   await request;
   assert.equal(plans[1].playing.music.id,plans[0].available[0].id);
   assert.deepEqual(await events(),['start']);
 }finally{release()}
 await waitForEnd(1);
 assert.deepEqual(await events(),['start']);
 await el('orb').tap();await page.locator('[data-tab=settings]').tap();
 await el('auto').uncheck();
 assert.deepEqual(await events(),['start','stop']);
}));

test('向上加载已对模型隐藏的旧角色楼，双击只开菜单，重提取只重做所选楼的方案和人声',()=>withPanel(async(page,el)=>{
 const {voices,plans}=await startVoiceSession(page,el,{initial:false,auto:false});
 await page.evaluate(()=>{
   const ctx=SillyTavern.getContext(),chat=document.querySelector('#chat');
   ctx.name2='叶申';
   ctx.chat=Array.from({length:210},(_,i)=>({name:ctx.name2,is_user:false,is_system:i<200,mes:'天亮了。“第'+i+'句。”'}));
   chat.innerHTML='';
   window.loadHistory=(from,to)=>{
     for(let i=to;i>=from;i--){
       const m=ctx.chat[i];
       chat.insertAdjacentHTML('afterbegin','<div class="mes" mesid="'+i+'" is_system="'+m.is_system+'"><div class="mes_buttons"></div><div class="mes_text"><strong>'+m.mes+'</strong></div></div>');
     }
   };
   loadHistory(200,209);
   chat.scrollTop=chat.scrollHeight;
 });
 const ended=n=>page.waitForFunction(n=>started.length===n&&GujiGramophone.getProgress().state==='ended',n,{timeout:7000});
 await menuAction(page,el,'menuStart',209);await ended(2);
 await page.evaluate(()=>{loadHistory(190,199);document.querySelector('#chat').scrollTop=0});
 await openMenu(page,el,191);
 assert.equal(plans.length,1);assert.equal(voices.length,2);
 await el('menuStart').tap();await ended(4);
 await menuAction(page,el,'menuStart',191);await ended(6);
 assert.equal(plans.length,2);assert.equal(voices.length,4);
 await menuAction(page,el,'menuFresh',191);await ended(8);
 await el('orb').tap();assert.match(await el('floorPlan').textContent(),/^191 楼/);
 await el('fresh').tap();await ended(10);
 await menuAction(page,el,'menuStart',209);await ended(12);
 assert.deepEqual(plans.map(p=>p.paragraphs[0].text),[209,191,191,191].map(i=>'天亮了。“第'+i+'句。”'));
 assert.deepEqual(voices.map(v=>v[1]),[209,191,191,191].flatMap(i=>['天亮了。','第'+i+'句。']));
 assert.deepEqual(await page.evaluate(()=>started),[209,209,191,191,191,191,191,191,191,191,209,209]);
 assert.equal(await page.evaluate(()=>SillyTavern.getContext().chat[191].is_system),true);
}));

test('隐藏楼只允许手动播放角色正文，不自动发请求，不响应系统通知、工具、用户楼或隐藏块',()=>withPanel(async(page,el)=>{
 const {plans,voices}=await startVoiceSession(page,el,{initial:false,auto:true});
 await page.evaluate(()=>{
   const ctx=SillyTavern.getContext(),chat=document.querySelector('#chat');
   ctx.name2='叶申';chat.innerHTML='';
   ctx.chat=[{name:'SillyTavern System'},{name:'叶申',extra:{type:'generic'}},{name:'叶申',extra:{tool_invocations:[{}]}},
     {name:'叶申',is_user:true},{name:'叶申',extra:{isSmallSys:true}},{name:'另一位',original_avatar:'other.png'},{name:'叶申'}]
     .map((v,i)=>({is_system:true,mes:'消息'+i+'。',...v}));
   ctx.chat.forEach((m,i)=>chat.insertAdjacentHTML('beforeend','<div class="mes" mesid="'+i+'" is_system="true"><div class="mes_buttons"></div><div class="mes_text">'+m.mes+'</div></div>'));
   document.querySelector('.mes[mesid="6"] .mes_text').insertAdjacentHTML('beforeend','<details open><summary>状态</summary><p>不读的内容</p></details>');
   hooks.MESSAGE_RECEIVED(6);hooks.CHARACTER_MESSAGE_RENDERED(6);hooks.GENERATION_ENDED();
 });
 for(const selector of [0,1,2,3,4].map(id=>'.mes[mesid="'+id+'"] .mes_text').concat('details p')){
   const text=page.locator(selector);
   await text.tap();await text.tap();
   assert.equal(await el('readMenu').isVisible(),false,selector);
 }
 await openMenu(page,el,5);await el('menuCancel').tap();
 await openMenu(page,el,6);await el('menuCancel').tap();
 assert.equal(plans.length,0);assert.equal(voices.length,0);
}));

test('素材库整组移动只列其他已有分类，搜索时移动全组，刷新保留单条开关',()=>withPanel(async(page,el)=>{
 await page.setViewportSize({width:320,height:740});
 const show=async()=>{await el('orb').tap();await page.locator('[data-tab=sounds]').tap()};
 await show();
 const target='亲密 · 音效列表';
 const clips=(group,count,prefix)=>Array.from({length:count},(_,i)=>({
   group,kind:'fx',name:prefix+i,url:'https://guji.test/audio/'+prefix+i+'.wav'
 }));
 const items=[...clips('男声',4,'A'),...clips('女声',5,'B'),...clips(target,66,'C')];
 await el('imports').locator('summary').tap();
 await el('packInput').setInputFiles({name:'分类.json',mimeType:'application/json',
   buffer:Buffer.from(JSON.stringify({format:'guji-library-1',items}))});
 await el('packLink').tap();
 await el('libraryCount').filter({hasText:'共 75 条'}).waitFor();
 const mine=el('mine');
 const section=label=>mine.locator('.sound-group').filter({has:page.getByText(label,{exact:true})});
 const first=section('男声 · 4');
 await first.locator('.group-head button').tap();
 await first.getByLabel('启用素材 A2').uncheck();
 await el('libraryCount').filter({hasText:'启用 74 条'}).waitFor();
 const drop=first.locator('select'),move=first.getByText('整组移动 · 4',{exact:true});
 assert.ok(await move.isDisabled());
 assert.deepEqual(await drop.locator('option').allTextContents(),['选择已有分类','女声',target]);
 await drop.selectOption({label:target});
 assert.equal(await first.locator('.library-item').count(),4);
 assert.ok(await el('pages').evaluate(v=>v.scrollWidth<=v.clientWidth));
 await move.tap();
 await section(target+' · 70').waitFor();
 assert.equal(await first.count(),0);
 await el('localQuery').fill('B3');
 assert.equal(await mine.locator('.library-item').count(),1);
 await mine.locator('select').selectOption({label:target});
 await mine.getByText('整组移动 · 5',{exact:true}).tap();
 await section(target+' · 75').waitFor();
 assert.equal(await el('localQuery').inputValue(),'');
 await page.reload();await show();
 await section(target+' · 75').waitFor();
 assert.equal(await mine.locator('.sound-group').count(),1);
 assert.equal(await mine.locator('.group-move').count(),0);
 assert.equal(await mine.getByLabel('启用素材 A2').isChecked(),false);
 assert.equal(await mine.locator('.library-item').count(),75);
 assert.equal(await mine.getByText('B4',{exact:true}).count(),1);
 assert.equal(await el('libraryCount').textContent(),'共 75 条 · 启用 74 条');
 assert.equal(await page.evaluate(()=>played.length),0);
}));

test('整组移动中途写入失败会回滚，成功后保留音频、剪辑和目标开关，跳过临时缓存',()=>withPanel(async page=>{
 const result=await page.evaluate(async()=>{
   const {Bank}=await import('/library.js');
   const cfg={scope:'move-test',mb:10,disabledGroups:['室内']};
   const bank=await new Bank(cfg).init();
   const data=new Uint8Array([4,3,2,1]).buffer;
   const item={name:'门铃',kind:'fx',group:'铃声',loop:true,pace:'fast',trim:{start:1,end:3},keys:['别名']};
   await bank.add(item,data,'a');
   await bank.link({kind:'fx',name:'晚钟',url:'https://guji.test/audio/bell.wav',group:'铃声'});
   await bank.add(item,data,'cache',true);
   await bank.add({kind:'fx',group:'室内',name:'挂钟'},data,'z');
   const original=await bank.db('info','getAll');
   const put=IDBObjectStore.prototype.put;
   let writes=0,error;
   IDBObjectStore.prototype.put=function(...args){
     if(++writes===2)throw Error('写入失败');
     return put.apply(this,args);
   };
   try{await bank.moveGroup('铃声','室内')}catch(e){error=e.message}
   finally{IDBObjectStore.prototype.put=put}
   const rollback=await bank.db('info','getAll'),before=bank.assets.length;
   const count=await bank.moveGroup('铃声','室内');
   const reloaded=await new Bank(cfg).init();
   await reloaded.regroup(new Map([['别名',{group:'铃声',enabled:true}]]));
   const after=await reloaded.db('info','getAll');
   const expected=original.map(i=>i.group==='铃声'&&!i.temporary?{...i,group:'室内',edited:true}:i);
   return {error,rollback,original,before,count,after,expected,enabled:reloaded.assets.length,
     bytes:Array.from(new Uint8Array(await reloaded.db('clips','get','a')))};
 });
 assert.equal(result.error,'写入失败');
 assert.deepEqual(result.rollback,result.original);
 assert.equal(result.before,2);
 assert.equal(result.count,2);
 assert.deepEqual(result.after,result.expected);
 assert.equal(result.enabled,0);
 assert.deepEqual(result.bytes,[4,3,2,1]);
}));

test('批量检测时长覆盖旧链接及缓存，刷新保留，失败重试只读取缺失项，提取携带时长',()=>withPanel(async(page,el)=>{
 await page.setViewportSize({width:320,height:710});
 const requests=[],headers={'access-control-allow-origin':'*'};
 let fail=true,sent;
 await page.route('https://guji.test/audio/**',r=>{
   const name=r.request().url().split('/').pop();
   requests.push(name);
   if(fail&&name==='retry.wav')return r.fulfill({status:404});
   return r.fulfill({contentType:'audio/wav',body:wav()});
 });
 const tab=name=>page.locator('[data-tab='+name+']').tap();
 const show=async()=>{await el('orb').tap();await tab('sounds')};
 await show();
 const items=[
   {name:'SFX_脚步_慢速_L',kind:'fx',url:'https://guji.test/audio/slow.wav'},
   {name:'SFX_脚步_快速_O',kind:'fx',url:'https://guji.test/audio/fast.wav',duration:.285},
   {name:'SFX_门铃_O',kind:'fx',url:'https://guji.test/audio/retry.wav'},
   {name:'SFX_敲门_O',kind:'fx',url:'https://guji.test/audio/cached.wav',pace:'normal'}];
 await el('packInput').setInputFiles({name:'音效.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({format:'guji-library-1',items}))});
 await el('packLink').tap();await el('libraryCount').filter({hasText:'共 4 条'}).waitFor();
 await page.evaluate(async({url,data})=>{
   const {Bank}=await import('/library.js'),{hash}=await import('/score.js');
   const bank=await new Bank({scope:JSON.parse(localStorage.preferences).scope,mb:10}).init();
   await bank.add({forUrl:url},Uint8Array.from(atob(data),x=>x.charCodeAt(0)).buffer,'cache-'+hash(url),true);
 },{url:items[3].url,data:wav().toString('base64')});
 await page.reload();await show();
 const facts=name=>el('mine').locator('.library-item').filter({hasText:name}).locator('.sound-facts span').allTextContents();
 await el('mine').getByText('时长待测').first().waitFor();
 assert.deepEqual(await facts('慢速'),['时长待测','可循环','慢速']);
 assert.deepEqual(await facts('快速'),['0.285 秒','单次','快速']);
 assert.deepEqual(requests,[]);
 await el('scanDurations').tap();
 await el('durationStatus').filter({hasText:'检测完成 · 已补齐 2 条 · 失败 1 条'}).waitFor();
 assert.deepEqual(requests.sort(),['retry.wav','slow.wav']);
 assert.deepEqual(await facts('敲门'),['1 秒','单次','常速']);
 assert.deepEqual(await facts('门铃'),['检测失败','单次','速度未标']);
 assert.ok(await el('sounds').evaluate(n=>n.scrollWidth<=n.clientWidth+1));
 fail=false;await el('scanDurations').tap();await el('scanDurations').waitFor({state:'hidden'});
 assert.deepEqual(requests,['retry.wav','slow.wav','retry.wav']);
 assert.deepEqual(await page.evaluate(()=>played),[]);
 await page.reload();await show();
 await el('mine').getByText('1 秒',{exact:true}).first().waitFor();
 assert.deepEqual(await facts('门铃'),['1 秒','单次','速度未标']);
 assert.equal(await el('scanDurations').isVisible(),false);
 await page.route('https://relay.test/**',r=>{
   if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:{...headers,'access-control-allow-methods':'GET, POST','access-control-allow-headers':r.request().headers()['access-control-request-headers']}});
   sent=JSON.parse(r.request().postDataJSON().messages[1].content).available;
   return r.fulfill({headers,json:{choices:[{message:{content:'{"cues":[]}'}}]}});
 });
 await tab('settings');await el('ai').check();await el('site').selectOption('manual');
 await el('base').fill('https://relay.test/v1');await el('model').fill('test-model');await el('save').tap();
 await tab('player');
 const request=page.waitForResponse(r=>r.url().startsWith('https://relay.test/')&&r.request().method()==='POST');
 await el('play').tap();await request;
 assert.deepEqual(sent.map(i=>i.duration).sort(),[.285,1,1,1]);
 assert.doesNotMatch(JSON.stringify(sent),/guji\.test/);
}));

test('时长检测可随时停止，保留已完成项，试听补齐时长不丢失编辑和开关',()=>withPanel(async(page,el)=>{
 const base='https://guji.test/audio/';
 const show=async()=>{await el('orb').tap();await page.locator('[data-tab=sounds]').tap()};
 await show();
 const items=['门铃','脚步','敲门','钟声','木门','风铃'].map((name,i)=>({name,kind:'fx',url:base+i+'.wav'}));
 await el('packInput').setInputFiles({name:'音效.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({format:'guji-library-1',items}))});
 await el('packLink').tap();await el('libraryCount').filter({hasText:'共 6 条'}).waitFor();
 const hits=[];
 await page.route(base+'**',r=>{
   hits.push(r.request().url());
   if(hits.length===1)return r.fulfill({contentType:'audio/wav',body:wav()});
 });
 await el('scanDurations').tap();
 await el('durationStatus').filter({hasText:'1 / 6'}).waitFor();
 await el('scanDurations').tap();await el('durationStatus').filter({hasText:'已停止 · 已补齐 1 条'}).waitFor();
 assert.ok(hits.length<items.length);
 await page.unroute(base+'**');
 const rows=el('mine').locator('.library-item');
 assert.equal(await rows.filter({hasText:'时长待测'}).count(),5);
 const pending=rows.filter({hasText:'时长待测'}).first();
 const name=await pending.locator('strong').textContent();
 await pending.locator('input').uncheck();
 await pending.getByText('试听').tap();
 await rows.filter({hasText:'1 秒'}).nth(1).waitFor();
 await page.reload();await show();
 const row=rows.filter({hasText:name});
 assert.match(await row.textContent(),/1 秒/);assert.equal(await row.locator('input').isChecked(),false);
 await row.getByText('编辑').tap();await el('mine').getByLabel('音源链接').fill(base+'other.wav');
 await el('mine').getByText('保存',{exact:true}).tap();
 await row.getByText('时长待测').waitFor();
 assert.equal(await rows.filter({hasText:'1 秒'}).count(),1);
}));

test('时长检测晚于修改、删除或重导入时，结果不会覆盖用户操作',()=>withPanel(async page=>{
 const saved=await page.evaluate(async()=>{
   const {Bank}=await import('/library.js');
   const cfg={scope:'probe-test',mb:10};
   const bank=await new Bank(cfg).init();
   const entry={name:'门铃',kind:'fx',url:'https://guji.test/audio/door.wav'};
   await bank.link(entry);const original=bank.visible[0];
   await bank.edit(original.id,'新门铃','fx','日常');await bank.mute(original.id,true);
   await bank.rememberDuration(original,2.345);
   await bank.link(entry);
   const good=(await new Bank(cfg).init()).visible[0];
   await bank.edit(original.id,'替换','fx','日常','https://guji.test/audio/new.wav');
   await bank.rememberDuration(original,7.5);
   const replaced=(await new Bank(cfg).init()).visible[0];
   await bank.remove(original.id);
   await bank.rememberDuration(replaced,8);
   return [good.name,good.muted,good.duration,'duration' in replaced,(await new Bank(cfg).init()).visible.length];
 });
 assert.deepEqual(saved,['新门铃',true,2.345,false,0]);
}));
