import assert from 'node:assert/strict';
import test from 'node:test';
import {selection,selectedBuffer,waveBytes} from '../trim.js';
import {excerpt} from '../excerpt.js';
import {groupOf,combinedGroup,normalize} from '../assets.js';
import {classify} from '../importer.js';
import {Bank,searchProvider} from '../library.js';

function makeBuffer(n,length,sampleRate){
 const data=Array.from({length:n},()=>new Float32Array(length));
 return {length,sampleRate,numberOfChannels:n,duration:length/sampleRate,getChannelData:i=>data[i]};
}
test('剪辑按采样点截取双声道，WAV 只含所选内容和原采样率',()=>{
 const buffer=makeBuffer(2,6,24000);
 buffer.getChannelData(0).set([.1,0,.5,-.5,1,.3]);
 buffer.getChannelData(1).set([.2,-1,.25,0,-.25,.4]);
 const range=selection(buffer,1/24000,5/24000);
 const out=new DataView(waveBytes(buffer,range));
 assert.equal(out.byteLength,44+4*2*2);
 assert.equal(out.getUint32(24,true),24000);
 assert.equal(out.getUint16(22,true),2);
 assert.equal(out.getUint32(40,true),16);
 assert.deepEqual(Array.from({length:8},(_,i)=>out.getInt16(44+i*2,true)),[0,-32768,16384,8192,-16384,0,32767,-8192]);
 assert.equal(buffer.getChannelData(0)[4],1);
 for(const [a,b] of [[-1,0],[0,1],[.1,.1],[0,NaN],[0,.000001]])assert.throws(()=>selection(buffer,a,b));
});
test('超大 WAV 改为保存本地源数据与范围，播放只解出选段，不自动重选起音',async()=>{
 const buffer=makeBuffer(1,80,10);
 buffer.getChannelData(0).fill(.2,25,60);
 const range=selection(buffer,2,8);
 assert.equal(waveBytes({numberOfChannels:2,sampleRate:24000},{from:0,to:24000*300}),null);
 const ac={createBuffer:makeBuffer,decodeAudioData:async()=>buffer};
 const item={name:'轻拍',id:'test',kind:'fx',trim:{start:2,end:8,fromSource:true,scale:1.24}};
 const bank=Object.assign(Object.create(Bank.prototype),{db:async()=>new ArrayBuffer(32)});
 const clip=await bank.read(item,ac,new AbortController().signal);
 assert.equal(clip.buffer.duration,6);assert.equal(clip.offset,0);assert.ok(Math.abs(clip.scale-.6)<1e-6); // Re-measure the cut, not the old full-file scale.
 assert.deepEqual(clip.buffer.getChannelData(0),selectedBuffer(buffer,range,ac).getChannelData(0));
 assert.equal(excerpt({id:'test',kind:'fx',seconds:1},clip,ac),clip);
});
test('接吻按名称、原名、标签识别，不改音乐、手改分组或无关动作',async t=>{
 for(const name of ['接吻','亲吻','SFX_Kiss_02.wav','Kissing Sound','soft_smooch','轻吻']){
   assert.equal(classify(name+'.mp3',35).kind,'fx');
   assert.equal(groupOf(normalize({name,kind:'fx',group:'日常 · 音效列表'})),combinedGroup);
 }
 assert.equal(groupOf({name:'选段',keys:['Kiss.wav'],kind:'fx'}),combinedGroup);
 assert.equal(groupOf({name:'Kiss the Rain',kind:'music'}),'日常 · 背景音乐列表');
 assert.equal(groupOf({name:'Kiss.wav',kind:'fx',group:'动作音',edited:true}),'动作音');
 assert.equal(groupOf({name:'敲门',kind:'fx'}),'日常 · 音效列表');
 t.mock.method(globalThis,'fetch',async()=>Response.json({results:[{name:'Foley 12',id:17,tags:['kissing'],duration:2,
   previews:{'preview-hq-mp3':'https://cdn.freesound.org/x.mp3'},license:'CC0'}]}));
 const [v]=await searchProvider('Freesound','fx','kiss',{fs:'test',includeTagged:true},new AbortController().signal,true);
 assert.equal(groupOf(v),combinedGroup);
 assert.equal(v.explicit,false);
});
test('旧接吻音效迁入亲密分类，单条关闭和原分类关闭状态保留，不重复迁移',async()=>{
 const rows=[{id:'1',name:'接吻'},{id:'2',name:'Kiss',group:'动作音',muted:true},{id:'3',name:'亲吻',group:'自定义',edited:true}].map(x=>({...x,kind:'fx'}));
 let writes=0;
 const bank=Object.assign(Object.create(Bank.prototype),{cfg:{disabledGroups:['日常 · 音效列表']},db:async(store,op,v,id)=>{
   if(op==='getAll')return structuredClone(rows);
   writes++;rows[rows.findIndex(item=>item.id===id)]=v;
 }});
 await bank.init();await bank.init();
 assert.equal(writes,2);
 assert.deepEqual(bank.visible.map(groupOf),[combinedGroup,combinedGroup,'自定义']);
 assert.deepEqual(bank.assets.map(v=>v.id),['3']);
 await bank.mute('1',false);await bank.init();
 assert.deepEqual(bank.assets.map(v=>v.id),['1','3']);
 bank.cfg.disabledGroups=[combinedGroup];
 assert.deepEqual(bank.assets.map(v=>v.id),['3']);
});

test('亲密音效沿用动作音通道，遵守站点标记和已屏蔽列表',async t=>{
 const rows=[{name:'Foley',is_explicit:true},{name:'A',tags:['kissing']},{name:'Door'},{name:'B',description:'intimate'}];
 t.mock.method(globalThis,'fetch',async()=>Response.json({results:rows.map((item,id)=>({...item,id,duration:1,
   previews:{'preview-hq-mp3':'https://cdn.freesound.org/'+id+'.mp3'}}))}));
 const get=includeTagged=>searchProvider('Freesound','intimate','亲吻',
   {fs:'test',includeTagged,hidden:['Freesound/3']},new AbortController().signal,true);
 const list=await get(true);
 assert.deepEqual(list.map(i=>i.name).sort(),['A','Foley']);
 assert.ok(list.every(i=>i.kind==='fx'&&groupOf(i)===combinedGroup));
 assert.deepEqual((await get(false)).map(i=>i.name),['A']);
});
