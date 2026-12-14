// Card images kept in this browser (Cache Storage), so the wall does not download every cover from OneDrive
// on each visit. OneDrive hands out a new signed URL for the same image on every listing, which defeats the
// normal HTTP cache; here an image is stored under a stable key (OneDrive item id + eTag) instead.
// A new or replaced image gets a new eTag, so it is fetched once and the old entry is pruned.
const NAME='pc-covers-v1',ORIGIN='https://pc-cover.invalid/',LIMIT=4;
const mem=new Map(),pending=new Map();let active=0;const queue=[];
const reqFor=key=>ORIGIN+encodeURIComponent(key);
const open=()=>typeof caches==='object'?caches.open(NAME).catch(()=>null):Promise.resolve(null);
async function slot(){if(active>=LIMIT)await new Promise(r=>queue.push(r));active++;}
function release(){active--;queue.shift()?.();}
// Few requests at a time; OneDrive answers bursts with HTTP 429, so those are retried after a pause.
async function download(url){await slot();
  try{for(let i=0;i<3;i++){try{const r=await fetch(url);
        if(r.ok&&/^image\//.test(r.headers.get('content-type')||''))return await r.blob();
        if(r.status!==429&&r.status<500)return null;}catch{}
      await new Promise(r=>setTimeout(r,2000*(i+1)+Math.random()*1000));}
    return null;}finally{release();}}
// Already decoded in this page: usable synchronously, so a re-render shows the same image without a reload.
export const coverNow=key=>mem.get(key)||'';
// Resolves to a blob: URL, or '' when the image is neither stored nor downloadable right now.
export function coverUrl(key,remote){
  if(!key)return Promise.resolve('');if(mem.has(key))return Promise.resolve(mem.get(key));if(pending.has(key))return pending.get(key);
  const p=(async()=>{const c=await open();let blob=null;
    const hit=c&&await c.match(reqFor(key)).catch(()=>null);
    if(hit)blob=await hit.blob().catch(()=>null);
    if(!blob&&remote){blob=await download(remote);
      if(blob&&c)await c.put(reqFor(key),new Response(blob,{headers:{'Content-Type':blob.type||'image/jpeg'}})).catch(()=>{});}
    if(!blob)return '';const u=URL.createObjectURL(blob);mem.set(key,u);return u;})().finally(()=>pending.delete(key));
  pending.set(key,p);return p;}
// Drop stored images that no card uses any more (deleted films, replaced covers).
export async function pruneCovers(keep){const c=await open();if(!c)return;
  try{for(const r of await c.keys()){const k=decodeURIComponent(r.url.slice(ORIGIN.length));if(!keep.has(k))await c.delete(r);}}catch{}}
