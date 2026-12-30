// The wall: cards, search, filter, sort, the top nav and the Escape key.
import {S,$,grid,empty,search,overlay,javOf,norm,store} from './core.mjs?v=84bbe5db';
import {HEART,closeMenu,openMenu} from './actions.mjs?v=84bbe5db';
import {fillPoster} from './covers.mjs?v=84bbe5db';
import {closeTray,trayOpen,homeGroups} from './folders.mjs?v=84bbe5db';
import {fmtSize,performerName} from './lib.mjs?v=84bbe5db';
import {tidyJavNames} from './library.mjs?v=84bbe5db';
import {durationSeconds} from './onedrive.mjs?v=84bbe5db';
import {play,paintResume,close} from './player.mjs?v=84bbe5db';
import {stopPreview,attachPreview,previewingCard} from './preview.mjs?v=84bbe5db';
import {renderShelves,coverSig} from './shelf.mjs?v=84bbe5db';
import {parseGeneric} from './tpdb.mjs?v=84bbe5db';
import {parseFilename,seconds} from './vmg.mjs?v=84bbe5db';
// Pink is the unlock screen's look only; the unlocked app uses a neutral palette (html.app in styles.css).
export function inApp(on){$('library').hidden=!on;document.documentElement.classList.toggle('app',on);
  for(const m of document.querySelectorAll('meta[name=theme-color]'))m.content=on?(m.media.includes('light')?'#f6f6f6':'#090909'):(m.media.includes('light')?'#fbf5f8':'#0b080b');}
// Long card titles scroll while the pointer is on the card (ping-pong, pause at each end).
function marquee(card,box,text){
  card.addEventListener('pointerenter',()=>{const d=text.scrollWidth-box.clientWidth;if(d<=2)return;
    box.style.setProperty('--d',`-${d+6}px`);box.style.setProperty('--t',`${Math.max(3,(d+6)/32+2)}s`);box.classList.add('roll');});
  card.addEventListener('pointerleave',()=>box.classList.remove('roll'));
}
// Matching finishes cards one by one; redraw the wall at most every 250 ms instead of once per card.
let renderTimer=0;
export function scheduleRender(){if(renderTimer)return;renderTimer=setTimeout(()=>{renderTimer=0;if(S.menuEl){scheduleRender();return;}render();},250);}
// Cards are kept by id between renders and rebuilt only when what they show changes (title, cover, meta line,
// favorite, active filter). Matching redraws every 250 ms and search redraws per keystroke; reusing the nodes keeps
// covers, hover previews and focus in place. The item a card acts on is read from wrap._item, so a reused card
// follows the newest item object after a listing refresh.
const cardCache=new Map();
export function cardSig(item){const m=metaOf(item);
  return JSON.stringify([item.title,coverSig(item),m.code,m.performers.slice(0,2),m.label,m.censored,m.date,m.size,item.driveItem?.name||'',
    !!(item.driveItem&&S.favs.has(item.driveItem.id)),S.filter?[S.filter.type,norm(S.filter.value)]:null]);}
export function buildCard(item){
  const wrap=document.createElement('div');wrap.className='card-wrap';wrap.dataset.id=item.id;wrap._item=item;
  const card=document.createElement('button');card.className='card';card.type='button';card.setAttribute('aria-label',`Play ${item.title}`);
  const poster=document.createElement('div');poster.className='poster';fillPoster(item,poster);
  const title=document.createElement('div');title.className='card-title';const tt=document.createElement('span');tt.className='tt';tt.textContent=item.title;title.append(tt);marquee(card,title,tt);
  card.append(poster,title);if(item.driveItem)attachPreview(card,poster,item);card.addEventListener('click',()=>{if(Date.now()<S.pvNoClick)return;play(wrap._item);});wrap.append(card,metaLine(item));
  if(item.driveItem){if(S.favs.has(item.driveItem.id)){const h=document.createElement('span');h.className='fav-badge';h.title='Favorite';h.innerHTML=HEART;poster.append(h);}
    wrap.addEventListener('contextmenu',e=>{e.preventDefault();openMenu(wrap._item,wrap,e.clientX,e.clientY);});
    let press=null,sx=0,sy=0;
    wrap.addEventListener('touchstart',e=>{const t=e.touches[0];sx=t.clientX;sy=t.clientY;press=setTimeout(()=>{press=null;wrap.dataset.longpress='1';openMenu(wrap._item,wrap,sx,sy);},500);},{passive:true});
    const cancel=()=>{if(press){clearTimeout(press);press=null;}};
    wrap.addEventListener('touchmove',e=>{const t=e.touches[0];if(Math.hypot(t.clientX-sx,t.clientY-sy)>10)cancel();},{passive:true});
    wrap.addEventListener('touchend',e=>{cancel();if(wrap.dataset.longpress){delete wrap.dataset.longpress;e.preventDefault();}});wrap.addEventListener('touchcancel',cancel);}
  return wrap;}
export function render(){
  clearTimeout(renderTimer);renderTimer=0;
  const focusId=document.activeElement?.closest?.('#grid .card-wrap')?.dataset.id;
  tidyJavNames();
  const q=search.value.trim().toLocaleLowerCase();
  // On Home, videos that sit in a folder (own subfolder or performer) are shown in that folder only, not again here.
  const inFolder=new Set(homeGroups(q).flatMap(g=>g.items.map(x=>x.id)));
  const shown=sortItems(S.entries.filter(x=>!inFolder.has(x.id)&&matchesQuery(x,q)&&matchesFilter(x)&&(!S.favOnly||S.favs.has(x.driveItem?.id))));S.wallCount=shown.length;updateTools();
  const wraps=[];
  for(const item of shown){const sig=cardSig(item),hit=cardCache.get(item.id);let wrap;
    if(hit&&hit.sig===sig&&!hit.wrap.classList.contains('removing')){wrap=hit.wrap;wrap._item=item;}
    else{wrap=buildCard(item);cardCache.set(item.id,{wrap,sig});}
    if(item.driveItem)paintResume(wrap.querySelector('.card'),item.driveItem.id);
    wraps.push(wrap);}
  // Cards hidden by a search or filter stay cached; only videos that left the library are dropped.
  {const ids=new Set(S.entries.map(x=>x.id));for(const id of cardCache.keys())if(!ids.has(id))cardCache.delete(id);}
  const now=[...grid.children],same=now.length===wraps.length&&now.every((w,i)=>w===wraps[i]);
  if(!same){
    // Moving or dropping the card being previewed would pause its video: end the preview first.
    const pc=previewingCard();if(pc&&grid.contains(pc))stopPreview();
    grid.replaceChildren(...wraps);
    if(focusId)wraps.find(w=>w.dataset.id===focusId)?.querySelector('.card')?.focus({preventScroll:true});}
  // Decrypted covers (encrypted catalog) are released once no image uses them any more.
  S.posterUrls=S.posterUrls.filter(u=>{if(document.querySelector(`img[src="${CSS.escape(u)}"]`))return true;URL.revokeObjectURL(u);return false;});
  empty.hidden=shown.length>0||inFolder.size>0;empty.querySelector('h2').textContent=S.favOnly&&!q&&!S.filter?'No favorites yet':q||S.filter?'No results':'No videos';
  empty.querySelector('p').textContent='';
  renderShelves(q);
  const pc=previewingCard();if(pc&&!pc.isConnected)stopPreview();
}
// Top nav: Home / Favorites / Search, centered pill with a sliding glass indicator.
const pnav=$('pnav'),bar=$('searchbar'),navInd=pnav.querySelector('.pnav-ind');S.mode='home';
function moveInd(){const b=pnav.querySelector('[data-mode].on');if(!b||!b.offsetWidth)return;navInd.style.width=b.offsetWidth+'px';navInd.style.transform=`translateX(${b.offsetLeft}px)`;}
function setMode(next){
  if(next===S.mode){if(S.mode==='search'){showBar(true);setTimeout(()=>search.focus(),60);}else window.scrollTo({top:0,behavior:'smooth'});return;}
  S.mode=next;S.favOnly=S.mode==='fav';
  for(const b of pnav.querySelectorAll('[data-mode]')){const on=b.dataset.mode===S.mode;b.classList.toggle('on',on);if(on)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');}
  moveInd();bar.hidden=S.mode!=='search';$('library').classList.toggle('searching',S.mode==='search');
  if(S.mode==='search')setTimeout(()=>search.focus(),60);else search.value='';
  render();window.scrollTo({top:0,behavior:'smooth'});}
function showBar(on){bar.hidden=!on;$('library').classList.toggle('searching',on);}
// Click anywhere else: an empty search goes back to Home; a typed search keeps its results and just hides the field (click Search to reopen).
document.addEventListener('pointerdown',e=>{if(S.mode!=='search'||bar.hidden||e.target.closest('#searchbar,#pnav'))return;if(search.value.trim())showBar(false);else setMode('home');});
pnav.addEventListener('click',e=>{const b=e.target.closest('[data-mode]');if(b)setMode(b.dataset.mode);});
new ResizeObserver(moveInd).observe(pnav);document.fonts?.ready.then(moveInd);
search.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();setMode('home');pnav.querySelector('[data-mode=home]').focus();}});
$('close').addEventListener('click',close);overlay.addEventListener('click',e=>{if(e.target===overlay)close();});
document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;if(S.menuEl){closeMenu();return;}if(!overlay.hidden)close();else if(!sortMenu.hidden){setSortMenu(false);sortToggle.focus();}else if(S.filter)setFilter(null);else if(trayOpen())closeTray();});{let t=0;search.addEventListener('input',()=>{clearTimeout(t);t=setTimeout(render,120);});}
// ---- Card meta (performers · label · date · size), click a name/label to filter, sort ----
const SORT_KEY='pc:sort:v1',SORTS=['released','added','duration','random'];
let sortState=(()=>{const v=store.get(SORT_KEY);return v&&SORTS.includes(v.key)&&(v.dir===1||v.dir===-1)?v:{key:'added',dir:-1};})();S.filter=null;
const randRank=new Map();
// Parsed once per item and reused (sorting calls this for every comparison). applyScene() clears it, because
// matching and tidyJavNames() change the scene; a new listing builds new items.
export function metaOf(item){if(item._meta&&item._metaScene===item.scene&&item._metaFile===item.driveItem)return item._meta;
  item._metaScene=item.scene;item._metaFile=item.driveItem;return item._meta=parseMeta(item);}
function parseMeta(item){const s=item.scene,f=item.driveItem,name=f?.name||'';
  const date=s?.date||(name?(parseFilename(name).date||parseGeneric(name).date):'')||'';
  const code=s?.code||(name?javOf(name)?.code:'')||'';
  const censored=s?.site==='jav'&&typeof s.censored==='boolean'?s.censored:(code&&name?javOf(name)?.kind==='censored':null);
  return {performers:[...new Set((s?.performers||[]).map(performerName))],label:s?.label||'',code,censored,date,duration:(f&&durationSeconds(f))||seconds(s?.runLength)||0,added:Date.parse(f?.createdDateTime||'')||0,size:Number(f?.size)||0};}
function matchesQuery(item,q){if(!q)return true;const m=metaOf(item);
  return [item.title,item.subtitle,m.label,m.code,...m.performers,...(item.scene?.performers||[])].filter(Boolean).join(' ').toLocaleLowerCase().includes(q);}
function matchesFilter(item){if(!S.filter)return true;const m=metaOf(item),v=norm(S.filter.value);
  return S.filter.type==='label'?norm(m.label)===v:m.performers.some(p=>norm(p)===v);}
export function sortItems(list){const {key,dir}=sortState,index=new Map(S.entries.map((x,i)=>[x,i]));
  if(key==='random'){for(const x of list)if(!randRank.has(x.id))randRank.set(x.id,Math.random());return [...list].sort((a,b)=>randRank.get(a.id)-randRank.get(b.id));}
  const val=x=>{const m=metaOf(x);return key==='released'?(m.date?Date.parse(m.date+'T00:00:00Z')||0:0):key==='duration'?m.duration:m.added;};
  return [...list].sort((a,b)=>{const x=val(a),y=val(b);if(!x!==!y)return x?-1:1;return (x-y)*dir||index.get(a)-index.get(b);});}
function metaLine(item){const m=metaOf(item),line=document.createElement('div');line.className='card-meta';
  const link=(type,value)=>{const b=document.createElement('span');b.setAttribute('role','button');b.tabIndex=0;b.className='meta-link'+(S.filter&&S.filter.type===type&&norm(S.filter.value)===norm(value)?' on':'');
    b.textContent=value;b.title=value;b.addEventListener('click',e=>{e.stopPropagation();setFilter(S.filter&&S.filter.type===type&&norm(S.filter.value)===norm(value)?null:{type,value});});b.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();b.click();}});return b;};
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
function setFilter(next){S.filter=next;render();window.scrollTo({top:0,behavior:'smooth'});}
const sortToggle=$('sortToggle'),sortMenu=$('sortMenu'),chip=$('filterChip');
function updateTools(){chip.hidden=!S.filter;$('filterText').textContent=S.filter?.value||'';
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
