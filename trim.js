// Snap both preview and saved audio to the same end-exclusive sample range.
export function selection(buffer,start,end){
 if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end>buffer.duration||end<=start)
   throw Error('请在原音范围内选择起止时间，终点要晚于起点');
 const rate=buffer.sampleRate,from=Math.round(start*rate),to=Math.min(buffer.length,Math.round(end*rate));
 if(to<=from)throw Error('选段太短，请拉开起止位置');
 return {from,to,start:from/rate,end:to/rate,duration:(to-from)/rate};
}
export function selectedBuffer(buffer,range,ac){
 const {from,to}=range;
 const cut=ac.createBuffer(buffer.numberOfChannels,to-from,buffer.sampleRate);
 for(let ch=0;ch<buffer.numberOfChannels;ch++)cut.getChannelData(ch).set(buffer.getChannelData(ch).subarray(from,to));
 return cut;
}
// Interleaved 16-bit PCM, no upload or external codecs.
export function waveBytes(buffer,range){
 const {from,to}=range,n=buffer.numberOfChannels,rate=buffer.sampleRate;
 const size=(to-from)*n*2;
 // For long compressed recordings, keep a local copy with exact edit points
 // instead of producing a WAV larger than the library can read.
 if(44+size>24*1024*1024)return null;
 const data=new ArrayBuffer(44+size),view=new DataView(data);
 const word=(at,v)=>view.setUint16(at,v,true),dword=(at,v)=>view.setUint32(at,v,true);
 const tag=(at,value)=>{for(let i=0;i<value.length;i++)view.setUint8(at+i,value.charCodeAt(i))};
 tag(0,'RIFF');dword(4,size+36);tag(8,'WAVEfmt ');dword(16,16);word(20,1);
 word(22,n);dword(24,rate);dword(28,rate*n*2);word(32,n*2);word(34,16);tag(36,'data');dword(40,size);
 for(let ch=0;ch<n;ch++){
   const samples=buffer.getChannelData(ch);
   for(let i=from,p=44+2*ch;i<to;i++,p+=2*n){
     const v=Math.max(-1,Math.min(1,samples[i]));
     view.setInt16(p,Math.round(v*(v<0?32768:32767)),true);
   }
 }
 return data;
}
function waveform(canvas,buffer){
 const bars=144,peaks=new Float32Array(bars),step=buffer.length/bars;
 for(let ch=0;ch<buffer.numberOfChannels;ch++){
   const data=buffer.getChannelData(ch);
   for(let i=0;i<bars;i++){
     const end=Math.floor(step*(i+1)),stride=Math.max(1,Math.floor(step/5000));
     for(let k=Math.floor(i*step);k<end;k+=stride)peaks[i]=Math.max(peaks[i],Math.abs(data[k]));
   }
 }
 const ctx=canvas.getContext('2d'),max=Math.max(.001,...peaks);
 ctx.fillStyle=getComputedStyle(canvas).getPropertyValue('--accent').trim()||'#428581';
 peaks.forEach((v,i)=>{
   const h=Math.max(2,42*Math.sqrt(v/max));
   ctx.fillRect(i*4,48-h,2.7,h*2);
 });
}
const label=sec=>Number(sec.toFixed(3)).toString();
export function trimEditor(box,clip,{play,stop,save,cancel,guard}){
 const {buffer,item}=clip,total=buffer.duration;
 box.innerHTML=`
  <div class="row"><output class="grow"></output><button type="button" data-reset>重置</button></div>
  <div class="cut-wave" aria-hidden="true"><canvas width="576" height="96"></canvas>
    <div class="cut-area"></div><i hidden></i></div>
  <div class="row duo"><label>起点（秒）<input type="number" min="0" inputmode="decimal" step="0.001" aria-label="截取起点（秒）"></label>
  <label>终点（秒）<input type="number" min="0" inputmode="decimal" step="0.001" aria-label="截取终点（秒）"></label></div>
  <input type="text" maxlength="90" aria-label="选段名称">
  <div class="row duo"><button type="button" data-play>试听选段</button><button type="button" class="save" data-save>保存选段</button><button type="button" data-cancel>取消</button></div>`;
 const find=s=>box.querySelector(s);
 const wave=find('.cut-wave'),cursor=find('i'),info=find('output'),name=find('[type=text]');
 const [left,right]=box.querySelectorAll('[type=number]'),listen=find('[data-play]'),commit=find('[data-save]');
 const last=Math.ceil(total*1000)/1000;
 let range,playing=false,drag=null;
 waveform(find('canvas'),buffer);
 function update(){
   if(playing)stop();
   const a=left.valueAsNumber,b=right.valueAsNumber;
   try{range=selection(buffer,a,b===last?total:b)}
   catch(e){
     range=null;info.textContent=e.message;listen.disabled=commit.disabled=true;
     name.placeholder='选段名称';return;
   }
   listen.disabled=commit.disabled=false;
   info.textContent='选中 '+label(range.duration)+' 秒 / 共 '+label(last)+' 秒';
   name.placeholder=item.name+' · '+label(a)+'–'+label(b)+' 秒';
   wave.style.setProperty('--from',100*a/total+'%');
   wave.style.setProperty('--to',100*range.end/total+'%');
 }
 for(const el of [left,right]){
   el.max=last;el.oninput=update;
 }
 function reset(){left.value=0;right.value=last;update()}
 reset();find('[data-reset]').onclick=reset;
 const position=e=>{
   const r=wave.getBoundingClientRect();
   return Math.max(0,Math.min(1,(e.clientX-r.left)/r.width))*total;
 };
 function slide(e){
   if(!drag||drag.id!==e.pointerId)return;
   const t=Math.round(position(e)*1000)/1000;
   if(drag.field===left)left.value=Math.max(0,Math.min(t,right.valueAsNumber-.001)).toFixed(3);
   else right.value=Math.min(last,Math.max(t,left.valueAsNumber+.001)).toFixed(3);
   update();
 }
 wave.onpointerdown=e=>{
   if(!e.isPrimary||e.button!==0||box.inert)return;
   if(!range)reset();
   const field=position(e)<(range.start+range.end)/2?left:right;
   drag={field,id:e.pointerId};wave.setPointerCapture(e.pointerId);slide(e);
 };
 wave.onpointermove=slide;
 wave.onlostpointercapture=()=>{drag=null};
 listen.onclick=guard(()=>{
   if(playing)return stop();
   if(!range)return;
   play(clip,range,(signal,ac,src)=>{
     playing=true;listen.textContent='停止';cursor.hidden=false;
     const at=ac.currentTime;
     let frame;
     const move=()=>{
       cursor.style.left=100*Math.min(range.end,range.start+ac.currentTime-at)/total+'%';
       frame=requestAnimationFrame(move);
     };
     function done(){
       cancelAnimationFrame(frame);playing=false;listen.textContent='试听选段';cursor.hidden=true;
       signal.removeEventListener('abort',done);
     }
     move();signal.addEventListener('abort',done,{once:true});src.addEventListener('ended',done,{once:true});
   });
 });
 find('[data-cancel]').onclick=cancel;
 commit.onclick=guard(async()=>{
   if(!range||box.inert)return;
   if(playing)stop();
   box.inert=true;commit.textContent='保存中…';
   try{await save(clip,range,name.value.trim()||name.placeholder)}
   finally{box.inert=false;commit.textContent='保存选段'}
 });
}
