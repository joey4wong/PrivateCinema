// Vixen Media Group scene lookup, modelled on Peach's western_artwork.py:
// read label + release date + scene words from the filename, search the label's
// public GraphQL catalog, and accept a scene only when exactly one candidate fits.
export const SITES=['blackedraw','tushyraw','blacked','tushy','vixen','deeper','slayed','milfy','wifey'];
export const LABELS={blackedraw:'Blacked Raw',tushyraw:'Tushy Raw',blacked:'Blacked',tushy:'Tushy',vixen:'Vixen',deeper:'Deeper',slayed:'Slayed',milfy:'Milfy',wifey:'Wifey'};
const NOISE=new Set(['xxx','4k','8k','2160p','1080p','720p','480p','uhd','fhd','hd','sd','hdr','web','dl','webdl','webrip','hevc','h264','h265','x264','x265','mp4','mkv','mov','m4v','60fps','30fps']);
const SEARCH_LIMIT=30,DURATION_TOLERANCE=20;
const FIELDS='title slug releaseDate runLength models{name} categories{name} images{poster{src width}}';
const SEARCH=`query S($query:String!,$site:Site!,$first:Int){searchVideos(input:{query:$query,site:$site,first:$first}){edges{node{${FIELDS}}}}}`;
const ONE=`query O($slug:String,$site:Site){findOneVideo(input:{slug:$slug,site:$site}){${FIELDS}}}`;

export const words=value=>String(value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().match(/[a-z0-9]+/g)||[];
const joined=value=>words(value).join('');
const contains=(hay,needle)=>needle.length>0&&hay.some((_,i)=>needle.every((w,k)=>hay[i+k]===w));

function takeSite(tokens){
  for(let i=0;i<tokens.length;i++)for(const site of SITES){
    if(tokens[i]===site){tokens.splice(i,1);return site;}
    if(site.endsWith('raw')&&tokens[i]===site.slice(0,-3)&&tokens[i+1]==='raw'){tokens.splice(i,2);return site;}
  }
  return '';
}
function takeDate(tokens){
  for(let i=0;i+2<tokens.length;i++){
    const [y,m,d]=tokens.slice(i,i+3);
    if(!/^(\d{2}|20\d{2})$/.test(y)||!/^\d{2}$/.test(m)||!/^\d{2}$/.test(d))continue;
    const year=y.length===2?2000+Number(y):Number(y),iso=`${year}-${m}-${d}`,t=new Date(iso+'T00:00:00Z');
    if(!Number.isNaN(t.getTime())&&t.toISOString().slice(0,10)===iso){tokens.splice(i,3);return iso;}
  }
  return '';
}
/** Parse "BlackedRaw.18.07.16.Elena.Koshka.Last.Night.In.LA.mp4", "Lulu Chu Blacked", etc. */
export function parseFilename(name){
  const tokens=words(String(name||'').replace(/\.[a-z0-9]{2,4}$/i,''));
  const site=takeSite(tokens),date=takeDate(tokens);
  return {site,date,text:tokens.filter(t=>!NOISE.has(t))};
}
export const seconds=runLength=>{const p=String(runLength||'').split(':').map(Number);return p.length&&p.every(Number.isFinite)?p.reduce((a,n)=>a*60+n,0):0;};

// The catalog lists the whole cast without gender, so names are used for matching only and never kept;
// the cards take their (women-only) cast from .conflux.json, see library.mjs.
function publicScene(node,site){
  const posters=(node.images?.poster||[]).filter(p=>{try{const u=new URL(p.src);return u.protocol==='https:'&&(u.hostname===`${site}.com`||u.hostname.endsWith(`.${site}.com`))&&Number.isFinite(p.width);}catch{return false;}});
  const best=posters.filter(p=>p.width<=1920).sort((a,b)=>b.width-a.width)[0]||posters.sort((a,b)=>a.width-b.width)[0];
  const small=posters.filter(p=>p.width>=600&&p.width<=800).sort((a,b)=>a.width-b.width)[0]||best;
  return {site,label:LABELS[site],slug:node.slug,title:node.title,date:String(node.releaseDate||'').slice(0,10),
    performers:[],runLength:node.runLength||'',
    poster:best?.src||'',thumb:small?.src||'',url:`https://www.${site}.com/videos/${encodeURIComponent(node.slug)}`};
}

export function makeClient(fetchImpl=globalThis.fetch.bind(globalThis)){
  async function gql(site,query,variables){
    if(!SITES.includes(site))throw new Error('Unsupported label');
    const r=await fetchImpl(`https://www.${site}.com/graphql`,{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({query,variables:{...variables,site:site.toUpperCase()}})});
    if(!r.ok)throw new Error(`Catalog HTTP ${r.status}`);
    const j=await r.json();if(j.errors||!j.data)throw new Error('Catalog error');return j.data;
  }
  return {
    async search(site,query){const d=await gql(site,SEARCH,{query,first:SEARCH_LIMIT});
      const edges=d.searchVideos?.edges;if(!Array.isArray(edges))throw new Error('Catalog error');return edges.map(e=>e.node).filter(n=>n?.slug&&n?.title);},
    async scene(site,slug){if(!/^[a-z0-9][a-z0-9_-]*$/i.test(slug))throw new Error('Invalid slug');
      const n=(await gql(site,ONE,{slug})).findOneVideo;return n?.slug===slug?publicScene(n,site):null;},
  };
}

/**
 * Returns {status:'matched'|'ambiguous'|'none'|'unsupported', scene?, candidates?, reason?}.
 * durationSec (optional) comes from OneDrive's video facet and only breaks ties.
 */
export async function findScene(filename,client,{durationSec=0}={}){
  const {site,date,text}=parseFilename(filename);
  if(!site||text.length<2)return {status:'unsupported'};
  const queries=[...new Set([text.slice(0,2).join(' '),text.slice(0,8).join(' ')])];
  const nodes=new Map();let complete=true;
  for(const q of queries){const found=await client.search(site,q);if(found.length>=SEARCH_LIMIT)complete=false;for(const n of found)nodes.set(n.slug,n);}
  const all=[...nodes.values()];
  const personIn=n=>(n.models||[]).some(m=>{const w=words(m.name);return w.length>=2&&contains(text,w);});
  const titleIn=n=>{const w=words(n.title);return w.length>=2&&contains(text,w);};
  const on=n=>String(n.releaseDate||'').slice(0,10);
  const done=(list,reason)=>list.length===1?{status:'matched',scene:publicScene(list[0],site),reason}:null;
  let cands;
  if(date){
    cands=all.filter(n=>on(n)===date);
    const strict=cands.filter(n=>personIn(n)||titleIn(n));
    return done(strict,'date')||done(cands,'date')||{status:cands.length?'ambiguous':'none',candidates:cands.map(n=>publicScene(n,site))};
  }
  cands=all.filter(n=>personIn(n)||titleIn(n));
  const titled=cands.filter(titleIn);
  let hit=done(titled,'title');if(hit)return hit;
  if(complete){hit=done(cands,'only-scene');if(hit)return hit;}
  // Remaining words that are not a performer's name, e.g. "GangBang", must point at the title or a category.
  const nameWords=new Set(cands.flatMap(n=>(n.models||[]).flatMap(m=>words(m.name))));
  const extra=text.filter(t=>!nameWords.has(t));
  if(extra.length){
    const key=extra.join('');
    const byWords=cands.filter(n=>[n.title,...(n.categories||[]).map(c=>c.name)].some(v=>{const j=joined(v);return j&&(j.includes(key)||key.includes(j)&&j.length>=5);}));
    hit=done(byWords,'keywords');if(hit)return hit;
    if(byWords.length>1)cands=byWords;
  }
  if(durationSec>0){
    const timed=cands.filter(n=>seconds(n.runLength)&&Math.abs(seconds(n.runLength)-durationSec)<=DURATION_TOLERANCE);
    hit=done(timed,'duration');if(hit)return hit;
  }
  cands.sort((a,b)=>on(b).localeCompare(on(a)));
  return {status:cands.length?'ambiguous':'none',candidates:cands.map(n=>publicScene(n,site))};
}
