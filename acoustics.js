// Per-cue controls. The main mix and the preview use the same graph.
export const directions={center:'居中',left:'左侧',right:'右侧',near:'耳边',far:'远处',behind:'身后',up:'上方',closer:'由远及近',away:'由近及远',ltr:'左 → 右',rtl:'右 → 左'};
export const rooms={dry:'原声',indoors:'小房间',hall:'大厅',church:'教堂',cave:'山洞',outside:'户外'};
export const filters={none:'无滤镜',wall:'隔墙',phone:'电话',soft:'柔和',radio:'收音机'};
export const fadeDefaults={narratorIn:0,narratorOut:0,dialogueIn:0,dialogueOut:0,musicIn:1.9,musicOut:1.85,ambientIn:.8,ambientOut:.8,fxIn:.009,fxOut:.05};
const limit=(x,min,max,other)=>Number.isFinite(+x)?Math.max(min,Math.min(max,Number(x))):other;
export function timing(cfg,id){return limit(cfg[id],0,8,fadeDefaults[id])}
// Always anchor the new ramp. After a long steady passage, cancelAndHoldAtTime
// alone can leave the end of the previous ramp as the interpolation start.
export function fadeGain(gain,level,now,duration){
 const current=gain.value;
 gain.cancelScheduledValues(now);
 gain.setValueAtTime(duration?current:level,now);
 if(duration)gain.linearRampToValueAtTime(level,now+duration);
}
// Ease both ends of an ambience release, especially the last few samples.
// Short linear segments also work in WebViews without value-curve support.
export function fadeOut(gain,level,at,seconds,kind){
 if(!seconds){gain.setValueAtTime(0,at);return}
 gain.setValueAtTime(level,at);
 const steps=kind==='ambient'?32:1;
 for(let i=1;i<=steps;i++){
   const x=1-i/steps;
   gain.linearRampToValueAtTime(level*x*x*(3-2*x),at+seconds*i/steps);
 }
}
export function cueEnvelope(gain,level,cfg,kind,start,length=Infinity){
 const attack=Math.min(timing(cfg,kind+'In'),length*.4);
 gain.value=attack?0:level;
 gain.setValueAtTime(attack?0:level,start);
 if(attack)gain.linearRampToValueAtTime(level,start+attack);
 if(Number.isFinite(length)){
   const release=Math.min(timing(cfg,kind+'Out'),length*.48);
   fadeOut(gain,level,start+length-release,release,kind);
 }
}
export function attributes(raw){
 const extra={};
 if(Object.hasOwn(directions,raw.spatial))extra.spatial=raw.spatial;
 if(Object.hasOwn(rooms,raw.room))extra.room=raw.room;
 if(Object.hasOwn(filters,raw.filter))extra.filter=raw.filter;
 if(raw.kind==='fx'){
   if(raw.wait===true)extra.wait=true;
   if(Number(raw.delay)>0)extra.delay=limit(raw.delay,0,4,0);
   if(typeof raw.vibrate==='boolean')extra.vibrate=raw.vibrate;
 }
 if(raw.kind==='ambient'&&Number(raw.layer)===2)extra.layer=2;
 return extra;
}
export function locationHint(text,kind){
 if(kind==='music')return {};
 const spatial=/从左.*(?:向右|右侧|到右)/.test(text)?'ltr':/从右.*(?:向左|左侧|到左)/.test(text)?'rtl':
  /由远及近|越来越近|走近|渐近|靠近/.test(text)?'closer':/走远|渐远|远去|越来越远/.test(text)?'away':
  /左边|左侧|左耳/.test(text)?'left':/右边|右侧|右耳/.test(text)?'right':/身后|背后/.test(text)?'behind':
  /耳畔|耳边|贴近/.test(text)?'near':/远处|遥远|隐约/.test(text)?'far':/头顶|楼上/.test(text)?'up':'';
 const room=/山洞|洞穴/.test(text)?'cave':/教堂/.test(text)?'church':/大厅|礼堂|空旷|长廊|走廊/.test(text)?'hall':'';
 return {...(spatial?{spatial}:{}),...(room?{room}:{}),...(/隔着墙|隔壁|隔墙/.test(text)?{filter:'wall'}:{})};
}
const impulses=new WeakMap();
function impulse(ac,room){
 const params={indoors:[.45,.13],hall:[1.45,.23],church:[2.75,.29],cave:[2.3,.32],outside:[.26,.07]};
 const [length,wet]=params[room];
 let cache=impulses.get(ac);
 if(!cache){cache=new Map();impulses.set(ac,cache)}
 if(!cache.has(room)){
   const ir=ac.createBuffer(2,Math.ceil(ac.sampleRate*length),ac.sampleRate);
   for(let c=0;c<2;c++){
     const a=ir.getChannelData(c);
     for(let i=Math.ceil(ac.sampleRate*.012);i<a.length;i++){
       a[i]=(Math.random()*2-1)*(1-i/a.length)**3;
     }
   }
   cache.set(room,ir);
 }
 return [cache.get(room),wet];
}
const ramp=(p,a,b,t,d)=>{
 if(!p)return;
 p.value=a;
 if(p.setValueAtTime&&p.linearRampToValueAtTime){
   p.setValueAtTime(a,t);p.linearRampToValueAtTime(b,t+d);
 }else p.value=b;
};
export function mixOutput(ac){
 const comp=ac.createDynamicsCompressor();
 // Leave normal playback and slider moves below the compression knee.
 // Catch peaks when several tracks overlap, independently of dialogue ducking.
 comp.threshold.value=-4;comp.knee.value=2;comp.ratio.value=10;
 comp.connect(ac.destination);
 return comp;
}
export function route(ac,src,dest,cue,cfg,start,duration){
 const nodes=[],track=n=>(nodes.push(n),n);
 let tail=src,ring=0;
 const add=node=>{tail.connect(node);tail=track(node);return node};
 const moving=Math.min(Math.max(duration-.03,.1),3.5);
 const kind=cue.kind,spatial=cfg.spatial!==false&&cfg[kind+'Space']!==false;
 const mode=spatial?(cue.spatial||(cue.away?'away':'center')):'center';
 const hint=limit(cue.pan,-1,1,0);
 const coords={left:[-1.45,0,-.6],right:[1.45,0,-.6],behind:[0,0,1.5],up:[0,1.6,-.4],near:[hint,.1,-.28],
   far:[hint,0,-6],closer:[hint,0,-6,hint,-.55],away:[hint,0,-.55,hint,-7],ltr:[-3,0,-.7,3,-.7],rtl:[3,0,-.7,-3,-.7]};
 const xyz=coords[mode];
 let pan;
 if(xyz&&ac.createPanner){
   const p=add(ac.createPanner());p.panningModel='HRTF';p.distanceModel='inverse';p.refDistance=1;p.maxDistance=24;p.rolloffFactor=.65;
   const [x,y,z,x2=x,z2=z]=xyz;
   if(p.positionX){
     ramp(p.positionX,x,x2,start,moving);ramp(p.positionZ,z,z2,start,moving);p.positionY.value=y;
   }else p.setPosition(x,y,z);
 }else if(xyz||spatial&&hint){
   // A centered StereoPanner attenuates mono clips by 3 dB relative to
   // a mono voice routed directly to the mix. Bypass it when not panning.
   pan=add(ac.createStereoPanner());
   const side=xyz?Math.max(-1,Math.min(1,xyz[0])):spatial?hint:0;
   ramp(pan.pan,side,mode==='ltr'||mode==='rtl'?-side:side,start,moving);
   if(['far','closer','away'].includes(mode)){
     const gain=add(ac.createGain());
     ramp(gain.gain,mode==='away'?1:.23,mode==='closer'?1:.23,start,moving);
   }
 }
 if(ac.createBiquadFilter){
   const cut=(type,hz)=>{const f=add(ac.createBiquadFilter());f.type=type;f.frequency.value=hz;f.Q.value=.68;return f};
   if(cue.filter==='wall')cut('lowpass',950);
   if(cue.filter==='soft')cut('lowpass',4700);
   if(cue.filter==='phone'||cue.filter==='radio'){
     cut('highpass',cue.filter==='phone'?320:470);cut('lowpass',cue.filter==='phone'?3300:2300);
   }
   if(spatial&&['closer','away','far'].includes(mode)){
     const f=cut('lowpass',13000);
     ramp(f.frequency,mode==='away'?13000:2400,mode==='closer'?13000:2400,start,moving);
   }
 }
 const vol=add(ac.createGain());
 vol.connect(dest);
 if(cfg.reverb!==false&&cue.room&&cue.room!=='dry'&&Object.hasOwn(rooms,cue.room)&&ac.createConvolver){
   const [ir,wet]=impulse(ac,cue.room),conv=track(ac.createConvolver()),mix=track(ac.createGain());
   ring=ir.duration;conv.buffer=ir;mix.gain.value=wet;vol.connect(conv);conv.connect(mix);mix.connect(dest);
 }
 return {vol,pan,disconnect(stopped=false){
   const release=()=>{src.disconnect();for(const n of nodes)n.disconnect()};
   // BufferSource.onended precedes the final samples of a room response.
   // Preserve the tail of natural endings only. Explicit stops stay immediate.
   if(ring&&!stopped)setTimeout(release,Math.ceil(ring*1000)+40).unref?.();
   else release();
 }};
}

// A browser can accept a request without the device producing a physical pulse.
function vibrate(pattern){
 try{
   if(typeof globalThis.navigator?.vibrate!=='function')return 'unsupported';
   if(pattern!==0&&globalThis.document?.hidden)return 'hidden';
   return navigator.vibrate(pattern)?'accepted':'denied';
 }catch{return 'failed'}
}
export function testVibration(ms){
 const duration=Math.round(limit(ms,10,250,55));
 return vibrate([duration,120,duration]);
}
export function buzz(cfg,ms=0){
 return !!cfg.vibration&&vibrate(ms===0?0:Math.round(limit(ms,10,350,55)))==='accepted';
}

// IDs of imports are hashes, and every online effect has the same "net" ID.
// Only inspect the selected sound and its own anchor, never a whole paragraph.
const impact=/(?:敲|叩)(?:击|打|响|了敲|了叩)?(?:木|房|铁|大|玻璃)?门|摔门|砸门|撞门|重重.{0,4}关.{0,3}门|拍桌|砸桌|重击|撞击|碰撞|猛烈撞|爆炸|爆破|枪声|枪响|开枪|炸雷|雷声|雷鸣|打雷|\b(?:knocks?|knocking|slam(?:s|med|ming)?|thunder(?:clap)?|explosions?|gunshots?|gunfire|collision|heavy (?:hit|impact|thud))\b/i;
const gentle=/轻轻|轻微|轻叩|轻敲|轻关|远处|隐约|\b(?:soft|gentle|distant|faint|quiet)\b/i;
export const phoneBuzz=/(?:手机|电话|来电|手表|手环|消息|闹钟).{0,8}(?:[震振](?:动|了|响|颤)|嗡嗡)|(?:[震振]动|嗡嗡).{0,5}(?:手机|电话)|\b(?:(?:cell|smart)?phone|mobile|cell)[\s_-]+(?:\w+[\s_-]+){0,2}(?:vibrat\w*|buzz\w*)\b|\b(?:vibrat\w*|buzz\w*)[\s_-]+(?:cell|smart)?phone\b/i;
function vibratesOnCue(cue,item,book){
 if(cue.kind!=='fx')return false;
 if(typeof cue.vibrate==='boolean')return cue.vibrate;
 if(item?.vibration>0)return true;
 const row=book?.rows?.[cue.line-1],start=row?cue.at-row.start:0;
 const anchor=row&&cue.anchorLength?Array.from(row.text).slice(start,start+Math.min(24,cue.anchorLength)).join(''):'';
 const labels=[item?.name,...(item?.keys||[]),cue.q,cue.backup,anchor].filter(Boolean)
   .map(s=>String(s).replace(/[_-]/g,' '));
 if(cue.matched==='phoneBuzz'||labels.some(s=>phoneBuzz.test(s)))return true;
 if(cue.spatial==='far'||labels.some(s=>gentle.test(s)))return false;
 return ['knock','thunder','doorClose_1'].includes(cue.matched||cue.id)||labels.some(s=>impact.test(s));
}

// Delay against the audio clock so a paused effect cannot buzz early or twice.
export function cueVibration(ac,cfg,cue,item,book,start,length){
 if(!cfg.vibration||!vibratesOnCue(cue,item,book))return;
 let timer,pending=true;
 const pause=()=>clearTimeout(timer);
 function resume(){
   if(!pending)return;
   const remaining=start-ac.currentTime;
   if(cfg.vibration&&ac.state==='running'&&remaining>.005){
     timer=setTimeout(resume,Math.ceil(remaining*1000));
     return;
   }
   pending=false;
   if(ac.state==='running'&&remaining>-length)buzz(cfg,item?.vibration||cfg.buzzMs||55);
 }
 resume();
 return {pause,resume};
}
