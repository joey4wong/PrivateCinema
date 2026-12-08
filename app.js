import {decryptCatalog,decryptImage,decryptWithKey} from './crypto.mjs?v=19';
import {listShare,thumbnail,downloadUrl,durationSeconds} from './onedrive.mjs?v=19';
import {findScene,makeClient,parseFilename,seconds} from './vmg.mjs?v=19';
import {findTpdbScene,makeTpdbClient,parseGeneric,KEY as TPDB_KEY} from './tpdb.mjs?v=19';
import {signIn,finishSignIn,signedIn,deleteItem,restoreItem} from './msauth.mjs?v=21';
const $ = id => document.getElementById(id);
const grid=$('grid'),empty=$('empty'),search=$('search'),overlay=$('overlay'),host=$('playerHost');
let current=null,deleted=new Set(),lastLoad=0,listing=null,entries=[],coverKey=null,posterUrls=[],player=null,loadVersion=0,shareLink='',driveItems=[],metadataConnected=false,matchStatus='';
const catalog=makeClient();
(()=>{const m=location.hash.match(/^#tpdb=([A-Za-z0-9|_-]{20,})$/);if(m){try{localStorage.setItem(TPDB_KEY,JSON.stringify(m[1]));}catch{}history.replaceState(null,'',location.pathname+location.search);}})();
const tpdbKey=()=>{try{return JSON.parse(localStorage.getItem(TPDB_KEY));}catch{return null;}};
const tpdb=makeTpdbClient(tpdbKey);
const demo=new URLSearchParams(location.search).get('demo')==='1';
const sample={id:'demo',title:'Playback demo',subtitle:'Sample video · no personal media',poster:'',video:'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4'};
const allowedUrl=value=>{if(typeof value!=='string'||!value)return '';try{const u=new URL(value,location.href);return ['https:','http:'].includes(u.protocol)?u.href:'';}catch{return '';}};
const norm=value=>String(value||'').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g,'');
function titleFromFile(name){return String(name||'').replace(/\.(mp4|m4v|mkv|mov|webm)$/i,'').replace(/[._]+/g,' ').replace(/\s+/g,' ').trim();}
function metadataFor(filename,metadata){const stem=norm(titleFromFile(filename));
  const matches=metadata.filter(x=>{const code=norm(x.subtitle),title=norm(x.title);return (code.length>=8&&stem.includes(code))||(title.length>=12&&stem.includes(title));});
  return matches.length===1?matches[0]:null;
}
function fallback(){const n=document.createElement('span');n.className='poster-fallback';n.setAttribute('aria-hidden','true');n.textContent='◈';return n;}
function render(){
  const q=search.value.trim().toLocaleLowerCase();const shown=sortItems(entries.filter(x=>matchesQuery(x,q)&&matchesFilter(x)));updateTools();
  for(const url of posterUrls)URL.revokeObjectURL(url);posterUrls=[];grid.replaceChildren();
  for(const item of shown){
    const wrap=document.createElement('div');wrap.className='card-wrap';
    const card=document.createElement('button');card.className='card';card.type='button';card.setAttribute('aria-label',`Play ${item.title}`);
    const poster=document.createElement('div');poster.className='poster';poster.append(fallback());
    if(item.poster&&item.posterKind==='encrypted'&&coverKey){const img=document.createElement('img');img.alt='';img.loading='lazy';
      img.dataset.poster=item.poster;img.dataset.type=item.posterType||'image/jpeg';
      img.onerror=()=>{img.remove();if(!poster.querySelector('.poster-fallback'))poster.append(fallback());};
      poster.replaceChildren(img);observer.observe(img);
    }else if(item.poster){const img=document.createElement('img');img.alt='';img.loading='lazy';img.referrerPolicy='no-referrer';img.src=allowedUrl(item.poster);
      img.onerror=()=>{if(item.posterKind==='official'&&item.fallback.poster&&img.src!==allowedUrl(item.fallback.poster)){img.src=allowedUrl(item.fallback.poster);return;}img.remove();if(!poster.querySelector('.poster-fallback'))poster.append(fallback());};poster.replaceChildren(img);}
    const title=document.createElement('div');title.className='card-title';title.textContent=item.title;
    card.append(poster,title);card.addEventListener('click',()=>play(item));wrap.append(card,metaLine(item));
    if(item.driveItem){const del=document.createElement('button');del.type='button';del.className='card-del';del.title='Delete from OneDrive';del.setAttribute('aria-label',`Delete ${item.title}`);del.innerHTML=TRASH;
      const born=performance.now();del.addEventListener('click',e=>{e.stopPropagation();if(performance.now()-born<700)return;removeVideo(item,wrap);});wrap.append(del);}
    grid.append(wrap);
  }
  empty.hidden=shown.length>0;empty.querySelector('h2').textContent=q||filter?'No results':'No videos';
  empty.querySelector('p').textContent='';
}
const observer=new IntersectionObserver(async records=>{
  for(const record of records){if(!record.isIntersecting)continue;const img=record.target;observer.unobserve(img);
    try{const ref=img.dataset.poster;if(!/^covers\/\d{6}\.bin$/.test(ref))throw new Error('Invalid cover path');
      const response=await fetch(`./private/${ref}`,{cache:'no-store'});if(!response.ok)throw new Error('Cover unavailable');
      const bytes=await decryptImage(new Uint8Array(await response.arrayBuffer()),coverKey);
      if(!img.isConnected)return;const url=URL.createObjectURL(new Blob([bytes],{type:img.dataset.type}));posterUrls.push(url);img.src=url;
    }catch{const parent=img.parentElement;img.remove();if(parent&&!parent.querySelector('.poster-fallback'))parent.append(fallback());}
  }
},{rootMargin:'300px'});
function message(text){host.replaceChildren();const n=document.createElement('div');n.className='player-message';n.textContent=text;host.append(n);}
async function play(item){
  const version=++loadVersion;current=item;$('delNow').hidden=!item.driveItem;$('playerTitle').textContent=item.title;overlay.hidden=false;document.body.style.overflow='hidden';$('close').focus();
  let file=item.driveItem;
  if(file&&!downloadUrl(file)){message('Loading player…');try{if(listing)await listing;else{driveItems=await listShare(shareLink);lastLoad=Date.now();}}catch{}
    if(version!==loadVersion)return;file=driveItems.find(x=>x.id===file.id)||file;}
  const url=file?downloadUrl(file):allowedUrl(item.video);if(!url){message('Video source not connected yet.');return;}
  message('Loading player…');
  // Let the browser request OneDrive's preauthenticated URL directly. The custom
  // Range adapter can stall at 00:00 even when the same URL plays natively.
  if(file){
    const el=document.createElement('video');el.controls=true;el.playsInline=true;el.preload='metadata';
    let refreshed=false;
    el.addEventListener('error',async()=>{
      if(version!==loadVersion)return;
      if(refreshed){message('Could not play this video. Its format or OneDrive link may be unavailable.');return;}
      refreshed=true;const position=el.currentTime;
      try{
        driveItems=await listShare(shareLink);lastLoad=Date.now();
        const fresh=driveItems.find(x=>x.id===file.id),newUrl=fresh&&downloadUrl(fresh);
        if(!newUrl||version!==loadVersion)throw new Error('Video URL unavailable');
        el.src=newUrl;
        if(position>0)el.addEventListener('loadedmetadata',()=>{el.currentTime=position;},{once:true});
        el.play().catch(()=>{});
      }catch{if(version===loadVersion)message('Could not refresh this video from OneDrive.');}
    });
    el.src=url;host.replaceChildren(el);player=el;showPip(el);el.play().catch(()=>{});return;
  }
  try{
    await Promise.race([import('./vendor/movi-player/0.4.1/element.js'),new Promise((_,reject)=>setTimeout(()=>reject(new Error('Player timeout')),12000))]);
    await customElements.whenDefined('movi-player');if(version!==loadVersion)return;
    const el=document.createElement('movi-player');el.setAttribute('controls','');el.setAttribute('fallback','native');el.setAttribute('playsinline','');
    host.replaceChildren(el);player=el;
    el.src=url;
    el.play().catch(()=>{});
  }catch{
    if(version!==loadVersion)return;
    const el=document.createElement('video');el.controls=true;el.playsInline=true;el.preload='metadata';el.src=url;
    el.addEventListener('error',()=>message('Could not play this format or load this video.'));host.replaceChildren(el);player=el;el.play().catch(()=>{});
  }
}
// ---- Official covers (Vixen Media Group catalog, same approach as Peach) ----
const CHOICE='pc:vmg:choice:',CACHE='pc:vmg:cache:v2:',LIST='pc:list:v1';
// Matches persist across visits (localStorage). Key includes id, size and name, so renames re-match.
// Matched results keep 30 days; unmatched/ambiguous ones 1 day so new catalog entries get picked up.
const matchKey=file=>CACHE+file.id+':'+file.size+':'+file.name;
function cachedMatch(file){const v=store.get(matchKey(file));if(!v?.result||!v.t)return null;
  const ttl=v.result.status==='matched'?30*864e5:864e5;return Date.now()-v.t<ttl?v.result:null;}
function applyScene(item,scene){item.scene=scene;item.title=scene.title;item.poster=scene.poster||item.fallback.poster;item.posterKind='official';
  item.subtitle=[scene.label,scene.date,scene.performers.slice(0,2).join(', ')].filter(Boolean).join(' · ');}
function resetScene(item){item.scene=null;item.title=item.fallback.title;item.subtitle=item.fallback.subtitle;item.poster=item.fallback.poster;item.posterKind='onedrive';}
const store={get(k,s=localStorage){try{return JSON.parse(s.getItem(k));}catch{return null;}},set(k,v,s=localStorage){try{s.setItem(k,JSON.stringify(v));}catch{}},del(k){try{localStorage.removeItem(k);}catch{}}};
function mediaDuration(file){const url=downloadUrl(file);if(!url)return Promise.resolve(0);
  return new Promise(resolve=>{const v=document.createElement('video');v.preload='metadata';v.muted=true;
    const done=d=>{clearTimeout(t);v.removeAttribute('src');v.load();resolve(d);};
    const t=setTimeout(()=>done(0),15000);v.onloadedmetadata=()=>done(Number.isFinite(v.duration)?v.duration:0);v.onerror=()=>done(0);v.src=url;});}
async function matchOne(item){
  const file=item.driveItem,choice=null;
  let result=cachedMatch(file);
  if(!result){
    result=await findScene(file.name,catalog,{durationSec:durationSeconds(file)});
    if(result.status==='unsupported'&&tpdbKey())result=await findTpdbScene(file.name,tpdb);
    if(result.status==='ambiguous'&&!durationSeconds(file)){const d=await mediaDuration(file);if(d)result=await findScene(file.name,catalog,{durationSec:d});}
    store.set(matchKey(file),{t:Date.now(),result});
  }
  item.match=result;item.manual=false;
  if(choice?.slug){const picked=result.candidates?.find(c=>c.slug===choice.slug)||(result.scene?.slug===choice.slug?result.scene:null)||await catalog.scene(choice.site,choice.slug).catch(()=>null);
    if(picked){applyScene(item,picked);item.manual=true;if(!result.candidates?.length&&result.scene)item.match={...result,candidates:[result.scene]};return;}}
  if(result.status==='matched')applyScene(item,result.scene);
}
async function enrich(){
  const todo=entries.filter(e=>!e.cached&&(parseFilename(e.driveItem.name).site||(tpdbKey()&&parseGeneric(e.driveItem.name).label)));let done=0,failed=0;
  const update=()=>{const ok=entries.filter(e=>e.scene).length,need=entries.filter(e=>e.match?.status==='ambiguous'&&!e.scene).length;
    matchStatus=done<todo.length?`Matching ${done}/${todo.length}`:[need?`${need} to choose`:'',failed?`${failed} failed`:''].filter(Boolean).join(' · ');render();};
  update();const queue=[...todo];
  await Promise.all(Array.from({length:6},async()=>{for(let item;(item=queue.shift());){
    try{await matchOne(item);}catch{failed++;}done++;update();}}));
}
function openPicker(item){
  const list=$('pickerList');list.replaceChildren();$('pickerTitle').textContent=item.fallback.title;
  for(const c of item.match.candidates){
    const b=document.createElement('button');b.type='button';b.className='pick'+(item.scene?.slug===c.slug?' current':'');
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
function close(){loadVersion++;current=null;$('pip').hidden=true;if(document.pictureInPictureElement)document.exitPictureInPicture().catch(()=>{});if(player){player.pause?.();if(player.tagName==='VIDEO')player.removeAttribute('src');else {player.sourceAdapter=null;player.src=null;}player=null;}host.replaceChildren();overlay.hidden=true;document.body.style.overflow='';}
// Search: a glass magnifier that expands into a field.
const bar=$('searchbar'),toggle=$('searchToggle');
function setSearch(open){bar.classList.toggle('open',open);toggle.setAttribute('aria-expanded',String(open));search.tabIndex=open?0:-1;if(open)setTimeout(()=>search.focus(),60);}
toggle.addEventListener('click',()=>{const open=bar.classList.contains('open');if(!open)setSearch(true);else if(!search.value)setSearch(false);else search.focus();});
search.addEventListener('blur',()=>{if(!search.value)setTimeout(()=>{if(document.activeElement!==search&&document.activeElement!==toggle)setSearch(false);},120);});
search.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();search.value='';render();setSearch(false);toggle.focus();}});
$('close').addEventListener('click',close);overlay.addEventListener('click',e=>{if(e.target===overlay)close();});
document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;if(!$('picker').hidden)closePicker();else if(!overlay.hidden)close();else if(!sortMenu.hidden){setSortMenu(false);sortToggle.focus();}else if(filter)setFilter(null);});search.addEventListener('input',render);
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
  const build=()=>{entries=driveItems.filter(file=>!deleted.has(file.id)).map(file=>{
    const match=metadataFor(file.name,metadata);
    const item={id:file.id,title:match?.title||titleFromFile(file.name),subtitle:match?.subtitle||'',
      poster:match?.poster||thumbnail(file),posterType:match?.posterType||'',posterKind:match?.poster?'encrypted':'onedrive',driveItem:file,
      fallback:{title:match?.title||titleFromFile(file.name),subtitle:match?.subtitle||'',poster:match?.poster||thumbnail(file)}};
    if(!metadataConnected){const hit=cachedMatch(file);if(hit){item.match=hit;item.cached=true;if(hit.status==='matched')applyScene(item,hit.scene);}}
    return item;
  });$('unlock').hidden=true;$('library').hidden=false;render();};
  // Show the last listing right away (without its expiring download URLs), then refresh from OneDrive.
  const saved=store.get(LIST);
  if(saved?.link===shareLink&&Array.isArray(saved.items)&&saved.items.length&&!driveItems.length){driveItems=saved.items;build();}
  const shownCached=!!(saved?.link===shareLink&&entries.length);
  listing=listShare(shareLink);
  try{driveItems=await listing;}
  catch(e){if(!shownCached)throw e;matchStatus='Offline copy';render();return {connection:{salt:connEnv.salt,key:connection.key},catalog:catKey};}
  finally{listing=null;}lastLoad=Date.now();
  store.set(LIST,{link:shareLink,items:driveItems.map(({'@content.downloadUrl':_,...rest})=>rest)});
  build();
  if(afterOpen){const f=afterOpen;afterOpen=null;f();}
  if(!metadataConnected)enrich();
  return {connection:{salt:connEnv.salt,key:connection.key},catalog:catKey};
}
$('unlockForm').addEventListener('submit',async e=>{
  e.preventDefault();const input=$('password');$('unlockError').textContent='';$('unlockBtn').disabled=true;
  try{const keys=await openLibrary({password:input.value});input.value='';await rememberKeys(keys);}
  catch(e){$('unlockError').textContent=e?.name==='OperationError'?'Wrong password.':'Could not open the shared folder. Try again.';}
  finally{$('unlockBtn').disabled=false;}
});
document.addEventListener('visibilitychange',async()=>{if(document.hidden||demo||!shareLink||Date.now()-lastLoad<15000)return;lastLoad=Date.now();try{const keys=await recallKeys();if(keys?.connection)await openLibrary({keys});}catch{}});
// ---- Card meta (performers · label · date), click a name/label to filter, sort ----
const SORT_KEY='pc:sort:v1',SORTS=['released','added','duration','random'];
let filter=null,sortState=(()=>{const v=store.get(SORT_KEY);return v&&SORTS.includes(v.key)&&(v.dir===1||v.dir===-1)?v:{key:'added',dir:-1};})();
const randRank=new Map();
function metaOf(item){const s=item.scene,f=item.driveItem,name=f?.name||'';
  const date=s?.date||(name?(parseFilename(name).date||parseGeneric(name).date):'')||'';
  return {performers:s?.performers||[],label:s?.label||'',date,duration:(f&&durationSeconds(f))||seconds(s?.runLength)||0,added:Date.parse(f?.createdDateTime||'')||0};}
function matchesQuery(item,q){if(!q)return true;const m=metaOf(item);
  return [item.title,item.subtitle,m.label,...m.performers].filter(Boolean).join(' ').toLocaleLowerCase().includes(q);}
function matchesFilter(item){if(!filter)return true;const m=metaOf(item),v=norm(filter.value);
  return filter.type==='label'?norm(m.label)===v:m.performers.some(p=>norm(p)===v);}
function sortItems(list){const {key,dir}=sortState,index=new Map(entries.map((x,i)=>[x,i]));
  if(key==='random'){for(const x of list)if(!randRank.has(x.id))randRank.set(x.id,Math.random());return [...list].sort((a,b)=>randRank.get(a.id)-randRank.get(b.id));}
  const val=x=>{const m=metaOf(x);return key==='released'?(m.date?Date.parse(m.date+'T00:00:00Z')||0:0):key==='duration'?m.duration:m.added;};
  return [...list].sort((a,b)=>{const x=val(a),y=val(b);if(!x!==!y)return x?-1:1;return (x-y)*dir||index.get(a)-index.get(b);});}
function metaLine(item){const m=metaOf(item),line=document.createElement('div');line.className='card-meta';
  const link=(type,value)=>{const b=document.createElement('button');b.type='button';b.className='meta-link'+(filter&&filter.type===type&&norm(filter.value)===norm(value)?' on':'');
    b.textContent=value;b.title=value;b.addEventListener('click',e=>{e.stopPropagation();setFilter(filter&&filter.type===type&&norm(filter.value)===norm(value)?null:{type,value});});return b;};
  const parts=[...m.performers.slice(0,2).map(p=>link('performer',p))];if(m.label)parts.push(link('label',m.label));
  if(m.date){const d=document.createElement('span');d.className='meta-date';d.textContent=m.date;parts.push(d);}
  parts.forEach((p,i)=>{if(i){const s=document.createElement('span');s.className='sep';s.textContent='·';line.append(s);}line.append(p);});return line;}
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
function flash(text){host.querySelector('.seek-flash')?.remove();const n=document.createElement('div');n.className='seek-flash';n.textContent=text;host.append(n);n.addEventListener('animationend',()=>n.remove());}
document.addEventListener('keydown',e=>{
  if(overlay.hidden||!player||player.tagName!=='VIDEO'||e.defaultPrevented||e.metaKey||e.ctrlKey||e.altKey||e.isComposing)return;
  const t=e.target;if(t instanceof HTMLInputElement||t instanceof HTMLTextAreaElement||t?.isContentEditable)return;
  const space=e.key===' '||e.code==='Space',step=e.key==='ArrowRight'?10:e.key==='ArrowLeft'?-10:0;if(!space&&!step)return;
  e.preventDefault();if(t instanceof HTMLButtonElement)t.blur();const v=player;
  if(space){if(!e.repeat)v.paused?v.play().catch(()=>{}):v.pause();return;}
  const end=Number.isFinite(v.duration)?v.duration:Infinity;v.currentTime=Math.max(0,Math.min(end,(v.currentTime||0)+step));flash(step>0?'+10s':'−10s');});
async function init(){let pending=null;
  try{const done=await finishSignIn();pending=done?.pending||null;}catch(e){toast(e?.message||'Sign-in failed.');}
  if(pending)afterOpen=()=>{const item=entries.find(x=>x.driveItem?.id===pending.id);if(item)removeVideo(item);else toast('That video is no longer in the library.');};
  if(demo){entries=[sample];$('library').hidden=false;render();return;}
  try{const response=await fetch('./private/connection.enc.json',{method:'HEAD',cache:'no-store'});
    if(response.ok){
      const keys=await recallKeys();
      if(keys?.connection){try{await openLibrary({keys});return;}catch(e){if(e?.name==='OperationError'||e?.message==='Key changed')await forgetKeys();}}
      $('unlock').hidden=false;$('library').hidden=true;return;}
  }catch{}
  $('library').hidden=false;render();
}
// ---- Delete: moves the file to the OneDrive recycle bin (no confirmation). ----
const TRASH='<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
let afterOpen=null;
function toast(text,action){let n=document.getElementById('toast');if(!n){n=document.createElement('div');n.id='toast';n.className='toast';n.setAttribute('role','status');document.body.append(n);}
  const label=document.createElement('span');label.textContent=text;n.replaceChildren(label);
  if(action){const b=document.createElement('button');b.type='button';b.textContent=action.label;b.addEventListener('click',()=>{n.classList.remove('show');action.run();});n.append(b);}n.classList.remove('show');void n.offsetWidth;n.classList.add('show');clearTimeout(toast.t);toast.t=setTimeout(()=>n.classList.remove('show'),action?6000:3200);}
async function removeVideo(item,wrap){
  const file=item.driveItem;if(!file||deleted.has(file.id))return;
  const driveId=file.parentReference?.driveId||String(file.id).split('!')[0];
  if(!signedIn()){signIn({id:file.id});return;}
  deleted.add(file.id);if(current===item)close();
  const finish=()=>{entries=entries.filter(x=>x!==item);driveItems=driveItems.filter(x=>x.id!==file.id);
    const saved=store.get(LIST);if(saved?.items)store.set(LIST,{...saved,items:saved.items.filter(x=>x.id!==file.id)});render();};
  if(wrap){wrap.classList.add('removing');setTimeout(finish,260);}else finish();
  const putBack=()=>{deleted.delete(file.id);
    if(!entries.includes(item)){entries.push(item);if(!driveItems.some(x=>x.id===file.id))driveItems.push(file);const saved=store.get(LIST);if(saved?.items&&!saved.items.some(x=>x.id===file.id))store.set(LIST,{...saved,items:[...saved.items,(({'@content.downloadUrl':_,...rest})=>rest)(file)]});}
    render();};
  try{await deleteItem(driveId,file.id);
    toast(`Deleted “${item.title}”`,{label:'Undo',run:async()=>{try{await restoreItem(driveId,file.id);putBack();toast(`Restored “${item.title}”`);}catch{toast('Could not undo. Restore it from the OneDrive recycle bin.');}}});}
  catch(e){putBack();
    if(e?.status===401){signIn({id:file.id});return;}
    toast(e?.status===403?'This Microsoft account cannot delete files in this folder.':'Could not delete. Try again.');}
}
$('delNow').addEventListener('click',()=>{if(current)removeVideo(current);});
init();
