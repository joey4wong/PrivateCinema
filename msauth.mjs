// Microsoft sign-in (PKCE, personal accounts) used only for deleting files from OneDrive.
// Reading and playback still use the shared link. Tokens stay in this browser's localStorage.
const CLIENT_ID='025753ee-01cf-486d-a3af-277ff916cf9d';
const AUTH='https://login.microsoftonline.com/consumers/oauth2/v2.0';
const SCOPES='Files.ReadWrite offline_access openid profile';
const TOKENS='pc:ms:tokens',PKCE='pc:ms:pkce',PENDING='pc:ms:pending';
const REDIRECT=()=>location.origin+location.pathname;
const b64url=bytes=>{let s='';for(const b of bytes)s+=String.fromCharCode(b);return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');};
const load=k=>{try{return JSON.parse(localStorage.getItem(k));}catch{return null;}};

// Microsoft gives browser apps a refresh token that lasts only 24 hours, so a daily re-sign-in is normal.
// It is done silently first (prompt=none for the account used last time); only if Microsoft needs
// the user does it fall back to the account picker.
const HINT='pc:ms:hint';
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
  const t={access:j.access_token,refresh:j.refresh_token,scope:j.scope||'',exp:Date.now()+(j.expires_in-120)*1000};
  try{const c=JSON.parse(atob(j.id_token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));const u=c.preferred_username||c.email;if(u)localStorage.setItem(HINT,u);}catch{}
  localStorage.setItem(TOKENS,JSON.stringify(t));return t.access;
}
// Call on load. Returns {pending} after a sign-in redirect, null otherwise.
export async function finishSignIn(){
  const q=new URLSearchParams(location.search);
  if(!q.has('code')&&!q.has('error'))return null;
  history.replaceState(null,'',REDIRECT());
  const pkce=JSON.parse(sessionStorage.getItem(PKCE)||'null');
  const pending=JSON.parse(sessionStorage.getItem(PENDING)||'null');
  sessionStorage.removeItem(PKCE);sessionStorage.removeItem(PENDING);
  if(q.has('error')){
    // Silent sign-in needs the user (no Microsoft session, consent, etc.): show the account picker instead.
    if(pkce?.silent&&/interaction_required|login_required|consent_required|account_selection_required/.test(q.get('error'))){
      await signIn(pending,{interactive:true});return {redirecting:true};}
    throw new Error(q.get('error_description')?.split('\n')[0]||'Sign-in was cancelled.');}
  if(!pkce||pkce.state!==q.get('state'))throw new Error('Sign-in was interrupted. Try again.');
  await tokenRequest({grant_type:'authorization_code',code:q.get('code'),redirect_uri:REDIRECT(),code_verifier:pkce.verifier});
  return {pending};
}
let refreshing=null;
export async function accessToken(){
  const t=load(TOKENS);if(!t?.access)return null;
  if(t.exp>Date.now())return t.access;
  if(!t.refresh){localStorage.removeItem(TOKENS);return null;}
  refreshing||=tokenRequest({grant_type:'refresh_token',refresh_token:t.refresh})
    .catch(()=>{localStorage.removeItem(TOKENS);return null;}).finally(()=>{refreshing=null;});
  return refreshing;
}
export const signedIn=()=>!!load(TOKENS)?.access;
export function signOut(){localStorage.removeItem(TOKENS);}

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
export async function writeAppFile(name,data){
  const tok=await accessToken();if(!tok)throw Object.assign(new Error('Not signed in'),{status:401});
  const r=await fetch(`https://graph.microsoft.com/v1.0/me/drive/special/approot:/${encodeURIComponent(name)}:/content`,
    {method:'PUT',headers:{Authorization:'Bearer '+tok,'Content-Type':'application/json'},body:JSON.stringify(data)});
  if(!r.ok)throw new Error(`Save failed (HTTP ${r.status})`);
}
