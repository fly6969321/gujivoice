import {catalogue} from './fixtures.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateRawSync,crc32} from 'node:zlib';
import {prepare,classify,checkLength} from '../importer.js';
import {offline,story,parsePlan} from '../score.js';

function zip(entries){
 const chunks=[],index=[];
 let position=0;
 for(const [path,data,compress] of entries){
   const name=Buffer.from(path),bytes=Buffer.from(data),body=compress?deflateRawSync(bytes):bytes;
   const header=Buffer.alloc(30),dir=Buffer.alloc(46);
   header.writeUInt32LE(0x04034b50);header.writeUInt16LE(20,4);header.writeUInt16LE(2048,6);
   header.writeUInt16LE(compress?8:0,8);header.writeUInt32LE(crc32(bytes),14);
   header.writeUInt32LE(body.length,18);header.writeUInt32LE(bytes.length,22);header.writeUInt16LE(name.length,26);
   dir.writeUInt32LE(0x02014b50);dir.writeUInt16LE(20,4);header.copy(dir,6,4);
   dir.writeUInt32LE(position,42);position+=30+name.length+body.length;
   chunks.push(header,name,body);index.push(dir,name);
 }
 const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);
 end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);
 end.writeUInt32LE(Buffer.concat(index).length,12);end.writeUInt32LE(position,16);
 return new File([...chunks,...index,end],'声音包.zip');
}
test('多选文件和中文 ZIP 混合导入，忽略说明和重复音频，损坏项不阻塞其他文件',async()=>{
 const f=zip([['环境声/晨间.wav',[12],true],['脚步.ogg',[2],false],['说明.txt',[3]],['BGM/001.mp3',[120],true],['空白.mp3',[]]]);
 const decoder={decodeAudioData:async bytes=>({duration:new Uint8Array(bytes)[0]})};
 const batch=await prepare([f,new File([Uint8Array.of(2)],'重复.wav'),new File([Uint8Array.of(1)],'Cup.mp3')],decoder,[]);
 assert.deepEqual(batch.items.map(v=>[v.name,v.kind]),[['晨间','ambient'],['脚步','fx'],['001','music'],['Cup','fx']]);
 assert.equal(batch.errors.length,1);assert.equal(batch.duplicates,1);
 assert.deepEqual([...new Uint8Array(await batch.items[0].read())],[12]);
 const known=batch.items.map(v=>v.digest);
 assert.equal((await prepare([f],decoder,known)).duplicates,3);
});
test('文件名和目录优先，未知类别提示人工核对，限制不合规长度',()=>{
 assert.equal(classify('纯音乐/短曲.mp3',8).kind,'music');
 assert.equal(classify('BGM/雨夜.mp3',45).kind,'music');
 assert.equal(classify('音效/雷声.wav',4).kind,'fx');
 assert.equal(classify('雨夜钢琴.mp3',80).kind,'music');
 assert.equal(classify('森林.aac',80).kind,'ambient');
 assert.match(classify('01.wav',12).reason,/核对/);
 assert.doesNotThrow(()=>checkLength('fx',132));assert.throws(()=>checkLength('fx',601));
});
test('常规正文和副模型均不使用试听曲，匹配自定义声音时保留正确字位',()=>{

 assert.ok(catalogue.every(v=>v.id!=='letter'));
 assert.throws(()=>parsePlan({cues:[{kind:'music',id:'letter',line:1}]},story(['敲门']),catalogue,false));
 const assets=[{id:'u1',kind:'music',name:'温柔钢琴'},{id:'u2',kind:'fx',name:'敲门声'},
   {id:'u3',kind:'fx',name:'玻璃碎裂'},{id:'u4',kind:'ambient',name:'雨声'}];
 const list=offline(story(['他温柔地看着她。','雨声不停。她没有敲门。','突然有人敲门。玻璃碎裂。']),{},assets);
 assert.deepEqual(list.map(v=>v.id),['u1','u4','u2','u3']);
 assert.equal(list[2].at,Array.from('他温柔地看着她。雨声不停。她没有敲门。突然有人').length);
 for(const [text,id] of [['夜深了。','still'],['他有点紧张。','mist'],['阳光洒满了走廊。','sunday'],['她的眼泪掉下来。','dusk'],['她有点心动。','lilac']]){
   assert.equal(offline(story([text]),{},catalogue)[0].id,id);
 }
});
