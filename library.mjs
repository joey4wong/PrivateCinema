// Library: Microsoft sign-in gate, the OneDrive listing (Graph), cover/metadata matching (VMG, ThePornDB, JAV).
import {S,$,debug,ownerUrl,catalog,tpdbKey,tpdb,javOf,javSearch,demo,norm,titleFromFile,LIST,CACHE,matchKey,store,pruneMatchCache} from './core.mjs?v=29ec4269';
import {syncFavs} from './actions.mjs?v=29ec4269';
import {pruneCovers} from './covercache.mjs?v=29ec4269';
import {findJavScene} from './jav.mjs?v=29ec4269';
import {prettyLabel,performerName,settledNames} from './lib.mjs?v=29ec4269';
import {signedIn,signIn,openSignInWindow,signInPopup,signInFrame,canSignInSilently} from './msauth.mjs?v=29ec4269';
import {listLibrary,SOURCE,artKey,thumbnail,imageKey,durationSeconds,isReadyVideo} from './onedrive.mjs?v=29ec4269';
import {findTpdbScene,parseGeneric} from './tpdb.mjs?v=29ec4269';
import {findScene,parseFilename} from './vmg.mjs?v=29ec4269';
import {inApp,scheduleRender,render} from './wall.mjs?v=29ec4269';
function metadataFor(filename,metadata){const stem=norm(titleFromFile(filename));
  const matches=metadata.filter(x=>{const code=norm(x.subtitle),title=norm(x.title);return (code.length>=8&&stem.includes(code))||(title.length>=12&&stem.includes(title));});
  return matches.length===1?matches[0]:null;
}
// Japanese metadata from the folder's .cinema-meta.json (filenames no longer carry the code).
const JAV_META='pc:jav:meta:v1';let javMeta=null;export const jm=()=>javMeta||(javMeta=store.get(JAV_META)||{}); // lazy: store is defined further down
let coverFiles={};S.artFiles={};S.artFull={};S.artIds={};S.fresh=new Set();
// Saved listings from before v63 keyed fanart by name only; re-key them to folder + name.
const rekeyArt=(ids,items)=>{if(!ids||Object.keys(ids).every(k=>k.includes('/')))return ids||{};const out={};
  for(const f of items){const old=String(f.name||'').replace(/\.[^.]+$/,'').toLowerCase();if(ids[old])out[artKey(f)]=ids[old];}return out;};
export const localArt=file=>S.artFiles[artKey(file)]||'';
const localArtFull=file=>{const f=S.artFull[artKey(file)]||'';return f&&f!==localArt(file)?f:'';};
// Entries are keyed by OneDrive item id; a re-uploaded file (new id, e.g. MKV re-muxed to MP4) falls back to the same filename stem.
const stemOf=n=>String(n||"").replace(/\.[^.]+$/,"").toLowerCase();
function metaFor(file){const map=jm();const hit=map[file?.id];if(hit)return hit;const st=stemOf(file?.name);if(!st)return null;for(const v of Object.values(map))if(v&&v.name&&stemOf(v.name)===st)return v;return null;}
function metaScene(file){const m=metaFor(file);if(m?.manual&&!m.code){// OnlyFans and other hand-labelled videos: details from the file, cover is the same-name fanart (or OneDrive's thumbnail).
    const own=[localArt(file),localArtFull(file)].filter(Boolean),poster=own[0]||thumbnail(file);
    return {site:'manual',ver:1,code:'',censored:false,label:String(m.label||''),title:m.title||titleFromFile(file.name),date:m.date||'',performers:m.performers||[],
      runLength:'',poster,posterAlt:own.slice(1),thumb:poster,url:'',jacket:false,slug:''};}
  if(!m?.code)return null;
  // Censored: AV Entertainment's large jacket (1280px) first, the JavBus copy in OneDrive (750px) as backup.
  // Uncensored: the OneDrive copy first (studio images often block hotlinking).
  const own=m.coverFile&&coverFiles[m.coverFile],c=m.covers||[],covers=[localArt(file),localArtFull(file),...(m.censored?[...c.slice(0,2),own,...c.slice(2)]:[own,...c])].filter(Boolean); // same-name fanart in OneDrive first
  return {site:'jav',ver:4,code:m.code,censored:!!m.censored,label:prettyLabel(m.label),title:m.title||m.code,date:m.date||'',performers:m.performers||[],
    runLength:'',poster:covers[0]||'',posterAlt:covers.slice(1),thumb:covers[0]||'',url:'',jacket:!!m.jacket,slug:m.code.toLowerCase()};}
async function loadJavMeta(url){if(!url)return;try{const r=await fetch(url);if(!r.ok)return;const j=await r.json();
  if(j&&typeof j.items==='object'){javMeta=j.items;store.set(JAV_META,javMeta);}}catch(e){debug('cinema-meta',e);}}
// Cast of Western videos: the women-only list Vixen AutoNamer keeps in .conflux.json ({id:{name,performers}}).
const CAST='pc:cast:v1';let castMap=null;const casts=()=>castMap||(castMap=store.get(CAST)||{});
async function loadCast(url){if(!url)return;try{const r=await fetch(url);if(!r.ok)return;const j=await r.json();if(!j||typeof j.items!=='object')return;
  castMap=Object.fromEntries(Object.entries(j.items).filter(([,v])=>!v.code).map(([id,v])=>[id,{name:v.name,performers:v.performers||[]}]));store.set(CAST,castMap);}catch(e){debug('cast',e);}}
function castFor(file){const map=casts();if(map[file?.id])return map[file.id].performers;const st=stemOf(file?.name);
  return (st&&Object.values(map).find(v=>stemOf(v.name)===st)?.performers)||null;}
// One-time cleanup: lookups saved before this version kept the full cast, men included.
(()=>{const DONE='pc:cast:cleaned:v1';if(store.get(DONE))return;try{for(const k of Object.keys(localStorage)){if(!k.startsWith(CACHE))continue;
  const v=store.get(k),r=v?.result;if(!r)continue;for(const s of [r.scene,...(r.candidates||[])])if(s&&s.site!=='jav')s.performers=[];store.set(k,v);}store.set(DONE,1);}catch(e){debug('cast cleanup',e);}})();
function cachedMatch(file){const side=metaScene(file);if(side)return {status:'matched',scene:side};
  const v=store.get(matchKey(file));if(!v?.result||!v.t)return null;
  // Japanese files: only current JAV results count (older ones, or Western /scenes matches on the same date, are redone).
  if(javOf(file.name)?v.result.scene?.site!=='jav'||v.result.scene.ver!==4:v.result.scene?.site==='jav')return null;
  // "unsupported" saved before this browser had a ThePornDB key (or while it failed) is looked up again.
  if(v.result.status==='unsupported'&&tpdbKey()&&parseGeneric(file.name).label)return null;
  // A miss (none/ambiguous) is only trusted for 10 minutes, so one bad lookup cannot leave a card without a cover for a day.
  const ttl=v.result.status==='matched'?30*864e5:6e5;return Date.now()-v.t<ttl?v.result:null;}
function applyScene(item,scene){if(scene.site!=='jav'&&scene.site!=='manual'){const c=castFor(item.driveItem);if(c)scene={...scene,performers:c};}item._meta=null;item.scene=scene;item.title=scene.title;const local=localArt(item.driveItem);
  item.altPosters=local?[localArtFull(item.driveItem),scene.poster].filter(u=>u&&u!==local):[];item.poster=local||scene.poster||item.fallback.poster;item.posterKind='official';
  item.subtitle=[scene.label,scene.date,scene.performers.slice(0,2).join(', ')].filter(Boolean).join(' · ');}
// Only for a tie the listing could not break. The share link's download.aspx is throttled per file (HTTP 429 for
// about an hour after a whole-file request), which would also block playing that video, so probe only through the
// signed-in owner's Graph URL; without it the tie stays unresolved.
async function mediaDuration(file){if(!signedIn())return 0;
  const url=await ownerUrl(file);if(!url)return 0;
  return new Promise(resolve=>{const v=document.createElement('video');v.preload='metadata';v.muted=true;
    const done=d=>{clearTimeout(t);v.removeAttribute('src');v.load();resolve(d);};
    const t=setTimeout(()=>done(0),15000);v.onloadedmetadata=()=>done(Number.isFinite(v.duration)?v.duration:0);v.onerror=()=>done(0);v.src=url;});}
async function matchOne(item){
  const file=item.driveItem;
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
  item.match=result;
  if(result.status==='matched')applyScene(item,result.scene);
}
// Japanese cards: write performer names given-name first like the rest of the library ("Hatano Yui" -> "Yui Hatano"
// when that order is already known), and move a known performer name off the end of a title onto the performer line.
export function tidyJavNames(){
  const key=n=>norm(n),known=new Map();
  for(const e of S.entries)for(const p of e.scene?.performers||[])if(e.scene.site!=='jav'||p.split(' ').length===2)known.set(key(p),p);
  const order=new Map();for(const e of S.entries)for(const p of (e.scene?.performers||[]).map(performerName))order.set(key(p),(order.get(key(p))||0)+1);
  // A settled spelling (e.g. 清野咲 -> "Saki Seino") wins over its reversed form ("Seino Saki"), whatever the counts.
  const pick=n=>{const p=performerName(n),w=p.trim().split(/\s+/);if(w.length!==2)return p;const r=`${w[1]} ${w[0]}`;
    if(settledNames.has(r))return r;if(settledNames.has(p))return p;return (order.get(key(r))||0)>(order.get(key(p))||0)?r:p;};
  for(const e of S.entries){const s=e.scene;if(s?.site!=='jav')continue;
    s.performers=[...new Set(s.performers.map(pick))];
    if(!s.performers.length)for(const p of order.keys()){const name=[...known.values()].find(n=>key(n)===p);if(!name)continue;
      for(const v of [name,name.split(' ').reverse().join(' ')]){if(norm(s.title).endsWith(key(v))&&norm(s.title)!==key(v)){
        s.title=s.title.replace(new RegExp(`[\\s.:-]*${v.split(' ').join('[\\s.]+')}\\s*$`,'i'),'').trim();s.performers=[pick(name)];break;}}
      if(s.performers.length)break;}
    applyScene(e,s);}
}
async function enrich(){
  const todo=S.entries.filter(e=>!e.cached&&(javOf(e.driveItem.name)||parseFilename(e.driveItem.name).site||(tpdbKey()&&parseGeneric(e.driveItem.name).label)));
  const update=()=>scheduleRender();
  update();const queue=[...todo];
  await Promise.all(Array.from({length:6},async()=>{for(let item;(item=queue.shift());){
    try{await matchOne(item);}catch(e){debug('match',item.driveItem?.name,e);}update();}}));
  render();
}
// Open the library from the signed-in owner's OneDrive (no password, no share link). Throws {signIn:true}
// when Microsoft needs the user to sign in again.
export async function openLibrary(){
  S.source=SOURCE;
  const metadata=[];
  const build=()=>{S.entries=S.driveItems.filter(file=>isReadyVideo(file)&&!S.deleted.has(file.id)).map(file=>{
    const match=metadataFor(file.name,metadata);
    const item={id:file.id,title:match?.title||titleFromFile(file.name),subtitle:match?.subtitle||'',
      poster:match?.poster||thumbnail(file),posterType:match?.posterType||'',posterKind:match?.poster?'encrypted':'onedrive',driveItem:file,
      fallback:{title:match?.title||titleFromFile(file.name),subtitle:match?.subtitle||'',poster:match?.poster||thumbnail(file)}};
    if(!S.metadataConnected){const hit=cachedMatch(file);if(hit){item.match=hit;item.cached=true;if(hit.status==='matched')applyScene(item,hit.scene);}}
    return item;
  });$('unlock').hidden=true;inApp(true);render();};
  // Signed in: show the last listing right away (without its expiring download URLs), then refresh from OneDrive.
  // Also right after a sign-in from the sign-in screen: before 2026-12-24 the room stayed dark on "Signing in…" for
  // 7-8 s while Graph listed every folder, although the listing was already saved here.
  const saved=store.get(LIST);
  if(signedIn()){
    if(saved?.link===S.source&&Array.isArray(saved.items)&&saved.items.length&&!S.driveItems.length){S.driveItems=saved.items;S.artIds=rekeyArt(saved.artIds,saved.items);build();}
    else if(S.driveItems.length&&!$('unlock').hidden)build();}
  const shownCached=!!(saved?.link===S.source&&S.entries.length);
  S.listing=listLibrary();
  try{S.driveItems=await S.listing;coverFiles=S.driveItems.coverUrls||{};S.artFiles=S.driveItems.artUrls||{};S.artFull=S.driveItems.artFull||{};S.artIds=S.driveItems.artIds||{};S.subs=S.driveItems.subs||{};S.fresh=new Set(S.driveItems.map(x=>x.id));await Promise.all([loadJavMeta(S.driveItems.metaUrl),loadCast(S.driveItems.castUrl)]);}
  catch(e){if(!shownCached||e?.signIn)throw e;render();return;}
  finally{S.listing=null;}S.lastLoad=Date.now();
  store.set(LIST,{link:S.source,items:S.driveItems.map(({'@content.downloadUrl':_,'@microsoft.graph.downloadUrl':__,...rest})=>rest),artIds:S.artIds});
  build();
  pruneMatchCache(S.driveItems);
  pruneCovers(new Set([...Object.values(S.artIds).map(k=>'art|'+k),...S.driveItems.map(f=>'thumb|'+imageKey(f))]));
  if(S.afterOpen){const f=S.afterOpen;S.afterOpen=null;f();}
  syncFavs();
  if(!S.metadataConnected)enrich();
}
// The sign-in screen: one glass pill that sends the user to Microsoft (silently when Microsoft still knows them).
export function showSignIn(message=''){window.hallway?.clear('sign-in screen: '+message);$('unlock').hidden=false;inApp(false);$('unlockError').textContent=message;setBusy(false);}
// The button while Microsoft is loading: spinner instead of the logo, "Signing in…".
function setBusy(on){const b=$('unlockBtn');b.disabled=on;b.classList.toggle('busy',on);$('unlockLabel').textContent=on?'Signing in…':'Sign in with Microsoft';}
// Desktop: sign in without leaving this page, so the lamps go out here and the library opens here. With a full-page
// redirect a pinned tab sent the Microsoft round trip (and the library with it) to a new tab (seen 2026-12-24).
// First a hidden frame (no window at all); Microsoft's window only when it needs the user. The browser may open that
// window full size over the page (seen 2026-12-24), so it is never the first try once an account is remembered.
// Touch devices keep the redirect: a home-screen app's window opens in the browser, which has its own storage.
const onPageSignIn=()=>matchMedia('(pointer: fine)').matches&&!navigator.standalone;
$('unlockForm').addEventListener('submit',e=>{e.preventDefault();$('unlockError').textContent='';
  const onPage=onPageSignIn(),silent=canSignInSilently();
  // No account remembered in this browser yet: Microsoft's window is needed, opened straight from the click (before any
  // await) or the browser blocks it.
  const win=onPage&&!silent?openSignInWindow():null;
  setBusy(true);window.hallway?.begin();sessionStorage.removeItem('pc:ms:retried');
  if(win||(onPage&&silent)){signInOnPage(win);return;}
  // Pop-up blocked, or a touch device: the whole page goes to Microsoft and comes back.
  // No account picker: Microsoft sends the browser straight back when it still knows the account (msauth.mjs).
  signIn(null).catch(()=>{window.hallway?.clear('could not reach Microsoft');setBusy(false);$('unlockError').textContent='Could not reach Microsoft. Try again.';});});
async function signInOnPage(win){
  try{
    if(!win&&!await signInFrame()){
      // Microsoft needs the user (password, consent): its page in a window, usually still within the click's activation.
      win=openSignInWindow();
      if(!win){await signIn(null,{interactive:true});return;} // window blocked: the whole page goes to Microsoft
    }
    if(win)await signInPopup(win,{interactive:true});
  }catch(err){try{win?.close();}catch{}showSignIn(err?.message==='Sign-in window was closed.'?'':(err?.message||'Sign-in failed.'));return;}
  await window.hallway?.finish();
  try{await openLibrary();}catch(err){showSignIn(err?.signIn?'Sign-in did not finish. Try again.':'Could not open the library. Try again.');}
}
// Back from Microsoft's page with the browser's Back button: the page comes back from the cache still "Signing in…".
addEventListener('pageshow',e=>{if(e.persisted)setBusy(false);});
let autoRefreshing=false;
async function refreshVisibleLibrary(){
  if(document.hidden||demo||!S.source||autoRefreshing||S.listing||Date.now()-S.lastLoad<10*60*1000)return;
  autoRefreshing=true;S.lastLoad=Date.now();
  try{await openLibrary();}catch(e){debug('auto refresh',e);if(e?.signIn)showSignIn('Signed out after 2 hours. Sign in again.');}finally{autoRefreshing=false;}
}
document.addEventListener('visibilitychange',refreshVisibleLibrary);
setInterval(refreshVisibleLibrary,10*60*1000);
