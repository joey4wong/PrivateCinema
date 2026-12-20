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
