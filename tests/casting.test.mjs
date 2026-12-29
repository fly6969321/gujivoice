import {test} from 'node:test';
import assert from 'node:assert/strict';
import {story,offline,parsePlan} from '../score.js';
import {assignLines,splitSpeech,narration,narratorFor,contactSpeaker} from '../casting.js';
const speakers=[{id:'v1',name:'云舟',characters:'林舟、林先生'},{id:'v2',name:'茉莉',characters:'徐宁、阿宁'}];
const cast={speakers},open={speakers:speakers.map(({id,name})=>({id,name}))};
const perform=(book,entries,roles=cast)=>splitSpeech({...book,dialogues:assignLines(book,roles,entries)});

test('手机按完整姓名和别名优先匹配，再查聊天分角，不猜测分类、旁白或重名',()=>{
 const roles={speakers:[...speakers,{id:'v3',characters:'旁白、男NPC、阿宁'}],
   previous:[{character:'林舟',speaker:'v2'},{character:'阿南',speaker:'v1'}]};
 assert.equal(contactSpeaker(roles,'林舟'),'v1');
 assert.equal(contactSpeaker(roles,' 林先生 '),'v1');
 assert.equal(contactSpeaker(roles,'阿南'),'v1');
 for(const name of ['林','阿宁','男NPC','旁白','云舟','','.*',null])assert.equal(contactSpeaker(roles,name),undefined);
});

test('旁白只按当前音色表中的明确指派切换，同名需区分接口，明确绑定优先',()=>{
 const db={provider:'doubao',name:'云舟'},mi={provider:'mimo',name:'茉莉'},fish={provider:'fish',name:'云舟'};
 const items=[db,mi];
 for(const rule of ['旁白用茉莉','旁白：茉莉','阿宁用云舟，旁白固定使用「茉莉」音色','小米 · 茉莉负责旁白','旁白音色=茉莉']){
   assert.equal(narratorFor(items,rule),mi,rule);
 }
 for(const rule of ['阿宁用茉莉','旁白不要用云舟','旁白用茉莉花','旁白用未知音色','旁白用豆包 3.0 云舟']){
   assert.equal(narratorFor(items,rule),undefined,rule);
 }
 assert.equal(narratorFor([...items,fish],'旁白用云舟'),undefined);
 assert.equal(narratorFor([...items,fish],'旁白用 Fish Audio 的云舟'),fish);
 assert.equal(narratorFor([...items,fish],'旁白用豆包 2.0 云舟'),db);
 const explicit={...fish,characters:'旁白'};
 assert.equal(narratorFor([...items,explicit],'旁白用茉莉'),explicit);
});

test('同段相同台词按顺序分角，副 API 明确选音优先于本地别称，台词不混进旁白',()=>{
 const book=story(['🌧️林先生说：“好。”阿宁说：“好。”']);
 const clips=perform(book,[{line:1,quote:1,speaker:'v2'},{line:1,quote:2,speaker:'v1'}]);
 assert.deepEqual(clips.map(s=>[s.text,s.character,s.speaker]),[
   ['🌧️林先生说：',undefined,undefined],['好。',undefined,'v2'],['阿宁说：',undefined,undefined],['好。',undefined,'v1']
 ]);
 assert.deepEqual(perform(book).filter(s=>s.speaker).map(s=>s.speaker),['v1','v2']);
 assert.deepEqual(assignLines(book,cast,[]),[]);
 assert.deepEqual(assignLines(book,cast,[{line:1,quote:1,speaker:'narrator'}]),[]);
 assert.equal(clips[1].start,Array.from('🌧️林先生说：').length);
 assert.equal(clips.at(-1).end,book.total);
});

test('无引号台词逐字定位，模型增写、重叠或不唯一的句子不会进入合成',()=>{
 const book=story(['🙂林舟：等我敲门。稍后再来。']);
 const entries=[{line:1,text:'不存在',speaker:'v2'},{line:1,text:'等我敲门。',character:'林舟',speaker:'v1'},
   {line:1,text:'敲门',speaker:'v2'},null,{}, {line:2,text:'台词',speaker:'v2'}];
 book.dialogues=assignLines(book,cast,entries);
 assert.deepEqual(splitSpeech(book).map(s=>s.text),['🙂林舟：','等我敲门。','稍后再来。']);
 assert.equal(narration(book)[0].length,book.rows[0].text.length);
 assert.deepEqual(offline(book,{},[{kind:'fx',name:'敲门',id:'knock'}]).filter(c=>c.kind==='fx'),[]);
 assert.equal(parsePlan({cues:[{line:1,word:'敲门',kind:'fx',id:'net',query:'knock'}]},book,[],true)[0].q,'knock');
 const twice=story(['好呀。好呀。']);
 assert.equal(assignLines(twice,open,[{line:1,text:'好呀。',speaker:'v2'}]).length,0);
 assert.equal(assignLines(twice,open,[{line:1,text:'好呀。',occurrence:2,speaker:'v2'}])[0].start,3);
});

test('模型辨别引用、对白和拟声，跨段引号延续音色，不会把无效 ID 交给 TTS',()=>{
 const book=story(['木门“吱呀”一声，他念着“春晓”二字。','「你还好吗？','我回来了。」“欢迎！”']);
 const clips=perform(book,[{line:1,quote:2,speaker:'narrator'},{line:2,quote:1,speaker:'云舟',character:'林舟'},
   {line:3,quote:1,speaker:'v1'},{line:3,quote:2,speaker:'fake-id'}],open);
 assert.deepEqual(clips.filter(s=>s.role==='dialogue').map(s=>[s.text,s.speaker]),[
   ['你还好吗？','v1'],['我回来了。','v1'],['欢迎！',undefined]
 ]);
 assert.equal(clips[0].role,'narrator');
 assert.match(narration(book)[0],/吱呀/);
});

test('历史音色和同楼前句都不能覆盖模型本句音色',()=>{
 const book=story(['“嗯。”“嗯。”“是。”“好。”“走吧。”']);
 const entries=['小郑','小江','小江','他','他'].map((character,i)=>({character,line:1,quote:i+1,speaker:['v2','v2','v1','v2','v1'][i]}));
 const roles={...open,previous:[{character:'小郑',speaker:'v1'}]};
 assert.deepEqual(perform(book,entries,roles).map(s=>s.speaker),['v2','v2','v1','v2','v1']);
});

test('对某人说的宾语不能抢走说话人的声音，下一句前的提示语也不能抢走上一句',()=>{
 const book=story(['林舟对阿宁说：“再见。”阿宁说道：“一路顺风。”']);
 const entries=[{line:1,quote:1,character:'林舟',speaker:'v1'},{line:1,quote:2,character:'徐宁',speaker:'v2'}];
 const roles={speakers:[open.speakers[0],speakers[1]]};
 assert.deepEqual(perform(book,entries,roles).filter(v=>v.speaker).map(v=>v.speaker),['v1','v2']);
 assert.deepEqual(perform(book,undefined,cast).filter(v=>v.speaker).map(v=>v.speaker),['v1','v2']);
});

test('提问、提醒或喊住某人时，冒号前的听者不能顶替说话人',()=>{
 for(const verb of ['问','追问','提醒','喊住','叮嘱','告诉']){
   const book=story(['林舟'+verb+'阿宁：“你吃了吗？”']);
   const model=[{line:1,quote:1,character:'林舟',speaker:'v1'}];
   for(const [roles,entries] of [[cast,undefined],[cast,model],[{speakers:[open.speakers[0],speakers[1]]},model]]){
     assert.equal(perform(book,entries,roles).at(-1).speaker,'v1',verb);
   }
 }
 assert.equal(perform(story(['阿宁：“好。”'])).at(-1).speaker,'v2');
 assert.equal(perform(story(['林舟问，阿宁说：“吃过了。”'])).at(-1).speaker,'v2');
});

test('同一段发言逐段重开引号，最后的闭引号之后恢复旁白',()=>{
 const book=story(['林舟说：“早安！','“明天见！”他转身离开。','夜色渐深。阿宁说：“晚安。”']);
 const clips=perform(book);
 assert.deepEqual(clips.map(s=>[s.text,s.speaker]),[
   ['林舟说：',undefined],['早安！','v1'],['明天见！','v1'],['他转身离开。',undefined],
   ['夜色渐深。',undefined],['阿宁说：',undefined],['晚安。','v2']
 ]);
 assert.equal(clips[3].role,'narrator');
 assert.equal(clips[3].start,Array.from('林舟说：“早安！“明天见！”').length);
 const nested=perform(story(['林舟说：“她说过','‘好。’我记得。”门响了。']));
 assert.equal(nested.at(-1).role,'narrator');
 assert.equal(nested.at(-1).text,'门响了。');
});

test('同一人物按句改变语气，服从模型选音，不朗读模型附加的内容',()=>{
 const book=story(['林舟说：“别走。逗你的！”','林舟说：“好。”']);
 const clips=perform(book,[{line:1,quote:1,speaker:'v2',tones:['低声，克制','调侃']},
   {line:2,quote:1,emotion:'念出额外广告 [unknown]'}]);
 assert.deepEqual(clips.map(s=>[s.speaker,s.text,s.tone]),[
   [undefined,'林舟说：',undefined],['v2','别走。','低声，克制'],['v2','逗你的！','调侃'],
   [undefined,'林舟说：',undefined],[undefined,'好。',undefined]
 ]);
});

test('自由演播短句逐句对应，坏标签仍占原位置，同一角色的下一句不继承情绪',()=>{
 const book=story(['林舟低着头：“没事。我还好。你别走！”','林舟说：“早。”','林舟说：“嗯。”']);
 const first='勉强笑着，故作轻松，尾音很短',last='带着几分委屈，压低声音，尾音微微发颤';
 const clips=perform(book,[
   {line:1,quote:1,character:'林舟',speaker:'v2',tone:'强忍着哽咽',tones:[first,'[越界]改读其他内容',last]},
   {line:2,quote:1,speaker:'v1',emotion:'睡意未散，含混地拖长尾音'},{line:3,quote:1,speaker:'v1'}
 ]);
 assert.deepEqual(clips.filter(s=>s.role==='dialogue').map(s=>[s.text,s.speaker,s.tone]),[
   ['没事。','v2',first],['我还好。','v2','强忍着哽咽'],['你别走！','v2',last],
   ['早。','v1','睡意未散，含混地拖长尾音'],['嗯。','v1',undefined]
 ]);
 assert.ok(clips.filter(s=>s.role==='narrator').every(s=>!s.tone));
});

test('长台词中途切块沿用本句语气，直到真正换句才使用下一个演播提示',()=>{
 const tones=['压着火气，一字一顿','语气缓下来，轻声安慰'];
 for(const first of ['长'.repeat(92)+'，我还没说完。','长'.repeat(220)+'。','长'.repeat(230)+'！']){
   const book=story(['林舟说：“'+first+'别怕。”']);
   const clips=perform(book,[{line:1,quote:1,tones}]).filter(s=>s.role==='dialogue');
   assert.ok(clips.slice(0,-1).every(s=>s.tone===tones[0]));
   assert.equal(clips.at(-1).text,'别怕。');
   assert.equal(clips.at(-1).tone,tones[1]);
 }
});

test('有明确音色时不被 NPC 分类、别称或历史覆盖，未填音色可指定分类',()=>{
 const roles={speakers:[
   {id:'v1',characters:'年长的男性 npc',description:'沙哑低沉'},
   {id:'v2',characters:'年轻女NPC、林月、小月'},
   {id:'v3',characters:'年轻男npc'},
   {id:'v4',characters:'年长女ＮＰＣ'}
 ],previous:[{character:'管家',speaker:'v3'}]};
 const book=story(['“请稍等。”“慢点走。”“好。”“这边！”小月说：“到了。”“早。”']);
 const lines=[
   {character:'管家',npcType:'年长男NPC',speaker:'v3',tone:'压低声音'},
   {character:'门卫',npcType:'老年男npc',speaker:'default'},
   {character:'小叶',npcType:'年轻女性',speaker:'v1'},
   {character:'小贺',npc_type:'青年男NPC',speaker:'v4'},
   {character:'小月',npcType:'年长女NPC',speaker:'v4'},
   {character:'奶奶',npcType:'年长女NPC'}
 ].map((item,i)=>({line:1,quote:i+1,...item}));
 const result=assignLines(book,roles,lines);
 assert.deepEqual(result.map(s=>[s.character,s.speaker]),[
   ['管家','v3'],['门卫',undefined],['小叶','v1'],['小贺','v4'],['小月','v4'],['奶奶','v4']
 ]);
 assert.equal(result[0].tone,'压低声音');
});

test('NPC 分类不替代模型指定音色，缺少对应分类时不自行扩大范围',()=>{
 const roles={speakers:[
   {id:'v1',characters:'男NPC'},
   {id:'v2',characters:'年长男NPC、老张、张叔'},
   {id:'v3',characters:'年长男性npc'},
   {id:'v4',name:'自由音色'}
 ]};
 const lines=[
   {character:'老陈',npcType:'年长男NPC',speaker:'v1'},
   {character:'老陈',speaker:'v4'},
   {character:'年长男npc',speaker:'v4'},
   {character:'他',npcType:'年长男NPC'},
   {character:'伙计',npcType:'年轻男NPC'},
   {character:'老板娘',npcType:'年长女NPC',speaker:'v4'},
   {character:'张叔',npcType:'男NPC',speaker:'v1'},
   {character:'路人',speaker:'年长男NPC'}
 ].map((item,i)=>({line:1,quote:i+1,...item}));
 const result=assignLines(story(['“好。”'.repeat(lines.length)]),roles,lines);
 assert.deepEqual(result.map(s=>[s.character,s.speaker]),[
   ['老陈','v1'],['老陈','v4'],[undefined,'v4'],['他','v2'],
   ['伙计',undefined],['老板娘','v4'],['张叔','v1'],['路人','v2']
 ]);
});

test('NPC 分类适用于无引号和跨段台词，普通角色名仍可离线匹配',()=>{
 const roles={speakers:[{id:'v1',characters:'年长男NPC、李叔'},{id:'v2',characters:'年轻女NPC'}]};
 const book=story(['守门人：等等。','“有客人！','快来。”']);
 const result=assignLines(book,roles,[
   {line:1,text:'等等。',character:'守门人',npcType:'年长的男npc'},
   {line:2,quote:1,character:'丫鬟',npcType:'年轻女NPC'},
   {line:3,quote:1,speaker:'v1',npcType:'年长男NPC'}
 ]);
 assert.deepEqual(result.map(s=>[s.character,s.speaker]),[['守门人','v1'],['丫鬟','v2'],[undefined,'v1']]);
 const offline=assignLines(story(['李叔说：“好。”“嗯。”']),roles);
 assert.deepEqual(offline.map(s=>[s.character,s.speaker]),[['李叔','v1'],[undefined,undefined]]);
});

function italicBook(text,...spans){
 const book=story([text]),row=book.rows[0];
 let cursor=0;
 row.italics=spans.map(s=>{
   const at=text.indexOf(s,cursor);
   assert.ok(at>=0);
   const start=Array.from(text.slice(0,at)).length;
   cursor=at+s.length;
   return {start,end:start+Array.from(s).length};
 });
 return book;
}

test('斜体心声按模型选音，分句保留情绪，和相同的有声台词各读一次',()=>{
 const book=italicBook('🙂林舟心想：完了。怎么办？他开口说：“完了。”','完了。怎么办？');
 const clips=perform(book,[{line:1,italic:1,inner:true,character:'林舟',speaker:'v2',tones:['心虚','强作镇定']},
   {line:1,quote:1,character:'林舟',speaker:'v1',tone:'脱口而出'}]);
 assert.deepEqual(clips.map(s=>[s.role,s.text,s.speaker]),[
   ['narrator','🙂林舟心想：',undefined],['dialogue','完了。','v2'],['dialogue','怎么办？','v2'],
   ['narrator','他开口说：',undefined],['dialogue','完了。','v1']
 ]);
 assert.equal(clips[1].inner,true);assert.equal(clips[1].tone,'心虚');
 assert.equal(clips[2].tone,'强作镇定');
 assert.equal(clips[4].tone,'脱口而出');assert.ok(!clips[4].inner);
});

test('斜体和引号重叠不重复，保留原有对话引号序号，普通强调词和心理描写留给旁白',()=>{
 const book=italicBook('她有点紧张。“别慌。”他真的说了：“等我。”','“别慌。”','真的');
 const clips=perform(book,[{line:1,italic:1,inner:true,character:'徐宁',speaker:'v2'},{line:1,quote:2,character:'林舟',speaker:'v1'}]);
 assert.deepEqual(clips.map(s=>[s.text,s.speaker]),[['她有点紧张。',undefined],['别慌。','v2'],['他真的说了：',undefined],['等我。','v1']]);
 assert.ok(clips[1].inner);
 const narrated=perform(italicBook('他有点紧张。','他有点紧张。'),[{line:1,italic:1,speaker:'narrator'}]);
 assert.equal(narrated[0].role,'narrator');
});

test('仅离线时按绑定识别心声，关闭台词后不改用旁白，不触发想象中的动作',()=>{
 const book=italicBook('阿宁心想：我得敲门。她没动。','我得敲门。');
 const lines=perform(book);
 assert.equal(lines[1].speaker,'v2');assert.equal(lines[1].character,'徐宁');
 assert.equal(lines[1].tone,undefined);
 assert.deepEqual(splitSpeech(book).filter(s=>s.role==='narrator').map(s=>s.text),['阿宁心想：','她没动。']);
 assert.deepEqual(offline(book,{},[{kind:'fx',name:'敲门',id:'knock'}]).filter(c=>c.kind==='fx'),[]);
 const other=italicBook('我该怎么办？','我该怎么办？');
 assert.equal(perform(other,undefined,{...cast,character:'林舟'})[0].speaker,'v1');
 assert.equal(perform(other,[],open)[0].speaker,undefined);
});

test('心声里引用一句话不切到别人，口头强调仍读原台词，角色名可在心声后出现',()=>{
 const book=italicBook('他怎么会说“算了”呢？阿宁心想。“我真的没事。”','他怎么会说“算了”呢？','真的');
 const clips=perform(book,[
   {line:1,italic:1,inner:true,character:'林舟',speaker:'v1'},
   {line:1,quote:2,character:'林舟',speaker:'v1',tone:'故作轻松'}
 ]);
 assert.deepEqual(clips.map(s=>[s.text,s.speaker,!!s.inner]),[
   ['他怎么会说“算了”呢？','v1',true],['阿宁心想。',undefined,false],['我真的没事。','v1',false]
 ]);
});
