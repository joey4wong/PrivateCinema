// Home shelf: Continue Watching (looping row with arrows and a dated timeline).
import {S,$,search} from './core.mjs?v=c86651d4';
import {openMenu} from './actions.mjs?v=c86651d4';
import {cardCover,fillPoster} from './covers.mjs?v=c86651d4';
import {dayLabel} from './lib.mjs?v=c86651d4';
import {play,positions} from './player.mjs?v=c86651d4';
import {attachPreview} from './preview.mjs?v=c86651d4';
import {renderFolders} from './folders.mjs?v=c86651d4';
import {metaOf} from './wall.mjs?v=c86651d4';
// ---- Home shelf: Continue Watching, a horizontal row with a dated timeline. ----
// Shown on Home only, with no search or filter. Continue Watching comes from the saved resume points.
const shelves=$('shelves');let shelfSig='',shelfObservers=[];
export const coverSig=item=>[item.posterKind,item.poster,cardCover(item)?.key||'',item.scene?.jacket?1:0].join('|');
function shelfSubtitle(item){const m=metaOf(item);return [m.code,m.performers.slice(0,3).join(', '),m.label].filter(Boolean).join(' · ');}
function patchShelves(list){const byId=new Map(list.map(x=>[x.id,x]));
  for(const card of shelves.querySelectorAll('.shelf-card')){const item=byId.get(card.dataset.id);if(!item)continue;
    const t=card.querySelector('.shelf-title'),s=card.querySelector('.shelf-sub'),sub=shelfSubtitle(item);
    if(t.textContent!==item.title){t.textContent=item.title;card.setAttribute('aria-label','Play '+item.title);}
    if(s.textContent!==sub)s.textContent=sub;
    // Covers: every copy of a card (see loopRow) loads and falls back on its own.
    if(!card.classList.contains('previewing')&&card.dataset.cover!==coverSig(item)){card.dataset.cover=coverSig(item);const bg=card.querySelector('.shelf-bg');bg.replaceChildren();fillPoster(item,bg);}}}
function shelfCard(item,{date,progress}){
  const col=document.createElement('div');col.className='shelf-item';
  const tl=document.createElement('div');tl.className='tl';tl.innerHTML='<i></i><span></span><b></b>';tl.querySelector('span').textContent=date||'';
  const card=document.createElement('button');card.type='button';card.className='shelf-card';card.setAttribute('aria-label','Play '+item.title);card.dataset.id=item.id;
  const bg=document.createElement('div');bg.className='poster shelf-bg';fillPoster(item,bg);card.dataset.cover=coverSig(item);
  const thumb=document.createElement('img');thumb.className='shelf-thumb';thumb.alt='';thumb.hidden=true;thumb.onerror=()=>{thumb.hidden=true;};thumb.onload=()=>{thumb.hidden=false;};
  // The small cover mirrors whatever image the backdrop ends up with (cache, fanart, official, thumbnail).
  const sync=()=>{const img=bg.querySelector('img');const src=img?.currentSrc||img?.src||'';if(!src)thumb.hidden=true;else if(thumb.src!==src){thumb.hidden=true;thumb.src=src;}
    const jacket=!!img?.classList.contains('jacket');card.classList.toggle('is-jacket',jacket);};
  {const mo=new MutationObserver(sync);mo.observe(bg,{childList:true,subtree:true,attributes:true,attributeFilter:['src']});shelfObservers.push(mo);}bg.addEventListener('load',sync,true);sync();
  const m=metaOf(item),text=document.createElement('div');text.className='shelf-text';
  const h=document.createElement('div');h.className='shelf-title';h.textContent=item.title;
  const sub=document.createElement('div');sub.className='shelf-sub';sub.textContent=shelfSubtitle(item);
  text.append(h,sub);card.append(bg,thumb,text);
  if(progress!=null){const p=document.createElement('span');p.className='shelf-progress';p.style.setProperty('--p',Math.min(100,progress*100).toFixed(1)+'%');card.append(p);}
  card._item=item;card.addEventListener('click',()=>{if(Date.now()<S.pvNoClick)return;play(item);});
  if(item.driveItem)attachPreview(card,bg,item,{fromResume:true});
  if(item.driveItem)card.addEventListener('contextmenu',e=>{e.preventDefault();openMenu(item,card,e.clientX,e.clientY);});
  col.append(tl,card);return col;}
function shelfRow(title,list,opts){
  const sec=document.createElement('section');sec.className='shelf';sec.dataset.shelf=title;
  const head=document.createElement('h2');head.className='shelf-h';
  head.textContent=title;
  const row=document.createElement('div');row.className='shelf-row';
  for(const x of list)row.append(shelfCard(x,opts(x)));row._list=list;row._opts=opts;
  // Arrow buttons on both edges (shown while the pointer is over the row), so the row moves without dragging.
  const track=document.createElement('div');track.className='shelf-track';track.append(row);
  for(const dir of [-1,1]){const b=document.createElement('button');b.type='button';b.className='shelf-nav '+(dir<0?'prev':'next');b.setAttribute('aria-label',dir<0?'Previous':'Next');
    b.innerHTML=`<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="${dir<0?'M15 5.5 8.5 12 15 18.5':'M9 5.5 15.5 12 9 18.5'}" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    b.addEventListener('click',e=>{e.stopPropagation();stepRow(row,dir);});track.append(b);}
  // Keep the arrows on the vertical centre of the cards (measured, so row padding or label size can change freely).
  const placeNav=()=>{const c=row.querySelector('.shelf-card');if(c&&c.offsetHeight)track.style.setProperty('--nav-y',(c.offsetTop+c.offsetHeight/2)+'px');};
  if('ResizeObserver' in window){const ro=new ResizeObserver(placeNav);ro.observe(row);shelfObservers.push(ro);}
  sec.append(head,track);requestAnimationFrame(placeNav);return sec;}
// One click moves by the cards that fit on screen (at least one). On a looping row the position is first
// moved by one full set when needed (it looks identical), so the smooth scroll never has to be corrected midway.
function stepRow(row,dir){const it=row.children[0]?.getBoundingClientRect().width||0;if(!it)return;
  const n=Math.max(1,Math.floor(row.clientWidth/it)),w=loopWidth(row);let cur=Math.round(row.scrollLeft/it)*it;
  if(w){const target=cur+dir*n*it;if(target<w*.5){row.scrollLeft+=w;cur+=w;}else if(target>w*1.5){row.scrollLeft-=w;cur-=w;}}
  row.navUntil=Date.now()+700;row.scrollTo({left:cur+dir*n*it,behavior:'smooth'});}
export function renderShelves(q=search.value.trim()){
  const on=S.mode==='home'&&!q&&!S.filter;
  const folders=renderFolders(q);
  if(!on){shelves.hidden=true;$('allHead').hidden=true;return;}
  const pos=positions(),withFile=S.entries.filter(x=>x.driveItem);
  const cont=withFile.filter(x=>pos[x.driveItem.id]?.t>0).sort((a,b)=>pos[b.driveItem.id].at-pos[a.driveItem.id].at).slice(0,5);
  // Rebuild only when the set of videos or their resume points change. Titles and covers that arrive
  // while matching finishes are patched into the existing cards, so the row doesn't jump.
  const sig=JSON.stringify(cont.map(x=>[x.id,pos[x.driveItem.id].t]));
  shelves.hidden=!cont.length;$('allHead').hidden=(!cont.length&&!folders)||!S.wallCount;if(sig===shelfSig){patchShelves(cont);return;}shelfSig=sig;
  const scroll={};for(const r of shelves.querySelectorAll('.shelf')){const row=r.querySelector('.shelf-row');const w=loopWidth(row);scroll[r.dataset.shelf]=w?(row.scrollLeft%w):row.scrollLeft;}
  const parts=[];
  if(cont.length)parts.push(shelfRow('Continue Watching',cont,x=>{const p=pos[x.driveItem.id],d=p.d||metaOf(x).duration;
    return {date:dayLabel(new Date(p.at),true),progress:d?p.t/d:null};}));
  for(const o of shelfObservers)o.disconnect();shelfObservers=[];
  shelves.replaceChildren(...parts);
  for(const r of shelves.querySelectorAll('.shelf'))loopRow(r.querySelector('.shelf-row'),scroll[r.dataset.shelf]||0);}
// Endless row: the cards are laid out three times and the scroll position is moved by one full set
// whenever it drifts out of the middle copy, so swiping right never reaches an end.
// Rows narrower than the screen stay as they are.
const itemW=row=>row.children[0]?.getBoundingClientRect().width||0;
const loopWidth=row=>row.loopN?row.loopN*itemW(row):0;
function loopRow(row,start=0){
  const items=[...row.children];if(!items.length)return;
  const setW=items.length*items[0].getBoundingClientRect().width;
  if(setW<=row.clientWidth+1){row.loopN=0;row.scrollLeft=start;row.parentElement?.classList.add('static');dragRow(row);return;}
  // The two extra copies are built like the originals (not cloneNode), so each one loads its own cover and
  // moves on to the next candidate by itself when an image fails.
  for(const copy of [0,1])for(const x of row._list){const c=shelfCard(x,row._opts(x));c.setAttribute('aria-hidden','true');c.classList.add('clone');
    c.querySelector('.shelf-card').tabIndex=-1;row.append(c);}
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
