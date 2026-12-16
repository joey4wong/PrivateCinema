// Anonymous read-only access to one shared OneDrive folder. No account credentials or file mutations.
const API='https://my.microsoftpersonalcontent.com/_api/v2.0';
const APP='5cbed6ac-a083-4e14-b191-b4ba07653de2';
const FIELDS='id,name,size,eTag,createdDateTime,lastModifiedDateTime,file,folder,parentReference,@content.downloadUrl';
let cachedToken=null,expires=0,inflight=null;
function shareId(link){const b=new TextEncoder().encode(link.trim());let s='';for(const n of b)s+=String.fromCharCode(n);return 'u!'+btoa(s).replace(/=+$/,'').replace(/\//g,'_').replace(/\+/g,'-');}
async function token(force=false){
  if(!force&&cachedToken&&expires-Date.now()>3600000)return cachedToken;
  if(inflight)return inflight;
  inflight=(async()=>{const r=await fetch('https://api-badgerp.svc.ms/v1.0/token',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({appId:APP})});
    if(!r.ok)throw new Error(`OneDrive token: HTTP ${r.status}`);const j=await r.json();
    if(!j.token)throw new Error('OneDrive token missing');cachedToken=j.token;expires=Date.parse(j.expiryTimeUtc)||Date.now()+1800000;return cachedToken;
  })();try{return await inflight;}finally{inflight=null;}
}
async function get(url,retry=true){const r=await fetch(url,{headers:{Authorization:'Badger '+await token(),Prefer:'autoredeem'}});
  if(r.status===401&&retry){await token(true);return get(url,false);}if(!r.ok)throw new Error(`OneDrive listing: HTTP ${r.status}`);return r.json();}
// Video files shown on the wall. AVI (MPEG-4 Part 2 / Xvid) plays through movi-player's software decoder.
export const isVideoName=name=>/\.(mp4|m4v|mkv|mov|webm|avi)$/i.test(String(name||''));
// OneDrive may expose a zero-byte placeholder during an upload. Wait for a nonzero,
// committed file that has stayed unchanged for 10 minutes before showing it.
export const isReadyVideo=(item,now=Date.now())=>{
  const hashes=item?.file?.hashes||{};
  if(!item?.file||!isVideoName(item.name)||!(Number(item.size)>0)||!(hashes.quickXorHash||hashes.sha256Hash||hashes.sha1Hash))return false;
  const changed=Date.parse(item.lastModifiedDateTime||item.createdDateTime||'');
  return Number.isFinite(changed)&&now-changed>=10*60*1000;
};
// Files the browser's own <video> cannot open reliably; they use movi-player instead.
// MKV: MPEG-2/AC-3 DVD rips and some H.264 tracks fail natively (checked 2026-12-14); HEVC MKV also plays fine in movi-player.
export const needsMovi=name=>/\.(avi|mkv)$/i.test(String(name||''));
// AVI (MPEG-4 Part 2) has no hardware decoder in the browser, so it starts in software mode right away.
export const startsInSoftware=name=>/\.avi$/i.test(String(name||''));
export async function listShare(link){
  if(!/^https:\/\/(1drv\.ms|onedrive\.live\.com)\//i.test(link))throw new Error('Invalid OneDrive share link');
  // The video facet (duration) helps pick between scenes; fall back if the share API rejects it.
  // No separate probe request: try the full query on the root listing and retry without it on HTTP 400.
  let query=`$select=${FIELDS},video&$expand=thumbnails`;
  const root=()=>`${API}/shares/${shareId(link)}/driveitem/children?$top=500&${query}`;
  let first;
  try{first=await get(root());}
  catch(e){if(!/HTTP 400/.test(String(e?.message)))throw e;query=`$select=${FIELDS}&$expand=thumbnails`;first=await get(root());}
  // Subfolders are listed in parallel; results keep folder order.
  // .cinema-meta.json in the folder root holds Japanese metadata (code, censored, cast, covers) written by Vixen AutoNamer.
  // Vixen/.covers holds cover images copied from JavBus (they only load with a JavBus referer).
  let metaUrl='';const coverUrls={},artUrls={},artFull={},artIds={};
  async function walk(data,depth,covers=false){const out=[];
    while(data){const parts=[];
      for(const item of data.value||[]){
        if(depth===0&&item.file&&item.name==='.cinema-meta.json')metaUrl=item['@content.downloadUrl']||'';
        // Name-fanart.jpg next to a video (Infuse artwork written by Vixen AutoNamer): the card image for Name.mp4.
        // Cards use OneDrive's thumbnail CDN (same host as video thumbnails). Loading 60+ originals at once
        // through download.aspx gets HTTP 429 from OneDrive (seen 2026-12-14), so the original is only a fallback.
        if(item.file&&/-fanart\.jpe?g$/i.test(item.name||'')){const k=artKey(item,item.name.replace(/-fanart\.jpe?g$/i,''));
          artUrls[k]=thumbnail(item)||item['@content.downloadUrl']||'';artFull[k]=item['@content.downloadUrl']||'';artIds[k]=imageKey(item);continue;}
        if(covers&&item.file&&/\.(jpe?g|png|webp)$/i.test(item.name||'')){coverUrls[item.name]=item['@content.downloadUrl']||'';continue;}
        if(isReadyVideo(item))parts.push([item]);
        else if(item.folder&&depth<4&&item.parentReference?.driveId)parts.push(get(`${API}/drives/${encodeURIComponent(item.parentReference.driveId)}/items/${encodeURIComponent(item.id)}/children?$top=500&${query}`).then(d=>walk(d,depth+1,depth===0&&item.name==='.covers')));
      }
      for(const part of await Promise.all(parts))out.push(...part);
      data=data['@odata.nextLink']?await get(data['@odata.nextLink']):null;
    }
    return out;
  }
  const list=await walk(first,0);list.metaUrl=metaUrl;list.coverUrls=coverUrls;list.artUrls=artUrls;list.artFull=artFull;list.artIds=artIds;return list;
}
// Key that pairs a video with its Name-fanart.jpg: folder id + lower-case name stem, so two videos with the same
// name in different subfolders never share a card image.
export const artKey=(item,stem=String(item?.name||'').replace(/\.[^.]+$/,''))=>`${item?.parentReference?.id||''}/${String(stem).toLowerCase()}`;
// Stable identity of an image file for the browser cover cache: changes when the file is replaced.
export const imageKey=item=>item?.id?`${item.id}|${item.eTag||item.size||''}`:'';
export const thumbnail=item=>item.thumbnails?.[0]?.large?.url||item.thumbnails?.[0]?.medium?.url||item.thumbnails?.[0]?.small?.url||'';
export const durationSeconds=item=>Number(item.video?.duration)>0?Number(item.video.duration)/1000:0;
export const downloadUrl=item=>item['@content.downloadUrl']||'';

// Range-based source for Movi Player. Refreshes expiring, preauthenticated URLs without exposing a permanent link.
export class OneDriveSource{
  constructor(item,refresh){this.id=item.id;this.size=item.size;this.url=downloadUrl(item);this.refresh=refresh;this.blockSize=4*1024*1024;this.cache=new Map();this.closed=false;}
  async getSize(){return this.size;}getKey(){return `onedrive:${this.id}`;}seek(offset){return offset;}getPosition(){return 0;}close(){this.closed=true;this.cache.clear();}
  async block(n,retry=0){const start=n*this.blockSize,end=Math.min(this.size,start+this.blockSize)-1;
    try{const r=await fetch(this.url,{headers:{Range:`bytes=${start}-${end}`}});
      if([401,403,404].includes(r.status))throw Object.assign(new Error('Expired video URL'),{expired:true});
      if(r.status!==206)throw new Error(`Video range: HTTP ${r.status}`);
      const data=await r.arrayBuffer();if(data.byteLength!==end-start+1)throw new Error('Incomplete range');return data;
    }catch(e){if(this.closed||retry>=2)throw e;
      if(e.expired){const fresh=await this.refresh();if(!fresh)throw e;this.url=fresh;}
      else await new Promise(resolve=>setTimeout(resolve,350*(retry+1)));
      return this.block(n,retry+1);
    }
  }
  async read(offset,length){
    if(this.closed||offset>=this.size)return new ArrayBuffer(0);
    const end=Math.min(this.size,offset+length),first=Math.floor(offset/this.blockSize),last=Math.floor((end-1)/this.blockSize);
    const tasks=[];for(let i=first;i<=last;i++){
      if(!this.cache.has(i)){const p=this.block(i).catch(e=>{this.cache.delete(i);throw e;});this.cache.set(i,p);}
      const p=this.cache.get(i);this.cache.delete(i);this.cache.set(i,p);tasks.push(p);
    }
    while(this.cache.size>24)this.cache.delete(this.cache.keys().next().value);
    const blocks=await Promise.all(tasks),out=new Uint8Array(end-offset);let pos=0;
    blocks.forEach((part,k)=>{const data=new Uint8Array(part),start=(first+k)*this.blockSize;
      const a=Math.max(offset,start)-start,b=Math.min(end,start+data.length)-start;
      out.set(data.subarray(a,b),pos);pos+=b-a;
    });return out.buffer;
  }
}
