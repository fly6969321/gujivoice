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
   assert.equal(await page.evaluate(()=>played.length),0);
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
   await el('orb').tap();await page.locator('[data-tab=sounds]').tap();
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
     return route.fulfill({headers,contentType:'audio/wav',body:wav()});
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

test('双文件入库、分组与单条开关、编辑、重载、试听和删除',()=>withPanel(async(page,el)=>{
 const show=async()=>{await el('orb').tap();await page.locator('[data-tab=sounds]').tap()};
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

test('匿名检索用正确页长与中文关键词，不强制试听，可直接收录并显示来源',()=>withPanel(async(page,el)=>{
 const queries=[],headers={'access-control-allow-origin':'*'};
 await page.route('https://api.openverse.org/**',r=>{
   queries.push(new URL(r.request().url()).searchParams);
   return r.fulfill({headers,json:{results:[{id:'x',title:'Door opening',url:'https://cdn.freesound.org/door.wav',duration:1000,license:'by',license_version:'4.0'}]}});
 });
 await page.route('https://cdn.freesound.org/**',r=>r.fulfill({headers,contentType:'audio/wav',body:wav()}));
 await el('orb').tap();await page.locator('[data-tab=sounds]').tap();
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
 const settings=async()=>{await el('orb').tap();await page.locator('[data-tab=settings]').tap()};
 await settings();assert.ok(await el('useFs').isChecked());assert.ok(await el('useOv').isChecked());
 await el('fs').fill('mock-key');await el('keepFs').check();await el('testSound').tap();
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

test('配音页跨服务拉取、试听、刷新和正文播放，暂停、恢复和停止与高亮同步',()=>withPanel(async(page,el)=>{
 const calls=[],headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
 const audio=wav();
 await page.route(/^https:\/\/(?:api\.fish\.audio|api\.xiaomimimo\.com|openspeech\.bytedance\.com)\//,r=>{
   const req=r.request(),host=new URL(req.url()).hostname;
   if(req.method()==='OPTIONS')return r.fulfill({status:204,headers:{...headers,'access-control-allow-methods':'GET, POST','access-control-allow-headers':req.headers()['access-control-request-headers']||'*'}});
   if(req.method()==='GET')return r.fulfill({headers,json:{items:[{_id:'fish-1',title:'测试一'},{_id:'fish-2',title:'测试二'}],total:2}});
   const body=req.postDataJSON();calls.push([host,body]);
   if(host==='api.fish.audio')return r.fulfill({headers,body:audio,contentType:'audio/wav'});
   if(host==='api.xiaomimimo.com')return r.fulfill({headers,json:{choices:[{message:{audio:{data:audio.toString('base64')}}}]}});
   return r.fulfill({headers,contentType:'text/event-stream',body:'data: '+JSON.stringify({code:0,data:audio.toString('base64')})+'\n\ndata: {"code":20000000}\n\n'});
 });
 const open=async()=>{await el('orb').tap();await page.locator('[data-tab=voices]').tap()};
 await open();
 assert.equal(await el('voiceOn').isChecked(),false);
 await el('voiceKey').fill('fixture-xiaomi');
 await el('voiceKeep').check();
 await el('dialogueService').selectOption('doubao');
 await el('voiceKey').fill('fixture-doubao');
 await el('dialogueVoice').selectOption('zh_male_m191_uranus_bigtts');
 await el('dialogueListen').tap();
 await page.waitForFunction(()=>played.length===1);
 assert.equal(calls[0][1].req_params.speaker,'zh_male_m191_uranus_bigtts');
 await el('voiceStop').tap();
 await el('dialogueService').selectOption('fish');
 await el('voiceKey').fill('fixture-fish');
 await el('voiceFetch').tap();await el('voiceStatus').filter({hasText:'已拉取 2'}).waitFor();
 await el('dialogueVoice').selectOption('fish-2');
 await el('voiceLine').fill('一次测试');await el('dialogueListen').tap();
 await page.waitForFunction(()=>played.length===2);
 assert.equal(calls[1][1].reference_id,'fish-2');assert.equal(calls[1][1].text,'一次测试');
 await el('voiceStop').tap();await el('voiceOn').check();
 for(const width of [320,390,430]){
   await page.setViewportSize({width,height:780});
   assert.ok(await el('pages').evaluate(v=>v.scrollWidth<=v.clientWidth));
 }
 await page.reload();await open();
 assert.equal(await el('voiceKey').inputValue(),'fixture-xiaomi');
 assert.equal(await el('dialogueVoice').inputValue(),'fish-2');
 assert.equal(await el('narratorVoice').inputValue(),'茉莉');
 assert.equal(await el('voiceOn').isChecked(),true);
 assert.doesNotMatch(await page.evaluate(()=>JSON.stringify(SillyTavern.getContext().extensionSettings)),/fixture-xiaomi|fixture-fish/);
 await page.evaluate(()=>{
   const text='窗外有雨。“我来了。”';
   const msg=document.querySelector('.mes_text');msg.innerHTML='<p>'+text+'</p>';
   SillyTavern.getContext().chat[0].mes=text;
 });
 await page.locator('[data-tab=player]').tap();await el('play').tap();
 await page.waitForFunction(()=>played.length===1&&GujiGramophone.getProgress().position>0);
 const status=()=>page.evaluate(()=>GujiGramophone.getProgress());
 await page.locator('.guji-floor button').first().tap();
 const paused=await status();assert.equal(paused.state,'paused');
 await page.waitForTimeout(200);assert.equal((await status()).position,paused.position);
 await page.locator('.guji-floor button').first().tap();
 await page.waitForFunction(()=>GujiGramophone.getProgress().state==='ended');
 assert.equal(await page.evaluate(()=>played.length),2);
 assert.equal(calls[2][1].messages.at(-1).content,'窗外有雨。');
 assert.equal(calls[3][1].text,'我来了。');assert.equal(calls.length,4);
 await page.evaluate(()=>GujiGramophone.stop());assert.equal((await status()).state,'idle');
}));
