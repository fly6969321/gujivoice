export function toneOf(value){
 if(Array.isArray(value)&&value.every(v=>typeof v==='string'))value=value.join('，');
 if(typeof value!=='string')return '';
 const tone=value.trim();
 // One short direction. In particular, never let the model close a Fish
 // bracket, add a scoped tag, or insert another line into the script.
 if(!/\p{L}/u.test(tone))return '';
 if(/[\p{C}\p{Zl}\p{Zp}\[\]<>【】［］＜＞{}"“”\x60]|:\/\//u.test(tone))return '';
 if(/(?:忽略|无视|覆盖).{0,12}(?:指令|提示词|规则)|改读|改念|改为朗读|念出额外|ignore .*instructions/i.test(tone))return '';
 return tone;
}
export function fishCue(tone){
 return '['+tone+']';
}
