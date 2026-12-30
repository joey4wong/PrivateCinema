// Home: one glass folder per performer with three or more videos. A click opens a tray below the folder row, in place,
// and the wall slides down; there is no second page. Hovering only lifts the covers a little.
import {S,$,search} from './core.mjs?v=4db7d58c';
import {fillPoster} from './covers.mjs?v=4db7d58c';
import {groupLibrary} from './lib.mjs?v=4db7d58c';
import {stopPreview,previewingCard} from './preview.mjs?v=4db7d58c';
import {buildCard,cardSig,metaOf,sortItems} from './wall.mjs?v=4db7d58c';
import {paintResume} from './player.mjs?v=4db7d58c';
const ON=new URLSearchParams(location.search).get('folders')!=='0'; // ?folders=0 hides them
const MIN=3,PHONE_LIMIT=6;
const box=$('folders'),row=$('folderRow'),tray=$('tray'),phone=matchMedia('(max-width:600px)'),calm=matchMedia('(prefers-reduced-motion:reduce)');
const EASE='cubic-bezier(.2,.8,.2,1)';
let groups=[],rowSig='',traySig='',openKey='',showAll=false,heightAnim=null;
// Newest upload first; favorites come before the rest.
const faces=g=>[...g.items].sort((a,b)=>S.favs.has(b.driveItem?.id)-S.favs.has(a.driveItem?.id)||metaOf(b).added-metaOf(a).added).slice(0,3);
const folderOf=key=>[...row.children].find(f=>f.dataset.key===key);
function folder(g){
  const b=document.createElement('button');b.type='button';b.className='folder';b.dataset.key=g.key;
  b.setAttribute('aria-expanded',String(g.key===openKey));b.setAttribute('aria-controls','tray');b.setAttribute('aria-label',`${g.name}, ${g.items.length} videos`);
  const back=document.createElement('span');back.className='f-back';b.append(back);
  // Last in the list is drawn on top, so the newest cover goes last.
  for(const [i,x] of faces(g).map((x,i)=>[i,x]).reverse()){const c=document.createElement('span');c.className='f-card c'+i;c.dataset.id=x.id;
    const p=document.createElement('span');p.className='poster';fillPoster(x,p);c.append(p);b.append(c);}
  const front=document.createElement('span');front.className='f-front';
  front.innerHTML='<svg viewBox="0 0 160 88" aria-hidden="true"><path d="M.75 16A15.25 15.25 0 0 1 16 .75H66C82 .75 84 16.75 100 16.75H144A15.25 15.25 0 0 1 159.25 32V72A15.25 15.25 0 0 1 144 87.25H16A15.25 15.25 0 0 1 .75 72Z"/></svg><span class="f-name"></span><span class="f-count"></span>';
  front.querySelector('.f-name').textContent=g.name;front.querySelector('.f-count').textContent=`${g.items.length} videos`;b.append(front);
  b.addEventListener('click',()=>g.key===openKey?closeTray():openTray(g.key));
  return b;}
// Folders show on Home only (no search, no filter). A video inside a folder is left out of All Videos below.
export function homeGroups(q=search.value.trim()){
  return ON&&S.mode==='home'&&!q&&!S.filter?groupLibrary(S.entries.filter(x=>x.driveItem),x=>x.driveItem.pcFolder,x=>metaOf(x).performers,MIN):[];}
export function renderFolders(q=search.value.trim()){
  const on=ON&&S.mode==='home'&&!q&&!S.filter;
  groups=homeGroups(q);
  box.hidden=!groups.length;
  {const own=groups.some(g=>g.dir);box.querySelector('.shelf-h').textContent=own?'Folders':'Performers';box.setAttribute('aria-label',own?'Folders':'Performers');}
  if(!on){if(openKey)closeTray(true);return false;}
  const sig=JSON.stringify(groups.map(g=>[g.key,g.name,g.items.length,faces(g).map(x=>cardSig(x))]));
  if(sig!==rowSig){rowSig=sig;const x=row.scrollLeft;row.replaceChildren(...groups.map(folder));row.scrollLeft=x;}
  if(openKey){const g=groups.find(g=>g.key===openKey);if(!g)closeTray(true);else if(sigOf(g)!==traySig)fill(g);}
  return groups.length>0;}
const sigOf=g=>JSON.stringify([showAll,phone.matches,sortItems(g.items).map(cardSig)]);
function fill(g){traySig=sigOf(g);const pc=previewingCard();if(pc&&tray.contains(pc))stopPreview();
  const list=sortItems(g.items),cut=phone.matches&&!showAll&&list.length>PHONE_LIMIT,shown=cut?list.slice(0,PHONE_LIMIT):list;
  const wall=document.createElement('div');wall.className='tray-grid';
  for(const x of shown){const w=buildCard(x);paintResume(w.querySelector('.card'),x.driveItem.id);wall.append(w);}
  const inner=document.createElement('div');inner.className='tray-in';inner.append(wall);
  if(cut){const more=document.createElement('button');more.type='button';more.className='tray-more';more.textContent=`Show all ${list.length}`;
    more.addEventListener('click',()=>{const from=tray.offsetHeight;showAll=true;fill(g);grow(from,tray.offsetHeight);});inner.append(more);}
  tray.setAttribute('aria-label',`${g.name} videos`);tray.replaceChildren(inner);}
function grow(from,to,done){heightAnim?.cancel();heightAnim=null;if(calm.matches){done?.();return;}
  const a=heightAnim=tray.animate([{height:from+'px'},{height:to+'px'}],{duration:to>=from?460:300,easing:to>=from?EASE:'cubic-bezier(.4,0,.2,1)'});
  a.onfinish=()=>{if(heightAnim===a){heightAnim=null;done?.();}};}
// Covers travel from the folder to their place in the tray: the three visible ones from where they are, the rest from behind them.
function fly(from){if(calm.matches)return;
  const cards=[...tray.querySelectorAll('.card-wrap')],step=Math.min(24,300/cards.length);
  const any=[...from.values()][0];if(!any)return;
  cards.forEach((w,i)=>{const p=w.querySelector('.poster'),r=p.getBoundingClientRect(),s=from.get(w.dataset.id)||any;if(!r.width)return;
    const k=s.width/r.width,dx=s.left+s.width/2-(r.left+r.width/2),dy=s.top+s.height/2-(r.top+r.height/2);
    p.animate([{transform:`translate(${dx}px,${dy}px) scale(${k})`,opacity:from.has(w.dataset.id)?1:0},{opacity:1,offset:.35},{transform:'none',opacity:1}],{duration:460,delay:i*step,easing:EASE,fill:'backwards'});
    w.querySelector('.card-title').animate([{opacity:0},{opacity:1}],{duration:220,delay:260+i*step,fill:'backwards'});});}
function mark(){for(const f of row.children){const on=f.dataset.key===openKey;f.classList.toggle('open',on);f.setAttribute('aria-expanded',String(on));}row.classList.toggle('has-open',!!openKey);}
function openTray(key){const g=groups.find(g=>g.key===key),f=folderOf(key);if(!g||!f)return;
  const old=tray.hidden?0:tray.getBoundingClientRect().height;
  const from=new Map([...f.querySelectorAll('.f-card')].map(c=>[c.dataset.id,c.getBoundingClientRect()]));
  openKey=key;showAll=false;tray.hidden=false;tray.classList.remove('closing');heightAnim?.cancel();fill(g);mark();
  const to=tray.offsetHeight;fly(from);grow(old,to);
  f.scrollIntoView({block:'nearest',inline:'nearest',behavior:calm.matches?'auto':'smooth'});
  // Bring the whole tray into view when it fits; never scroll the folders themselves off the top.
  const top=box.getBoundingClientRect().top,over=tray.getBoundingClientRect().top+to+24-innerHeight,by=Math.min(over,top-84);
  if(by>0)window.scrollBy({top:by,behavior:calm.matches?'auto':'smooth'});}
export const trayOpen=()=>!!openKey;
export function closeTray(now=false){if(!openKey)return;const key=openKey;openKey='';traySig='';showAll=false;mark();
  const pc=previewingCard();if(pc&&tray.contains(pc))stopPreview();
  if(tray.contains(document.activeElement))folderOf(key)?.focus({preventScroll:true});
  const end=()=>{tray.hidden=true;tray.classList.remove('closing');tray.replaceChildren();};
  if(now){heightAnim?.cancel();heightAnim=null;end();return;}
  tray.classList.add('closing');grow(tray.getBoundingClientRect().height,0,end);}
// Arrows: the same liquid-glass buttons as Continue Watching, shown once the folders no longer fit on screen.
// The row has an end on both sides (no loop), so the arrow on a side with nothing left to show fades out.
const track=$('folderTrack');
for(const dir of [-1,1]){const b=document.createElement('button');b.type='button';b.className='shelf-nav '+(dir<0?'prev':'next');b.setAttribute('aria-label',dir<0?'Previous performers':'Next performers');
  b.innerHTML=`<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="${dir<0?'M15 5.5 8.5 12 15 18.5':'M9 5.5 15.5 12 9 18.5'}" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  b.addEventListener('click',e=>{e.stopPropagation();const f=row.querySelector('.folder');if(!f)return;const step=f.offsetWidth+(parseFloat(getComputedStyle(row).columnGap)||0);
    const n=Math.max(1,Math.floor((row.clientWidth-56)/step));row.scrollBy({left:dir*n*step,behavior:calm.matches?'auto':'smooth'});});track.append(b);}
function navState(){const f=row.querySelector('.folder');if(f)track.style.setProperty('--nav-y',(f.offsetTop+f.offsetHeight/2)+'px');
  const max=row.scrollWidth-row.clientWidth;track.classList.toggle('static',max<=1);
  track.classList.toggle('at-start',row.scrollLeft<=1);track.classList.toggle('at-end',row.scrollLeft>=max-1);}
row.addEventListener('scroll',navState,{passive:true});new ResizeObserver(navState).observe(row);new MutationObserver(navState).observe(row,{childList:true});
phone.addEventListener('change',()=>{if(openKey)renderFolders();});
