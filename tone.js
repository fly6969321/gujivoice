// Keep the original Fish spellings for old plans. New descriptions are free-form.
const fishStyles={
 平静:'calm',温柔:'gentle',轻快:'cheerful',开心:'happy',含笑:'smiling',兴奋:'excited',
 惊讶:'surprised',紧张:'nervous',害怕:'scared',焦急:'anxious',愤怒:'angry',悲伤:'sad',
 哽咽:'choked up',疲惫:'tired',冷淡:'cold',克制:'restrained',低沉:'low voice',
 低声:'softly',耳语:'whispering',坚定:'confident',严肃:'serious',调侃:'teasing',
 迟疑:'hesitant',不耐烦:'impatient',语速慢:'slowly',语速快:'quickly',
};
export function toneOf(value){
 if(Array.isArray(value)&&value.every(v=>typeof v==='string'))value=value.join('，');
 if(typeof value!=='string'||value.length>160)return '';
 const tone=value.trim().replace(/ +/g,' ').replace(/[。！!，,]+$/u,'');
 // One short direction. In particular, never let the model close a Fish
 // bracket, add a scoped tag, or insert another line into the script.
 if(!/\p{L}/u.test(tone)||Array.from(tone).length>80)return '';
 if(/[\p{C}\p{Zl}\p{Zp}\[\]<>【】［］＜＞{}"“”\x60]|:\/\//u.test(tone))return '';
 if(/(?:忽略|无视|覆盖).{0,12}(?:指令|提示词|规则)|改读|改念|改为朗读|念出额外|ignore .*instructions/i.test(tone))return '';
 return tone;
}
export function fishCue(tone){
 const parts=tone.split(/[，,、+\s]+/);
 if(parts.every(t=>Object.hasOwn(fishStyles,t)))return parts.map(t=>'['+fishStyles[t]+']').join('');
 return '['+tone+']';
}
