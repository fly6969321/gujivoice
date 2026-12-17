const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
export const tuning={temperature:'',top_p:'',max_tokens:''};
export function parameters(input){
 const result={};
 for(const key of Object.keys(tuning)){
   const v=input[key];
   if(v==null||v===''||!Number.isFinite(+v))continue;
   result[key]=key==='max_tokens'?clamp(Math.round(+v),1,1000000):clamp(+v,0,key==='top_p'?1:2);
 }
 return result;
}
