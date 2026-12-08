import {decryptCatalog,decryptImage} from './crypto.mjs';
const $ = id => document.getElementById(id);
const grid=$('grid'),empty=$('empty'),search=$('search'),overlay=$('overlay'),host=$('playerHost');
let entries=[],key=null,posterUrls=[],player=null,loadVersion=0;
const demo=new URLSearchParams(location.search).get('demo')==='1';
const sample={id:'demo',title:'Playback demo',subtitle:'Sample video · no personal media',poster:'',video:'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4'};
const allowedUrl=value=>{if(typeof value!=='string'||!value)return '';try{const u=new URL(value,location.href);return ['https:','http:'].includes(u.protocol)?u.href:'';}catch{return '';}};
function fallback(){const n=document.createElement('span');n.className='poster-fallback';n.setAttribute('aria-hidden','true');n.textContent='◈';return n;}
function render(){
  const q=search.value.trim().toLocaleLowerCase();const shown=entries.filter(x=>x.title.toLocaleLowerCase().includes(q));
  for(const url of posterUrls)URL.revokeObjectURL(url);posterUrls=[];grid.replaceChildren();
  for(const item of shown){
    const card=document.createElement('button');card.className='card';card.type='button';card.setAttribute('aria-label',`Play ${item.title}`);
    const poster=document.createElement('div');poster.className='poster';poster.append(fallback());
    if(item.poster&&key){const img=document.createElement('img');img.alt='';img.loading='lazy';
      img.dataset.poster=item.poster;img.dataset.type=item.posterType||'image/jpeg';
      img.onerror=()=>{img.remove();if(!poster.querySelector('.poster-fallback'))poster.append(fallback());};
      poster.replaceChildren(img);observer.observe(img);
    }
    const title=document.createElement('div');title.className='card-title';title.textContent=item.title;
    const sub=document.createElement('div');sub.className='card-sub';sub.textContent=item.subtitle||'';
    card.append(poster,title,sub);card.addEventListener('click',()=>play(item));grid.append(card);
  }
  $('count').textContent=`${entries.length} ${entries.length===1?'video':'videos'}`;
  $('status').textContent=q?`${shown.length} found`:demo?'DEMO MODE':'';
  empty.hidden=shown.length>0;empty.querySelector('h2').textContent=q?'No matching videos':'Your library is ready';
  empty.querySelector('p').textContent=q?'Try another search.':'No videos have been connected yet. This page contains no media or account information.';
}
const observer=new IntersectionObserver(async records=>{
  for(const record of records){if(!record.isIntersecting)continue;const img=record.target;observer.unobserve(img);
    try{const ref=img.dataset.poster;if(!/^covers\/\d{6}\.bin$/.test(ref))throw new Error('Invalid cover path');
      const response=await fetch(`./private/${ref}`,{cache:'no-store'});if(!response.ok)throw new Error('Cover unavailable');
      const bytes=await decryptImage(new Uint8Array(await response.arrayBuffer()),key);
      if(!img.isConnected)return;const url=URL.createObjectURL(new Blob([bytes],{type:img.dataset.type}));posterUrls.push(url);img.src=url;
    }catch{const parent=img.parentElement;img.remove();if(parent&&!parent.querySelector('.poster-fallback'))parent.append(fallback());}
  }
},{rootMargin:'300px'});
function message(text){host.replaceChildren();const n=document.createElement('div');n.className='player-message';n.textContent=text;host.append(n);}
async function play(item){
  const version=++loadVersion;$('playerTitle').textContent=item.title;overlay.hidden=false;document.body.style.overflow='hidden';$('close').focus();
  const url=allowedUrl(item.video);if(!url){message('Video source not connected yet.');return;}
  message('Loading player…');
  try{
    await Promise.race([import('./vendor/movi-player/0.4.1/element.js'),new Promise((_,reject)=>setTimeout(()=>reject(new Error('Player timeout')),12000))]);
    await customElements.whenDefined('movi-player');if(version!==loadVersion)return;
    const el=document.createElement('movi-player');el.setAttribute('controls','');el.setAttribute('fallback','native');el.setAttribute('playsinline','');el.src=url;
    host.replaceChildren(el);player=el;el.play().catch(()=>{});
  }catch{
    if(version!==loadVersion)return;
    const el=document.createElement('video');el.controls=true;el.playsInline=true;el.preload='metadata';el.src=url;
    el.addEventListener('error',()=>message('Could not play this format or load this video.'));host.replaceChildren(el);player=el;el.play().catch(()=>{});
  }
}
function close(){loadVersion++;if(player){player.pause?.();if(player.tagName==='VIDEO')player.removeAttribute('src');else player.src=null;player=null;}host.replaceChildren();overlay.hidden=true;document.body.style.overflow='';}
$('close').addEventListener('click',close);overlay.addEventListener('click',e=>{if(e.target===overlay)close();});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!overlay.hidden)close();});search.addEventListener('input',render);
$('unlockForm').addEventListener('submit',async e=>{
  e.preventDefault();const input=$('password');$('unlockError').textContent='';$('unlockBtn').disabled=true;
  try{const response=await fetch('./private/catalog.enc.json',{cache:'no-store'});if(!response.ok)throw new Error('Catalog unavailable');
    const envelope=await response.json();const result=await decryptCatalog(envelope,input.value);key=result.key;
    entries=result.items.filter(x=>x&&typeof x.title==='string'&&x.title.trim()).map(x=>({id:String(x.id||''),title:x.title,subtitle:String(x.subtitle||''),poster:String(x.poster||''),posterType:String(x.posterType||''),video:allowedUrl(x.video)}));
    input.value='';$('unlock').hidden=true;$('library').hidden=false;render();
  }catch{$('unlockError').textContent='Could not unlock the catalog. Check the password.';}finally{$('unlockBtn').disabled=false;}
});
async function init(){if(demo){entries=[sample];$('library').hidden=false;render();return;}
  try{const response=await fetch('./private/catalog.enc.json',{method:'HEAD',cache:'no-store'});
    if(response.ok){$('unlock').hidden=false;$('library').hidden=true;return;}
  }catch{}
  $('library').hidden=false;render();
}
init();
