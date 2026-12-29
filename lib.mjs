// Pure helpers used by app.js (no DOM, no storage), so they can be tested with node --test.
export const allowedUrl=value=>{if(typeof value!=='string'||!value)return '';try{const u=new URL(value,globalThis.location?.href||'https://localhost/');return ['https:','http:'].includes(u.protocol)?u.href:'';}catch{return '';}};

// A poster that is not landscape (e.g. a square ThePornDB canvas with the still padded in white) is swapped for the next candidate.
export function posterCandidates(item){const p=item.poster||'',list=[...(item.altPosters||[]),...(item.scene?.posterAlt||[])];
  const m=/^(https:\/\/cdn\.theporndb\.net\/.+\/background)\/c\/(bg-.+)-large\.(jpe?g|png|webp)$/i.exec(p);if(m)list.push(`${m[1]}/${m[2]}.${m[3]}`);
  if(item.fallback?.poster)list.push(item.fallback.poster);return [...new Set(list.map(allowedUrl).filter(u=>u&&u!==allowedUrl(p)))];}

const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
export function dayLabel(d,relative,now=new Date()){if(!(d instanceof Date)||isNaN(d))return '';
  if(relative){const day=x=>Math.floor((x-new Date(x).getTimezoneOffset()*6e4)/864e5);const diff=day(now)-day(d);if(diff===0)return 'Today';if(diff===1)return 'Yesterday';}
  return MONTHS[d.getMonth()]+' '+d.getDate()+(d.getFullYear()===now.getFullYear()?'':', '+d.getFullYear());}

export const clock=s=>{s=Math.floor(s);const h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=s%60;return (h?h+':'+String(m).padStart(2,'0'):m)+':'+String(x).padStart(2,'0');};

export const prettyLabel=l=>/\s/.test(l)?l:String(l||'').replace(/([a-z])([A-Z])/g,'$1 $2').replace(/([A-Za-z])(\d)/g,'$1 $2').replace(/([A-Za-z] \d+)([A-Z])/g,'$1 $2');

// OneDrive-style size: binary units, e.g. 3.42 GB / 812 MB.
export function fmtSize(b){const G=1024**3,M=1024**2;return b>=G?(b/G).toFixed(b>=100*G?0:b>=10*G?1:2)+' GB':b>=M?Math.round(b/M)+' MB':Math.max(1,Math.round(b/1024))+' KB';}

// Resume points: under 10 s in, or within the last 30 s / 5 %, or played to the end, counts as not started /
// finished and is dropped. At most 300 entries are kept (the oldest go first). Returns a new object.
export function nextPositions(all,id,t,d,now=Date.now(),limit=300){const out={...all};if(!id||Number.isNaN(Number(t)))return out;
  const dur=Number.isFinite(d)&&d>0?d:0;
  if(!Number.isFinite(t)||t<10||(dur&&(t>dur-30||t/dur>.95)))delete out[id];else out[id]={t:Math.floor(t),d:Math.round(dur),at:now};
  const keys=Object.keys(out);if(keys.length>limit)keys.sort((x,y)=>out[x].at-out[y].at).slice(0,keys.length-limit).forEach(k=>delete out[k]);
  return out;}

// ---- Subtitles: SRT (or VTT) next to a video, shown through the browser's own <track> (WebVTT only). ----
// Bytes -> text: BOM first, then strict UTF-8, then GB18030 (older Chinese SRT files are often GBK).
export function decodeSubtitle(bytes){const b=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
  if(b[0]===0xEF&&b[1]===0xBB&&b[2]===0xBF)return new TextDecoder('utf-8').decode(b.subarray(3));
  if(b[0]===0xFF&&b[1]===0xFE)return new TextDecoder('utf-16le').decode(b.subarray(2));
  if(b[0]===0xFE&&b[1]===0xFF)return new TextDecoder('utf-16be').decode(b.subarray(2));
  try{return new TextDecoder('utf-8',{fatal:true}).decode(b);}catch{}
  try{return new TextDecoder('gb18030').decode(b);}catch{return new TextDecoder('utf-8').decode(b);}}
// SRT -> WebVTT: comma decimals become dots, hours are padded, cue settings and ASS override tags ({\an8}) and <font> are dropped.
const TS=/(?:(\d{1,2}):)?(\d{1,2}):(\d{1,2})[,.](\d{1,3})/;
const vttTime=m=>`${String(m[1]||0).padStart(2,'0')}:${m[2].padStart(2,'0')}:${m[3].padStart(2,'0')}.${m[4].padEnd(3,'0')}`;
export function srtToVtt(text){let t=String(text||'').replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
  if(/^WEBVTT/.test(t))return t;
  const out=[];
  for(const block of t.split(/\n[ \t]*\n+/)){const lines=block.split('\n').filter((l,i,a)=>!(i===0&&!l.trim()));
    const at=lines.findIndex(l=>l.includes('-->'));if(at<0)continue;
    const [a,b]=lines[at].split('-->'),ma=TS.exec(a),mb=TS.exec(b||'');if(!ma||!mb)continue;
    const body=lines.slice(at+1).map(l=>l.replace(/\{\\[^}]*\}/g,'').replace(/<\/?font[^>]*>/gi,'')).filter(l=>l.trim());
    if(!body.length)continue;out.push(`${vttTime(ma)} --> ${vttTime(mb)}\n${body.join('\n')}`);}
  return 'WEBVTT\n\n'+out.join('\n\n')+'\n';}
// "Name.zh.srt" next to "Name.mp4" -> {label:'Chinese',lang:'zh'}. Name.srt has no tag.
const LANGS=[[/^(zh|chs|cht|chi|zho|sc|tc|cn|gb|big5|zh[-_].*|简体|繁体|簡體|繁體|中文|中字|双语|雙語)$/i,'zh','Chinese'],[/^(en|eng|english)$/i,'en','English'],[/^(ja|jp|jpn|japanese|日本語|日语)$/i,'ja','Japanese'],[/^(ko|kor|korean)$/i,'ko','Korean']];
export function subtitleLanguage(tag){tag=String(tag||'').trim();if(!tag)return {label:'Subtitles',lang:''};
  for(const [re,lang,label] of LANGS)if(re.test(tag))return {label:/^(cht|tc|big5|繁体|繁體|zh[-_](tw|hk|hant))$/i.test(tag)?'Chinese (Traditional)':label,lang};
  return {label:tag,lang:''};}
// Subtitle files of one video: same folder, name is the video stem, optionally followed by ".tag". Chinese first, then an untagged Name.srt, then English.
export function subtitlesFor(video,subs){const stem=String(video?.name||'').replace(/\.[^.]+$/,'').toLowerCase(),list=subs?.[video?.parentReference?.id||'']||[];
  const rank=l=>l.lang==='zh'?0:l.label==='Subtitles'?1:l.lang==='en'?2:3;
  return list.map(s=>{const n=String(s.name).replace(/\.(srt|vtt)$/i,''),low=n.toLowerCase();
      if(low===stem)return {...s,...subtitleLanguage('')};if(low.startsWith(stem+'.'))return {...s,...subtitleLanguage(n.slice(stem.length+1))};return null;})
    .filter(Boolean).sort((a,b)=>rank(a)-rank(b));}
// The same performer under two spellings (Japanese and English sources): one name everywhere.
// 'Saki No Saki' is one catalog's misreading of 清野咲.
const SAME={'清野咲':'Saki Seino','Saki No Saki':'Saki Seino'};
export const performerName=n=>SAME[n]||n;
/** Names whose order is settled (given name first); the reversed spelling of one of these is the same person. */
export const settledNames=new Set(Object.values(SAME));
/** Performers with at least min videos, most videos first: [{key,name,items}]. */
// One key per person: case, accents of width, punctuation and given/family name order do not matter.
export const nameKey=n=>String(n).normalize('NFKC').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).sort().join(' ');
export function groupByPerformer(items,namesOf,min=3){const map=new Map();
  for(const x of items){const seen=new Set();for(const n of namesOf(x)){const key=nameKey(n);
    if(!key||seen.has(key))continue;seen.add(key);if(!map.has(key))map.set(key,{key,name:n,items:[]});map.get(key).items.push(x);}}
  return [...map.values()].filter(g=>g.items.length>=min).sort((a,b)=>b.items.length-a.items.length||a.name.localeCompare(b.name));}
/** Home folders: the owner's own OneDrive subfolders first (any size, by name), then performers with at least min of the
 *  remaining videos. A loose video whose performer has the same name as a subfolder joins that subfolder instead. */
export function groupLibrary(items,folderOf,namesOf,min=3){const dirs=new Map(),rest=[];
  for(const x of items){const d=folderOf(x);if(d?.id){if(!dirs.has(d.id))dirs.set(d.id,{key:'dir:'+d.id,name:d.name,items:[],dir:true});dirs.get(d.id).items.push(x);}else rest.push(x);}
  const own=[...dirs.values()].sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true,sensitivity:'base'}));
  const byName=new Map();for(const g of own){const k=nameKey(g.name);if(k&&!byName.has(k))byName.set(k,g);}
  for(const x of rest){const joined=new Set();for(const n of namesOf(x)){const g=byName.get(nameKey(n));if(g&&!joined.has(g)){joined.add(g);g.items.push(x);}}}
  return [...own,...groupByPerformer(rest,x=>namesOf(x).filter(n=>!byName.has(nameKey(n))),min)];}
