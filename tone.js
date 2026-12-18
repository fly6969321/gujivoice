// Only known delivery cues may leave the planner. Never pass free-form model
// output, role names or stage directions as the spoken script.
const styles={
 平静:'calm',温柔:'gentle',轻快:'cheerful',开心:'happy',含笑:'smiling',兴奋:'excited',
 惊讶:'surprised',紧张:'nervous',害怕:'scared',焦急:'anxious',愤怒:'angry',悲伤:'sad',
 哽咽:'choked up',疲惫:'tired',冷淡:'cold',克制:'restrained',低沉:'low voice',
 低声:'softly',耳语:'whispering',坚定:'confident',严肃:'serious',调侃:'teasing',
 迟疑:'hesitant',不耐烦:'impatient',语速慢:'slowly',语速快:'quickly',
};
export const toneNames=Object.keys(styles).join('、');
export function toneOf(value){
 if(typeof value!=='string')return '';
 const tones=value.split(/[，,、+\s]+/).filter(v=>Object.hasOwn(styles,v));
 return [...new Set(tones)].slice(0,3).join('，');
}
export function fishCue(tone){
 return tone.split('，').map(t=>'['+styles[t]+']').join('');
}
