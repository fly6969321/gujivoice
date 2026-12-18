// Some host adapters accept a signal but never settle their promise on abort.
// Stop waiting ourselves as well, including after a suspended mobile tab wakes.
export const apiWaitMs=90000;
export async function within(parent,ms,label,work){
 parent?.throwIfAborted();
 const controller=new AbortController(),signal=controller.signal;
 const deadline=Date.now()+ms;
 const cancel=()=>controller.abort(parent.reason);
 const expire=()=>controller.abort(new Error(label));
 const check=()=>{if(Date.now()>=deadline)expire()};
 const timeout=setTimeout(expire,ms);
 parent?.addEventListener('abort',cancel,{once:true});
 globalThis.document?.addEventListener?.('visibilitychange',check);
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
   clearTimeout(timeout);
   parent?.removeEventListener('abort',cancel);
   globalThis.document?.removeEventListener?.('visibilitychange',check);
 }
}
export function apiRequest(parent,work){
 return within(parent,apiWaitMs,'等待副 API 超时（'+apiWaitMs/1000+' 秒），请稍后重试',work);
}
