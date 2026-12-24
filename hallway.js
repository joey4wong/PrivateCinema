// Five hallway lamps go out one by one while Microsoft signs the user in.
// The Microsoft round trip replaces the document, so the sequence is carried by progress, not by the wall clock:
// the page records how far the animation had really played when it was hidden (pagehide), and the page Microsoft
// sends back resumes from that lamp once the photo and the shadow plates are decoded. With a wall clock the lamps
// that went out while no page was on screen were lost, and the returning page jumped to the end (black).
// Only the visual progress is stored, never authentication data. Runs before the application module starts.
window.hallway=(()=>{
  const key='pc:hallway',END=1150; // last lamp is fully out at 1005 ms, the room is dark at 1150 ms
  const gate=document.getElementById('unlock'),bg=gate.querySelector('.gate-bg');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let offset=0,t0=0,scale=1,ready=Promise.resolve();
  // Small diagnostic trail (visual timings only, no sign-in data), read back when the effect misbehaves.
  const V=(document.currentScript?.src.split('v=')[1])||'?';
  const log=(ev,x)=>{try{const a=JSON.parse(localStorage.getItem('pc:hallway:log')||'[]');a.push([Date.now(),V,ev,x??null]);localStorage.setItem('pc:hallway:log',JSON.stringify(a.slice(-40)));}catch{}};
  // localStorage, not sessionStorage: the page Microsoft sends back can open in another tab or app window.
  const store=localStorage;
  const progress=()=>t0?Math.min(END,offset+performance.now()-t0):offset;
  const save=()=>{try{store.setItem(key,JSON.stringify({from:Math.round(progress()),scale,at:Date.now()}))}catch{}};
  function clear(why){
    if(why)log('clear',why);
    offset=0;t0=0;gate.classList.remove('lights-out','hall-hold');gate.removeAttribute('aria-busy');
    try{store.removeItem(key)}catch{}
  }
  function play(from,zoom,hold){
    if(reduced.matches)return;
    scale=zoom;offset=from;t0=hold?0:performance.now();
    gate.style.setProperty('--elapsed',`${from}ms`);
    gate.style.setProperty('--zoom',String(scale));
    // Uncrop the nearest fixture on wide displays without stretching the photo.
    gate.style.setProperty('--fit',String(Math.min(scale,Math.max(.1,(innerHeight/Math.max(innerHeight,innerWidth/1.6574)-.09)/.84))));
    gate.hidden=false;gate.setAttribute('aria-busy','true');gate.classList.toggle('hall-hold',!!hold);gate.classList.add('lights-out');
    document.getElementById('unlockBtn').disabled=true;
    document.getElementById('unlockLabel').textContent='Signing in…';
  }
  // Hold the frame where the previous page left off until the pictures can be drawn, then let the lamps continue.
  function resume(record){
    play(Math.max(0,Math.min(END,record.from||0)),record.scale||1,true);
    const decode=src=>{const i=new Image();i.src=src;return i.decode().catch(()=>{});};
    const pics=['./login-bg.jpg',...[...gate.querySelectorAll('.hall-plates i')].map(i=>i.style.getPropertyValue('--plate').replace(/^url\(|\)$/g,''))];
    const r0=performance.now();log('resume',{from:record.from,age:Date.now()-record.at,hist:history.length,vis:document.visibilityState});
    ready=Promise.race([Promise.all(pics.map(decode)),new Promise(r=>setTimeout(r,500))]).then(()=>{
      t0=performance.now();gate.classList.remove('hall-hold');log('ready',Math.round(t0-r0));});
  }
  const q=new URLSearchParams(location.search);
  if(q.has('code')||q.has('error')){
    let record=null;try{record=JSON.parse(store.getItem(key));}catch{}
    // Inside the sign-in pop-up the lamps stay with the page that opened it: the pop-up only stores tokens and closes.
    let popup=null;try{popup=JSON.parse(localStorage.getItem('pc:ms:popup'));}catch{}
    const inPopup=!!popup&&popup.state===q.get('state');
    log('callback',{record,hist:history.length,vis:document.visibilityState,reduced:reduced.matches,nav:performance.getEntriesByType('navigation')[0]?.type,popup:inPopup});
    if(!inPopup&&record&&Date.now()-record.at<15000)resume(record);
  }else{if(store.getItem(key))clear('load without code');}
  addEventListener('pagehide',()=>{if(gate.classList.contains('lights-out')){save();log('pagehide',Math.round(progress()));}});
  addEventListener('pageshow',e=>{if(e.persisted)clear('back-forward cache');});
  return {
    begin(){try{const t=getComputedStyle(bg).transform;play(0,t==='none'?1:new DOMMatrixReadOnly(t).a,false);save();
      log('begin',{reduced:reduced.matches,vis:document.visibilityState,hist:history.length,lit:gate.classList.contains('lights-out'),anims:document.getAnimations().filter(a=>a.animationName?.startsWith('hall')).length});}
      catch(e){log('begin failed',String(e));clear();}},
    clear,
    // Called once the sign-in has finished: wait for the remaining lamps, so the library opens in the dark.
    async finish(){
      if(!gate.classList.contains('lights-out'))return;
      await ready;const left=END-progress();log('finish',Math.round(left));
      if(left>0)await new Promise(r=>setTimeout(r,Math.min(left,END)));
      try{store.removeItem(key)}catch{}
    }};
})();
