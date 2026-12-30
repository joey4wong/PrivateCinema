// Reads the library folder from the owner's OneDrive through Microsoft Graph, signed in (msauth.mjs).
// No share link and no anonymous token: only the signed-in owner can list or play anything.
import {accessToken,ownerDownloadUrl} from './msauth.mjs?v=30e475b0';
const GRAPH='https://graph.microsoft.com/v1.0';
// The library folder ("Vixen" in the owner's OneDrive). An item id survives renames and moves.
export const LIBRARY={drive:'7425753D42513F15',id:'7425753D42513F15!sffd6a19270b64e5a8f9dd0686ece6095'};
export const SOURCE=`graph:${LIBRARY.id}`;
// Thrown when Microsoft needs the user to sign in again (no tokens, or the 24-hour refresh token ran out).
export const signInError=()=>Object.assign(new Error('Sign in with Microsoft to open the library.'),{signIn:true});
async function get(url){const tok=await accessToken();if(!tok)throw signInError();
  const r=await fetch(url,{headers:{Authorization:'Bearer '+tok}});
  if(r.status===401)throw signInError();if(!r.ok)throw new Error(`OneDrive listing: HTTP ${r.status}`);
  const j=await r.json();
  // Graph names the preauthenticated link @microsoft.graph.downloadUrl; the rest of the app reads @content.downloadUrl.
  for(const item of j.value||[])if(item['@microsoft.graph.downloadUrl'])item['@content.downloadUrl']=item['@microsoft.graph.downloadUrl'];
  return j;}
// Video files shown on the wall. All play in the browser's own <video>; files it can't open should be converted to MP4 (H.264).
export const isVideoName=name=>/\.(mp4|m4v|mkv|mov|webm|avi)$/i.test(String(name||''));
// OneDrive may expose a zero-byte placeholder during an upload. Wait for a nonzero,
// committed file that has stayed unchanged for 10 minutes before showing it.
// A rename (Vixen AutoNamer) also bumps lastModifiedDateTime; a committed file that was created
// more than 30 minutes ago is an old upload, so it stays on the wall instead of vanishing for 10 minutes.
export const isReadyVideo=(item,now=Date.now())=>{
  const hashes=item?.file?.hashes||{};
  if(!item?.file||!isVideoName(item.name)||!(Number(item.size)>0)||!(hashes.quickXorHash||hashes.sha256Hash||hashes.sha1Hash))return false;
  const changed=Date.parse(item.lastModifiedDateTime||item.createdDateTime||''),created=Date.parse(item.createdDateTime||'');
  return (Number.isFinite(changed)&&now-changed>=10*60*1000)||(Number.isFinite(created)&&now-created>=30*60*1000);
};
// The listing asks only for the fields the page reads, and only the large thumbnail. Graph's default item (every field,
// thumbnails in every size, a download link per file) made the root folder (535 items) take 6-7 s and 2.7 MB in two
// pages; this way it is one page of about 0.9 MB in about 2.4 s (measured 2026-12-30). $select drops the download links,
// so the few files that need one (.cinema-meta.json, .conflux.json, fanart without a thumbnail yet) get it from Graph
// one by one (linkOf); videos and subtitles get theirs when they are played.
const TOP=1000;
const SLIM='$select=id,name,size,file,folder,video,createdDateTime,lastModifiedDateTime,parentReference,eTag&$expand=thumbnails($select=large)';
const childrenUrl=(drive,id,query)=>`${GRAPH}/drives/${encodeURIComponent(drive)}/items/${encodeURIComponent(id)}/children?$top=${TOP}${query?'&'+query:''}`;
const linkOf=item=>ownerDownloadUrl(item.parentReference?.driveId||LIBRARY.drive,item.id);
export async function listLibrary(){
  const first=await get(childrenUrl(LIBRARY.drive,LIBRARY.id,SLIM));
  // .cinema-meta.json in the folder root holds Japanese metadata (code, censored, cast, covers) written by Vixen AutoNamer.
  // Vixen/.covers held cover images copied from JavBus (they only load with a JavBus referer); that folder is listed
  // with Graph's default fields, because its images are used through their download links.
  let metaUrl=Promise.resolve(''),castUrl=Promise.resolve('');const coverUrls={},artUrls={},artIds={},subs={},pendingArt=[];
  // A video inside a subfolder of the library (any depth) is tagged with the top-level subfolder it sits in
  // (pcFolder {id,name}); Home shows that subfolder as its own folder. Folders starting with "." are not shown.
  async function walk(data,depth,covers=false,dir=null){const out=[];
    while(data){
      // The next page is requested now, not after every subfolder of this page has been listed.
      const next=data['@odata.nextLink']?get(data['@odata.nextLink']):null;next?.catch(()=>{});
      const parts=[];
      for(const item of data.value||[]){
        if(depth===0&&item.file&&item.name==='.cinema-meta.json')metaUrl=linkOf(item).then(u=>u||'');
        if(depth===0&&item.file&&item.name==='.conflux.json')castUrl=linkOf(item).then(u=>u||'');
        // Name-fanart.jpg next to a video (Infuse artwork written by Vixen AutoNamer): the card image for Name.mp4.
        // Cards use OneDrive's thumbnail CDN (same host as video thumbnails). Loading 60+ originals at once
        // through download.aspx gets HTTP 429 from OneDrive (seen 2026-12-14), so the original is only used while
        // OneDrive has no thumbnail for a new image yet.
        if(item.file&&/-fanart\.jpe?g$/i.test(item.name||'')){const k=artKey(item,item.name.replace(/-fanart\.jpe?g$/i,''));
          artIds[k]=imageKey(item);const th=thumbnail(item);if(th)artUrls[k]=th;else pendingArt.push(linkOf(item).then(u=>{if(u)artUrls[k]=u;}));continue;}
        // Name.srt / Name.zh.srt / Name.vtt next to a video: subtitles, grouped by folder (see subtitlesFor in lib.mjs).
        if(item.file&&/\.(srt|vtt)$/i.test(item.name||'')){const f=item.parentReference?.id||'';(subs[f]||=[]).push({id:item.id,name:item.name});continue;}
        if(covers&&item.file&&/\.(jpe?g|png|webp)$/i.test(item.name||'')){coverUrls[item.name]=item['@content.downloadUrl']||'';continue;}
        if(isReadyVideo(item)){if(dir)item.pcFolder=dir;else delete item.pcFolder;parts.push([item]);}
        else if(item.folder&&depth<4&&item.parentReference?.driveId){const sub=depth===0?(String(item.name||'').startsWith('.')?null:{id:item.id,name:item.name}):dir;
          const isCovers=depth===0&&item.name==='.covers';
          parts.push(get(childrenUrl(item.parentReference.driveId,item.id,isCovers?'':SLIM)).then(d=>walk(d,depth+1,isCovers,sub)));}
      }
      for(const part of await Promise.all(parts))out.push(...part);
      data=next?await next:null;
    }
    return out;
  }
  const list=await walk(first,0);await Promise.all(pendingArt);
  [list.metaUrl,list.castUrl]=await Promise.all([metaUrl,castUrl]);
  list.coverUrls=coverUrls;list.artUrls=artUrls;list.artIds=artIds;list.subs=subs;return list;
}
// Key that pairs a video with its Name-fanart.jpg: folder id + lower-case name stem, so two videos with the same
// name in different subfolders never share a card image.
export const artKey=(item,stem=String(item?.name||'').replace(/\.[^.]+$/,''))=>`${item?.parentReference?.id||''}/${String(stem).toLowerCase()}`;
// Stable identity of an image file for the browser cover cache: changes when the file is replaced.
export const imageKey=item=>item?.id?`${item.id}|${item.eTag||item.size||''}`:'';
export const thumbnail=item=>item.thumbnails?.[0]?.large?.url||item.thumbnails?.[0]?.medium?.url||item.thumbnails?.[0]?.small?.url||'';
export const durationSeconds=item=>Number(item.video?.duration)>0?Number(item.video.duration)/1000:0;
export const downloadUrl=item=>item['@content.downloadUrl']||'';
// What the saved listing (localStorage, shown at once on the next visit) keeps of each video. Graph's full item was
// about 6.7 KB, mostly thumbnails in every size plus links that expire anyway (1.5 million characters for 231 videos
// on 2026-12-30, in an origin shared with other sites on joey4wong.github.io); this keeps only the fields the page reads.
// No thumbnails: their links are signed and expire (1.4 KB each), and before the fresh listing arrives cards draw
// from the browser's cover cache anyway (all 115 card images were blob: URLs on 2026-12-30).
export function slimItem(f){const h=f.file?.hashes||{},hk=['quickXorHash','sha256Hash','sha1Hash'].find(k=>h[k]);
  const out={id:f.id,name:f.name,size:f.size,eTag:f.eTag,createdDateTime:f.createdDateTime,lastModifiedDateTime:f.lastModifiedDateTime,
    file:f.file&&{mimeType:f.file.mimeType,hashes:hk?{[hk]:h[hk]}:{}},parentReference:f.parentReference&&{driveId:f.parentReference.driveId,id:f.parentReference.id}};
  if(f.video)out.video={duration:f.video.duration};if(f.pcFolder)out.pcFolder=f.pcFolder;return out;}

