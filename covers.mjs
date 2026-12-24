// Card images: local fanart and cached covers first, then remote candidates with fallbacks.
import {S} from './core.mjs?v=484bd392';
import {coverNow,coverUrl} from './covercache.mjs?v=484bd392';
import {decryptImage} from './crypto.mjs?v=484bd392';
import {allowedUrl,posterCandidates} from './lib.mjs?v=484bd392';
import {localArt} from './library.mjs?v=484bd392';
import {artKey,thumbnail,imageKey} from './onedrive.mjs?v=484bd392';
function landscapePoster(img,item){const w=img.naturalWidth,h=img.naturalHeight;if(!w||!h||w/h>=1.3)return;
  img.tried=img.tried||posterCandidates(item);const next=img.tried.shift();if(next)img.src=next;}
function fallback(){const n=document.createElement('span');n.className='poster-fallback';n.setAttribute('aria-hidden','true');n.textContent='◈';return n;}
// Remote card image (scene poster from a studio/JAV site, or OneDrive's own video thumbnail) with fallbacks.
function remoteImg(item,poster){const img=document.createElement('img');img.alt='';
  // Shelf cards load right away: the looped row scrolls sideways, and a lazy image there can stay blank until it settles.
  img.loading=poster.classList.contains('shelf-bg')?'eager':'lazy';img.referrerPolicy='no-referrer';img.src=allowedUrl(item.poster);
      if(item.posterKind==='official'){img.onload=()=>landscapePoster(img,item);if(item.scene?.jacket)img.className='jacket';}
      img.onerror=()=>{// OneDrive answers bursts with HTTP 429: wait and retry the same image twice before giving up on it.
        if(/svc\.ms\/transform|microsoftpersonalcontent\.com/.test(img.src)&&(img.retries||0)<2){const u=img.src;img.retries=(img.retries||0)+1;setTimeout(()=>{if(img.isConnected)img.src=u;},2500*img.retries+Math.random()*1500);return;}
        img.retries=0;if(item.posterKind==='official'){img.tried=img.tried||posterCandidates(item);const next=img.tried.shift();if(next){img.src=next;return;}}img.remove();if(!poster.querySelector('.poster-fallback'))poster.append(fallback());};poster.replaceChildren(img);}
// Card image stored in this browser (see covercache.mjs). The same-name -fanart.jpg wins; otherwise a card
// still on OneDrive's video thumbnail caches that. Keys come from the saved listing, so even the first paint
// (before OneDrive answers) shows the stored image, and later re-renders reuse it without a reload.
export function cardCover(item){const f=item.driveItem;if(!f)return null;
  const art=S.artIds[artKey(f)];if(art)return {key:'art|'+art,remote:localArt(f)};
  if(item.posterKind==='onedrive'&&f.eTag&&!item.scene)return {key:'thumb|'+imageKey(f),remote:S.fresh.has(f.id)?thumbnail(f):''};
  return null;}
function coverImg(item,src){const img=document.createElement('img');img.alt='';img.src=src;
  if(item.posterKind==='official'&&item.scene?.jacket)img.className='jacket';return img;}
function showCover(item,poster){const c=cardCover(item),now=coverNow(c.key);
  if(now){const img=coverImg(item,now);img.onerror=()=>remoteImg(item,poster);poster.replaceChildren(img);return;}
  coverUrl(c.key,c.remote).then(u=>{if(!poster.isConnected)return;
    if(u){const img=coverImg(item,u);img.onerror=()=>remoteImg(item,poster);poster.replaceChildren(img);}
    else if(c.remote||item.posterKind!=='onedrive')remoteImg(item,poster);});}
export function fillPoster(item,poster){poster.append(fallback());
  if(item.poster&&item.posterKind==='encrypted'&&S.coverKey){const img=document.createElement('img');img.alt='';img.loading='lazy';
    img.dataset.poster=item.poster;img.dataset.type=item.posterType||'image/jpeg';
    img.onerror=()=>{img.remove();if(!poster.querySelector('.poster-fallback'))poster.append(fallback());};
    poster.replaceChildren(img);observer.observe(img);
  }else if(cardCover(item)){showCover(item,poster);
  }else if(item.poster){remoteImg(item,poster);}}
const observer=new IntersectionObserver(async records=>{
  for(const record of records){if(!record.isIntersecting)continue;const img=record.target;observer.unobserve(img);
    try{const ref=img.dataset.poster;if(!/^covers\/\d{6}\.bin$/.test(ref))throw new Error('Invalid cover path');
      const response=await fetch(`./private/${ref}`,{cache:'no-store'});if(!response.ok)throw new Error('Cover unavailable');
      const bytes=await decryptImage(new Uint8Array(await response.arrayBuffer()),S.coverKey);
      if(!img.isConnected)return;const url=URL.createObjectURL(new Blob([bytes],{type:img.dataset.type}));S.posterUrls.push(url);img.src=url;
    }catch{const parent=img.parentElement;img.remove();if(parent&&!parent.querySelector('.poster-fallback'))parent.append(fallback());}
  }
},{rootMargin:'300px'});
