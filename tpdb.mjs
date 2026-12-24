// ThePornDB lookup for labels outside Vixen Media Group, modelled on Peach's western lookup:
// label + release date + scene words from the filename, one unique verified match or nothing.
// The API token lives only in this browser's localStorage and is sent only to api.theporndb.net.
import {words,seconds} from './vmg.mjs?v=b41963d5';
export const KEY='pc:tpdb:key';
const NOISE=new Set(['xxx','4k','8k','2160p','1080p','720p','480p','uhd','fhd','hd','sd','hdr','web','dl','webdl','webrip','hevc','h264','h265','x264','x265','mp4','mkv','mov','m4v','60fps','30fps','prt','ktr']);
const API='https://api.theporndb.net';

function findDate(tokens){
  for(let i=0;i+2<tokens.length;i++){
    const [y,m,d]=tokens.slice(i,i+3);
    if(!/^(\d{2}|20\d{2})$/.test(y)||!/^\d{2}$/.test(m)||!/^\d{2}$/.test(d))continue;
    const year=y.length===2?2000+Number(y):Number(y),iso=`${year}-${m}-${d}`,t=new Date(iso+'T00:00:00Z');
    if(!Number.isNaN(t.getTime())&&t.toISOString().slice(0,10)===iso)return {index:i,iso};
  }
  return null;
}
/** "JulesJordan.2020.04.22.The.Anal.Queen.Riley.Reid.mp4" -> {label:'julesjordan',date:'2020-04-22',text:[...]} */
export function parseGeneric(name){
  const tokens=words(String(name||'').replace(/\.[a-z0-9]{2,4}$/i,''));
  const hit=findDate(tokens);if(!hit)return {label:'',date:'',text:[]};
  return {label:tokens.slice(0,hit.index).join(''),date:hit.iso,text:tokens.slice(hit.index+3).filter(t=>!NOISE.has(t))};
}
const contains=(hay,needle)=>needle.length>0&&hay.some((_,i)=>needle.every((w,k)=>hay[i+k]===w));
const siteMatches=(label,site)=>{const a=words(site).join('');return label.length>=4&&a.length>=4&&(a.includes(label)||label.includes(a));};
// Women only. The parent record holds the real gender; the per-site "extra" one is often wrong, so it is not used.
export const women=list=>(list||[]).filter(p=>/^female$/i.test(p?.parent?.extras?.gender||'')).map(p=>p.name).filter(Boolean);
function publicScene(n){
  const bg=n.background||{};
  return {site:'tpdb',label:n.site?.name||'',slug:String(n.id||n._id||n.slug||''),title:n.title,date:String(n.date||'').slice(0,10),
    performers:women(n.performers),runLength:'',poster:bg.large||bg.full||n.poster||n.image||'',
    // Some "large" backgrounds are square canvases with the still padded in white; the card swaps to these when the poster is not landscape.
    posterAlt:[...new Set([bg.full,n.image,n.poster].filter(Boolean))],thumb:bg.small||bg.medium||n.poster||'',url:n.url||''};
}
export function makeTpdbClient(getKey,fetchImpl=globalThis.fetch.bind(globalThis)){
  return {async search(params){
    const key=getKey();if(!key)throw new Error('No ThePornDB key');
    // Busy or rate-limited (several cards match at once on first load): wait and retry instead of giving up.
    let r;for(let attempt=0;;attempt++){
      r=await fetchImpl(`${API}/scenes?${new URLSearchParams({...params,per_page:'25'})}`,{credentials:'omit',referrerPolicy:'no-referrer',headers:{Authorization:'Bearer '+key,Accept:'application/json'}});
      if(!(r.status===429||r.status>=500)||attempt>=3)break;
      const wait=Math.min(8000,(Number(r.headers?.get?.('Retry-After'))*1000)||800*2**attempt);await new Promise(ok=>setTimeout(ok,wait));
    }
    if(!r.ok)throw new Error(`ThePornDB HTTP ${r.status}`);
    const j=await r.json();if(!Array.isArray(j.data))throw new Error('ThePornDB error');return j.data;}};
}
/** Returns {status:'matched'|'ambiguous'|'none'|'unsupported', scene?}. */
export async function findTpdbScene(filename,client){
  const {label,date,text}=parseGeneric(filename);
  if(!label||!date||text.length<1)return {status:'unsupported'};
  const found=new Map();
  for(const q of new Set([text.slice(0,4).join(' '),label])){
    for(const n of await client.search({date,q}))found.set(n.id||n._id||n.slug,n);
  }
  const wantsBts=text.includes('bts');
  const cands=[...found.values()].filter(n=>String(n.date||'').slice(0,10)===date&&siteMatches(label,n.site?.name)
    &&(wantsBts||!/\bbts\b/i.test(n.title||'')));
  const strict=cands.filter(n=>{const t=words(n.title);
    return (t.length>=2&&contains(text,t))||(n.performers||[]).some(p=>{const w=words(p.name);return w.length>=2&&contains(text,w);});});
  const pick=strict.length?strict:cands;
  if(pick.length===1)return {status:'matched',scene:publicScene(pick[0]),reason:'date'};
  return {status:pick.length?'ambiguous':'none',candidates:pick.map(publicScene)};
}
