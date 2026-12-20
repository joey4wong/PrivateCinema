// Hover preview on covers (desktop): muted playback with a seek bar.
import {S,ownerUrl} from './core.mjs?v=4381d9f4';
import {clock} from './lib.mjs?v=4381d9f4';
import {downloadUrl} from './onedrive.mjs?v=4381d9f4';
import {savedPos} from './player.mjs?v=4381d9f4';
import {metaOf} from './wall.mjs?v=4381d9f4';
// ---- Hover preview on the wall (desktop only) ----
// Rest the pointer on a cover for 0.5 s: the original file plays muted from the start, straight from OneDrive.
// A thin bar along the bottom of the cover can be clicked or dragged to jump. Inside the bar nothing opens
// the player; while the button is held the drag keeps going even outside the cover. Leaving the cover (not
// dragging) stops the preview and drops the connection, so nothing keeps downloading.
const canPreview=matchMedia('(hover:hover) and (pointer:fine)').matches;
let pv=null;S.pvNoClick=0;const pvUrls=new Map();
async function previewUrl(file){const hit=pvUrls.get(file.id);if(hit&&Date.now()-hit.at<30*60*1000)return hit.url;
  let url=await ownerUrl(file);
  if(!url)url=downloadUrl(S.driveItems.find(x=>x.id===file.id)||file);
  if(url)pvUrls.set(file.id,{url,at:Date.now()});return url;}
// The card whose preview is playing (wall or Continue Watching), or null.
export const previewingCard=()=>pv?.card||null;
export function stopPreview(){if(!pv)return;const p=pv;pv=null;clearTimeout(p.timer);clearTimeout(p.seekT);
  if(p.video){p.video.pause();p.video.removeAttribute('src');p.video.load();p.video.remove();}
  p.bar?.remove();p.card.classList.remove('previewing');}
export function attachPreview(card,poster,item,{fromResume=false}={}){if(!canPreview)return;
  card.addEventListener('pointerenter',e=>{if(e.pointerType!=='mouse')return;if(pv?.card===card)return;stopPreview();
    const p=pv={card,item,timer:0,video:null,bar:null,drag:false,start:fromResume?(savedPos(item.driveItem.id)?.t||0):0};
    // Ask OneDrive for the link right away, during the 0.5 s wait, not after it.
    p.url=previewUrl(item.driveItem).catch(()=>'');p.timer=setTimeout(()=>startPreview(p,poster),500);});
  card.addEventListener('pointerleave',()=>{if(pv?.card===card&&!pv.drag)stopPreview();});}
async function startPreview(p,poster){
  const url=await p.url;if(pv!==p||!url)return;
  const v=document.createElement('video');v.className='pv-video';v.muted=true;v.playsInline=true;v.preload='auto';v.disablePictureInPicture=true;
  // Continue Watching previews start where you stopped; the wall starts at the beginning.
  if(p.start>0)v.addEventListener('loadedmetadata',()=>{try{v.currentTime=p.start;}catch{}},{once:true});
  v.addEventListener('playing',()=>v.classList.add('on'),{once:true});
  v.addEventListener('error',()=>{if(pv===p)stopPreview();});
  // Bar: a thin floating line inset from the edges, inside a taller invisible hit zone; a round knob at the
  // current position shows while the pointer is on the bar or dragging, with a time label.
  const bar=document.createElement('div');bar.className='pv-bar';bar.innerHTML='<div class="pv-track"><div class="pv-fill"><i class="pv-knob"></i></div></div><span class="pv-time"></span>';
  const fill=bar.querySelector('.pv-fill'),label=bar.querySelector('.pv-time');
  const dur=()=>Number.isFinite(v.duration)&&v.duration>0?v.duration:metaOf(p.item).duration||0;
  const at=x=>{const r=bar.getBoundingClientRect();return Math.min(1,Math.max(0,(x-r.left)/r.width));};
  const show=(f,x)=>{const r=bar.getBoundingClientRect();label.textContent=dur()?clock(f*dur()):'';label.style.left=Math.min(r.width-24,Math.max(24,x-r.left))+'px';};
  const paint=f=>fill.style.width=(f*100).toFixed(2)+'%';
  const seek=f=>{const d=dur();if(d)try{v.currentTime=f*d;}catch{}};
  v.addEventListener('timeupdate',()=>{if(!p.drag&&dur())paint(v.currentTime/dur());});
  // Clicks and presses in the bar never reach the card (which would open the player).
  for(const t of ['click','dblclick','mousedown','mouseup'])bar.addEventListener(t,e=>{e.preventDefault();e.stopPropagation();});
  bar.addEventListener('pointermove',e=>{const f=at(e.clientX);show(f,e.clientX);
    if(p.drag){paint(f);clearTimeout(p.seekT);p.seekT=setTimeout(()=>seek(f),150);}});
  bar.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();e.stopPropagation();
    p.drag=true;bar.classList.add('drag');bar.setPointerCapture(e.pointerId);const f=at(e.clientX);paint(f);show(f,e.clientX);});
  const end=e=>{if(!p.drag)return;p.drag=false;bar.classList.remove('drag');S.pvNoClick=Date.now()+400;clearTimeout(p.seekT);
    seek(at(e.clientX));try{bar.releasePointerCapture(e.pointerId);}catch{}
    // Released outside the cover: the preview ends, as if the pointer had left.
    if(!p.card.matches(':hover'))setTimeout(()=>{if(pv===p)stopPreview();},0);};
  bar.addEventListener('pointerup',end);bar.addEventListener('pointercancel',end);
  p.video=v;p.bar=bar;p.card.classList.add('previewing');poster.append(v,bar);
  v.src=url;v.play().catch(()=>{});}
