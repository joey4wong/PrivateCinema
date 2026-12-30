// Microsoft sign-in (PKCE, personal accounts): the library is read, played and edited as the signed-in owner
// (onedrive.mjs, deletes below). There is no share link. Tokens stay in this browser's localStorage.
// The "Ponflux" app registration (joey6wong@outlook.com's Default Directory, personal accounts only), shared with the
// Ponflux tvOS app. Until 2026-12-23 the site borrowed the StarAtlas registration, so Microsoft said "signed in to StarAtlas".
const CLIENT_ID='738cda52-9918-4fb7-9415-761c57ace5cc';
const AUTH='https://login.microsoftonline.com/consumers/oauth2/v2.0';
const SCOPES='Files.ReadWrite offline_access openid profile';
// v2: tokens issued to the Ponflux registration; the old key held StarAtlas tokens and is dropped once.
const TOKENS='pc:ms:tokens2',PKCE='pc:ms:pkce',PENDING='pc:ms:pending';
const REDIRECT=()=>location.origin+location.pathname;
try{localStorage.removeItem('pc:ms:tokens');}catch{}
const b64url=bytes=>{let s='';for(const b of bytes)s+=String.fromCharCode(b);return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');};
const load=k=>{try{return JSON.parse(localStorage.getItem(k));}catch{return null;}};

// Microsoft's browser refresh token lasts 24 hours, but this site ends a sign-in after 2 hours anyway (SESSION_MS).
// The Sign in button asks Microsoft for the account used last time without showing its account picker (prompt=none +
// login_hint): when Microsoft still knows the user it sends the browser straight back. Only if Microsoft needs the user
// (signed out of Microsoft, password, consent) does it fall back to Microsoft's own page. The picker is skipped on
// purpose: on 2026-12-23 choosing the account there failed the first time ("server_error: The contextID supplied in
// the request did not have a matching cookie") and worked only on a second try.
const HINT='pc:ms:hint',RETRIED='pc:ms:retried';
export async function signIn(pending,{interactive=false}={}){
  const verifier=b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge=b64url(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
  const state=b64url(crypto.getRandomValues(new Uint8Array(16)));
  const hint=localStorage.getItem(HINT)||'';const silent=!interactive&&!!hint;
  sessionStorage.setItem(PKCE,JSON.stringify({verifier,state,silent}));
  if(pending)sessionStorage.setItem(PENDING,JSON.stringify(pending));else sessionStorage.removeItem(PENDING);
  const q=new URLSearchParams({client_id:CLIENT_ID,response_type:'code',redirect_uri:REDIRECT(),scope:SCOPES,
    code_challenge:challenge,code_challenge_method:'S256',state,prompt:silent?'none':'select_account'});
  if(hint)q.set('login_hint',hint);
  location.assign(`${AUTH}/authorize?${q}`);
}
async function tokenRequest(params){
  const r=await fetch(`${AUTH}/token`,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams({client_id:CLIENT_ID,scope:SCOPES,...params})});
  const j=await r.json().catch(()=>({}));
  if(!r.ok||!j.access_token)throw new Error(j.error_description?.split('\n')[0]||`Sign-in failed (HTTP ${r.status})`);
  const prev=load(TOKENS);
  const t={access:j.access_token,refresh:j.refresh_token,scope:j.scope||'',exp:Date.now()+(j.expires_in-120)*1000,
    at:params.grant_type==='authorization_code'?Date.now():(prev?.at||0)};
  try{const c=JSON.parse(atob(j.id_token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));const u=c.preferred_username||c.email;if(u)localStorage.setItem(HINT,u);}catch{}
  localStorage.setItem(TOKENS,JSON.stringify(t));return t.access;
}
// Call on load. Returns {pending} after a sign-in redirect, null otherwise.
export async function finishSignIn(){
  const q=new URLSearchParams(location.search);
  if(!q.has('code')&&!q.has('error'))return null;
  const popup=load(POPUP);
  if(popup&&popup.state===q.get('state'))return finishPopup(q,popup);
  history.replaceState(null,'',REDIRECT());
  const pkce=JSON.parse(sessionStorage.getItem(PKCE)||'null');
  const pending=JSON.parse(sessionStorage.getItem(PENDING)||'null');
  sessionStorage.removeItem(PKCE);sessionStorage.removeItem(PENDING);
  // Microsoft's own hiccups (server_error, a lost session cookie, a lost PKCE state): try once more by itself,
  // so the user never has to press Sign in twice. A cancel (access_denied) is not retried.
  const retry=async()=>{if(sessionStorage.getItem(RETRIED))return false;sessionStorage.setItem(RETRIED,'1');await signIn(pending);return true;};
  if(q.has('error')){
    // Silent sign-in needs the user (no Microsoft session, consent, etc.): show Microsoft's page instead.
    if(pkce?.silent&&/interaction_required|login_required|consent_required|account_selection_required/.test(q.get('error'))){
      await signIn(pending,{interactive:true});return {redirecting:true};}
    if(/server_error|temporarily_unavailable/.test(q.get('error'))&&await retry())return {redirecting:true};
    sessionStorage.removeItem(RETRIED);
    throw new Error(q.get('error_description')?.split('\n')[0]||'Sign-in was cancelled.');}
  if(!pkce||pkce.state!==q.get('state')){if(await retry())return {redirecting:true};sessionStorage.removeItem(RETRIED);throw new Error('Sign-in was interrupted. Try again.');}
  await tokenRequest({grant_type:'authorization_code',code:q.get('code'),redirect_uri:REDIRECT(),code_verifier:pkce.verifier});
  sessionStorage.removeItem(RETRIED);
  return {pending};
}
let refreshing=null;
// A sign-in lasts 2 hours (the owner's choice), counted from the last Microsoft sign-in, not from token refreshes.
// After that the tokens are dropped and the site asks for a sign-in again.
export const SESSION_MS=2*3600*1000;
const sessionOver=t=>!t?.at||Date.now()-t.at>SESSION_MS;
export async function accessToken(){
  const t=load(TOKENS);if(!t?.access)return null;
  if(sessionOver(t)){localStorage.removeItem(TOKENS);return null;}
  if(t.exp>Date.now())return t.access;
  if(!t.refresh){localStorage.removeItem(TOKENS);return null;}
  refreshing||=tokenRequest({grant_type:'refresh_token',refresh_token:t.refresh})
    .catch(()=>{localStorage.removeItem(TOKENS);return null;}).finally(()=>{refreshing=null;});
  return refreshing;
}
export const signedIn=()=>{const t=load(TOKENS);return !!t?.access&&!sessionOver(t);};
// The anonymous share link's download.aspx URL is throttled per file by OneDrive: whole-file requests
// (Range: bytes=0-, what <video> sends first) get HTTP 429 for about an hour (seen 2026-12-14 on 28 of 64 files).
// When the owner is signed in, Graph's own download URL is not affected, so playback uses it first.
export async function ownerDownloadUrl(driveId,itemId,{timeout=6000}={}){
  if(!load(TOKENS)?.access)return null;
  try{const tok=await accessToken();if(!tok)return null;const ctl=new AbortController();const tm=setTimeout(()=>ctl.abort(),timeout);
    const r=await fetch(`${GRAPH}/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(itemId)}?select=id,@microsoft.graph.downloadUrl`,{headers:{Authorization:'Bearer '+tok},signal:ctl.signal}).finally(()=>clearTimeout(tm));
    if(!r.ok)return null;return (await r.json())['@microsoft.graph.downloadUrl']||null;}catch{return null;}
}
export function signOut({forgetAccount=false}={}){localStorage.removeItem(TOKENS);if(forgetAccount)localStorage.removeItem(HINT);}

// ---- Sign-in in a small pop-up window: the page stays where it is, the window closes itself. ----
// Only when the hidden-frame sign-in below cannot do it (Microsoft needs the user, or no account remembered yet).
// The browser may open it as a full-size window, so it is the fallback, not the first try.
// The window has to be opened straight from the click (browsers block pop-ups opened later),
// so callers check needsSignIn() synchronously and open the window before any await.
const POPUP='pc:ms:popup',POPUP_RESULT='pc:ms:popup-result';
// True when deleting would hit Microsoft's sign-in: no tokens, or the 2-hour sign-in has run out.
export function needsSignIn(){const t=load(TOKENS);if(!t?.access||sessionOver(t))return true;if(t.exp>Date.now()+60000)return false;
  return !t.refresh;}
export function openSignInWindow(){const w=480,h=640,x=Math.max(0,(screenX||0)+((outerWidth||w)-w)/2),y=Math.max(0,(screenY||0)+((outerHeight||h)-h)/2);
  try{return window.open('about:blank','pc-signin',`popup,width=${w},height=${h},left=${Math.round(x)},top=${Math.round(y)}`);}catch{return null;}}
async function popupUrl(group,interactive,retried=false){
  const verifier=b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge=b64url(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
  const state=b64url(crypto.getRandomValues(new Uint8Array(16)));
  const hint=localStorage.getItem(HINT)||'';const silent=!interactive&&!!hint;
  localStorage.setItem(POPUP,JSON.stringify({verifier,state,silent,group,interactive,retried}));
  const q=new URLSearchParams({client_id:CLIENT_ID,response_type:'code',redirect_uri:REDIRECT(),scope:SCOPES,
    code_challenge:challenge,code_challenge_method:'S256',state,prompt:silent?'none':'select_account'});
  if(hint&&!interactive)q.set('login_hint',hint);
  return `${AUTH}/authorize?${q}`;
}
// Silent sign-in in a hidden frame: no window, no page change. Works while Microsoft still knows the account and lets
// its sign-in cookies be used inside a frame (tested 2026-12-24 in the owner's browser: tokens in 1.5 s). Resolves true
// once fresh tokens are stored, false when Microsoft needs the user or nothing came back in time.
export const canSignInSilently=()=>!!localStorage.getItem(HINT);
export async function signInFrame({timeout=8000}={}){
  if(!canSignInSilently())return false;
  const group=b64url(crypto.getRandomValues(new Uint8Array(12)));localStorage.removeItem(POPUP_RESULT);
  const f=document.createElement('iframe');f.setAttribute('aria-hidden','true');f.tabIndex=-1;
  f.style.cssText='position:fixed;left:-10px;top:-10px;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
  f.src=await popupUrl(group,false);document.body.append(f);
  return new Promise(resolve=>{let over=false;
    const finish=ok=>{if(over)return;over=true;clearInterval(iv);clearTimeout(limit);removeEventListener('storage',onStore);f.remove();resolve(ok);};
    const check=()=>{const r=load(POPUP_RESULT);if(!r||r.group!==group)return;localStorage.removeItem(POPUP_RESULT);finish(!!r.ok);};
    const onStore=e=>{if(e.key===POPUP_RESULT)check();};addEventListener('storage',onStore);
    const iv=setInterval(check,150);const limit=setTimeout(()=>finish(false),timeout);});
}
// Resolves once the pop-up has stored fresh tokens; rejects (cancelled:true) if the user closes it.
export async function signInPopup(win,{interactive=false}={}){
  const group=b64url(crypto.getRandomValues(new Uint8Array(12)));localStorage.removeItem(POPUP_RESULT);
  win.location.href=await popupUrl(group,interactive);
  return new Promise((resolve,reject)=>{let over=false,closedFor=0;
    const finish=(ok,err)=>{if(over)return;over=true;clearInterval(iv);clearTimeout(limit);removeEventListener('storage',onStore);ok?resolve():reject(err);};
    const check=()=>{const r=load(POPUP_RESULT);if(!r||r.group!==group)return false;localStorage.removeItem(POPUP_RESULT);
      r.ok?finish(true):finish(false,new Error(r.error||'Sign-in failed.'));return true;};
    const onStore=e=>{if(e.key===POPUP_RESULT)check();};addEventListener('storage',onStore);
    const iv=setInterval(()=>{if(check())return;let closed=false;try{closed=win.closed;}catch{}
      if(closed){if(++closedFor>=6)finish(false,Object.assign(new Error('Sign-in window was closed.'),{cancelled:true}));}else closedFor=0;},500);
    const limit=setTimeout(()=>finish(false,Object.assign(new Error('Sign-in timed out.'),{cancelled:true})),5*60*1000);});
}
// Runs inside the pop-up (or the hidden frame) after Microsoft sends it back here: exchange the code, report, close.
async function finishPopup(q,popup){
  let framed=false;try{framed=window.top!==window;}catch{framed=true;}
  history.replaceState(null,'',REDIRECT());localStorage.removeItem(POPUP);
  const report=r=>localStorage.setItem(POPUP_RESULT,JSON.stringify({group:popup.group,...r}));
  try{
    if(q.has('error')){
      if(popup.silent&&/interaction_required|login_required|consent_required|account_selection_required/.test(q.get('error'))){
        // Microsoft's own page refuses to be shown in a frame: the page that started this opens a window instead.
        if(framed)throw new Error('Microsoft needs you to sign in.');
        location.assign(await popupUrl(popup.group,true,popup.retried));return {popup:true,redirecting:true};}
      // Microsoft's own hiccups (server_error): try once more inside the pop-up, as the full-page sign-in does.
      if(!popup.retried&&/server_error|temporarily_unavailable/.test(q.get('error'))){
        location.assign(await popupUrl(popup.group,!!popup.interactive,true));return {popup:true,redirecting:true};}
      throw new Error(q.get('error_description')?.split('\n')[0]||'Sign-in was cancelled.');}
    await tokenRequest({grant_type:'authorization_code',code:q.get('code'),redirect_uri:REDIRECT(),code_verifier:popup.verifier});
    report({ok:true});
  }catch(e){report({ok:false,error:e?.message||'Sign-in failed.'});}
  if(!framed)setTimeout(()=>window.close(),150);return {popup:true};
}

// ---- Companion files: Name.nfo, Name.jpg, Name-fanart.jpg (and subtitles) next to Name.mp4, its
// .cinema-meta.json entry, and its cover in .covers. Removed together with the video, restored by Undo. ----
const GRAPH='https://graph.microsoft.com/v1.0';
async function g(url,opts={}){const tok=await accessToken();if(!tok)throw Object.assign(new Error('Not signed in'),{status:401});
  return fetch(url,{...opts,headers:{Authorization:'Bearer '+tok,...(opts.headers||{})}});}
async function children(driveId,folderId){const out=[];let url=`${GRAPH}/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(folderId)}/children?$top=999&$select=id,name,eTag,file,folder`;
  while(url){const r=await g(url);if(!r.ok)throw new Error(`List failed (HTTP ${r.status})`);const j=await r.json();out.push(...(j.value||[]));url=j['@odata.nextLink']||'';}return out;}
// "Name-fanart.jpg" -> "Name", "Name.en.srt" -> "Name", "Name.nfo" -> "Name".
export const companionStem=name=>{const n=String(name||'');const sub=/(\.[a-z]{2,3}(-[a-z]{2,4})?)?\.(srt|ass|ssa|vtt|sub|idx)$/i;
  return sub.test(n)?n.replace(sub,''):n.replace(/(-(fanart|poster|thumb|landscape|banner|clearlogo|clearart|disc))?\.[^.]+$/i,'');};
async function editMeta(driveId,metaId,edit){
  for(let i=0;i<2;i++){const r=await g(`${GRAPH}/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(metaId)}?$select=eTag`);if(!r.ok)return false;const {eTag}=await r.json();
    const c=await g(`${GRAPH}/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(metaId)}/content`);if(!c.ok)return false;const meta=await c.json();
    if(!edit(meta))return false;
    const p=await g(`${GRAPH}/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(metaId)}/content`,{method:'PUT',headers:{'Content-Type':'application/json','If-Match':eTag},body:JSON.stringify(meta,null,2)});
    if(p.ok)return true;if(p.status!==412)return false;}
  return false;}
export async function deleteCompanions(driveId,file,isVideo){
  const done={files:[],meta:null};const parent=file.parentReference?.id;if(!parent)return done;
  const stem=String(file.name).replace(/\.[^.]+$/,'');const kids=await children(driveId,parent);
  const targets=kids.filter(k=>k.file&&k.id!==file.id&&!isVideo(k.name)&&!k.name.startsWith('.')&&companionStem(k.name)===stem);
  const metaFile=kids.find(k=>k.file&&k.name==='.cinema-meta.json');let entry=null;
  if(metaFile){await editMeta(driveId,metaFile.id,meta=>{entry=meta?.items?.[file.id]||null;if(!entry)return false;delete meta.items[file.id];
      // Its cover in .covers goes too, unless another entry still uses the same image.
      if(entry.coverFile&&!Object.values(meta.items).some(v=>v?.coverFile===entry.coverFile))done.coverName=entry.coverFile;return true;})
    &&(done.meta={metaId:metaFile.id,id:file.id,entry});}
  if(done.coverName){const covers=kids.find(k=>k.folder&&k.name==='.covers');
    if(covers){const c=(await children(driveId,covers.id)).find(k=>k.name===done.coverName);if(c)targets.push(c);}}
  for(const t of targets){const r=await g(`${GRAPH}/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(t.id)}`,{method:'DELETE'});if(r.ok||r.status===404)done.files.push({id:t.id,name:t.name});}
  return done;}
export async function restoreCompanions(driveId,done){
  if(!done)return;for(const f of done.files||[])await restoreItem(driveId,f.id).catch(()=>{});
  if(done.meta)await editMeta(driveId,done.meta.metaId,meta=>{if(!meta.items)meta.items={};meta.items[done.meta.id]=done.meta.entry;return true;});}

// Moves the file to the OneDrive recycle bin. Throws {status} on failure; status 401 means sign in again.
export async function deleteItem(driveId,itemId){
  let tok=await accessToken();if(!tok)throw Object.assign(new Error('Not signed in'),{status:401});
  const url=`https://graph.microsoft.com/v1.0/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(itemId)}`;
  let r=await fetch(url,{method:'DELETE',headers:{Authorization:'Bearer '+tok}});
  if(r.status===401){const t=load(TOKENS);if(t){t.exp=0;localStorage.setItem(TOKENS,JSON.stringify(t));}
    tok=await accessToken();if(!tok)throw Object.assign(new Error('Not signed in'),{status:401});
    r=await fetch(url,{method:'DELETE',headers:{Authorization:'Bearer '+tok}});}
  if(r.status===404)return 'missing'; // already gone, or not visible to this account: the caller checks
  if(!r.ok){if(r.status===401)signOut();throw Object.assign(new Error(`Delete failed (HTTP ${r.status})`),{status:r.status});}
  return 'deleted';
}

// Restores a file from the OneDrive recycle bin (OneDrive personal only).
export async function restoreItem(driveId,itemId){
  const tok=await accessToken();if(!tok)throw Object.assign(new Error('Not signed in'),{status:401});
  const r=await fetch(`https://graph.microsoft.com/v1.0/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(itemId)}/restore`,
    {method:'POST',headers:{Authorization:'Bearer '+tok,'Content-Type':'application/json'},body:'{}'});
  if(!r.ok)throw Object.assign(new Error(`Restore failed (HTTP ${r.status})`),{status:r.status});
}

// Small JSON files in this app's own OneDrive folder (Apps/<app name>).
export async function readAppFile(name){
  const tok=await accessToken();if(!tok)return null;
  const r=await fetch(`https://graph.microsoft.com/v1.0/me/drive/special/approot:/${encodeURIComponent(name)}:/content`,{headers:{Authorization:'Bearer '+tok}});
  if(r.status===404)return null;if(!r.ok)throw new Error(`Read failed (HTTP ${r.status})`);return r.json();
}
// Files the site kept in Apps/StarAtlas while it borrowed that registration (read once, to carry favorites over).
export async function readLegacyAppFile(name){
  const tok=await accessToken();if(!tok)return null;
  const r=await fetch(`https://graph.microsoft.com/v1.0/me/drive/root:/Apps/StarAtlas/${encodeURIComponent(name)}:/content`,{headers:{Authorization:'Bearer '+tok}});
  if(r.status===404)return null;if(!r.ok)throw new Error(`Read failed (HTTP ${r.status})`);try{return await r.json();}catch{return null;}
}
export async function writeAppFile(name,data){
  const tok=await accessToken();if(!tok)throw Object.assign(new Error('Not signed in'),{status:401});
  const r=await fetch(`https://graph.microsoft.com/v1.0/me/drive/special/approot:/${encodeURIComponent(name)}:/content`,
    {method:'PUT',headers:{Authorization:'Bearer '+tok,'Content-Type':'application/json'},body:JSON.stringify(data)});
  if(!r.ok)throw new Error(`Save failed (HTTP ${r.status})`);
}
