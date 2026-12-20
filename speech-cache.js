// Keep the original encoded audio, independent of mixer levels and the
// short-lived download cache. Never put credentials or request bodies here.
const limit=512*1024*1024;
export class SpeechCache{
 constructor(scope,maxBytes=limit){
   this.name='gujiSpeech-'+scope;
   this.maxBytes=maxBytes;
 }
 open(){
   return this.ready??=new Promise((resolve,reject)=>{
     const req=indexedDB.open(this.name,1);
     req.onupgradeneeded=()=>{
       req.result.createObjectStore('floors',{keyPath:'id'});
       req.result.createObjectStore('audio');
     };
     req.onsuccess=()=>resolve(req.result);
     req.onerror=()=>reject(req.error);
   });
 }
 // Update accounting, generation and encoded audio in one transaction, so a
 // late synthesis in a different tab cannot overwrite a re-extracted floor.
 async update(change,signal){
   const db=await this.open();
   signal?.throwIfAborted();
   return new Promise((resolve,reject)=>{
     const tx=db.transaction(['floors','audio'],'readwrite');
     const floors=tx.objectStore('floors'),audio=tx.objectStore('audio');
     const req=floors.getAll();
     let value,failure;
     const cancel=()=>{try{tx.abort()}catch{}};
     signal?.addEventListener('abort',cancel,{once:true});
     tx.oncomplete=()=>{signal?.removeEventListener('abort',cancel);resolve(value)};
     tx.onabort=()=>{signal?.removeEventListener('abort',cancel);reject(signal?.reason||failure||tx.error)};
     req.onsuccess=()=>{
       const drop=row=>{
         for(const key of Object.keys(row.lines))audio.delete([row.id,key]);
         floors.delete(row.id);
       };
       try{value=change(req.result,floors,audio,drop)}catch(e){failure=e;cancel()}
     };
   });
 }
 async begin(id,fresh,signal,take){
   const revision=await this.update((rows,floors,audio,drop)=>{
     let row=rows.find(r=>r.id===id);
     if(row&&(fresh||row.take!==take)){drop(row);rows.splice(rows.indexOf(row),1);row=null}
     if(!row){
       row={id,take,revision:Date.now()+'-'+Math.random(),size:0,lines:{}};
       if(rows.length>=240)drop(rows.sort((a,b)=>a.used-b.used)[0]);
     }
     row.used=Date.now();
     floors.put(row);
     return row.revision;
   },signal);
   return {
     get:async(key,tag)=>{
       const db=await this.open();
       return new Promise((resolve,reject)=>{
         const req=db.transaction('audio').objectStore('audio').get([id,key]);
         req.onsuccess=()=>{
           const clip=req.result;
           resolve(clip?.revision===revision&&clip.tag===tag?clip.data:null);
         };
         req.onerror=()=>reject(req.error);
       });
     },
     put:(key,tag,data,signal)=>this.update((rows,floors,audio,drop)=>{
       const row=rows.find(r=>r.id===id);
       if(row?.revision!==revision)return;
       const size=data.byteLength;
       const delta=size-(row.lines[key]||0);
       if(row.size+delta>this.maxBytes)throw Error('本楼配音超过缓存上限');
       let total=rows.reduce((sum,r)=>sum+r.size,delta);
       if(total>this.maxBytes)for(const old of rows.sort((a,b)=>a.used-b.used)){
         if(old===row)continue;
         drop(old);total-=old.size;
         if(total<=this.maxBytes)break;
       }
       row.size+=delta;row.lines[key]=size;row.used=Date.now();
       audio.put({revision,tag,data},[id,key]);
       floors.put(row);
     },signal)
   };
 }
 async usage(){
   const db=await this.open();
   return new Promise((resolve,reject)=>{
     const req=db.transaction('floors').objectStore('floors').getAll();
     req.onsuccess=()=>resolve(req.result.reduce((n,r)=>n+r.size,0));
     req.onerror=()=>reject(req.error);
   });
 }
 clear(){
   return this.update((rows,floors,audio)=>{audio.clear();floors.clear()});
 }
}
