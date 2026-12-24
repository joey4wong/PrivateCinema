// The Microsoft round trip replaces the document. Carry the visual clock only,
// never authentication data. Run before the application module starts.
window.hallway=(()=>{
  const key='pc:hallway',gate=document.getElementById('unlock'),bg=gate.querySelector('.gate-bg');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let start=0;
  function clear(){
    start=0;gate.classList.remove('lights-out');gate.removeAttribute('aria-busy');
    try{sessionStorage.removeItem(key)}catch{}
  }
  function play(record){
    if(reduced.matches)return;
    const now=Date.now();
    const transform=getComputedStyle(bg).transform;
    const scale=record?.scale||(transform==='none'?1:new DOMMatrixReadOnly(transform).a);
    start=record?.start||now;
    try{sessionStorage.setItem(key,JSON.stringify({start,scale}))}catch{}
    gate.style.setProperty('--elapsed',`${now-start}ms`);
    gate.style.setProperty('--zoom',String(scale));
    // Uncrop the nearest fixture on wide displays without stretching the photo.
    gate.style.setProperty('--fit',String(Math.min(scale,Math.max(.1,(innerHeight/Math.max(innerHeight,innerWidth/1.6574)-.09)/.84))));
    gate.hidden=false;gate.setAttribute('aria-busy','true');gate.classList.add('lights-out');
    document.getElementById('unlockBtn').disabled=true;
    document.getElementById('unlockLabel').textContent='Signing in…';
  }
  const q=new URLSearchParams(location.search);
  if(q.has('code')||q.has('error')){
    try{const record=JSON.parse(sessionStorage.getItem(key));if(record&&Date.now()-record.start<15000)play(record)}catch{}
  }else clear();
  addEventListener('pageshow',e=>{if(e.persisted)clear()});
  return {begin(){try{play()}catch{clear()}},clear,async finish(){
    const left=start+1120-Date.now();
    if(left>0&&left<=1120)await new Promise(resolve=>setTimeout(resolve,left));
    try{sessionStorage.removeItem(key)}catch{}
  }};
})();
