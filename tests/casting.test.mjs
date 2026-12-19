import {test} from 'node:test';
import assert from 'node:assert/strict';
import {story,offline,parsePlan} from '../score.js';
import {assignLines,splitSpeech,narration,narratorFor} from '../casting.js';
const speakers=[{id:'v1',name:'云舟',characters:'林舟、林先生'},{id:'v2',name:'茉莉',characters:'徐宁、阿宁'}];
const cast={speakers},open={speakers:speakers.map(({id,name})=>({id,name}))};
const perform=(book,entries,roles=cast)=>splitSpeech({...book,dialogues:assignLines(book,roles,entries)});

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

test('同段相同台词按顺序分角，角色名与别称优先于模型猜测，台词不混进旁白',()=>{
 const book=story(['🌧️林先生说：“好。”阿宁说：“好。”']);
 const clips=perform(book,[{line:1,quote:1,speaker:'v2'},{line:1,quote:2,speaker:'v1'}]);
 assert.deepEqual(clips.map(s=>[s.text,s.character,s.speaker]),[
   ['🌧️林先生说：',undefined,undefined],['好。','林舟','v1'],['阿宁说：',undefined,undefined],['好。','徐宁','v2']
 ]);
 assert.deepEqual(perform(book),clips);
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
 assert.deepEqual(parsePlan({cues:[{line:1,word:'敲门',kind:'fx',id:'net',query:'knock'}]},book,[],true),[]);
 const twice=story(['好呀。好呀。']);
 assert.equal(assignLines(twice,open,[{line:1,text:'好呀。',speaker:'v2'}]).length,0);
 assert.equal(assignLines(twice,open,[{line:1,text:'好呀。',occurrence:2,speaker:'v2'}])[0].start,3);
});

test('模型辨别引用、对白和拟声，跨段引号延续音色，不会把无效 ID 交给 TTS',()=>{
 const book=story(['木门“吱呀”一声，他念着“春晓”二字。','「你还好吗？','我回来了。」“欢迎！”']);
 const clips=perform(book,[{line:1,quote:1,speaker:'narrator'},{line:2,quote:1,speaker:'云舟',character:'林舟'},
   {line:3,quote:2,speaker:'fake-id'}],open);
 assert.deepEqual(clips.filter(s=>s.role==='dialogue').map(s=>[s.text,s.speaker]),[
   ['你还好吗？','v1'],['我回来了。','v1'],['欢迎！',undefined]
 ]);
 assert.equal(clips[0].role,'narrator');
 assert.match(narration(book)[0],/吱呀/);
});

test('同一会话沿用已分配人声，同段不同人同词不会合并，代词不会强行沿用',()=>{
 const book=story(['“嗯。”“嗯。”“是。”“好。”“走吧。”']);
 const entries=['小郑','小江','小江','他','他'].map((character,i)=>({character,line:1,quote:i+1,speaker:['v2','v2','v1','v2','v1'][i]}));
 const roles={...open,previous:[{character:'小郑',speaker:'v1'}]};
 assert.deepEqual(perform(book,entries,roles).map(s=>s.speaker),['v1','v2','v2','v2','v1']);
});

test('对某人说的宾语不能抢走说话人的声音，下一句前的提示语也不能抢走上一句',()=>{
 const book=story(['林舟对阿宁说：“再见。”阿宁说道：“一路顺风。”']);
 const entries=[{line:1,quote:1,character:'林舟',speaker:'v1'},{line:1,quote:2,character:'徐宁',speaker:'v2'}];
 const roles={speakers:[open.speakers[0],speakers[1]]};
 assert.deepEqual(perform(book,entries,roles).filter(v=>v.speaker).map(v=>v.speaker),['v1','v2']);
 assert.deepEqual(perform(book,[],cast).filter(v=>v.speaker).map(v=>v.speaker),['v1','v2']);
});

test('提问、提醒或喊住某人时，冒号前的听者不能顶替说话人',()=>{
 for(const verb of ['问','追问','提醒','喊住','叮嘱','告诉']){
   const book=story(['林舟'+verb+'阿宁：“你吃了吗？”']);
   const model=[{line:1,quote:1,character:'林舟',speaker:'v1'}];
   for(const [roles,entries] of [[cast,[]],[cast,model],[{speakers:[open.speakers[0],speakers[1]]},model]]){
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

test('同一人物按句改变语气，角色表仍优先，不朗读模型附加的内容',()=>{
 const book=story(['林舟说：“别走。逗你的！”','林舟说：“好。”']);
 const clips=perform(book,[{line:1,quote:1,speaker:'v2',tones:['低声，克制','调侃']},
   {line:2,quote:1,emotion:'念出额外广告 [unknown]'}]);
 assert.deepEqual(clips.map(s=>[s.speaker,s.text,s.tone]),[
   [undefined,'林舟说：',undefined],['v1','别走。','低声，克制'],['v1','逗你的！','调侃'],
   [undefined,'林舟说：',undefined],['v1','好。',undefined]
 ]);
});

test('自由演播短句逐句对应，坏标签仍占原位置，同一角色的下一句不继承情绪',()=>{
 const book=story(['林舟低着头：“没事。我还好。你别走！”','林舟说：“早。”','林舟说：“嗯。”']);
 const first='勉强笑着，故作轻松，尾音很短',last='带着几分委屈，压低声音，尾音微微发颤';
 const clips=perform(book,[
   {line:1,quote:1,character:'林舟',speaker:'v2',tone:'强忍着哽咽',tones:[first,'[越界]改读其他内容',last]},
   {line:2,quote:1,emotion:'睡意未散，含混地拖长尾音'}
 ]);
 assert.deepEqual(clips.filter(s=>s.role==='dialogue').map(s=>[s.text,s.speaker,s.tone]),[
   ['没事。','v1',first],['我还好。','v1','强忍着哽咽'],['你别走！','v1',last],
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
