// Scroll ruler: a thin vertical scale on the right edge, shown while the page scrolls and faded out about a
// second after it stops. One tick is roughly one mouse-wheel notch (100px of scroll), so the number of ticks
// says how many scrolls the page is long; every fifth tick is longer. A pink marker shows where you are, and
// the ticks next to it grow a little, like a magnified ruler. Display only: it never takes clicks.
const NOTCH=100,MIN_GAP=4,HIDE_AFTER=1000;
const lib=document.getElementById('library');
const el=document.createElement('div');el.className='scroll-ruler';el.setAttribute('aria-hidden','true');
const scale=document.createElement('div');scale.className='sr-scale';
const mark=document.createElement('div');mark.className='sr-mark';
el.append(scale,mark);document.body.append(el);
let ticks=[],built='',hideT=0,raf=0;
const maxScroll=()=>Math.max(0,document.documentElement.scrollHeight-innerHeight);
// Rebuild the ticks only when the page length or the ruler height changes.
function build(){const max=maxScroll(),h=scale.clientHeight,key=max+'|'+h;if(key===built)return;built=key;
  let n=Math.max(1,Math.round(max/NOTCH));const step=Math.max(1,Math.ceil(n*MIN_GAP/Math.max(h,1)));n=Math.ceil(n/step);
  const frag=document.createDocumentFragment();ticks=[];
  for(let i=0;i<=n;i++){const t=document.createElement('i');t.style.top=(i/n*100)+'%';if((i*step)%5===0)t.className='major';frag.append(t);ticks.push(i/n);}
  scale.replaceChildren(frag);}
function update(){raf=0;build();const max=maxScroll(),f=max?Math.min(1,Math.max(0,scrollY/max)):0,h=scale.clientHeight;
  mark.style.transform=`translateY(${(f*h).toFixed(1)}px)`;
  const kids=scale.children;
  for(let i=0;i<kids.length;i++){const d=Math.abs(ticks[i]-f)*h,k=Math.max(0,1-d/28);kids[i].style.setProperty('--k',k.toFixed(2));}}
function onScroll(){if(lib.hidden||maxScroll()<innerHeight*.5){el.classList.remove('show');return;}
  el.classList.add('show');if(!raf)raf=requestAnimationFrame(update);
  clearTimeout(hideT);hideT=setTimeout(()=>el.classList.remove('show'),HIDE_AFTER);}
addEventListener('scroll',onScroll,{passive:true});
addEventListener('resize',()=>{built='';if(el.classList.contains('show'))update();});
