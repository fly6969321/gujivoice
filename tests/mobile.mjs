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
window.SillyTavern={getContext:()=>ctx};
for(const type of ['click','dblclick','touchend','pointerup'])
 document.querySelector('#chat').addEventListener(type,e=>e.stopPropagation());
window.played=[];
const orig=AudioBufferSourceNode.prototype.start;
AudioBufferSourceNode.prototype.start=function(...args){played.push(this.buffer.duration);return orig.apply(this,args)};
</script>
<script type="module" src="/index.js"></script>`;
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

test('手机触摸开启小鸡，正文连点从指定字开始，同一次手势只播放一次，暂停后可跳读',()=>withPanel(async(page,el)=>{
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
   await el('orb').tap();await el('layer').waitFor({state:'visible'});await el('close').tap();
   await page.locator('.mes_text button').tap();await page.locator('.mes_text button').tap();
   assert.equal((await status()).state,'idle');
   const knock=await point('.mes_text b',2);
   await pair(knock);
   await page.waitForFunction(()=>GujiGramophone.getProgress().state==='playing');
   assert.equal(await current(),'敲');
   await page.waitForTimeout(520);
   assert.equal(await current(),'敲');
   assert.equal(Math.floor((await status()).position),7);
   assert.equal(await page.evaluate(()=>played.filter(duration=>duration<4).length),1);
   await page.locator('.guji-floor button').first().tap();
   assert.equal((await status()).state,'paused');
   await pair(await point('.mes_text p:nth-child(2)',2));
   await page.waitForFunction(()=>GujiGramophone.getProgress().state==='playing');
   assert.equal(await current(),'近');
   await page.evaluate(()=>GujiGramophone.stop());
   await page.mouse.dblclick(...knock);
   await page.waitForFunction(()=>GujiGramophone.getProgress().state==='playing');
   assert.equal(await current(),'敲');
   await page.evaluate(()=>GujiGramophone.stop());
   await el('orb').tap();await page.locator('[data-tab=settings]').tap();
   await el('orbEnabled').uncheck();await el('save').tap();
   await page.reload();
   await page.waitForFunction(()=>!!window.GujiGramophone);
   assert.equal(await el('orb').isVisible(),false);
}));

test('手机原生选文件支持声临其境预设、列表和重新选同一份文件，下载确认后刷新仍可试听',()=>withPanel(async(page,el)=>{
   const audio=[];
   page.on('request',r=>{if(r.url().includes('/audio/'))audio.push(r.url())});
   await el('orb').tap();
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
   await el('packItems').getByText('SFX_敲门',{exact:false}).waitFor();
   assert.match(await el('packStatus').innerText(),/动作.json.*可下载 1/);
   assert.equal(audio.length,0);
   await pick('packFile',fixture('损坏.json','{'));
   await page.waitForFunction(()=>document.querySelector('#guji-gramophone').shadowRoot.getElementById('packStatus').textContent.includes('格式不完整'));
   assert.ok(await el('packFetch').isDisabled());
   assert.equal(await el('packItems').locator('label').count(),0);
   await pick('upload',single);
   await el('packItems').getByText('SFX_敲门',{exact:false}).waitFor();
   const multi=fixture('st-is-audio-asset-all.json',JSON.stringify({下雨:{content:'Ambiance_雨=https://guji.test/audio/rain.mp3',enabled:false},门:{enabled:true,content:src}}));
   await pick('packFile',[multi,fixture('链接.txt','https://guji.test/audio/walk.mp3?key=a=b')]);
   await el('packSelect').waitFor();
   assert.equal(await el('packSelect').locator('option').count(),3);
   await el('packSelect').selectOption('2');
   assert.match(await el('packItems').textContent(),/walk/);
   await el('packSelect').selectOption('1');
   assert.match(await el('packItems').textContent(),/SFX_敲门/);
   assert.equal(audio.length,0);
   await el('packFetch').tap();
   await el('commitImport').waitFor();
   assert.deepEqual(audio,['https://guji.test/audio/knock.mp3']);
   await el('commitImport').tap();
   await el('mine').getByText('SFX_敲门',{exact:false}).waitFor();
   await el('close').tap();
   await page.reload();
   await el('orb').tap();await page.locator('[data-tab=sounds]').tap();
   await el('mine').getByText('SFX_敲门',{exact:false}).waitFor();
   await el('mine').getByText('试听',{exact:true}).tap();
   await page.waitForFunction(()=>played.length===1);
   assert.equal(audio.length,1);
   await el('imports').locator('summary').tap();
   await el('pastePack').tap();
   await el('packText').fill('https://guji.test/audio/walk.mp3\n新提示=https://guji.test/audio/ping.mp3');
   await el('packLoad').tap();
   assert.equal(await el('packItems').locator('label').count(),2);
   assert.equal(audio.length,1);
   assert.ok(await page.locator('#guji-gramophone').locator('#pages').evaluate(x=>x.scrollWidth<=x.clientWidth));
}));

test('测试音效库独立验证本次输入的密钥和 MP3 解码，不发剧情、不播放、不写入密钥',()=>withPanel(async(page,el)=>{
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
     return route.fulfill({headers,path:fileURLToPath(new URL('../audio/knock.mp3',import.meta.url))});
   });
   await el('orb').tap();await page.locator('[data-tab=settings]').tap();
   await el('fs').fill('wrong');await el('testSound').tap();
   await el('soundTest').filter({hasText:'密钥无效'}).waitFor();
   await el('fs').fill('demo-token');await el('testSound').tap();
   await el('soundTest').filter({hasText:'解码正常'}).waitFor();
   assert.deepEqual(calls,[['knock','Token wrong'],['knock','Token demo-token']]);
   assert.equal(await page.evaluate(()=>played.length),0);
   assert.doesNotMatch(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage])),/demo-token/);
}));

test('内置剧情库不弹导入，分组搜索和跨刷新缓存可用，设置变更不影响内置目录',()=>withPanel(async(page,el)=>{
 const calls=[];
 await page.route('https://raw.githubusercontent.com/**',route=>{
    calls.push(decodeURIComponent(route.request().url()));
    return route.fulfill({path:fileURLToPath(new URL('../audio/knock.mp3',import.meta.url)),headers:{'access-control-allow-origin':'*'}});
 });
 const show=async()=>{
   await el('orb').tap();await page.locator('[data-tab=sounds]').tap();
   await el('builtinGroup').waitFor();
 };
 await show();
 assert.equal(await el('imports').evaluate(v=>v.open),false);
 assert.match(await el('packTotal').textContent(),/173 条/);
 assert.doesNotMatch(await el('builtinGroup').innerText(),/亲密/);
 assert.equal(await el('builtins').locator('.sound').count(),5);
 await el('builtinNext').tap();
 assert.match(await el('builtinPage').textContent(),/^2 \//);
 await el('builtinGroup').selectOption('日常动作');
 await el('builtinQuery').fill('键盘');
 assert.equal(await el('builtins').locator('button').count(),1);
 assert.equal(calls.length,0);
 await el('builtins').locator('button').tap();
 await page.waitForFunction(()=>played.length===1);
 assert.match(await el('builtins').textContent(),/已缓存/);
 assert.equal(calls.length,1);
 assert.match(calls[0],/\/SFX\/SFX_键盘打字.mp3$/);
 await page.reload();await show();
 await el('builtinQuery').fill('SFX_键盘打字_L');
 await el('builtins').locator('button').tap();
 await page.waitForFunction(()=>played.length===1);
 assert.equal(calls.length,1);
 assert.equal(await el('mine').locator('.sound').count(),0);
 await page.locator('[data-tab=settings]').tap();
 await el('intimate').check();await el('save').tap();
 await page.locator('[data-tab=sounds]').tap();
 assert.doesNotMatch(await el('builtinGroup').innerText(),/亲密/);
 await el('builtinQuery').fill('');
 assert.match(await el('packTotal').textContent(),/173 条/);
 assert.equal(await el('builtins').locator('.sound').count(),5);
 assert.equal(calls.length,1);
 for(const width of [320,390,430]){
   await page.setViewportSize({width,height:780});
   assert.ok(await el('pages').evaluate(v=>v.scrollWidth<=v.clientWidth));
 }
}));
