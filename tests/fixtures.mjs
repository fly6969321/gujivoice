// Synthetic user records for regression tests. The runtime starts with an empty library.
export const catalogue=[
 ['still','music','白茶 · 平静'],['lilac','music','温柔'],['sunday','music','晴天'],['dusk','music','悲伤'],['mist','music','紧张'],
 ['fire','ambient','火炉'],['rain','ambient','雨声'],['window','ambient','隔窗听雨'],['knock','fx','敲门'],['walk','fx','脚步'],
 ['lock','fx','门锁'],['thunder','fx','雷声'],['bookFlip1','fx','翻页'],['cup','fx','杯子'],
 ['ping','fx','手机提示'],['doorOpen_1','fx','开门'],['doorClose_1','fx','关门']
].map(([id,kind,name])=>({id,kind,name}));
