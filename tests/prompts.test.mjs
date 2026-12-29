import {test} from 'node:test';
import assert from 'node:assert/strict';
import {editedRules,upgradeRules,sections,sectionText,rules} from '../prompts.js';
import {assignLines,splitSpeech} from '../casting.js';
import {requestPlan,story,parsePlan,completePlan} from '../score.js';
import {catalogue} from './fixtures.mjs';

const stock='为正在发生的剧情配音。音乐只选无歌词、无哼唱的轻音乐，按整场戏的情绪选择，跨楼延续。允许安静。环境要考虑室内外、远近和遮挡。仅给听得见的重要动作配声，忽略回忆、假设、比喻、否定和对白中的设想。注意双方人物的动作和反应。旁白与台词由插件另行朗读。';
test('只有完整旧默认词迁移，保留以旧版开头、旧版删改、首尾空白和换行',()=>{
 assert.equal(upgradeRules(stock),rules);
 assert.equal(editedRules(stock),stock);
 assert.equal(editedRules(' \n  '),rules);
 for(const value of [stock+'\n保留我的额外要求。',stock.slice(0,-1),'  '+stock+'\n','  甲\r\n乙\n ']){
   assert.equal(upgradeRules(value),value);
   assert.equal(editedRules(value.replaceAll('\r\n','\n'),value),value);
 }
 for(const key of Object.keys(sections))assert.ok(rules.includes(sectionText(key)));
});

test('副 API 收到编辑框原文和字段格式，开启联网、分角、斜体和 NPC 时不追加选音或演播规则',async t=>{
 const cfg={model:'fixture',base:'https://relay.test'},calls=[],logs=[];
 const book=story(['脚步声一直响到门口。']);
 book.rows[0].italics=[{start:0,end:3}];
 const cast={rules:'角色表原有规则',speakers:[{id:'v1',name:'甲',npcTypes:['年轻男NPC']}]};
 t.mock.method(globalThis,'fetch',async(_,opt)=>{
   calls.push(JSON.parse(opt.body).messages);
   return Response.json({content:JSON.stringify({cues:[{kind:'fx',id:'walk',line:1,word:'脚步',endLine:1,endWord:'门口'}]})});
 });
 const run=async(text,net,voices)=>{
   const data=await requestPlan({...cfg,rules:text,net,includeTagged:true,onInput:s=>logs.push(s)},book,catalogue,{},new AbortController().signal,voices);
   assert.equal(parsePlan(data,book,catalogue,net)[0].until,book.total-1);
   const [system,user]=calls.at(-1);
   const boundary='\n\n【返回格式】\n';
   assert.equal(system.content.slice(0,text.length+boundary.length),text+boundary);
   const format=system.content.slice(text.length+boundary.length);
   assert.doesNotMatch(format,/跨段|语气|心声用|优先|轻音乐|只配一次|双方|节奏|往下读|素材不足|切换|微微发颤|8 到 32/);
   assert.match(format,/line、word、endLine、endWord/);
   assert.match(logs.at(-1),/配音提示词 .*返回格式/);
   assert.doesNotMatch(logs.at(-1),/内置规则|我的词/);
   return {format,input:JSON.parse(user.content)};
 };
 const text='  我的词🌙\n\n保留空行  \n';
 const on=await run(text,true,cast);
 assert.match(on.format,/voices.*|speaker/);assert.match(on.format,/italic/);
 assert.match(on.format,/npcType/);assert.match(on.format,/query/);
 assert.deepEqual(on.input.cast,cast);
 assert.equal((await run(rules,true,cast)).format,on.format);
 const off=await run(text,false);
 assert.doesNotMatch(off.format,/voices|speaker|query|npcType|italic/);
 assert.equal(off.input.cast,undefined);
 assert.equal(off.input.paragraphs[0].italics,undefined);
 const removed=rules.replace(sectionText('持续动作'),'');
 const noSpanAdvice=await run(removed,true,cast);
 assert.equal(noSpanAdvice.format,on.format);
 assert.ok(!calls.at(-1)[0].content.includes('短素材由播放器自动循环'));
});

test('手改提示词与实际方案逐项核对，语气、选角、触发位置、备用词、时长和空间只取返回值',async t=>{
 const rules='  我的演播规则。\r\n保留换行。  ';
 const book=story(['他拍手，示意大家安静。','他想起那晚的敲门声。','走廊尽头他敲门两下。','林舟心想：“别走。”','他走远了。']);
 const cast={speakers:[{id:'v1',characters:'林舟'},{id:'v2',characters:'徐宁'}]};
 const output={cues:[
   {line:1,kind:'fx',word:'拍手',id:'net',query:'applause'},
   {line:2,kind:'fx',word:'敲门',id:'knock'},
   {line:3,kind:'fx',word:'敲门',id:'knock',query:'Soft Wood-Tap'},
   {line:4,kind:'fx',word:'别走',id:'net',query:'Whisper',startSec:1,seconds:7,pan:.2,room:'dry',spatial:'left'},
   {line:5,kind:'fx',word:'走远',id:'walk',delay:6},
   {line:5,kind:'fx',word:'走远',id:'walk',delay:8}
 ],voices:[{line:4,quote:1,character:'林舟',speaker:'v2',inner:true,tone:'愤怒'}]};
 t.mock.method(globalThis,'fetch',async(_,opt)=>{
   const {messages}=JSON.parse(opt.body);
   assert.ok(messages[0].content.startsWith(rules+'\n\n【返回格式】'));
   return Response.json({content:JSON.stringify(output)});
 });
 const reply=await requestPlan({rules,model:'fixture',base:'https://relay.test',net:true},book,catalogue,{},new AbortController().signal,cast);
 book.dialogues=assignLines(book,cast,reply.voices);
 const lines=splitSpeech(book).filter(s=>s.role==='dialogue');
 assert.deepEqual(lines.map(s=>[s.text,s.character,s.speaker,s.inner,s.tone]),[['别走。','林舟','v2',true,'愤怒']]);
 const cues=completePlan(book,{},catalogue,true,parsePlan(reply,book,catalogue,true));
 assert.deepEqual(cues.map(c=>c.id),['net','knock','knock','net','walk','walk']);
 assert.equal(cues[0].q,'applause');assert.equal(cues[2].backup,'Soft Wood-Tap');
 for(const c of cues.filter(c=>c.line!==4)){
   for(const k of ['seconds','spatial','room','filter','traits','away'])assert.equal(c[k],undefined,k);
 }
 const c=cues[3];
 assert.deepEqual([c.q,c.startSec,c.seconds,c.pan,c.room,c.spatial],['Whisper',1,7,.2,'dry','left']);
 assert.deepEqual(cues.slice(-2).map(c=>c.delay),[6,8]);
});
