// Japanese videos: read the code from the filename (SSIS-001, HEYZO-0496, 051515-877 ...).
// Censored codes: ThePornDB JAV library (jacket cover = front + back, shown whole).
// Uncensored studios: cover URL built from the code on the studio's own site, no lookup needed.
// Titles stay English only; a name with no English title shows just its code.

const NOT_CODE=/^(x|h|hevc|avc|aac|ac|dts|web|webdl|webrip|bd|bluray|dvd|hd|fhd|uhd|fps|part|cd|disc|vol|ep|mp|mkv|avi|wmv|ppv|fc|heyzo|carib|caribbeancom|pondo|paco|musume|tokyohot|sample)$/i;
const LABELS={caribbeancom:'Caribbeancom','1pondo':'1Pondo','10musume':'10musume',pacopacomama:'Pacopacomama',tokyohot:'Tokyo-Hot',fc2:'FC2',heyzo:'HEYZO'};

/** -> {kind:'censored'|'uncensored', studio, code, id, date?} or null */
export function detectJav(filename){
  // In an already-renamed file (Label.YYYY.MM.DD.CODE.Title) the code comes right after the date.
  const full=String(filename||'').replace(/\.[a-z0-9]{2,4}$/i,''),raw=full.replace(/^[A-Za-z0-9]+\.\d{4}\.\d{2}\.\d{2}\./,'');
  const low=raw.toLowerCase(),flat=full.toLowerCase().replace(/[^a-z0-9]/g,'');let m;
  if((m=low.match(/fc2[\s._-]*(?:ppv)?[\s._-]*(\d{5,8})/)))return {kind:'uncensored',studio:'fc2',id:m[1],code:`FC2-PPV-${m[1]}`};
  if((m=low.match(/heyzo[^0-9]{0,10}(\d{4})(?!\d)/)))return {kind:'uncensored',studio:'heyzo',id:m[1],code:`HEYZO-${m[1]}`};
  if((m=low.match(/(?:^|[^a-z0-9])(n|k)(\d{4})(?=[^a-z0-9]|$)/))&&(flat.includes('tokyohot')||/^(n|k)\d{4}$/.test(low.trim())))return {kind:'uncensored',studio:'tokyohot',id:m[1]+m[2],code:m[1]+m[2]};
  if((m=low.match(/(?:^|[^0-9])(\d{6})([-_])(\d{2,3})(?=[^0-9]|$)/))){
    const [,d6,sep,n]=m,id=`${d6}${sep}${n}`;
    const studio=flat.includes('carib')?'caribbeancom':flat.includes('1pon')||flat.includes('ippondo')?'1pondo':flat.includes('10mu')?'10musume':flat.includes('paco')?'pacopacomama'
      :sep==='-'?'caribbeancom':n.length===2?'10musume':'1pondo';
    return {kind:'uncensored',studio,id,code:id,date:`20${d6.slice(4,6)}-${d6.slice(0,2)}-${d6.slice(2,4)}`};
  }
  const pats=[/(?:^|[^A-Za-z0-9])([A-Za-z][A-Za-z0-9]{1,7})([-_])([A-Za-z]?)(\d{2,5})(?=[^0-9]|$)/g,/(?:^|[^A-Za-z0-9])([A-Za-z]{2,6})()()(\d{3,5})(?=[^0-9]|$)/g];
  for(const re of pats)for(const c of raw.matchAll(re)){
    const [,prefix,,letter,digits]=c;
    if((prefix.match(/[A-Za-z]/g)||[]).length<2||NOT_CODE.test(prefix))continue;
    if(/p/i.test(raw.charAt(c.index+c[0].length)))continue;
    const num=letter?letter.toUpperCase()+digits:digits.replace(/^0+(?=\d{3})/,'');
    return {kind:'censored',id:`${prefix}-${num}`.toLowerCase(),code:`${prefix.toUpperCase()}-${num}`};
  }
  return null;
}

/** "HEYZO.2013.11.08.HEYZO-0496.A.Submissive.Girl.1080p.mp4" -> {label,date,title} (title English words only). */
export function parseNamed(filename,code){
  const m=String(filename||'').match(/^([A-Za-z0-9]+)\.(\d{4})\.(\d{2})\.(\d{2})\.(.+?)\.[a-z0-9]{2,4}$/i);
  if(!m||!code||!m[5].toUpperCase().startsWith(code.toUpperCase()))return null;
  const rest=m[5].slice(code.length).replace(/(^|\.)(8k|4k|2160p|1440p|1080p|720p|480p)$/i,'');
  return {label:m[1],date:`${m[2]}-${m[3]}-${m[4]}`,title:englishTitle(rest.replace(/[._]+/g,' '))};
}
// Keep a title only if it is English; Japanese characters are never shown.
const englishTitle=t=>{t=String(t||'').replace(/\s+/g,' ').trim();return /[^\x00-\x7F]/.test(t)?'':t;};
const low=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
/** "Kirari 94 Cream Pie Fun : Yui Hatano (Blu-Ray)" -> {title:'Kirari 94 Cream Pie Fun', performers:['Yui Hatano']} */
export function cleanTitle(title,performers=[],code=''){
  let t=englishTitle(title),who=[...performers];
  if(code)t=t.replace(new RegExp(`^${code.replace(/[-_]/g,'[-_ .]?')}\\s*[-:]?\\s*`,'i'),'');
  for(let i=0;i<3;i++)t=t.replace(/\s*[\(\[]?\s*blu[\s.-]*ray(\s+disc)?\s*[\)\]]?\s*$/i,'').replace(/\s*[\(\[]?\s*(dvd|4k|uhd|hd)\s*[\)\]]?\s*$/i,'').trim();
  const tail=t.match(/\s+:\s+([^:]+)$/);
  if(tail){if(!who.length&&/^[A-Za-z .'-]+$/.test(tail[1])&&tail[1].split(/\s+/).length<=3)who=[tail[1].trim()];t=t.slice(0,tail.index).trim();}
  // Drop a performer's name (either name order) from the end: "Kirari 94 Cream Pie Fun Yui Hatano".
  for(const p of who){const w=low(p).split(' ');for(const v of [w,[...w].reverse()]){const k=' '+v.join(' ');if((' '+low(t)).endsWith(k)){t=t.split(/\s+/).slice(0,-v.length).join(' ');}}}
  return {title:t.replace(/[\s:,-]+$/,'').trim(),performers:who};
}

// AV Entertainments hosts the full Blu-ray/DVD jacket (front + back, ~1280x716) for many censored codes.
const aveCovers=j=>[`https://imgs02.aventertainments.com/new/bigcover/dvd1${j.id}.webp`,`https://imgs02.aventertainments.com/vodimages/xlarge/${j.id}.webp`];
function uncensoredCovers(j){
  const id=encodeURIComponent(j.id);
  switch(j.studio){
    case '1pondo':return [`https://www.1pondo.tv/moviepages/${id}/images/str.jpg`];
    case '10musume':return [`https://www.10musume.com/moviepages/${id}/images/str.jpg`];
    case 'pacopacomama':return [`https://www.pacopacomama.com/moviepages/${id}/images/l_hd.jpg`,`https://www.pacopacomama.com/moviepages/${id}/images/str.jpg`];
    case 'caribbeancom':return [`https://www.caribbeancom.com/moviepages/${id}/images/l_l.jpg`];
    case 'heyzo':return [`https://www.heyzo.com/contents/3000/${id}/images/player_thumbnail.jpg`];
    default:return [];
  }
}

const scene=(j,o)=>({site:'jav',ver:4,censored:j.kind==='censored',slug:j.code.toLowerCase(),code:j.code,label:o.label||'',title:o.title||j.code,date:o.date||'',
  performers:o.performers||[],runLength:'',poster:o.covers?.[0]||'',posterAlt:(o.covers||[]).slice(1),thumb:o.covers?.[0]||'',url:'',jacket:!!o.jacket});

/** Returns {status:'matched'|'none'|'unsupported', scene?}. tpdbSearch(params) -> ThePornDB /jav results. */
// Uncensored studios: ThePornDB's general scene index often has the cast. Its date search returns every scene of the
// studio that day, so a result counts only when the studio and the (cleaned) title both match ours.
// Japanese entries often have no gender (they list actresses); anyone marked as something other than female is dropped.
const actresses=list=>(list||[]).filter(p=>/^(female)?$/i.test(p?.parent?.extras?.gender||'')).map(p=>p.name).filter(Boolean);
async function uncensoredCast(sc,sceneSearch){
  if(!sceneSearch||!sc.title||sc.title===sc.code||!sc.date)return [];
  const want=low(sc.title).replace(/ /g,''),lab=low(sc.label).replace(/ /g,'');
  const list=await sceneSearch({q:sc.title.split(/\s+/).slice(0,4).join(' '),date:sc.date});
  const hit=list.filter(n=>{const site=low(n.site?.name).replace(/ /g,'');if(!site.includes(lab)&&!lab.includes(site))return false;
    const names=(n.performers||[]).map(p=>p.name);const t=low(cleanTitle(n.title,names).title).replace(/ /g,'');
    return t.length>=8&&(t===want||want.startsWith(t)||t.startsWith(want));});
  return hit.length===1?actresses(hit[0].performers):[];
}
export async function findJavScene(filename,tpdbSearch,sceneSearch){
  const j=detectJav(filename);if(!j)return {status:'unsupported'};
  const named=parseNamed(filename,j.code);
  if(j.kind==='censored'&&tpdbSearch){
    const hits=(await tpdbSearch({parse:j.code})).filter(n=>String(n.external_id||'').toLowerCase()===j.id&&n.date);
    // Several releases share a code: the date in an already-renamed file picks one.
    const pick=hits.length>1&&named?hits.filter(n=>String(n.date).slice(0,10)===named.date):hits;
    if(pick.length===1){const n=pick[0],bg=n.background||{};
      const c=cleanTitle(n.title,actresses(n.performers),j.code);
      const fb=named?cleanTitle(named.title,c.performers):{title:''};
      return {status:'matched',scene:scene(j,{label:n.site?.name||named?.label,title:c.title||fb.title,date:String(n.date).slice(0,10),
        performers:c.performers,covers:[...aveCovers(j),n.image,bg.full,bg.large].filter(Boolean),jacket:true})};}
    if(!named)return {status:pick.length?'ambiguous':'none',candidates:[]};
  }
  if(j.kind==='uncensored'||named){const sc=scene(j,{label:named?.label||LABELS[j.studio]||'',title:named?cleanTitle(named.title).title:'',date:named?.date||j.date||'',covers:j.kind==='censored'?aveCovers(j):uncensoredCovers(j),jacket:j.kind==='censored'});
    if(j.kind==='uncensored'){let cast=[];try{cast=await uncensoredCast(sc,sceneSearch);}catch{}
      if(cast.length){const c=cleanTitle(sc.title,cast);sc.title=c.title||sc.title;sc.performers=cast;}}
    return {status:'matched',scene:sc};}
  return {status:'none'};
}
