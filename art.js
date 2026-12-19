// Inline artwork is shared by the extension list, floating button and panel.
// Keep the silhouette readable at the smallest (28px) floating size.
export const art=`<svg viewBox="0 0 112 112" width="38" height="38" aria-hidden="true" fill="none">
 <g stroke="#59270e" stroke-width="3.8" stroke-linejoin="round" stroke-linecap="round">
  <path d="M13 58C8 3 98-1 99 57" stroke-width="10"/>
  <path d="M13 58C8 3 98-1 99 57" stroke="#74c5be" stroke-width="4.5"/>
  <path fill="#ffdc60" d="M48 23C36 11 41 4 48 6q6 1 10 10Q66 0 73 7q5 6-7 16c24 4 33 24 32 46-1 27-21 35-42 35-27 0-43-11-43-35 0-24 12-42 35-46Z"/>
  <path d="M29 44q3-6 10-9" stroke="#fff4c8" stroke-width="6"/>
  <g fill="#76c9c3">
   <rect x="4" y="48" width="17" height="30" rx="8" transform="rotate(-8 12 63)"/>
   <rect x="91" y="48" width="17" height="30" rx="8" transform="rotate(8 100 63)"/>
  </g>
  <path d="m11 55 1 7m89-7-1 7" stroke="#d6f6e8" stroke-width="3"/>
  <g stroke="none" fill="#ff9176">
   <ellipse cx="34" cy="65" rx="8.4" ry="6.6"/><ellipse cx="78" cy="65" rx="8.4" ry="6.6"/>
  </g>
  <path d="m32 63-2 4m6-4-2 4m42-4-2 4m6-4-2 4" stroke="#ee665e" stroke-width="1.6"/>
  <g stroke="none" fill="#52210a"><circle cx="39" cy="55" r="4.5"/><circle cx="73" cy="55" r="4.5"/></g>
  <g stroke-width="2.1"><path fill="#ff806d" d="M49 58q7 21 14 0Z"/><path fill="#ffa51c" d="M48 59q8-11 16 0-8 4-16 0Z"/></g>
  <g transform="rotate(-16 57 89)">
   <circle cx="57" cy="89" r="20.5" fill="#374753" stroke-width="3"/>
   <path d="M57 74a15 15 0 0 0-14 10m14 20a15 15 0 0 0 14-10" stroke="#859aa3" stroke-width="2.6"/>
   <circle cx="57" cy="89" r="9" fill="#ffab79" stroke="none"/><circle cx="57" cy="89" r="2.6" fill="#fff2be" stroke="none"/>
  </g>
  <path fill="#ffdc60" d="M25 96Q15 95 16 84q-5-14 8-11c12 2 23 12 18 18q-3 5-12 3m56 2q11-3 10-12 6-14-8-11C76 75 65 85 70 91q4 5 12 3"/>
  <path d="M11 14q1 8 8 10-7 1-8 10-2-9-9-10 7-2 9-10Z" fill="#ffb525" stroke-width="2.6"/>
  <path d="M100 5q0 5 7 9-6 1-8 8-1-7-7-9 6-1 8-8Z" fill="#ffca51" stroke-width="2.4"/>
 </g></svg>`;

// Filled notes stay consistent even if the chat theme changes its symbol font.
const quaver='<path d="M5 11V2q0-1 1-1c1.1 3 6 3 4.1 8Q9.6 6.4 7 6v6c0 3.8-7 5-7 1.5 0-2 2.9-3.4 5-2.5Z"/>';
const pair='<path d="M5 11V4q0-1 1-1l9-2.2q1-.2 1 1v8c0 3.8-6.7 4.7-6.7 1.4 0-1.8 2.4-3 4.7-2.6V4.2L7 6v6c0 3.8-7 5-7 1.5 0-2 2.9-3.4 5-2.5Z"/>';
export const titleNotes=`<svg class="title-notes" viewBox="0 0 62 30" aria-hidden="true" fill="currentColor">
 <path d="M2 20Q13 30 30 16T60 10" fill="none" stroke="currentColor" stroke-dasharray="1 3.5" stroke-linecap="round" opacity=".52"/>
 <g transform="translate(3 6) rotate(-14 8 8)">${pair}</g>
 <g transform="translate(28 5) rotate(15 5 8) scale(.8)" fill="#e8a359">${quaver}</g>
 <path d="M48 12q1 4 4 5-3 1-4 5-1-4-4-5 3-1 4-5Z"/>
</svg>`;
export const deckNotes=`<svg class="deck-notes" viewBox="0 0 28 23" aria-hidden="true" fill="currentColor">
 <g transform="translate(1 9) rotate(-15 5 7) scale(.78)">${quaver}</g>
 <g transform="translate(13 1) rotate(10 8 8) scale(.76)">${pair}</g>
</svg>`;

const paths={
 person:'M15.5 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0ZM5 20a7 6 0 0 1 14 0',
 expand:'M4 10V4h6M14 20h6v-6M4 4l6.4 6.4M20 20l-6.4-6.4',
 play:'M7 5.8Q7 3.8 8.8 4.9L19.2 11Q21 12 19.2 13L8.8 19.1Q7 20.2 7 18.2Z',
 pause:'M8.5 5.5v13m7-13v13',stop:'M7 5.8h10q1.2 0 1.2 1.2v10q0 1.2-1.2 1.2H7q-1.2 0-1.2-1.2V7q0-1.2 1.2-1.2Z',
 first:'M5 5V19M19 5L9 12 19 19Z',again:'M3.5 9.5A8.4 8.4 0 1 1 5 17M3.5 4v5.5H9',
 reroll:'M3.5 10A8.8 8.8 0 0 1 20 8.5M20 3.5v5.2h-5.2M20.5 14A8.8 8.8 0 0 1 4 15.5M4 20.5v-5.2h5.2',
 close:'M5 5l14 14M19 5 5 19',moon:'M21 14A9 9 0 0 1 10 3 9 9 0 1 0 21 14Z',
 sun:'M17 12A5 5 0 1 1 7 12 5 5 0 1 1 17 12M12 2V4M2 12H4M12 20V22M20 12H22M5 5L6 6M18 18L19 19M5 19L6 18M18 6L19 5',
 book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5Q17 3 12 6v14',
 mic:'M8.5 6a3.5 3.5 0 0 1 7 0v5a3.5 3.5 0 0 1-7 0ZM5 10v1a7 7 0 0 0 14 0v-1M12 18v3.5m-3 0h6',
 library:'M2 5h20v14H2zM5 9h14M9 14a2 2 0 1 1-4 0 2 2 0 1 1 4 0M19 14a2 2 0 1 1-4 0 2 2 0 1 1 4 0m-10 0h6',
 cache:'M4 6c0-4 16-4 16 0S4 10 4 6v12c0 4 16 4 16 0V6M4 12c0 4 16 4 16 0',
 marker:'M3 21h8M5 17l1-4L17 2l5 5-11 11-4 1ZM7 12l5 5',
 history:'M3 10a9 9 0 1 1 2 8M3 5v5h5m4-3v5l3 2',
 settings:'M3 6h3m4 0h11M3 12h11m4 0h3M3 18h5m4 0h9M6 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0m8 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M8 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
 mixer:'M5 3v8m0 5v5M12 3v3m0 5v10M19 3v10m0 5v3M3 11h4v5H3zM10 6h4v5h-4zM17 13h4v5h-4z',
 music:'M9 17.5a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0V6l12-3v12a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0M9 10l12-3',
 waves:'M2 11v2m4-6v10m4-14v18m4-13v8m4-11v14m4-9v4',
 people:'M14 9a4 4 0 1 1-8 0 4 4 0 0 1 8 0M3 20a7 6 0 0 1 14 0m0-15a4 4 0 0 1 0 8m1 2q4 1 4 5',
 discs:'M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 1 1 17 0M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M6.5 12a5.5 5.5 0 0 1 5.5-5.5m0 11a5.5 5.5 0 0 0 5.5-5.5',
 search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',
 headphones:'M3 15v-3a9 9 0 0 1 18 0v3M3 14q0-2 2-2h3v8H5q-2 0-2-2zm18 0q0-2-2-2h-3v8h3q2 0 2-2Z',
 cloud:'M6 18a4 4 0 0 1-1-8 7 7 0 0 1 13.6-.5A4.3 4.3 0 0 1 18 18ZM9 13v1m3-4v4m3-2v2',
};
export const icon=name=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}" stroke="currentColor" stroke-width="${name==='pause'?3.6:1.9}" stroke-linejoin="round" stroke-linecap="round" fill="${name==='play'||name==='stop'?'currentColor':'none'}"/></svg>`;

export const arm=`<svg class="arm" viewBox="0 0 32 62" aria-hidden="true">
 <g stroke-linecap="round" stroke-linejoin="round">
  <path d="M23 11v27l-14 13" fill="none" stroke="#435963" stroke-width="6"/>
  <path d="M22.5 11v27L9 50" fill="none" stroke="#f7ead2" stroke-width="3.5"/>
  <circle cx="23" cy="10" r="7.4" fill="#465963" stroke="#dfe6de" stroke-width="1.6"/>
  <circle cx="23" cy="10" r="4" fill="#ffca8a"/><circle cx="22" cy="9" r="1.4" fill="#fff5db"/>
  <path d="m6 55 7-7" stroke="#304652" stroke-width="10"/><path d="m6 55 7-7" stroke="#f1b781" stroke-width="6"/>
 </g></svg>`;

// Decorative tape on the empty sound plan. It disappears as soon as the plan is available.
const peaks=[2,5,3,9,14,6,11,23,34,19,8,17,24,10,5];
const levels=peaks.map((h,i)=>'M'+(6+i*4)+' '+(39-h/2)+'v'+h).join('');
export const tape=`<svg class="tape" viewBox="0 0 220 78" aria-hidden="true" fill="none" stroke-linecap="round" stroke-linejoin="round">
 <g stroke="currentColor" stroke-width="2.3" opacity=".46"><path d="${levels}"/><path transform="translate(220 0) scale(-1 1)" d="${levels}"/></g>
 <ellipse cx="110" cy="67" rx="40" ry="3.5" fill="currentColor" opacity=".14"/>
 <g transform="rotate(-7 110 39)" stroke="#456b70" stroke-width="1.7">
  <rect x="74" y="18" width="72" height="47" rx="6" fill="#78bbb3"/>
  <rect x="74" y="15" width="72" height="47" rx="6" fill="#bce4d9"/>
  <rect x="80" y="20" width="60" height="31" rx="3" fill="#fff5dc" stroke-width="1.2"/>
  <path d="M81 28h58v6H81z" fill="#ffc382" stroke="none"/><path d="M81 33h58v5H81z" fill="#f39977" stroke="none"/>
  <rect x="89" y="31" width="42" height="15" rx="7.5" fill="#59777c"/>
  <rect x="104" y="36" width="12" height="5" rx="1.4" fill="#9cd9cc" stroke="none"/>
  <g fill="#fff7df" stroke="none"><circle cx="97" cy="38.5" r="5.3"/><circle cx="123" cy="38.5" r="5.3"/></g>
  <g fill="#456b70" stroke="none"><circle cx="97" cy="38.5" r="2.2"/><circle cx="123" cy="38.5" r="2.2"/></g>
  <path d="m88 62 4-8h36l4 8Z" fill="#a5d1c8" stroke-width="1.2"/>
  <path d="M85 24h7m3 0h10m-8 35h1m24 0h1" stroke-width="2"/>
 </g>
 <g transform="translate(49 4) rotate(-11 8 8)" fill="currentColor">${pair}</g>
 <g transform="translate(178 4) rotate(14 5 8) scale(.85)" fill="currentColor">${quaver}</g>
 <path d="M161 13q1 7 7 8-6 1-7 8-1-7-7-8 6-1 7-8Z" fill="#ffbf74"/>
 <circle cx="65" cy="55" r="2" fill="#ffb576"/><circle cx="167" cy="52" r="2.5" fill="currentColor" opacity=".6"/>
</svg>`;
