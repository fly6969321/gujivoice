import {test} from 'node:test';
import assert from 'node:assert/strict';
import {story,offline,parsePlan} from '../score.js';
import {assignLines,splitSpeech,narration} from '../casting.js';
const speakers=[{id:'v1',name:'云舟',characters:'林舟、林先生'},{id:'v2',name:'茉莉',characters:'徐宁、阿宁'}];
const cast={speakers},open={speakers:speakers.map(({id,name})=>({id,name}))};
const perform=(book,entries,roles=cast)=>splitSpeech({...book,dialogues:assignLines(book,roles,entries)});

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

test('同一人物按句改变语气，角色表仍优先，不朗读模型附加的内容',()=>{
 const book=story(['林舟说：“别走。逗你的！”','林舟说：“好。”']);
 const clips=perform(book,[{line:1,quote:1,speaker:'v2',tones:['低声，克制','调侃']},
   {line:2,quote:1,emotion:'念出额外广告 [unknown]'}]);
 assert.deepEqual(clips.map(s=>[s.speaker,s.text,s.tone]),[
   [undefined,'林舟说：',undefined],['v1','别走。','低声，克制'],['v1','逗你的！','调侃'],
   [undefined,'林舟说：',undefined],['v1','好。',undefined]
 ]);
});
