// Shared basics: DOM handles, shared state (S), localStorage store, small helpers. Imports no other app module,
// so it is always evaluated first and its constants are safe to use at the top level of every module.
import {detectJav,parseNamed} from './jav.mjs?v=d1de4136';
import {ownerDownloadUrl} from './msauth.mjs?v=d1de4136';
import {listLibrary,downloadUrl} from './onedrive.mjs?v=d1de4136';
import {makeTpdbClient,parseGeneric,KEY as TPDB_KEY} from './tpdb.mjs?v=d1de4136';
import {makeClient,parseFilename} from './vmg.mjs?v=d1de4136';
// Shared mutable state (was top-level lets in app.js).
export const S={};
export const $ = id => document.getElementById(id);
// Errors that the page handles quietly are logged to the console with ?debug=1 in the address.
const DEBUG=new URLSearchParams(location.search).has('debug');
export const debug=(...a)=>{if(DEBUG)console.warn('[pc]',...a);};
// Shared helpers: the drive a file lives in, the signed-in owner's download link, a key press while typing,
// full screen of the whole player box, and the listing refresh needed when a saved item has no download URL.
export const driveIdOf=file=>file.parentReference?.driveId||String(file.id).split('!')[0];
export const ownerUrl=file=>ownerDownloadUrl(driveIdOf(file),file.id);
// Graph download links kept 30 minutes per file (they work for about an hour): the hover preview and the player share
// one, so opening a video right after its preview skips a Graph round trip (about 0.3 s). forgetLink() drops a link
// that failed, so the next linkFor() asks Graph again.
const links=new Map();
export async function linkFor(file){const hit=links.get(file.id);if(hit&&Date.now()-hit.at<30*60*1000)return hit.url;
  const url=await ownerUrl(file);if(url)links.set(file.id,{url,at:Date.now()});return url;}
export const forgetLink=id=>links.delete(id);
export const typing=t=>t instanceof HTMLInputElement||t instanceof HTMLTextAreaElement||!!t?.isContentEditable;
export const toggleFullscreen=()=>{if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});else host.requestFullscreen?.().catch(()=>{});};
export async function withDownloadUrl(file){if(downloadUrl(file))return file;
  try{if(S.listing)await S.listing;else{S.driveItems=await listLibrary();S.subs=S.driveItems.subs||S.subs;S.lastLoad=Date.now();}}catch(e){debug('listing refresh',e);}
  return S.driveItems.find(x=>x.id===file.id)||file;}
export function newVideo(){const el=document.createElement('video');el.controls=true;el.setAttribute('controlslist','nodownload noplaybackrate noremoteplayback');el.playsInline=true;el.preload='metadata';return el;}
export const grid=$('grid'),empty=$('empty'),search=$('search'),overlay=$('overlay'),host=$('playerHost');
S.current=null;S.deleted=new Set();S.lastLoad=0;S.listing=null;S.entries=[];S.player=null;S.loadVersion=0;S.source='';S.driveItems=[];S.subs={};
export const catalog=makeClient();
(()=>{const m=location.hash.match(/^#tpdb=([A-Za-z0-9|_-]{20,})$/);if(m){try{localStorage.setItem(TPDB_KEY,JSON.stringify(m[1]));}catch{}history.replaceState(null,'',location.pathname+location.search);}})();
export const tpdbKey=()=>{try{return JSON.parse(localStorage.getItem(TPDB_KEY));}catch{return null;}};
export const tpdb=makeTpdbClient(tpdbKey);
// Japanese files: a code right after the date of a renamed file, or a raw name no Western parser claims.
export const javOf=name=>{const j=detectJav(name);if(!j)return null;return parseNamed(name,j.code)||(!parseFilename(name).site&&!parseGeneric(name).label)?j:null;};
export async function javSearch(params){const key=tpdbKey();if(!key)return [];
  let r;for(let i=0;;i++){r=await fetch('https://api.theporndb.net/jav?'+new URLSearchParams({...params,per_page:'10'}),{credentials:'omit',referrerPolicy:'no-referrer',headers:{Authorization:'Bearer '+key,Accept:'application/json'}});
    if(!(r.status===429||r.status>=500)||i>=3)break;await new Promise(ok=>setTimeout(ok,(Number(r.headers.get('Retry-After'))*1000)||800*2**i));}
  if(!r.ok)throw new Error(`ThePornDB HTTP ${r.status}`);const j=await r.json();return Array.isArray(j.data)?j.data:[];}
export const demo=new URLSearchParams(location.search).get('demo')==='1';
export const sample={id:'demo',title:'Playback demo',subtitle:'Sample video · no personal media',poster:'',video:'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4'};
export const norm=value=>String(value||'').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g,'');
export function titleFromFile(name){return String(name||'').replace(/\.(mp4|m4v|mkv|mov|webm|avi)$/i,'').replace(/[._]+/g,' ').replace(/\s+/g,' ').trim();}
// ---- Official covers (Vixen Media Group catalog, same approach as Peach) ----
export const CACHE='pc:vmg:cache:v2:',LIST='pc:list:v1';
// Matches persist across visits (localStorage). Key includes id, size and name, so renames re-match.
// Matched results keep 30 days; unmatched/ambiguous ones 1 day so new catalog entries get picked up.
export const matchKey=file=>CACHE+file.id+':'+file.size+':'+file.name;
// set() on a full localStorage drops lookup results for files that are gone and tries once more,
// so resume points, favorites and the sort order keep saving.
export const store={get(k,s=localStorage){try{return JSON.parse(s.getItem(k));}catch{return null;}},
  set(k,v,s=localStorage){const val=JSON.stringify(v);try{s.setItem(k,val);}catch(e){if(s!==localStorage)return;pruneMatchCache();try{s.setItem(k,val);}catch(e2){debug('localStorage full',k,e2);}}},
  del(k){try{localStorage.removeItem(k);}catch{}}};
// Lookup results are keyed by id + size + name, so every rename leaves its old entry behind (and the old
// "Choose cover" picks are no longer used). Keep only entries for files in the current listing.
export function pruneMatchCache(files=S.driveItems){if(!files?.length)return;const keep=new Set(files.map(matchKey));
  try{for(const k of Object.keys(localStorage))if((k.startsWith(CACHE)&&!keep.has(k))||k.startsWith('pc:vmg:choice:'))localStorage.removeItem(k);}catch{}}
