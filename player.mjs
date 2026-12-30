// Player: playback, resume points, speed, volume, picture in picture, full screen and player keys.
import {S,$,debug,linkFor,forgetLink,typing,toggleFullscreen,withDownloadUrl,newVideo,overlay,host,store} from './core.mjs?v=cc2d55ca';
import {allowedUrl,clock,nextPositions,decodeSubtitle,srtToVtt,subtitlesFor} from './lib.mjs?v=cc2d55ca';
import {listLibrary,downloadUrl} from './onedrive.mjs?v=cc2d55ca';
import {stopPreview} from './preview.mjs?v=cc2d55ca';
import {renderShelves} from './shelf.mjs?v=cc2d55ca';
// ---- Vertical volume (Chromium desktop): replaces the native horizontal slider in the native control bar. ----
const VOL_KEY='pc:vol:v1';
const VOL_ICON=l=>`<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/>${l===0?'<path d="M16 9.5l5 5M21 9.5l-5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>':(l>0?'<path d="M15.5 9a4 4 0 0 1 0 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>':'')+(l>.5?'<path d="M18 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>':'')}</svg>`;
function addVolume(video){
  if(!navigator.userAgentData||!matchMedia('(hover:hover) and (pointer:fine)').matches)return;
  const saved=store.get(VOL_KEY);if(saved&&Number.isFinite(saved.v)){video.volume=Math.min(1,Math.max(0,saved.v));video.muted=!!saved.m;}
  video.classList.add('custom-vol');
  const box=document.createElement('div');box.className='vol';
  box.innerHTML='<div class="vol-pop"><div class="vol-track" role="slider" tabindex="0" aria-label="Volume" aria-orientation="vertical" aria-valuemin="0" aria-valuemax="100"><div class="vol-fill"></div><div class="vol-knob"></div></div></div><button class="vol-btn" type="button" aria-label="Mute"></button>';
  const btn=box.querySelector('.vol-btn'),track=box.querySelector('.vol-track'),fill=box.querySelector('.vol-fill'),knob=box.querySelector('.vol-knob');
  const level=()=>video.muted?0:video.volume;
  const paint=()=>{const l=level();fill.style.height=knob.style.bottom=`${l*100}%`;btn.innerHTML=VOL_ICON(l);btn.setAttribute('aria-label',l?'Mute':'Unmute');
    track.setAttribute('aria-valuenow',String(Math.round(l*100)));store.set(VOL_KEY,{v:video.volume,m:video.muted});};
  const setLevel=l=>{l=Math.min(1,Math.max(0,l));video.volume=l||video.volume;video.muted=l===0;if(l)video.volume=l;};
  btn.addEventListener('click',e=>{e.stopPropagation();if(video.muted||!video.volume){video.muted=false;if(!video.volume)video.volume=.5;}else video.muted=true;});
  const fromY=y=>{const r=track.getBoundingClientRect();return (r.bottom-y)/r.height;};
  track.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();track.setPointerCapture(e.pointerId);box.classList.add('drag');setLevel(fromY(e.clientY));
    const move=ev=>setLevel(fromY(ev.clientY)),up=()=>{box.classList.remove('drag');track.removeEventListener('pointermove',move);track.removeEventListener('pointerup',up);track.removeEventListener('pointercancel',up);};
    track.addEventListener('pointermove',move);track.addEventListener('pointerup',up);track.addEventListener('pointercancel',up);});
  track.addEventListener('keydown',e=>{const d=e.key==='ArrowUp'||e.key==='ArrowRight'?.05:e.key==='ArrowDown'||e.key==='ArrowLeft'?-.05:0;if(!d)return;e.preventDefault();e.stopPropagation();setLevel(level()+d);});
  box.addEventListener('wheel',e=>{e.preventDefault();setLevel(level()-Math.sign(e.deltaY)*.05);},{passive:false});
  box.addEventListener('click',e=>e.stopPropagation());
  video.addEventListener('volumechange',paint);
  // Follow the native controls: visible while paused or for a few seconds after the pointer moves.
  let idle=0;const wake=()=>{host.classList.add('vol-on');clearTimeout(idle);idle=setTimeout(()=>{if(!video.paused&&!box.matches(':hover')&&!box.classList.contains('drag'))host.classList.remove('vol-on');},2600);};
  host.addEventListener('pointermove',wake);host.addEventListener('pointerleave',()=>{if(!video.paused&&!box.classList.contains('drag')){clearTimeout(idle);host.classList.remove('vol-on');}});
  video.addEventListener('pause',wake);video.addEventListener('play',wake);
  paint();host.append(box);
  // Picture in picture sits in the control bar, left of the volume.
  // Chrome's overflow (⋮) menu only holds picture in picture once download and speed are off; disabling native PiP removes the menu.
  // Our own PiP button re-enables it just for its own request.
  if(document.pictureInPictureEnabled&&video.requestPictureInPicture){
    video.disablePictureInPicture=true;video.addEventListener('leavepictureinpicture',()=>{video.disablePictureInPicture=true;});
    const pip=document.createElement('button');pip.type='button';pip.className='vol pip-btn';pip.setAttribute('aria-label','Picture in picture');pip.title='Picture in picture';
    pip.innerHTML='<span class="vol-btn"><svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2.5" fill="none" stroke="currentColor" stroke-width="2"/><rect x="12" y="11" width="6.5" height="5" rx="1.2" fill="currentColor"/></svg></span>';
    pip.addEventListener('click',e=>{e.stopPropagation();if(document.pictureInPictureElement===video){document.exitPictureInPicture().catch(()=>{});return;}video.disablePictureInPicture=false;video.requestPictureInPicture().catch(()=>{video.disablePictureInPicture=true;});});host.append(pip);}
  // Full screen takes the whole player box, not the bare <video>: Chrome's own fullscreen shows only the video,
  // so the vertical volume was left behind and the native horizontal slider came back.
  if(host.requestFullscreen){
    video.setAttribute('controlslist',((video.getAttribute('controlslist')||'')+' nofullscreen').trim());
    const fs=document.createElement('button');fs.type='button';fs.className='vol fs-btn';
    const icon=()=>{const on=document.fullscreenElement===host;fs.setAttribute('aria-label',on?'Exit full screen':'Full screen');fs.title=on?'Exit full screen':'Full screen';fs.innerHTML='<span class="vol-btn">'+(on?'<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><path d="M9 4v3.5A1.5 1.5 0 0 1 7.5 9H4M20 9h-3.5A1.5 1.5 0 0 1 15 7.5V4M15 20v-3.5a1.5 1.5 0 0 1 1.5-1.5H20M4 15h3.5A1.5 1.5 0 0 1 9 16.5V20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>':'<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>')+'</span>';};
    fs.addEventListener('click',e=>{e.stopPropagation();toggleFullscreen();});video.addEventListener('dblclick',e=>{e.preventDefault();toggleFullscreen();});
    host.onfullscreenchange=icon;icon();host.append(fs);}
  wake();
}
// ---- Subtitles: Name.srt / Name.zh.srt / Name.vtt in the video's folder, converted to WebVTT and attached as <track>.
// The native controls (Chrome's CC button, Safari's subtitle menu, iPhone full screen) then list and show them.
async function fetchSubtitle(sub,refresh){
  let url=sub.url;
  for(let attempt=0;attempt<2;attempt++){
    if(url){try{const r=await fetch(url);if(r.ok)return decodeSubtitle(new Uint8Array(await r.arrayBuffer()));debug('subtitle HTTP',r.status,sub.name);}catch(e){debug('subtitle fetch',e);}}
    if(attempt||!refresh)break;url=await refresh(sub);
  }
  throw new Error('Subtitle unavailable: '+sub.name);
}
async function addSubtitles(el,file,version){
  // Opened before the library listing finished (right after a page load): subtitles are only known once it is in.
  if(S.listing){try{await S.listing;}catch{}if(version!==S.loadVersion||S.player!==el)return;}
  const subs=subtitlesFor(file,S.subs);if(!subs.length)return;
  // Download links expire: on failure, list the share again once and use the fresh link.
  let fresh=null;const refresh=async sub=>{try{fresh||=listLibrary();const list=await fresh;S.subs=list.subs||S.subs;
    return (Object.values(list.subs||{}).flat().find(x=>x.id===sub.id)||{}).url||'';}catch(e){debug('subtitle refresh',e);return '';}};
  el.__subUrls=[];let first=true;
  for(const sub of subs){
    let text;try{text=await fetchSubtitle(sub,refresh);}catch(e){debug(e);continue;}
    if(version!==S.loadVersion||S.player!==el)return;
    const url=URL.createObjectURL(new Blob([srtToVtt(text)],{type:'text/vtt'}));el.__subUrls.push(url);
    const tr=document.createElement('track');tr.kind='subtitles';tr.label=sub.label;if(sub.lang)tr.srclang=sub.lang;tr.src=url;
    if(first){tr.default=true;first=false;el.append(tr);const show=()=>{if(tr.track)tr.track.mode='showing';};show();tr.addEventListener('load',show,{once:true});}
    else{el.append(tr);const hide=()=>{if(tr.track)tr.track.mode='disabled';};hide();tr.addEventListener('load',hide,{once:true});}
  }
}
// Player box takes the video's own shape (portrait too), sized to fit the window; --ar drives the CSS.
const dialogBox=overlay.querySelector('.dialog');
function fitShape(el){const set=()=>{const w=el.videoWidth,h=el.videoHeight;if(w&&h)dialogBox.style.setProperty('--ar',String(w/h));};
  el.addEventListener('loadedmetadata',set);el.addEventListener('resize',set);}
// Stop a <video>'s download for good. Removing src alone leaves Chrome's request to OneDrive open until garbage
// collection, 10-30 s later, and while a few of those linger the next video's request on the same HTTP/2 connection
// can sit at 0:00 with a spinner (seen 2026-12-30: 5 of 14 open/close cycles waited 6-11 s, 0 of 14 with load()).
// load() after removing src aborts the request at once.
function release(el){if(!el||el.tagName!=='VIDEO')return;try{el.pause();el.removeAttribute('src');el.load();}catch{}
  for(const u of el.__subUrls||[])URL.revokeObjectURL(u);el.__subUrls=[];}
function dropPlayer(){if(!S.player)return;S.player.__savePos?.(true);release(S.player);S.player=null;}
function message(text){dropPlayer();host.replaceChildren();const n=document.createElement('div');n.className='player-message';n.textContent=text;host.append(n);}
export async function play(item){
  stopPreview();
  const version=++S.loadVersion;S.current=item;dialogBox.style.removeProperty('--ar');$('delNow').hidden=!item.driveItem;$('playerTitle').textContent=item.title;overlay.hidden=false;document.body.style.overflow='hidden';$('close').focus();
  let file=item.driveItem,url='';
  // Signed in: ask Graph for this one file's link first (about 0.3 s). The saved listing shown right after a page load
  // has no download links, and waiting for the full OneDrive listing took 6-10+ s before the first video could start.
  // The listing's own link is only the fallback (not signed in, or Graph failed).
  if(file){message('Loading player…');url=await linkFor(file)||'';if(version!==S.loadVersion)return;
    if(!url){if(!downloadUrl(file)){file=await withDownloadUrl(file);if(version!==S.loadVersion)return;}url=downloadUrl(file);}}
  else url=allowedUrl(item.video);
  if(!url){message('Video source not connected yet.');return;}
  // Let the browser request OneDrive's preauthenticated URL directly. The custom
  // Range adapter can stall at 00:00 even when the same URL plays natively.
  if(file){
    const el=newVideo();
    let refreshed=false;
    el.addEventListener('error',async()=>{
      if(version!==S.loadVersion)return;
      if(refreshed){message('Could not play this video. If it is not an H.264 MP4, convert it to MP4 and upload it again.');return;}
      refreshed=true;const position=el.currentTime;
      try{
        forgetLink(file.id);let newUrl=await linkFor(file);
        if(!newUrl){S.driveItems=await listLibrary();S.subs=S.driveItems.subs||S.subs;S.lastLoad=Date.now();const fresh=S.driveItems.find(x=>x.id===file.id);newUrl=fresh&&downloadUrl(fresh);}
        if(!newUrl||version!==S.loadVersion)throw new Error('Video URL unavailable');debug('video error, retrying with a fresh URL',el.error);
        el.src=newUrl;
        if(position>0)el.addEventListener('loadedmetadata',()=>{el.currentTime=position;},{once:true});
        el.play().catch(()=>{});
      }catch{if(version===S.loadVersion)message('Could not refresh this video from OneDrive.');}
    });
    trackPlayback(el,file.id);fitShape(el);el.src=url;host.replaceChildren(el);S.player=el;addVolume(el);showPip(el);el.play().catch(()=>{});addSubtitles(el,file,version);
    // Safety net: a request that hangs without any error leaves the spinner at 0:00 for good. No metadata after
    // 10 s: take the error path once (fresh link from OneDrive, start over).
    const watchdog=setTimeout(()=>{if(version===S.loadVersion&&S.player===el&&el.readyState===0&&!refreshed){debug('no metadata after 10 s, retrying');el.dispatchEvent(new Event('error'));}},10000);
    el.addEventListener('loadedmetadata',()=>clearTimeout(watchdog),{once:true});
    return;
  }
  const el=newVideo();fitShape(el);el.src=url;
  el.addEventListener('error',()=>message('Could not play this format or load this video.'));dropPlayer();host.replaceChildren(el);S.player=el;addVolume(el);el.play().catch(()=>{});
}
// ---- Resume where you stopped, and playback speed ( < and > ). Kept in this browser. ----
export const POS_KEY='pc:pos:v1',RATE_KEY='pc:rate:v1',RATES=[0.5,0.75,1,1.25,1.5,1.75,2];
export const positions=()=>store.get(POS_KEY)||{};
export const savedPos=id=>{const p=positions()[id];return p&&p.t>0?p:null;};
const rateNow=()=>{const r=store.get(RATE_KEY);return RATES.includes(r)?r:1;};
// t is Infinity when a video ends: that clears its resume point (before, the ended case returned early).
function savePos(id,t,d){if(!id||Number.isNaN(Number(t)))return;store.set(POS_KEY,nextPositions(positions(),id,t,d));for(const c of document.querySelectorAll(`.card-wrap[data-id="${CSS.escape(id)}"] .card`))paintResume(c,id);}
export function paintResume(card,id){const p=savedPos(id);
  if(p&&p.d){card.style.setProperty('--resume',Math.min(100,p.t/p.d*100).toFixed(1)+'%');card.dataset.resume='';}else{card.style.removeProperty('--resume');delete card.dataset.resume;}}
// Seek to the saved spot as soon as metadata is in.
function trackPlayback(el,id){
  const saved=savedPos(id);let ready=!saved,stopped=false,last=0;
  const applyRate=()=>{const r=rateNow();try{el.defaultPlaybackRate=r;el.playbackRate=r;}catch{}};
  const resume=()=>{if(ready)return;ready=true;const d=el.duration;if(Number.isFinite(d)&&d>0&&saved.t>=d-30)return;
    try{el.currentTime=saved.t;flash('Resumed at '+clock(saved.t),2400);}catch{}};
  const save=()=>{if(!stopped&&ready&&el.currentTime>0)savePos(id,el.currentTime,el.duration);};
  el.addEventListener('loadedmetadata',()=>{applyRate();resume();},{once:true});
  el.addEventListener('canplay',applyRate,{once:true});el.addEventListener('playing',()=>{if(el.playbackRate!==rateNow())applyRate();},{once:true});
  el.addEventListener('timeupdate',()=>{const n=Date.now();if(n-last>5000){last=n;save();}});
  el.addEventListener('pause',save);
  el.addEventListener('ended',()=>{if(!stopped){ready=true;savePos(id,Infinity,el.duration);}});
  el.__savePos=(stop)=>{save();if(stop)stopped=true;};el.__applyRate=applyRate;applyRate();
}
document.addEventListener('keydown',e=>{
  if(overlay.hidden||!S.player||e.metaKey||e.ctrlKey||e.altKey)return;
  // The physical , < and . > keys, with or without Shift, and the Chinese input method's 《 》.
  const dir=e.key==='>'||e.key==='》'||e.code==='Period'?1:e.key==='<'||e.key==='《'||e.code==='Comma'?-1:0;if(!dir)return;
  const t=e.target;if(typing(t))return;
  e.preventDefault();e.stopPropagation();const i=RATES.indexOf(rateNow()),r=RATES[Math.max(0,Math.min(RATES.length-1,i+dir))];
  store.set(RATE_KEY,r);S.player.__applyRate?.();flash(r+'×');},true);
addEventListener('pagehide',()=>S.player?.__savePos?.());
document.addEventListener('visibilitychange',()=>{if(document.hidden)S.player?.__savePos?.();});
export function close(){S.loadVersion++;if(document.fullscreenElement===host)document.exitFullscreen().catch(()=>{});S.current=null;$('pip').hidden=true;if(document.pictureInPictureElement)document.exitPictureInPicture().catch(()=>{});dropPlayer();host.replaceChildren();dialogBox.style.removeProperty('--ar');overlay.hidden=true;document.body.style.overflow='';renderShelves();}
// ---- Player keys: Space play/pause, Left/Right 10 s. Picture in picture button. ----
const pipBtn=$('pip');
function showPip(v){pipBtn.hidden=!((document.pictureInPictureEnabled&&v.requestPictureInPicture&&!v.disablePictureInPicture)||typeof v.webkitSetPresentationMode==='function');}
pipBtn.addEventListener('click',async()=>{const v=S.player;if(!v||v.tagName!=='VIDEO')return;
  try{if(document.pictureInPictureElement===v)await document.exitPictureInPicture();
    else if(document.pictureInPictureEnabled&&v.requestPictureInPicture){if(v.readyState<1)await new Promise(r=>v.addEventListener('loadedmetadata',r,{once:true}));await v.requestPictureInPicture();}
    else v.webkitSetPresentationMode(v.webkitPresentationMode==='picture-in-picture'?'inline':'picture-in-picture');}catch(e){debug('pip',e);}});
function flash(text,ms){host.querySelector('.seek-flash')?.remove();const n=document.createElement('div');n.className='seek-flash';n.textContent=text;if(ms)n.style.animationDuration=ms+'ms';host.append(n);n.addEventListener('animationend',()=>n.remove());}
// Player keys: Space play/pause, Left/Right 10 s, F full screen (the whole player box, like the button), M mute.
// F and M use physical keys, so the Chinese IME doesn't matter. Speed keys ( < > ) are handled above.
document.addEventListener('keydown',e=>{
  if(overlay.hidden||!S.player||S.player.tagName!=='VIDEO'||e.defaultPrevented||e.metaKey||e.ctrlKey||e.altKey||e.isComposing)return;
  const t=e.target;if(typing(t))return;const v=S.player;
  if(e.code==='KeyF'||e.code==='KeyM'){if(e.repeat)return;e.preventDefault();
    if(e.code==='KeyF')toggleFullscreen();else if(v.muted||!v.volume){v.muted=false;if(!v.volume)v.volume=.5;flash('Sound on');}else{v.muted=true;flash('Muted');}return;}
  const space=e.key===' '||e.code==='Space',step=e.key==='ArrowRight'?10:e.key==='ArrowLeft'?-10:0;if(!space&&!step)return;
  e.preventDefault();if(t instanceof HTMLButtonElement)t.blur();
  if(space){if(!e.repeat)v.paused?v.play().catch(()=>{}):v.pause();return;}
  const end=Number.isFinite(v.duration)?v.duration:Infinity;v.currentTime=Math.max(0,Math.min(end,(v.currentTime||0)+step));flash(step>0?'+10s':'−10s');});
// The FluxDown browser extension puts a floating download button (<fluxdown-float>) over any <video>.
// Not wanted here. Its shadow root sets :host{all:initial !important}, so CSS cannot hide it: remove it whenever it appears.
{const noFloat=()=>{for(const e of document.querySelectorAll('fluxdown-float'))e.remove();};noFloat();new MutationObserver(noFloat).observe(document.documentElement,{childList:true,subtree:true});}
