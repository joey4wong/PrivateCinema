import {decryptCatalog,decryptImage,decryptWithKey} from './crypto.mjs?v=19';
import {listShare,artKey,thumbnail,imageKey,downloadUrl,durationSeconds,isVideoName,isReadyVideo} from './onedrive.mjs?v=30';
import {coverNow,coverUrl,pruneCovers} from './covercache.mjs?v=1';
import {findScene,makeClient,parseFilename,seconds} from './vmg.mjs?v=19';
import {findTpdbScene,makeTpdbClient,parseGeneric,KEY as TPDB_KEY} from './tpdb.mjs?v=37';
import {findJavScene,detectJav,parseNamed} from './jav.mjs?v=5';
import {signIn,signOut,finishSignIn,signedIn,deleteItem,restoreItem,readAppFile,writeAppFile,needsSignIn,openSignInWindow,signInPopup,deleteCompanions,restoreCompanions,ownerDownloadUrl} from './msauth.mjs?v=25';
const $ = id => document.getElementById(id);
const grid=$('grid'),empty=$('empty'),search=$('search'),overlay=$('overlay'),host=$('playerHost');
let current=null,deleted=new Set(),lastLoad=0,listing=null,entries=[],coverKey=null,posterUrls=[],player=null,loadVersion=0,shareLink='',driveItems=[],metadataConnected=false,matchStatus='';
const catalog=makeClient();
(()=>{const m=location.hash.match(/^#tpdb=([A-Za-z0-9|_-]{20,})$/);if(m){try{localStorage.setItem(TPDB_KEY,JSON.stringify(m[1]));}catch{}history.replaceState(null,'',location.pathname+location.search);}})();
const tpdbKey=()=>{try{return JSON.parse(localStorage.getItem(TPDB_KEY));}catch{return null;}};
const tpdb=makeTpdbClient(tpdbKey);
// Japanese files: a code right after the date of a renamed file, or a raw name no Western parser claims.
const javOf=name=>{const j=detectJav(name);if(!j)return null;return parseNamed(name,j.code)||(!parseFilename(name).site&&!parseGeneric(name).label)?j:null;};
async function javSearch(params){const key=tpdbKey();if(!key)return [];
  let r;for(let i=0;;i++){r=await fetch('https://api.theporndb.net/jav?'+new URLSearchParams({...params,per_page:'10'}),{credentials:'omit',referrerPolicy:'no-referrer',headers:{Authorization:'Bearer '+key,Accept:'application/json'}});
    if(!(r.status===429||r.status>=500)||i>=3)break;await new Promise(ok=>setTimeout(ok,(Number(r.headers.get('Retry-After'))*1000)||800*2**i));}
  if(!r.ok)throw new Error(`ThePornDB HTTP ${r.status}`);const j=await r.json();return Array.isArray(j.data)?j.data:[];}
const demo=new URLSearchParams(location.search).get('demo')==='1';
const sample={id:'demo',title:'Playback demo',subtitle:'Sample video · no personal media',poster:'',video:'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4'};
const allowedUrl=value=>{if(typeof value!=='string'||!value)return '';try{const u=new URL(value,location.href);return ['https:','http:'].includes(u.protocol)?u.href:'';}catch{return '';}};
const norm=value=>String(value||'').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g,'');
function titleFromFile(name){return String(name||'').replace(/\.(mp4|m4v|mkv|mov|webm|avi)$/i,'').replace(/[._]+/g,' ').replace(/\s+/g,' ').trim();}
function metadataFor(filename,metadata){const stem=norm(titleFromFile(filename));
  const matches=metadata.filter(x=>{const code=norm(x.subtitle),title=norm(x.title);return (code.length>=8&&stem.includes(code))||(title.length>=12&&stem.includes(title));});
  return matches.length===1?matches[0]:null;
}
// A poster that is not landscape (e.g. a square ThePornDB canvas with the still padded in white) is swapped for the next candidate.
function posterCandidates(item){const p=item.poster||'',list=[...(item.altPosters||[]),...(item.scene?.posterAlt||[])];
  const m=/^(https:\/\/cdn\.theporndb\.net\/.+\/background)\/c\/(bg-.+)-large\.(jpe?g|png|webp)$/i.exec(p);if(m)list.push(`${m[1]}/${m[2]}.${m[3]}`);
  if(item.fallback?.poster)list.push(item.fallback.poster);return [...new Set(list.map(allowedUrl).filter(u=>u&&u!==allowedUrl(p)))];}
function landscapePoster(img,item){const w=img.naturalWidth,h=img.naturalHeight;if(!w||!h||w/h>=1.3)return;
  img.tried=img.tried||posterCandidates(item);const next=img.tried.shift();if(next)img.src=next;}
// Long card titles scroll while the pointer is on the card (ping-pong, pause at each end).
// Pink is the unlock screen's look only; the unlocked app uses a neutral palette (html.app in styles.css).
function inApp(on){$('library').hidden=!on;document.documentElement.classList.toggle('app',on);
  for(const m of document.querySelectorAll('meta[name=theme-color]'))m.content=on?(m.media.includes('light')?'#f6f6f6':'#090909'):(m.media.includes('light')?'#fbf5f8':'#0b080b');}
function marquee(card,box,text){
  card.addEventListener('pointerenter',()=>{const d=text.scrollWidth-box.clientWidth;if(d<=2)return;
    box.style.setProperty('--d',`-${d+6}px`);box.style.setProperty('--t',`${Math.max(3,(d+6)/32+2)}s`);box.classList.add('roll');});
  card.addEventListener('pointerleave',()=>box.classList.remove('roll'));
}
function fallback(){const n=document.createElement('span');n.className='poster-fallback';n.setAttribute('aria-hidden','true');n.textContent='◈';return n;}
// Remote card image (scene poster from a studio/JAV site, or OneDrive's own video thumbnail) with fallbacks.
function remoteImg(item,poster){const img=document.createElement('img');img.alt='';
  // Shelf originals sit off-screen in the looped row (only clones are visible), so a lazy image there never loads,
  // never errors, and never moves on to the next cover candidate; the clones then copy a dead first URL. Load it now.
  img.loading=poster.classList.contains('shelf-bg')?'eager':'lazy';img.referrerPolicy='no-referrer';img.src=allowedUrl(item.poster);
      if(item.posterKind==='official'){img.onload=()=>landscapePoster(img,item);if(item.scene?.jacket)img.className='jacket';}
      img.onerror=()=>{// OneDrive answers bursts with HTTP 429: wait and retry the same image twice before giving up on it.
        if(/svc\.ms\/transform|microsoftpersonalcontent\.com/.test(img.src)&&(img.retries||0)<2){const u=img.src;img.retries=(img.retries||0)+1;setTimeout(()=>{if(img.isConnected)img.src=u;},2500*img.retries+Math.random()*1500);return;}
        img.retries=0;if(item.posterKind==='official'){img.tried=img.tried||posterCandidates(item);const next=img.tried.shift();if(next){img.src=next;return;}}img.remove();if(!poster.querySelector('.poster-fallback'))poster.append(fallback());};poster.replaceChildren(img);}
// Card image stored in this browser (see covercache.mjs). The same-name -fanart.jpg wins; otherwise a card
// still on OneDrive's video thumbnail caches that. Keys come from the saved listing, so even the first paint
// (before OneDrive answers) shows the stored image, and later re-renders reuse it without a reload.
function cardCover(item){const f=item.driveItem;if(!f)return null;
  const art=artIds[artKey(f)];if(art)return {key:'art|'+art,remote:localArt(f)};
  if(item.posterKind==='onedrive'&&f.eTag&&!item.scene)return {key:'thumb|'+imageKey(f),remote:fresh.has(f.id)?thumbnail(f):''};
  return null;}
function coverImg(item,src){const img=document.createElement('img');img.alt='';img.src=src;
  if(item.posterKind==='official'&&item.scene?.jacket)img.className='jacket';return img;}
function showCover(item,poster){const c=cardCover(item),now=coverNow(c.key);
  if(now){const img=coverImg(item,now);img.onerror=()=>remoteImg(item,poster);poster.replaceChildren(img);return;}
  coverUrl(c.key,c.remote).then(u=>{if(!poster.isConnected)return;
    if(u){const img=coverImg(item,u);img.onerror=()=>remoteImg(item,poster);poster.replaceChildren(img);}
    else if(c.remote||item.posterKind!=='onedrive')remoteImg(item,poster);});}
// Matching finishes cards one by one; redraw the wall at most every 250 ms instead of once per card.
let renderTimer=0;
function scheduleRender(){if(renderTimer)return;renderTimer=setTimeout(()=>{renderTimer=0;if(menuEl){scheduleRender();return;}render();},250);}
function fillPoster(item,poster){poster.append(fallback());
  if(item.poster&&item.posterKind==='encrypted'&&coverKey){const img=document.createElement('img');img.alt='';img.loading='lazy';
    img.dataset.poster=item.poster;img.dataset.type=item.posterType||'image/jpeg';
    img.onerror=()=>{img.remove();if(!poster.querySelector('.poster-fallback'))poster.append(fallback());};
    poster.replaceChildren(img);observer.observe(img);
  }else if(cardCover(item)){showCover(item,poster);
  }else if(item.poster){remoteImg(item,poster);}}
function render(){
  stopPreview();clearTimeout(renderTimer);renderTimer=0;
  const focusId=document.activeElement?.closest?.('#grid .card-wrap')?.dataset.id;
  tidyJavNames();
  const q=search.value.trim().toLocaleLowerCase();const shown=sortItems(entries.filter(x=>matchesQuery(x,q)&&matchesFilter(x)&&(!favOnly||favs.has(x.driveItem?.id))));updateTools();
  for(const url of posterUrls)URL.revokeObjectURL(url);posterUrls=[];grid.replaceChildren();
  for(const item of shown){
    const wrap=document.createElement('div');wrap.className='card-wrap';wrap.dataset.id=item.id;
    const card=document.createElement('button');card.className='card';card.type='button';card.setAttribute('aria-label',`Play ${item.title}`);
    const poster=document.createElement('div');poster.className='poster';fillPoster(item,poster);
    const title=document.createElement('div');title.className='card-title';const tt=document.createElement('span');tt.className='tt';tt.textContent=item.title;title.append(tt);marquee(card,title,tt);
    card.append(poster,title);if(item.driveItem){paintResume(card,item.driveItem.id);attachPreview(card,poster,item);}card.addEventListener('click',()=>{if(Date.now()<pvNoClick)return;play(item);});wrap.append(card,metaLine(item));
    if(item.driveItem){if(favs.has(item.driveItem.id)){const h=document.createElement('span');h.className='fav-badge';h.title='Favorite';h.innerHTML=HEART;poster.append(h);}
      wrap.addEventListener('contextmenu',e=>{e.preventDefault();openMenu(item,wrap,e.clientX,e.clientY);});
      let press=null,sx=0,sy=0;
      wrap.addEventListener('touchstart',e=>{const t=e.touches[0];sx=t.clientX;sy=t.clientY;press=setTimeout(()=>{press=null;wrap.dataset.longpress='1';openMenu(item,wrap,sx,sy);},500);},{passive:true});
      const cancel=()=>{if(press){clearTimeout(press);press=null;}};
      wrap.addEventListener('touchmove',e=>{const t=e.touches[0];if(Math.hypot(t.clientX-sx,t.clientY-sy)>10)cancel();},{passive:true});
      wrap.addEventListener('touchend',e=>{cancel();if(wrap.dataset.longpress){delete wrap.dataset.longpress;e.preventDefault();}});wrap.addEventListener('touchcancel',cancel);}
    grid.append(wrap);
  }
  if(focusId)[...grid.children].find(w=>w.dataset.id===focusId)?.querySelector('.card')?.focus({preventScroll:true});
  empty.hidden=shown.length>0;empty.querySelector('h2').textContent=favOnly&&!q&&!filter?'No favorites yet':q||filter?'No results':'No videos';
  empty.querySelector('p').textContent='';
  renderShelves(q);
}
// ---- Home shelf: Continue Watching, a horizontal row with a dated timeline. ----
// Shown on Home only, with no search or filter. Continue Watching comes from the saved resume points.
const shelves=$('shelves');let shelfSig='';
const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function dayLabel(d,relative){if(!(d instanceof Date)||isNaN(d))return '';const now=new Date();
  if(relative){const day=x=>Math.floor((x-new Date(x).getTimezoneOffset()*6e4)/864e5);const diff=day(now)-day(d);if(diff===0)return 'Today';if(diff===1)return 'Yesterday';}
  return MONTHS[d.getMonth()]+' '+d.getDate()+(d.getFullYear()===now.getFullYear()?'':', '+d.getFullYear());}
const coverSig=item=>[item.posterKind,item.poster,cardCover(item)?.key||'',item.scene?.jacket?1:0].join('|');
function shelfSubtitle(item){const m=metaOf(item);return [m.code,m.performers.slice(0,3).join(', '),m.label].filter(Boolean).join(' · ');}
function patchShelves(list){const byId=new Map(list.map(x=>[x.id,x]));
  for(const card of shelves.querySelectorAll('.shelf-card')){const item=byId.get(card.dataset.id);if(!item)continue;
    const t=card.querySelector('.shelf-title'),s=card.querySelector('.shelf-sub'),sub=shelfSubtitle(item);
    if(t.textContent!==item.title){t.textContent=item.title;card.setAttribute('aria-label','Play '+item.title);}
    if(s.textContent!==sub)s.textContent=sub;
    // Covers: only the original card reloads; its clones copy it (see loopRow).
    if(!card.closest('.clone')&&!card.classList.contains('previewing')&&card.dataset.cover!==coverSig(item)){card.dataset.cover=coverSig(item);const bg=card.querySelector('.shelf-bg');bg.replaceChildren();fillPoster(item,bg);}}}
function shelfCard(item,{date,progress}){
  const col=document.createElement('div');col.className='shelf-item';
  const tl=document.createElement('div');tl.className='tl';tl.innerHTML='<i></i><span></span><b></b>';tl.querySelector('span').textContent=date||'';
  const card=document.createElement('button');card.type='button';card.className='shelf-card';card.setAttribute('aria-label','Play '+item.title);card.dataset.id=item.id;
  const bg=document.createElement('div');bg.className='poster shelf-bg';fillPoster(item,bg);card.dataset.cover=coverSig(item);
  const thumb=document.createElement('img');thumb.className='shelf-thumb';thumb.alt='';thumb.hidden=true;thumb.onerror=()=>{thumb.hidden=true;};thumb.onload=()=>{thumb.hidden=false;};
  // The small cover mirrors whatever image the backdrop ends up with (cache, fanart, official, thumbnail).
  const sync=()=>{const img=bg.querySelector('img');const src=img?.currentSrc||img?.src||'';if(!src)thumb.hidden=true;else if(thumb.src!==src){thumb.hidden=true;thumb.src=src;}
    const jacket=!!img?.classList.contains('jacket');card.classList.toggle('is-jacket',jacket);};
  new MutationObserver(sync).observe(bg,{childList:true,subtree:true,attributes:true,attributeFilter:['src']});bg.addEventListener('load',sync,true);sync();
  const m=metaOf(item),text=document.createElement('div');text.className='shelf-text';
  const h=document.createElement('div');h.className='shelf-title';h.textContent=item.title;
  const sub=document.createElement('div');sub.className='shelf-sub';sub.textContent=shelfSubtitle(item);
  text.append(h,sub);card.append(bg,thumb,text);
  if(progress!=null){const p=document.createElement('span');p.className='shelf-progress';p.style.setProperty('--p',Math.min(100,progress*100).toFixed(1)+'%');card.append(p);}
  card._item=item;card.addEventListener('click',()=>{if(Date.now()<pvNoClick)return;play(item);});
  if(item.driveItem)attachPreview(card,bg,item,{fromResume:true});
  if(item.driveItem)card.addEventListener('contextmenu',e=>{e.preventDefault();openMenu(item,card,e.clientX,e.clientY);});
  col.append(tl,card);return col;}
function shelfRow(title,list,opts){
  const sec=document.createElement('section');sec.className='shelf';sec.dataset.shelf=title;
  const head=document.createElement('h2');head.className='shelf-h';
  head.textContent=title;
  const row=document.createElement('div');row.className='shelf-row';
  for(const x of list)row.append(shelfCard(x,opts(x)));
  // Arrow buttons on both edges (shown while the pointer is over the row), so the row moves without dragging.
  const track=document.createElement('div');track.className='shelf-track';track.append(row);
  for(const dir of [-1,1]){const b=document.createElement('button');b.type='button';b.className='shelf-nav '+(dir<0?'prev':'next');b.setAttribute('aria-label',dir<0?'Previous':'Next');
    b.innerHTML=`<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="${dir<0?'M15 5.5 8.5 12 15 18.5':'M9 5.5 15.5 12 9 18.5'}" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    b.addEventListener('click',e=>{e.stopPropagation();stepRow(row,dir);});track.append(b);}
  // Keep the arrows on the vertical centre of the cards (measured, so row padding or label size can change freely).
  const placeNav=()=>{const c=row.querySelector('.shelf-card');if(c&&c.offsetHeight)track.style.setProperty('--nav-y',(c.offsetTop+c.offsetHeight/2)+'px');};
  if('ResizeObserver' in window)new ResizeObserver(placeNav).observe(row);
  sec.append(head,track);requestAnimationFrame(placeNav);return sec;}
// One click moves by the cards that fit on screen (at least one). On a looping row the position is first
// moved by one full set when needed (it looks identical), so the smooth scroll never has to be corrected midway.
function stepRow(row,dir){const it=row.children[0]?.getBoundingClientRect().width||0;if(!it)return;
  const n=Math.max(1,Math.floor(row.clientWidth/it)),w=loopWidth(row);let cur=Math.round(row.scrollLeft/it)*it;
  if(w){const target=cur+dir*n*it;if(target<w*.5){row.scrollLeft+=w;cur+=w;}else if(target>w*1.5){row.scrollLeft-=w;cur-=w;}}
  row.navUntil=Date.now()+700;row.scrollTo({left:cur+dir*n*it,behavior:'smooth'});}
function renderShelves(q=search.value.trim()){
  const on=mode==='home'&&!q&&!filter;
  if(!on){shelves.hidden=true;return;}
  const pos=positions(),withFile=entries.filter(x=>x.driveItem);
  const cont=withFile.filter(x=>pos[x.driveItem.id]?.t>0).sort((a,b)=>pos[b.driveItem.id].at-pos[a.driveItem.id].at).slice(0,12);
  // Rebuild only when the set of videos or their resume points change. Titles and covers that arrive
  // while matching finishes are patched into the existing cards, so the row doesn't jump.
  const sig=JSON.stringify(cont.map(x=>[x.id,pos[x.driveItem.id].t]));
  shelves.hidden=!cont.length;if(sig===shelfSig){patchShelves(cont);return;}shelfSig=sig;
  const scroll={};for(const r of shelves.querySelectorAll('.shelf')){const row=r.querySelector('.shelf-row');const w=loopWidth(row);scroll[r.dataset.shelf]=w?(row.scrollLeft%w):row.scrollLeft;}
  const parts=[];
  if(cont.length)parts.push(shelfRow('Continue Watching',cont,x=>{const p=pos[x.driveItem.id],d=p.d||metaOf(x).duration;
    return {date:dayLabel(new Date(p.at),true),progress:d?p.t/d:null};}));
  const all=document.createElement('h2');all.className='shelf-h all-h';all.textContent='All Videos';parts.push(all);
  shelves.replaceChildren(...parts);
  for(const r of shelves.querySelectorAll('.shelf'))loopRow(r.querySelector('.shelf-row'),scroll[r.dataset.shelf]||0);}
// Endless row: the cards are laid out three times and the scroll position is moved by one full set
// whenever it drifts out of the middle copy, so swiping right never reaches an end. No arrows.
// Rows narrower than the screen stay as they are.
const itemW=row=>row.children[0]?.getBoundingClientRect().width||0;
const loopWidth=row=>row.loopN?row.loopN*itemW(row):0;
function loopRow(row,start=0){
  const items=[...row.children];if(!items.length)return;
  const setW=items.length*items[0].getBoundingClientRect().width;
  if(setW<=row.clientWidth+1){row.loopN=0;row.scrollLeft=start;row.parentElement?.classList.add('static');dragRow(row);return;}
  for(const copy of [0,1])for(const it of items){const c=it.cloneNode(true);c.setAttribute('aria-hidden','true');c.classList.add('clone');
    const src=it.querySelector('.shelf-card'),dst=c.querySelector('.shelf-card');dst.tabIndex=-1;
    dst.addEventListener('click',e=>{e.preventDefault();if(Date.now()<pvNoClick)return;src.click();});
    if(src._item?.driveItem)attachPreview(dst,dst.querySelector('.shelf-bg'),src._item,{fromResume:true});dst.addEventListener('contextmenu',e=>{e.preventDefault();src.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:e.clientX,clientY:e.clientY}));});
    row.append(c);}
  // Live image elements are not copied by cloneNode's state, so mirror the original's images once they settle.
  const mirror=()=>{const n=items.length;[...row.children].forEach((c,i)=>{if(i<n)return;const o=items[i%n];
    const oi=o.querySelectorAll('img'),ci=c.querySelectorAll('img');
    if(oi.length!==ci.length||[...oi].some((x,k)=>x.src!==ci[k].src||x.hidden!==ci[k].hidden)){
      const bg=c.querySelector('.shelf-bg'),obg=o.querySelector('.shelf-bg');bg.replaceChildren(...[...obg.children].map(x=>x.cloneNode(true)));
      const t=c.querySelector('.shelf-thumb'),ot=o.querySelector('.shelf-thumb');t.src=ot.src;t.hidden=ot.hidden;
      c.querySelector('.shelf-card').className=o.querySelector('.shelf-card').className;}});};
  const mo=new MutationObserver(()=>{clearTimeout(mo.t);mo.t=setTimeout(mirror,120);});
  for(const it of items)mo.observe(it,{subtree:true,childList:true,attributes:true,attributeFilter:['src','hidden','class']});
  row.addEventListener('load',()=>{clearTimeout(mo.t);mo.t=setTimeout(mirror,120);},true);
  row.loopN=items.length;row.scrollLeft=setW+start;
  row.addEventListener('scroll',()=>{const w=loopWidth(row);if(!w||row.dragging||Date.now()<(row.navUntil||0))return;if(row.scrollLeft<w*.5)row.scrollLeft+=w;else if(row.scrollLeft>w*1.5)row.scrollLeft-=w;},{passive:true});
  dragRow(row);}
// Mouse drag to scroll (trackpads and touch already scroll natively). A drag never counts as a click.
function dragRow(row){let x0=0,s0=0,moved=false,id=null;
  row.addEventListener('pointerdown',e=>{if(e.pointerType!=='mouse'||e.button!==0)return;id=e.pointerId;x0=e.clientX;s0=row.scrollLeft;moved=false;});
  row.addEventListener('pointermove',e=>{if(e.pointerId!==id)return;const dx=e.clientX-x0;
    if(!moved&&Math.abs(dx)>6){moved=true;row.dragging=true;row.classList.add('dragging');row.setPointerCapture(id);}
    if(moved){let s=s0-dx;const w=loopWidth(row);if(w){if(s<w*.5){s+=w;s0+=w;}else if(s>w*1.5){s-=w;s0-=w;}}row.scrollLeft=s;}});
  const end=e=>{if(e.pointerId!==id)return;id=null;if(!moved)return;row.dragging=false;
    // Let the snap settle on the nearest card once the mouse is released.
    row.classList.remove('dragging');const it=row.children[0]?.getBoundingClientRect().width||1;row.scrollTo({left:Math.round(row.scrollLeft/it)*it,behavior:'smooth'});};
  row.addEventListener('pointerup',end);row.addEventListener('pointercancel',end);
  row.addEventListener('click',e=>{if(moved){e.preventDefault();e.stopPropagation();moved=false;}},true);
  row.addEventListener('dragstart',e=>e.preventDefault());}
const observer=new IntersectionObserver(async records=>{
  for(const record of records){if(!record.isIntersecting)continue;const img=record.target;observer.unobserve(img);
    try{const ref=img.dataset.poster;if(!/^covers\/\d{6}\.bin$/.test(ref))throw new Error('Invalid cover path');
      const response=await fetch(`./private/${ref}`,{cache:'no-store'});if(!response.ok)throw new Error('Cover unavailable');
      const bytes=await decryptImage(new Uint8Array(await response.arrayBuffer()),coverKey);
      if(!img.isConnected)return;const url=URL.createObjectURL(new Blob([bytes],{type:img.dataset.type}));posterUrls.push(url);img.src=url;
    }catch{const parent=img.parentElement;img.remove();if(parent&&!parent.querySelector('.poster-fallback'))parent.append(fallback());}
  }
},{rootMargin:'300px'});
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
    const toggle=()=>{if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});else host.requestFullscreen().catch(()=>{});};
    fs.addEventListener('click',e=>{e.stopPropagation();toggle();});video.addEventListener('dblclick',e=>{e.preventDefault();toggle();});
    host.onfullscreenchange=icon;icon();host.append(fs);}
  wake();
}
function message(text){host.replaceChildren();const n=document.createElement('div');n.className='player-message';n.textContent=text;host.append(n);}
async function play(item){
  stopPreview();
  const version=++loadVersion;current=item;$('delNow').hidden=!item.driveItem;$('playerTitle').textContent=item.title;overlay.hidden=false;document.body.style.overflow='hidden';$('close').focus();
  let file=item.driveItem;
  if(file&&!downloadUrl(file)){message('Loading player…');try{if(listing)await listing;else{driveItems=await listShare(shareLink);lastLoad=Date.now();}}catch{}
    if(version!==loadVersion)return;file=driveItems.find(x=>x.id===file.id)||file;}
  let url=file?downloadUrl(file):allowedUrl(item.video);if(!url){message('Video source not connected yet.');return;}
  // Signed in: use the owner's Graph link; the share link gets HTTP 429 per file after heavy use.
  if(file){const own=await ownerDownloadUrl(file.parentReference?.driveId||String(file.id).split('!')[0],file.id);if(version!==loadVersion)return;if(own)url=own;}
  message('Loading player…');
  // Let the browser request OneDrive's preauthenticated URL directly. The custom
  // Range adapter can stall at 00:00 even when the same URL plays natively.
  if(file){
    const el=document.createElement('video');el.controls=true;el.setAttribute('controlslist','nodownload noplaybackrate noremoteplayback');el.playsInline=true;el.preload='metadata';
    let refreshed=false;
    el.addEventListener('error',async()=>{
      if(version!==loadVersion)return;
      if(refreshed){message('Could not play this video. If it is not an H.264 MP4, convert it to MP4 and upload it again.');return;}
      refreshed=true;const position=el.currentTime;
      try{
        let newUrl=await ownerDownloadUrl(file.parentReference?.driveId||String(file.id).split('!')[0],file.id);
        if(!newUrl){driveItems=await listShare(shareLink);lastLoad=Date.now();const fresh=driveItems.find(x=>x.id===file.id);newUrl=fresh&&downloadUrl(fresh);}
        if(!newUrl||version!==loadVersion)throw new Error('Video URL unavailable');
        el.src=newUrl;
        if(position>0)el.addEventListener('loadedmetadata',()=>{el.currentTime=position;},{once:true});
        el.play().catch(()=>{});
      }catch{if(version===loadVersion)message('Could not refresh this video from OneDrive.');}
    });
    trackPlayback(el,file.id);el.src=url;host.replaceChildren(el);player=el;addVolume(el);showPip(el);el.play().catch(()=>{});return;
  }
  const el=document.createElement('video');el.controls=true;el.setAttribute('controlslist','nodownload noplaybackrate noremoteplayback');el.playsInline=true;el.preload='metadata';el.src=url;
  el.addEventListener('error',()=>message('Could not play this format or load this video.'));host.replaceChildren(el);player=el;addVolume(el);el.play().catch(()=>{});
}
// ---- Resume where you stopped, and playback speed ( < and > ). Kept in this browser. ----
const POS_KEY='pc:pos:v1',RATE_KEY='pc:rate:v1',RATES=[0.5,0.75,1,1.25,1.5,1.75,2];
const positions=()=>store.get(POS_KEY)||{};
const savedPos=id=>{const p=positions()[id];return p&&p.t>0?p:null;};
const rateNow=()=>{const r=store.get(RATE_KEY);return RATES.includes(r)?r:1;};
const clock=s=>{s=Math.floor(s);const h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=s%60;return (h?h+':'+String(m).padStart(2,'0'):m)+':'+String(x).padStart(2,'0');};
// Under 10 s in, or within the last 30 s / 5 %, counts as not started / finished: nothing is kept.
function savePos(id,t,d){if(!id||!Number.isFinite(t))return;const all=positions(),dur=Number.isFinite(d)&&d>0?d:0;
  if(t<10||(dur&&(t>dur-30||t/dur>.95)))delete all[id];else all[id]={t:Math.floor(t),d:Math.round(dur),at:Date.now()};
  const keys=Object.keys(all);if(keys.length>300)keys.sort((x,y)=>all[x].at-all[y].at).slice(0,keys.length-300).forEach(k=>delete all[k]);
  store.set(POS_KEY,all);const c=document.querySelector(`.card-wrap[data-id="${CSS.escape(id)}"] .card`);if(c)paintResume(c,id);}
function paintResume(card,id){const p=savedPos(id);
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
  if(overlay.hidden||!player||e.metaKey||e.ctrlKey||e.altKey)return;
  // The physical , < and . > keys, with or without Shift, and the Chinese input method's 《 》.
  const dir=e.key==='>'||e.key==='》'||e.code==='Period'?1:e.key==='<'||e.key==='《'||e.code==='Comma'?-1:0;if(!dir)return;
  const t=e.target;if(t instanceof HTMLInputElement||t instanceof HTMLTextAreaElement||t?.isContentEditable)return;
  e.preventDefault();e.stopPropagation();const i=RATES.indexOf(rateNow()),r=RATES[Math.max(0,Math.min(RATES.length-1,i+dir))];
  store.set(RATE_KEY,r);player.__applyRate?.();flash(r+'×');},true);
addEventListener('pagehide',()=>player?.__savePos?.());
document.addEventListener('visibilitychange',()=>{if(document.hidden)player?.__savePos?.();});
// ---- Hover preview on the wall (desktop only) ----
// Rest the pointer on a cover for 0.5 s: the original file plays muted from the start, straight from OneDrive.
// A thin bar along the bottom of the cover can be clicked or dragged to jump. Inside the bar nothing opens
// the player; while the button is held the drag keeps going even outside the cover. Leaving the cover (not
// dragging) stops the preview and drops the connection, so nothing keeps downloading.
const canPreview=matchMedia('(hover:hover) and (pointer:fine)').matches;
let pv=null,pvNoClick=0;const pvUrls=new Map();
async function previewUrl(file){const hit=pvUrls.get(file.id);if(hit&&Date.now()-hit.at<30*60*1000)return hit.url;
  let url=await ownerDownloadUrl(file.parentReference?.driveId||String(file.id).split('!')[0],file.id);
  if(!url)url=downloadUrl(driveItems.find(x=>x.id===file.id)||file);
  if(url)pvUrls.set(file.id,{url,at:Date.now()});return url;}
function stopPreview(){if(!pv)return;const p=pv;pv=null;clearTimeout(p.timer);clearTimeout(p.seekT);
  if(p.video){p.video.pause();p.video.removeAttribute('src');p.video.load();p.video.remove();}
  p.bar?.remove();p.card.classList.remove('previewing');}
function attachPreview(card,poster,item,{fromResume=false}={}){if(!canPreview)return;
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
  const end=e=>{if(!p.drag)return;p.drag=false;bar.classList.remove('drag');pvNoClick=Date.now()+400;clearTimeout(p.seekT);
    seek(at(e.clientX));try{bar.releasePointerCapture(e.pointerId);}catch{}
    // Released outside the cover: the preview ends, as if the pointer had left.
    if(!p.card.matches(':hover'))setTimeout(()=>{if(pv===p)stopPreview();},0);};
  bar.addEventListener('pointerup',end);bar.addEventListener('pointercancel',end);
  p.video=v;p.bar=bar;p.card.classList.add('previewing');poster.append(v,bar);
  v.src=url;v.play().catch(()=>{});}
// ---- Official covers (Vixen Media Group catalog, same approach as Peach) ----
const CHOICE='pc:vmg:choice:',CACHE='pc:vmg:cache:v2:',LIST='pc:list:v1';
// Matches persist across visits (localStorage). Key includes id, size and name, so renames re-match.
// Matched results keep 30 days; unmatched/ambiguous ones 1 day so new catalog entries get picked up.
const matchKey=file=>CACHE+file.id+':'+file.size+':'+file.name;
// Japanese metadata from the folder's .cinema-meta.json (filenames no longer carry the code).
const JAV_META='pc:jav:meta:v1';let javMeta=null;const jm=()=>javMeta||(javMeta=store.get(JAV_META)||{}); // lazy: store is defined further down
const prettyLabel=l=>/\s/.test(l)?l:String(l||'').replace(/([a-z])([A-Z])/g,'$1 $2').replace(/([A-Za-z])(\d)/g,'$1 $2').replace(/([A-Za-z] \d+)([A-Z])/g,'$1 $2');
let coverFiles={},artFiles={},artFull={},artIds={},fresh=new Set();
// Saved listings from before v63 keyed fanart by name only; re-key them to folder + name.
const rekeyArt=(ids,items)=>{if(!ids||Object.keys(ids).every(k=>k.includes('/')))return ids||{};const out={};
  for(const f of items){const old=String(f.name||'').replace(/\.[^.]+$/,'').toLowerCase();if(ids[old])out[artKey(f)]=ids[old];}return out;};
const localArt=file=>artFiles[artKey(file)]||'';
const localArtFull=file=>{const f=artFull[artKey(file)]||'';return f&&f!==localArt(file)?f:'';};
// Entries are keyed by OneDrive item id; a re-uploaded file (new id, e.g. MKV re-muxed to MP4) falls back to the same filename stem.
const stemOf=n=>String(n||"").replace(/\.[^.]+$/,"").toLowerCase();
function metaFor(file){const map=jm();const hit=map[file?.id];if(hit)return hit;const st=stemOf(file?.name);if(!st)return null;for(const v of Object.values(map))if(v&&v.name&&stemOf(v.name)===st)return v;return null;}
function metaScene(file){const m=metaFor(file);if(!m?.code)return null;
  // Censored: AV Entertainment's large jacket (1280px) first, the JavBus copy in OneDrive (750px) as backup.
  // Uncensored: the OneDrive copy first (studio images often block hotlinking).
  const own=m.coverFile&&coverFiles[m.coverFile],c=m.covers||[],covers=[localArt(file),localArtFull(file),...(m.censored?[...c.slice(0,2),own,...c.slice(2)]:[own,...c])].filter(Boolean); // same-name fanart in OneDrive first
  return {site:'jav',ver:4,code:m.code,censored:!!m.censored,label:prettyLabel(m.label),title:m.title||m.code,date:m.date||'',performers:m.performers||[],
    runLength:'',poster:covers[0]||'',posterAlt:covers.slice(1),thumb:covers[0]||'',url:'',jacket:!!m.jacket,slug:m.code.toLowerCase()};}
async function loadJavMeta(url){if(!url)return;try{const r=await fetch(url);if(!r.ok)return;const j=await r.json();
  if(j&&typeof j.items==='object'){javMeta=j.items;store.set(JAV_META,javMeta);}}catch{}}
function cachedMatch(file){const side=metaScene(file);if(side)return {status:'matched',scene:side};
  const v=store.get(matchKey(file));if(!v?.result||!v.t)return null;
  // Japanese files: only current JAV results count (older ones, or Western /scenes matches on the same date, are redone).
  if(javOf(file.name)?v.result.scene?.site!=='jav'||v.result.scene.ver!==4:v.result.scene?.site==='jav')return null;
  // "unsupported" saved before this browser had a ThePornDB key (or while it failed) is looked up again.
  if(v.result.status==='unsupported'&&tpdbKey()&&parseGeneric(file.name).label)return null;
  // A miss (none/ambiguous) is only trusted for 10 minutes, so one bad lookup cannot leave a card without a cover for a day.
  const ttl=v.result.status==='matched'?30*864e5:6e5;return Date.now()-v.t<ttl?v.result:null;}
function applyScene(item,scene){item.scene=scene;item.title=scene.title;const local=localArt(item.driveItem);
  item.altPosters=local?[localArtFull(item.driveItem),scene.poster].filter(u=>u&&u!==local):[];item.poster=local||scene.poster||item.fallback.poster;item.posterKind='official';
  item.subtitle=[scene.label,scene.date,scene.performers.slice(0,2).join(', ')].filter(Boolean).join(' · ');}
function resetScene(item){item.scene=null;item.title=item.fallback.title;item.subtitle=item.fallback.subtitle;item.poster=item.fallback.poster;item.posterKind='onedrive';}
const store={get(k,s=localStorage){try{return JSON.parse(s.getItem(k));}catch{return null;}},set(k,v,s=localStorage){try{s.setItem(k,JSON.stringify(v));}catch{}},del(k){try{localStorage.removeItem(k);}catch{}}};
// Only for a tie the listing could not break. The share link's download.aspx is throttled per file (HTTP 429 for
// about an hour after a whole-file request), which would also block playing that video, so probe only through the
// signed-in owner's Graph URL; without it the tie stays for the "Choose cover" picker.
async function mediaDuration(file){if(!signedIn())return 0;
  const url=await ownerDownloadUrl(file.parentReference?.driveId||String(file.id).split('!')[0],file.id);if(!url)return 0;
  return new Promise(resolve=>{const v=document.createElement('video');v.preload='metadata';v.muted=true;
    const done=d=>{clearTimeout(t);v.removeAttribute('src');v.load();resolve(d);};
    const t=setTimeout(()=>done(0),15000);v.onloadedmetadata=()=>done(Number.isFinite(v.duration)?v.duration:0);v.onerror=()=>done(0);v.src=url;});}
async function matchOne(item){
  const file=item.driveItem,choice=null;
  let result=cachedMatch(file);
  if(!result&&javOf(file.name)){result=await findJavScene(file.name,javSearch,tpdbKey()?params=>tpdb.search(params):null);store.set(matchKey(file),{t:Date.now(),result});}
  if(!result){
    result=await findScene(file.name,catalog,{durationSec:durationSeconds(file)});
    // Also ask ThePornDB when the official catalog has no match (older scenes, or a label word such as "Blacked" inside another studio's title).
    if((result.status==='unsupported'||result.status==='none')&&tpdbKey()){
      // A failed request is not cached as "no match"; the card is retried on the next load.
      const t=await findTpdbScene(file.name,tpdb);if(t.status!=='unsupported'||result.status==='unsupported')result=t;}
    if(result.status==='ambiguous'&&!durationSeconds(file)){const d=await mediaDuration(file);if(d)result=await findScene(file.name,catalog,{durationSec:d});}
    store.set(matchKey(file),{t:Date.now(),result});
  }
  item.match=result;item.manual=false;
  if(choice?.slug){const picked=result.candidates?.find(c=>c.slug===choice.slug)||(result.scene?.slug===choice.slug?result.scene:null)||await catalog.scene(choice.site,choice.slug).catch(()=>null);
    if(picked){applyScene(item,picked);item.manual=true;if(!result.candidates?.length&&result.scene)item.match={...result,candidates:[result.scene]};return;}}
  if(result.status==='matched')applyScene(item,result.scene);
}
// Japanese cards: write performer names given-name first like the rest of the library ("Hatano Yui" -> "Yui Hatano"
// when that order is already known), and move a known performer name off the end of a title onto the performer line.
function tidyJavNames(){
  const key=n=>norm(n),known=new Map();
  for(const e of entries)for(const p of e.scene?.performers||[])if(e.scene.site!=='jav'||p.split(' ').length===2)known.set(key(p),p);
  const order=new Map();for(const e of entries)for(const p of e.scene?.performers||[])order.set(key(p),(order.get(key(p))||0)+1);
  const pick=p=>{const w=p.trim().split(/\s+/);if(w.length!==2)return p;const r=`${w[1]} ${w[0]}`;return (order.get(key(r))||0)>(order.get(key(p))||0)?r:p;};
  for(const e of entries){const s=e.scene;if(s?.site!=='jav')continue;
    s.performers=[...new Set(s.performers.map(pick))];
    if(!s.performers.length)for(const p of order.keys()){const name=[...known.values()].find(n=>key(n)===p);if(!name)continue;
      for(const v of [name,name.split(' ').reverse().join(' ')]){if(norm(s.title).endsWith(key(v))&&norm(s.title)!==key(v)){
        s.title=s.title.replace(new RegExp(`[\\s.:-]*${v.split(' ').join('[\\s.]+')}\\s*$`,'i'),'').trim();s.performers=[pick(name)];break;}}
      if(s.performers.length)break;}
    applyScene(e,s);}
}
async function enrich(){
  const todo=entries.filter(e=>!e.cached&&(javOf(e.driveItem.name)||parseFilename(e.driveItem.name).site||(tpdbKey()&&parseGeneric(e.driveItem.name).label)));let done=0,failed=0;
  const update=()=>{const ok=entries.filter(e=>e.scene).length,need=entries.filter(e=>e.match?.status==='ambiguous'&&!e.scene).length;
    matchStatus=done<todo.length?`Matching ${done}/${todo.length}`:[need?`${need} to choose`:'',failed?`${failed} failed`:''].filter(Boolean).join(' · ');scheduleRender();};
  update();const queue=[...todo];
  await Promise.all(Array.from({length:6},async()=>{for(let item;(item=queue.shift());){
    try{await matchOne(item);}catch{failed++;}done++;update();}}));
  render();
}
function openPicker(item){
  const list=$('pickerList');list.replaceChildren();$('pickerTitle').textContent=item.fallback.title;
  for(const c of item.match.candidates){
    const b=document.createElement('span');b.setAttribute('role','button');b.tabIndex=0;b.className='pick'+(item.scene?.slug===c.slug?' current':'');
    const img=document.createElement('img');img.alt='';img.loading='lazy';img.referrerPolicy='no-referrer';img.src=allowedUrl(c.thumb||c.poster);
    const t=document.createElement('div');t.className='pick-title';t.textContent=c.title;
    const m=document.createElement('div');m.className='pick-meta';m.textContent=[c.label,c.date,c.runLength,c.performers.join(', ')].filter(Boolean).join(' · ');
    b.append(img,t,m);b.addEventListener('click',()=>{store.set(CHOICE+item.driveItem.id,{site:c.site,slug:c.slug});applyScene(item,c);item.manual=true;closePicker();render();});
    list.append(b);
  }
  const reset=document.createElement('button');reset.type='button';reset.className='pick-reset';reset.textContent='None of these';
  reset.addEventListener('click',()=>{store.del(CHOICE+item.driveItem.id);resetScene(item);item.manual=false;if(item.match.status==='matched')applyScene(item,item.match.scene);closePicker();render();});
  list.append(reset);$('picker').hidden=false;document.body.style.overflow='hidden';$('pickerClose').focus();
}
function closePicker(){$('picker').hidden=true;document.body.style.overflow='';}
$('pickerClose').addEventListener('click',closePicker);$('picker').addEventListener('click',e=>{if(e.target===$('picker'))closePicker();});
function close(){loadVersion++;if(document.fullscreenElement===host)document.exitFullscreen().catch(()=>{});current=null;$('pip').hidden=true;if(document.pictureInPictureElement)document.exitPictureInPicture().catch(()=>{});if(player){player.__savePos?.(true);player.pause?.();player.removeAttribute('src');player=null;}host.replaceChildren();overlay.hidden=true;document.body.style.overflow='';renderShelves();}
// Top nav: Home / Favorites / Search, centered pill with a sliding glass indicator.
const pnav=$('pnav'),bar=$('searchbar'),navInd=pnav.querySelector('.pnav-ind');let mode='home';
function moveInd(){const b=pnav.querySelector('[data-mode].on');if(!b||!b.offsetWidth)return;navInd.style.width=b.offsetWidth+'px';navInd.style.transform=`translateX(${b.offsetLeft}px)`;}
function setMode(next){
  if(next===mode){if(mode==='search'){showBar(true);setTimeout(()=>search.focus(),60);}else window.scrollTo({top:0,behavior:'smooth'});return;}
  mode=next;favOnly=mode==='fav';
  for(const b of pnav.querySelectorAll('[data-mode]')){const on=b.dataset.mode===mode;b.classList.toggle('on',on);if(on)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');}
  moveInd();bar.hidden=mode!=='search';$('library').classList.toggle('searching',mode==='search');
  if(mode==='search')setTimeout(()=>search.focus(),60);else search.value='';
  render();window.scrollTo({top:0,behavior:'smooth'});}
function showBar(on){bar.hidden=!on;$('library').classList.toggle('searching',on);}
// Click anywhere else: an empty search goes back to Home; a typed search keeps its results and just hides the field (click Search to reopen).
document.addEventListener('pointerdown',e=>{if(mode!=='search'||bar.hidden||e.target.closest('#searchbar,#pnav'))return;if(search.value.trim())showBar(false);else setMode('home');});
pnav.addEventListener('click',e=>{const b=e.target.closest('[data-mode]');if(b)setMode(b.dataset.mode);});
new ResizeObserver(moveInd).observe(pnav);document.fonts?.ready.then(moveInd);
search.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();setMode('home');pnav.querySelector('[data-mode=home]').focus();}});
$('close').addEventListener('click',close);overlay.addEventListener('click',e=>{if(e.target===overlay)close();});
document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;if(menuEl){closeMenu();return;}if(!$('picker').hidden)closePicker();else if(!overlay.hidden)close();else if(!sortMenu.hidden){setSortMenu(false);sortToggle.focus();}else if(filter)setFilter(null);});search.addEventListener('input',render);
$('password').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();if(!$('unlockBtn').disabled)$('unlockForm').requestSubmit($('unlockBtn'));}});
// Remember this device: keep the derived AES keys (non-extractable CryptoKey) in IndexedDB.
// The password itself is never stored; the keys cannot be exported, only used by this site.
const KEYDB='private-cinema',KEYSTORE='keys';
function keyDb(){return new Promise((resolve,reject)=>{const r=indexedDB.open(KEYDB,2);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains(KEYSTORE))r.result.createObjectStore(KEYSTORE);};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(new Error('Key store blocked'));});}
async function keyOp(mode,fn){const db=await keyDb();try{return await new Promise((resolve,reject)=>{const tx=db.transaction(KEYSTORE,mode),req=fn(tx.objectStore(KEYSTORE));tx.oncomplete=()=>resolve(req?.result);tx.onerror=tx.onabort=()=>reject(tx.error);});}finally{db.close();}}
const rememberKeys=v=>keyOp('readwrite',s=>s.put(v,'device')).catch(()=>{});
const recallKeys=()=>Promise.race([keyOp('readonly',s=>s.get('device')),new Promise(r=>setTimeout(()=>r(null),3000))]).catch(()=>null);
const forgetKeys=()=>{store.del(LIST);return keyOp('readwrite',s=>s.delete('device')).catch(()=>{});};

async function getEnvelope(name,required){const r=await fetch(`./private/${name}`,{cache:'no-store'});if(r.ok)return r.json();if(required)throw new Error('Connection unavailable');return null;}
// open with either a typed password or remembered keys; returns the keys to remember.
async function openLibrary({password,keys}){
  const connEnv=await getEnvelope('connection.enc.json',true),catEnv=await getEnvelope('catalog.enc.json',false);
  const open=(env,saved)=>keys?(saved&&saved.salt===env.salt?decryptWithKey(env,saved.key):Promise.reject(new Error('Key changed'))):decryptCatalog(env,password);
  const connection=await open(connEnv,keys?.connection);shareLink=connection.items?.[0]?.url;
  if(typeof shareLink!=='string'||!shareLink.startsWith('https://1drv.ms/'))throw new Error('Invalid share link');
  let metadata=[],catKey=null;
  if(catEnv){const result=await open(catEnv,keys?.catalog);metadata=result.items;coverKey=result.key;metadataConnected=true;catKey={salt:catEnv.salt,key:result.key};}
  const build=()=>{entries=driveItems.filter(file=>isReadyVideo(file)&&!deleted.has(file.id)).map(file=>{
    const match=metadataFor(file.name,metadata);
    const item={id:file.id,title:match?.title||titleFromFile(file.name),subtitle:match?.subtitle||'',
      poster:match?.poster||thumbnail(file),posterType:match?.posterType||'',posterKind:match?.poster?'encrypted':'onedrive',driveItem:file,
      fallback:{title:match?.title||titleFromFile(file.name),subtitle:match?.subtitle||'',poster:match?.poster||thumbnail(file)}};
    if(!metadataConnected){const hit=cachedMatch(file);if(hit){item.match=hit;item.cached=true;if(hit.status==='matched')applyScene(item,hit.scene);}}
    return item;
  });$('unlock').hidden=true;inApp(true);render();};
  // Show the last listing right away (without its expiring download URLs), then refresh from OneDrive.
  const saved=store.get(LIST);
  if(saved?.link===shareLink&&Array.isArray(saved.items)&&saved.items.length&&!driveItems.length){driveItems=saved.items;artIds=rekeyArt(saved.artIds,saved.items);build();}
  const shownCached=!!(saved?.link===shareLink&&entries.length);
  listing=listShare(shareLink);
  try{driveItems=await listing;coverFiles=driveItems.coverUrls||{};artFiles=driveItems.artUrls||{};artFull=driveItems.artFull||{};artIds=driveItems.artIds||{};fresh=new Set(driveItems.map(x=>x.id));await loadJavMeta(driveItems.metaUrl);}
  catch(e){if(!shownCached)throw e;matchStatus='Offline copy';render();return {connection:{salt:connEnv.salt,key:connection.key},catalog:catKey};}
  finally{listing=null;}lastLoad=Date.now();
  store.set(LIST,{link:shareLink,items:driveItems.map(({'@content.downloadUrl':_,...rest})=>rest),artIds});
  build();
  pruneCovers(new Set([...Object.values(artIds).map(k=>'art|'+k),...driveItems.map(f=>'thumb|'+imageKey(f))]));
  if(afterOpen){const f=afterOpen;afterOpen=null;f();}
  syncFavs();
  if(!metadataConnected)enrich();
  return {connection:{salt:connEnv.salt,key:connection.key},catalog:catKey};
}
$('unlockForm').addEventListener('submit',async e=>{
  e.preventDefault();const input=$('password');$('unlockError').textContent='';$('unlockBtn').disabled=true;
  try{const keys=await openLibrary({password:input.value});input.value='';await rememberKeys(keys);}
  catch(e){$('unlockError').textContent=e?.name==='OperationError'?'Wrong password.':'Could not open the shared folder. Try again.';}
  finally{$('unlockBtn').disabled=false;}
});
let autoRefreshing=false;
async function refreshVisibleLibrary(){
  if(document.hidden||demo||!shareLink||autoRefreshing||listing||Date.now()-lastLoad<10*60*1000)return;
  autoRefreshing=true;lastLoad=Date.now();
  try{const keys=await recallKeys();if(keys?.connection)await openLibrary({keys});}catch{}finally{autoRefreshing=false;}
}
document.addEventListener('visibilitychange',refreshVisibleLibrary);
setInterval(refreshVisibleLibrary,10*60*1000);
// ---- Card meta (performers · label · date · size), click a name/label to filter, sort ----
const SORT_KEY='pc:sort:v1',SORTS=['released','added','duration','random'];
let filter=null,sortState=(()=>{const v=store.get(SORT_KEY);return v&&SORTS.includes(v.key)&&(v.dir===1||v.dir===-1)?v:{key:'added',dir:-1};})();
const randRank=new Map();
function metaOf(item){const s=item.scene,f=item.driveItem,name=f?.name||'';
  const date=s?.date||(name?(parseFilename(name).date||parseGeneric(name).date):'')||'';
  const code=s?.code||(name?javOf(name)?.code:'')||'';
  const censored=s?.site==='jav'&&typeof s.censored==='boolean'?s.censored:(code&&name?javOf(name)?.kind==='censored':null);
  return {performers:s?.performers||[],label:s?.label||'',code,censored,date,duration:(f&&durationSeconds(f))||seconds(s?.runLength)||0,added:Date.parse(f?.createdDateTime||'')||0,size:Number(f?.size)||0};}
function matchesQuery(item,q){if(!q)return true;const m=metaOf(item);
  return [item.title,item.subtitle,m.label,m.code,...m.performers].filter(Boolean).join(' ').toLocaleLowerCase().includes(q);}
function matchesFilter(item){if(!filter)return true;const m=metaOf(item),v=norm(filter.value);
  return filter.type==='label'?norm(m.label)===v:m.performers.some(p=>norm(p)===v);}
function sortItems(list){const {key,dir}=sortState,index=new Map(entries.map((x,i)=>[x,i]));
  if(key==='random'){for(const x of list)if(!randRank.has(x.id))randRank.set(x.id,Math.random());return [...list].sort((a,b)=>randRank.get(a.id)-randRank.get(b.id));}
  const val=x=>{const m=metaOf(x);return key==='released'?(m.date?Date.parse(m.date+'T00:00:00Z')||0:0):key==='duration'?m.duration:m.added;};
  return [...list].sort((a,b)=>{const x=val(a),y=val(b);if(!x!==!y)return x?-1:1;return (x-y)*dir||index.get(a)-index.get(b);});}
function metaLine(item){const m=metaOf(item),line=document.createElement('div');line.className='card-meta';
  const link=(type,value)=>{const b=document.createElement('span');b.setAttribute('role','button');b.tabIndex=0;b.className='meta-link'+(filter&&filter.type===type&&norm(filter.value)===norm(value)?' on':'');
    b.textContent=value;b.title=value;b.addEventListener('click',e=>{e.stopPropagation();setFilter(filter&&filter.type===type&&norm(filter.value)===norm(value)?null:{type,value});});b.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();b.click();}});return b;};
  const parts=[...m.performers.slice(0,2).map(p=>link('performer',p))];if(m.label)parts.push(link('label',m.label));
  // Japanese videos: the code (番号) leads the first line, e.g. PT-71 · Yui Hatano · Studio Teriyaki.
  if(m.code){const c=document.createElement('span');c.className='meta-code';c.textContent=m.code;parts.unshift(c);}
  const tail=[];
  // Japanese videos also say whether they are censored or uncensored.
  if(m.code&&typeof m.censored==='boolean'){const k=document.createElement('span');k.className='meta-cens'+(m.censored?'':' unc');k.textContent=m.censored?'Censored':'Uncensored';tail.push(k);}
  if(m.date){const d=document.createElement('span');d.className='meta-date';d.textContent=m.date;tail.push(d);}
  if(m.size){const z=document.createElement('span');z.className='meta-size';z.textContent=fmtSize(m.size);z.title=m.size.toLocaleString('en-US')+' bytes';tail.push(z);}
  // File format from the OneDrive filename extension, e.g. MKV / MP4 / AVI.
  {const ext=(item.driveItem?.name||'').match(/\.([a-z0-9]{2,5})$/i)?.[1];if(ext){const x=document.createElement('span');x.className='meta-fmt';x.textContent=ext.toUpperCase();tail.push(x);}}
  const sep=()=>{const s=document.createElement('span');s.className='sep';s.textContent='·';return s;};
  // Two lines: performers · label on top, date · size below (each ellipsizes on its own).
  const head=document.createElement('div');head.className='meta-head';parts.forEach((p,i)=>{if(i)head.append(sep());head.append(p);});
  const end=document.createElement('div');end.className='meta-tail';tail.forEach((p,i)=>{if(i)end.append(sep());end.append(p);});
  if(parts.length)line.append(head);if(tail.length)line.append(end);return line;}
// OneDrive-style size: binary units, e.g. 3.42 GB / 812 MB.
function fmtSize(b){const G=1024**3,M=1024**2;return b>=G?(b/G).toFixed(b>=100*G?0:b>=10*G?1:2)+' GB':b>=M?Math.round(b/M)+' MB':Math.max(1,Math.round(b/1024))+' KB';}
function setFilter(next){filter=next;render();window.scrollTo({top:0,behavior:'smooth'});}
const sortToggle=$('sortToggle'),sortMenu=$('sortMenu'),chip=$('filterChip');
function updateTools(){chip.hidden=!filter;$('filterText').textContent=filter?.value||'';
  for(const b of sortMenu.querySelectorAll('[data-sort]')){const on=b.dataset.sort===sortState.key;b.setAttribute('aria-checked',String(on));b.classList.toggle('on',on);
    b.querySelector('b').textContent=on?(sortState.key==='random'?'↻':sortState.dir<0?'↓':'↑'):'';}}
function setSortMenu(open){sortMenu.hidden=!open;sortToggle.setAttribute('aria-expanded',String(open));}
sortToggle.addEventListener('click',e=>{e.stopPropagation();setSortMenu(sortMenu.hidden);});
sortMenu.addEventListener('click',e=>{const b=e.target.closest('[data-sort]');if(!b)return;const key=b.dataset.sort;
  if(key==='random')randRank.clear();
  sortState=key===sortState.key&&key!=='random'?{key,dir:-sortState.dir}:{key,dir:key===sortState.key?sortState.dir:-1};
  store.set(SORT_KEY,sortState);setSortMenu(false);render();});
document.addEventListener('click',e=>{if(!sortMenu.hidden&&!e.target.closest('.sortbox'))setSortMenu(false);});
chip.addEventListener('click',()=>setFilter(null));
// ---- Player keys: Space play/pause, Left/Right 10 s. Picture in picture button. ----
const pipBtn=$('pip');
function showPip(v){pipBtn.hidden=!((document.pictureInPictureEnabled&&v.requestPictureInPicture&&!v.disablePictureInPicture)||typeof v.webkitSetPresentationMode==='function');}
pipBtn.addEventListener('click',async()=>{const v=player;if(!v||v.tagName!=='VIDEO')return;
  try{if(document.pictureInPictureElement===v)await document.exitPictureInPicture();
    else if(document.pictureInPictureEnabled&&v.requestPictureInPicture){if(v.readyState<1)await new Promise(r=>v.addEventListener('loadedmetadata',r,{once:true}));await v.requestPictureInPicture();}
    else v.webkitSetPresentationMode(v.webkitPresentationMode==='picture-in-picture'?'inline':'picture-in-picture');}catch{}});
function flash(text,ms){host.querySelector('.seek-flash')?.remove();const n=document.createElement('div');n.className='seek-flash';n.textContent=text;if(ms)n.style.animationDuration=ms+'ms';host.append(n);n.addEventListener('animationend',()=>n.remove());}
document.addEventListener('keydown',e=>{
  if(overlay.hidden||!player||player.tagName!=='VIDEO'||e.defaultPrevented||e.metaKey||e.ctrlKey||e.altKey||e.isComposing)return;
  const t=e.target;if(t instanceof HTMLInputElement||t instanceof HTMLTextAreaElement||t?.isContentEditable)return;
  const space=e.key===' '||e.code==='Space',step=e.key==='ArrowRight'?10:e.key==='ArrowLeft'?-10:0;if(!space&&!step)return;
  e.preventDefault();if(t instanceof HTMLButtonElement)t.blur();const v=player;
  if(space){if(!e.repeat)v.paused?v.play().catch(()=>{}):v.pause();return;}
  const end=Number.isFinite(v.duration)?v.duration:Infinity;v.currentTime=Math.max(0,Math.min(end,(v.currentTime||0)+step));flash(step>0?'+10s':'−10s');});
// F: full screen (the whole player box, like the button). M: mute / unmute. Physical keys, so the Chinese IME doesn't matter.
document.addEventListener('keydown',e=>{
  if(overlay.hidden||!player||player.tagName!=='VIDEO'||e.defaultPrevented||e.metaKey||e.ctrlKey||e.altKey||e.repeat)return;
  const t=e.target;if(t instanceof HTMLInputElement||t instanceof HTMLTextAreaElement||t?.isContentEditable)return;
  if(e.code==='KeyF'){e.preventDefault();if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});else host.requestFullscreen?.().catch(()=>{});return;}
  if(e.code==='KeyM'){e.preventDefault();const v=player;if(v.muted||!v.volume){v.muted=false;if(!v.volume)v.volume=.5;flash('Sound on');}else{v.muted=true;flash('Muted');}}});
async function init(){let pending=null;
  try{const done=await finishSignIn();
    // Inside the sign-in pop-up: tokens are stored, the window closes itself; don't load the library here.
    if(done?.popup){if(!done.redirecting){document.body.replaceChildren();const n=document.createElement('p');n.className='popup-done';n.textContent='Signed in. You can close this window.';document.body.append(n);}return;}
    if(done?.redirecting)return;pending=done?.pending||null;}catch(e){toast(e?.message||'Sign-in failed.');}
  if(pending)afterOpen=()=>{const item=entries.find(x=>x.driveItem?.id===pending.id);if(item)removeVideo(item);else toast('That video is no longer in the library.');};
  if(demo){entries=[sample];inApp(true);render();return;}
  try{const response=await fetch('./private/connection.enc.json',{method:'HEAD',cache:'no-store'});
    if(response.ok){
      const keys=await recallKeys();
      if(keys?.connection){try{await openLibrary({keys});return;}catch(e){if(e?.name==='OperationError'||e?.message==='Key changed')await forgetKeys();}}
      $('unlock').hidden=false;inApp(false);return;}
  }catch{}
  inApp(true);render();
}
// ---- Delete: moves the file to the OneDrive recycle bin (no confirmation). ----
const TRASH='<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const CLEAR='<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8.5 12h7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
// Drop a video from Continue Watching: its resume point is forgotten, so it starts from the beginning next time.
function forgetPos(id){const all=positions();if(!all[id])return;delete all[id];store.set(POS_KEY,all);
  const c=document.querySelector(`.card-wrap[data-id="${CSS.escape(id)}"] .card`);if(c)paintResume(c,id);renderShelves();}
const DOWNLOAD='<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
// ---- Download the original file from OneDrive. Its download URL answers with Content-Disposition: attachment
// and the real filename, so the browser saves it with its own download manager and the page stays put. ----
async function downloadVideo(item){
  let file=item?.driveItem;if(!file)return;
  toast('Preparing download…');
  let url=await ownerDownloadUrl(file.parentReference?.driveId||String(file.id).split('!')[0],file.id);
  if(!url){if(!downloadUrl(file)){try{if(listing)await listing;else{driveItems=await listShare(shareLink);lastLoad=Date.now();}}catch{}file=driveItems.find(x=>x.id===file.id)||file;}url=downloadUrl(file);}
  if(!url){toast('Could not get a download link. Try again in a moment.');return;}
  const a=document.createElement('a');a.href=url;a.download=file.name||'';a.rel='noopener';a.hidden=true;document.body.append(a);a.click();a.remove();
  toast('Downloading '+(file.name||'video'));
}
let afterOpen=null;
function toast(text,action){let n=document.getElementById('toast');if(!n){n=document.createElement('div');n.id='toast';n.className='toast';n.setAttribute('role','status');document.body.append(n);}
  const label=document.createElement('span');label.textContent=text;n.replaceChildren(label);
  if(action){const b=document.createElement('button');b.type='button';b.textContent=action.label;b.addEventListener('click',()=>{n.classList.remove('show');action.run();});n.append(b);}n.classList.remove('show');void n.offsetWidth;n.classList.add('show');clearTimeout(toast.t);toast.t=setTimeout(()=>n.classList.remove('show'),action?6000:3200);}
// Sign in through a small pop-up (opened straight from the click so it isn't blocked), then run next().
function signInThen(next,{interactive=false}={}){
  const win=openSignInWindow();
  if(!win){toast('Pop-up blocked. Allow pop-ups for this site, then delete again.');return;}
  toast('Sign in to Microsoft in the small window…');
  signInPopup(win,{interactive}).then(next,e=>{try{win.close();}catch{}toast(e?.cancelled?'Sign-in cancelled. Nothing was deleted.':`${e?.message||'Sign-in failed.'} Nothing was deleted.`);});
}
async function removeVideo(item,wrap){
  const file=item.driveItem;if(!file||deleted.has(file.id))return;
  const driveId=file.parentReference?.driveId||String(file.id).split('!')[0];
  if(needsSignIn()){signInThen(()=>removeVideo(item,wrap));return;}
  deleted.add(file.id);if(current===item)close();
  const stem=artKey(file);
  const finish=()=>{entries=entries.filter(x=>x!==item);driveItems=driveItems.filter(x=>x.id!==file.id);
    const saved=store.get(LIST);if(saved?.items)store.set(LIST,{...saved,items:saved.items.filter(x=>x.id!==file.id)});render();};
  if(wrap){wrap.classList.add('removing');setTimeout(finish,260);}else finish();
  const putBack=()=>{deleted.delete(file.id);
    if(!entries.includes(item)){entries.push(item);if(!driveItems.some(x=>x.id===file.id))driveItems.push(file);const saved=store.get(LIST);if(saved?.items&&!saved.items.some(x=>x.id===file.id))store.set(LIST,{...saved,items:[...saved.items,(({'@content.downloadUrl':_,...rest})=>rest)(file)]});}
    render();};
  try{const res=await deleteItem(driveId,file.id);
    // 404 can mean "already gone" or "this account can't see the file". Confirm with the shared listing.
    if(res==='missing'){let still=true;try{still=(await listShare(shareLink)).some(x=>x.id===file.id);}catch{}
      if(still){putBack();signOut({forgetAccount:true});toast('Not deleted: this Microsoft account cannot see the file.',{label:'Sign in',run:()=>signInThen(()=>removeVideo(item),{interactive:true})});return;}}
    // Its info, cover and fanart go too (to the recycle bin, same as the video).
    let extras=null;try{extras=await deleteCompanions(driveId,file,isVideoName);}catch{}
    const art=artFiles[stem],artF=artFull[stem],artI=artIds[stem];delete artFiles[stem];delete artFull[stem];delete artIds[stem];const metaEntry=jm()[file.id];if(metaEntry){delete jm()[file.id];}
    Object.keys(localStorage).filter(k=>k.startsWith(CACHE+file.id+':')).forEach(k=>localStorage.removeItem(k));
    const n=extras?.files?.length||0;
    toast(`Deleted “${item.title}”${n?` and ${n} related file${n>1?'s':''}`:''}`,{label:'Undo',run:async()=>{try{await restoreItem(driveId,file.id);await restoreCompanions(driveId,extras);
      if(art)artFiles[stem]=art;if(artF)artFull[stem]=artF;if(artI)artIds[stem]=artI;if(metaEntry)jm()[file.id]=metaEntry;putBack();toast(`Restored “${item.title}”`);}catch{toast('Could not undo. Restore it from the OneDrive recycle bin.');}}});}
  catch(e){putBack();
    if(e?.status===401){toast('Microsoft needs you to sign in again.',{label:'Sign in',run:()=>signInThen(()=>removeVideo(item))});return;}
    toast(e?.status===403?'This Microsoft account cannot delete files in this folder.':'Could not delete. Try again.');}
}
$('delNow').addEventListener('click',()=>{if(current)removeVideo(current);});
// ---- Favorites: kept in this browser and, when signed in, in OneDrive (Apps/StarAtlas/privatecinema-favorites.json). ----
const HEART='<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 8 3.6 4.5 7.2 4.5c2 0 3.6 1.1 4.8 2.8 1.2-1.7 2.8-2.8 4.8-2.8 3.6 0 5.8 3.5 4.5 6.8-1.8 4.6-9.3 9.2-9.3 9.2z" fill="currentColor"/></svg>';
const HEART_O='<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 8 3.6 4.5 7.2 4.5c2 0 3.6 1.1 4.8 2.8 1.2-1.7 2.8-2.8 4.8-2.8 3.6 0 5.8 3.5 4.5 6.8-1.8 4.6-9.3 9.2-9.3 9.2z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
const FAV_KEY='pc:favs:v1',FAV_FILE='privatecinema-favorites.json';
let favs=new Set(store.get(FAV_KEY)||[]),favOnly=false,favSynced=false;
async function syncFavs(){if(favSynced||!signedIn())return;favSynced=true;
  try{const remote=await readAppFile(FAV_FILE);if(Array.isArray(remote?.ids)){favs=new Set(remote.ids);store.set(FAV_KEY,[...favs]);render();}
    else if(favs.size)await writeAppFile(FAV_FILE,{ids:[...favs]});}catch{favSynced=false;}}
async function toggleFav(item){const id=item.driveItem.id,on=!favs.has(id);on?favs.add(id):favs.delete(id);store.set(FAV_KEY,[...favs]);render();
  toast(on?`Added to favorites`:`Removed from favorites`);
  if(signedIn())writeAppFile(FAV_FILE,{ids:[...favs]}).catch(()=>{});}
// ---- Right-click (long-press on touch) menu: Favorite, Download, Delete ----
let menuEl=null,menuY=0;
function closeMenu(){if(!menuEl)return;menuEl.remove();menuEl=null;document.querySelector('.card-wrap.menu-on')?.classList.remove('menu-on');}
function openMenu(item,wrap,x,y){closeMenu();wrap.classList.add('menu-on');
  const m=document.createElement('div');m.className='ctx-menu';m.setAttribute('role','menu');
  const add=(html,label,cls,fn)=>{const b=document.createElement('button');b.type='button';b.setAttribute('role','menuitem');b.className=cls||'';b.innerHTML=html;const t=document.createElement('span');t.textContent=label;b.append(t);
    b.addEventListener('click',e=>{e.stopPropagation();closeMenu();fn();});m.append(b);};
  const fav=favs.has(item.driveItem.id);
  add(fav?HEART:HEART_O,fav?'Remove from favorites':'Add to favorites','',()=>toggleFav(item));
  // Only on the Continue Watching row itself, not on the wall.
  if(wrap.classList.contains('shelf-card')&&savedPos(item.driveItem.id))add(CLEAR,'Remove from Continue Watching','',()=>forgetPos(item.driveItem.id));
  add(DOWNLOAD,'Download','',()=>downloadVideo(item));
  add(TRASH,'Delete','danger',()=>removeVideo(item));
  document.body.append(m);menuEl=m;menuY=window.scrollY;
  const r=m.getBoundingClientRect(),px=Math.min(x,innerWidth-r.width-8),py=y+r.height>innerHeight-8?y-r.height:y;
  m.style.left=Math.max(8,px)+'px';m.style.top=Math.max(8,py)+'px';m.querySelector('button').focus({preventScroll:true});
}
document.addEventListener('pointerdown',e=>{if(menuEl&&!menuEl.contains(e.target))closeMenu();},true);
window.addEventListener('scroll',()=>{if(menuEl&&Math.abs(window.scrollY-menuY)>40)closeMenu();},{passive:true});
window.addEventListener('resize',closeMenu);

init();
