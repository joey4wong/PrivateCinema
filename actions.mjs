// Card actions: right-click menu, favorites, download, delete with undo, toasts.
import {S,$,debug,driveIdOf,ownerUrl,withDownloadUrl,CACHE,LIST,store} from './core.mjs?v=d1de4136';
import {jm} from './library.mjs?v=d1de4136';
import {signOut,signedIn,deleteItem,restoreItem,readAppFile,readLegacyAppFile,writeAppFile,needsSignIn,openSignInWindow,signInPopup,signInFrame,canSignInSilently,deleteCompanions,restoreCompanions} from './msauth.mjs?v=d1de4136';
import {listLibrary,artKey,downloadUrl,isVideoName,slimItem} from './onedrive.mjs?v=d1de4136';
import {POS_KEY,positions,savedPos,paintResume,close} from './player.mjs?v=d1de4136';
import {renderShelves} from './shelf.mjs?v=d1de4136';
import {render} from './wall.mjs?v=d1de4136';
// ---- Delete: moves the file to the OneDrive recycle bin (no confirmation). ----
const TRASH='<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const CLEAR='<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8.5 12h7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
// Drop a video from Continue Watching: its resume point is forgotten, so it starts from the beginning next time.
function forgetPos(id){const all=positions();if(!all[id])return;delete all[id];store.set(POS_KEY,all);
  for(const c of document.querySelectorAll(`.card-wrap[data-id="${CSS.escape(id)}"] .card`))paintResume(c,id);renderShelves();}
const DOWNLOAD='<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
// ---- Download the original file from OneDrive. Its download URL answers with Content-Disposition: attachment
// and the real filename, so the browser saves it with its own download manager and the page stays put. ----
async function downloadVideo(item){
  let file=item?.driveItem;if(!file)return;
  toast('Preparing download…');
  let url=await ownerUrl(file);
  if(!url){file=await withDownloadUrl(file);url=downloadUrl(file);}
  if(!url){toast('Could not get a download link. Try again in a moment.');return;}
  // A hidden iframe instead of clicking a link: a link click to another site made the browser (Aside) open its
  // link-preview window over the page as well as downloading. The iframe only hands the file to the downloads list.
  const f=document.createElement('iframe');f.hidden=true;f.setAttribute('aria-hidden','true');f.src=url;document.body.append(f);setTimeout(()=>f.remove(),60000);
  toast('Downloading '+(file.name||'video'));
}
S.afterOpen=null;
export function toast(text,action){let n=document.getElementById('toast');if(!n){n=document.createElement('div');n.id='toast';n.className='toast';n.setAttribute('role','status');document.body.append(n);}
  const label=document.createElement('span');label.textContent=text;n.replaceChildren(label);
  if(action){const b=document.createElement('button');b.type='button';b.textContent=action.label;b.addEventListener('click',()=>{n.classList.remove('show');action.run();});n.append(b);}n.classList.remove('show');void n.offsetWidth;n.classList.add('show');clearTimeout(toast.t);toast.t=setTimeout(()=>n.classList.remove('show'),action?6000:3200);}
// Sign in, then run next(): a hidden frame first (no window), Microsoft's window only when it needs the user or a
// different account was asked for. Without a remembered account the window opens straight from the click.
async function signInThen(next,{interactive=false}={}){
  let win=null;
  if(!interactive&&canSignInSilently()){toast('Signing in…');if(await signInFrame()){next();return;}}
  win=openSignInWindow();
  if(!win){toast('Pop-up blocked. Allow pop-ups for this site, then delete again.');return;}
  toast('Sign in to Microsoft in the window…');
  signInPopup(win,{interactive:true}).then(next,e=>{try{win.close();}catch{}toast(e?.cancelled?'Sign-in cancelled. Nothing was deleted.':`${e?.message||'Sign-in failed.'} Nothing was deleted.`);});
}
export async function removeVideo(item,wrap){
  const file=item.driveItem;if(!file||S.deleted.has(file.id))return;
  const driveId=driveIdOf(file);
  if(needsSignIn()){signInThen(()=>removeVideo(item,wrap));return;}
  S.deleted.add(file.id);if(S.current===item)close();
  const stem=artKey(file);
  const finish=()=>{S.entries=S.entries.filter(x=>x!==item);S.driveItems=S.driveItems.filter(x=>x.id!==file.id);
    const saved=store.get(LIST);if(saved?.items)store.set(LIST,{...saved,items:saved.items.filter(x=>x.id!==file.id)});render();};
  if(wrap){wrap.classList.add('removing');setTimeout(finish,260);}else finish();
  const putBack=()=>{S.deleted.delete(file.id);
    if(!S.entries.includes(item)){S.entries.push(item);if(!S.driveItems.some(x=>x.id===file.id))S.driveItems.push(file);const saved=store.get(LIST);if(saved?.items&&!saved.items.some(x=>x.id===file.id))store.set(LIST,{...saved,items:[...saved.items,slimItem(file)]});}
    render();};
  try{const res=await deleteItem(driveId,file.id);
    // 404 can mean "already gone" or "this account can't see the file". Confirm with the shared listing.
    if(res==='missing'){let still=true;try{still=(await listLibrary()).some(x=>x.id===file.id);}catch(e){debug('delete check',e);}
      if(still){putBack();signOut({forgetAccount:true});toast('Not deleted: this Microsoft account cannot see the file.',{label:'Sign in',run:()=>signInThen(()=>removeVideo(item),{interactive:true})});return;}}
    // Its info, cover and fanart go too (to the recycle bin, same as the video).
    let extras=null;try{extras=await deleteCompanions(driveId,file,isVideoName);}catch(e){debug('delete companions',e);}
    const art=S.artFiles[stem],artF=S.artFull[stem],artI=S.artIds[stem];delete S.artFiles[stem];delete S.artFull[stem];delete S.artIds[stem];const metaEntry=jm()[file.id];if(metaEntry){delete jm()[file.id];}
    Object.keys(localStorage).filter(k=>k.startsWith(CACHE+file.id+':')).forEach(k=>localStorage.removeItem(k));
    const n=extras?.files?.length||0;
    toast(`Deleted “${item.title}”${n?` and ${n} related file${n>1?'s':''}`:''}`,{label:'Undo',run:async()=>{try{await restoreItem(driveId,file.id);await restoreCompanions(driveId,extras);
      if(art)S.artFiles[stem]=art;if(artF)S.artFull[stem]=artF;if(artI)S.artIds[stem]=artI;if(metaEntry)jm()[file.id]=metaEntry;putBack();toast(`Restored “${item.title}”`);}catch{toast('Could not undo. Restore it from the OneDrive recycle bin.');}}});}
  catch(e){putBack();
    if(e?.status===401){toast('Microsoft needs you to sign in again.',{label:'Sign in',run:()=>signInThen(()=>removeVideo(item))});return;}
    toast(e?.status===403?'This Microsoft account cannot delete files in this folder.':'Could not delete. Try again.');}
}
$('delNow').addEventListener('click',()=>{if(S.current)removeVideo(S.current);});
// ---- Favorites: kept in this browser and, when signed in, in OneDrive (Apps/Ponflux/privatecinema-favorites.json; carried over once from Apps/StarAtlas). ----
export const HEART='<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 8 3.6 4.5 7.2 4.5c2 0 3.6 1.1 4.8 2.8 1.2-1.7 2.8-2.8 4.8-2.8 3.6 0 5.8 3.5 4.5 6.8-1.8 4.6-9.3 9.2-9.3 9.2z" fill="currentColor"/></svg>';
const HEART_O='<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 8 3.6 4.5 7.2 4.5c2 0 3.6 1.1 4.8 2.8 1.2-1.7 2.8-2.8 4.8-2.8 3.6 0 5.8 3.5 4.5 6.8-1.8 4.6-9.3 9.2-9.3 9.2z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
const FAV_KEY='pc:favs:v1',FAV_FILE='privatecinema-favorites.json';
let favSynced=false;S.favs=new Set(store.get(FAV_KEY)||[]);S.favOnly=false;
export async function syncFavs(){if(favSynced||!signedIn())return;favSynced=true;
  try{const remote=await readAppFile(FAV_FILE);if(Array.isArray(remote?.ids)){S.favs=new Set(remote.ids);store.set(FAV_KEY,[...S.favs]);render();}
    else{const old=await readLegacyAppFile(FAV_FILE);const ids=new Set([...S.favs,...(Array.isArray(old?.ids)?old.ids:[])]);
      // Written even when empty: without the file every visit read Apps/Ponflux (404) and then Apps/StarAtlas again.
      if(ids.size){S.favs=ids;store.set(FAV_KEY,[...ids]);render();}await writeAppFile(FAV_FILE,{ids:[...ids]});}}catch{favSynced=false;}}
async function toggleFav(item){const id=item.driveItem.id,on=!S.favs.has(id);on?S.favs.add(id):S.favs.delete(id);store.set(FAV_KEY,[...S.favs]);render();
  toast(on?`Added to favorites`:`Removed from favorites`);
  if(signedIn())writeAppFile(FAV_FILE,{ids:[...S.favs]}).catch(()=>{});}
// ---- Right-click (long-press on touch) menu: Favorite, Download, Delete ----
let menuY=0;S.menuEl=null;
export function closeMenu(){if(!S.menuEl)return;S.menuEl.remove();S.menuEl=null;document.querySelector('.card-wrap.menu-on')?.classList.remove('menu-on');}
export function openMenu(item,wrap,x,y){closeMenu();wrap.classList.add('menu-on');
  const m=document.createElement('div');m.className='ctx-menu';m.setAttribute('role','menu');
  const add=(html,label,cls,fn)=>{const b=document.createElement('button');b.type='button';b.setAttribute('role','menuitem');b.className=cls||'';b.innerHTML=html;const t=document.createElement('span');t.textContent=label;b.append(t);
    b.addEventListener('click',e=>{e.stopPropagation();closeMenu();fn();});m.append(b);};
  const fav=S.favs.has(item.driveItem.id);
  add(fav?HEART:HEART_O,fav?'Remove from favorites':'Add to favorites','',()=>toggleFav(item));
  // Only on the Continue Watching row itself, not on the wall.
  if(wrap.classList.contains('shelf-card')&&savedPos(item.driveItem.id))add(CLEAR,'Remove from Continue Watching','',()=>forgetPos(item.driveItem.id));
  add(DOWNLOAD,'Download','',()=>downloadVideo(item));
  add(TRASH,'Delete','danger',()=>removeVideo(item));
  document.body.append(m);S.menuEl=m;menuY=window.scrollY;
  const r=m.getBoundingClientRect(),px=Math.min(x,innerWidth-r.width-8),py=y+r.height>innerHeight-8?y-r.height:y;
  m.style.left=Math.max(8,px)+'px';m.style.top=Math.max(8,py)+'px';m.querySelector('button').focus({preventScroll:true});
}
document.addEventListener('pointerdown',e=>{if(S.menuEl&&!S.menuEl.contains(e.target))closeMenu();},true);
window.addEventListener('scroll',()=>{if(S.menuEl&&Math.abs(window.scrollY-menuY)>40)closeMenu();},{passive:true});
window.addEventListener('resize',closeMenu);
