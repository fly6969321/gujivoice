// Some host adapters accept a signal but never settle their promise on abort.
// Stop waiting ourselves as well, including after a suspended mobile tab wakes.

export async function within(parent,ms,label,work){
 parent?.throwIfAborted();
 const controller=new AbortController(),signal=controller.signal;
 const deadline=Date.now()+ms;
 const cancel=()=>controller.abort(parent.reason);
 const expire=()=>controller.abort(new Error(label));
 const check=()=>{if(Date.now()>=deadline)expire()};
 const bounded=Number.isFinite(ms);
 const timeout=bounded?setTimeout(expire,ms):null;
 parent?.addEventListener('abort',cancel,{once:true});
 if(bounded)globalThis.document?.addEventListener?.('visibilitychange',check);
 const aborted=new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
 try{
   const result=await Promise.race([work(signal),aborted]);
   check();
   signal.throwIfAborted();
   return result;
 }catch(e){
   signal.throwIfAborted();
   throw e;
 }finally{
   if(bounded)clearTimeout(timeout);
   parent?.removeEventListener('abort',cancel);
   if(bounded)globalThis.document?.removeEventListener?.('visibilitychange',check);
 }
}
// Generation has no client deadline, including while reading the response body.
// A model-list lookup is a separate settings operation.
export function apiRequest(parent,work,operation='generate'){
 if(operation==='models')return within(parent,90000,'拉取模型列表超时，请重试',work);
 return within(parent,Infinity,'',work);
}
