// Run with Node to regenerate the five black alpha plates for login-bg.jpg.
// Coordinates in a 1000 x 603 reference frame, from the far end towards the viewer.
import {deflateSync} from 'node:zlib';
import {writeFileSync} from 'node:fs';
const lamps=[[548,258,26,8,244,7],[545,211,32,11,193,9],[546,175,36,13,154,10],[543,132,41,14,101,17],[545,69,49,18,19,24]];
const W=1000,H=603,exp=Math.exp,sq=x=>x*x;
const plates=lamps.map(()=>Buffer.alloc((W+1)*H));
for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const spots=lamps.map(([cx,cy,w,h,ry,rh],i)=>{
    const u=(x-cx)/w,v=(y-cy)/h;
    // Rounded drum and the shorter, cool reflection immediately above it.
    const bulb=1/(1+exp(13*(u**4+v**4-1.13)));
    const reflection=1/(1+exp(5*((u*1.01)**6+((y-ry)/rh)**4-1)));
    return Math.max(bulb,.96*reflection);
  });
  const protectedLight=Math.max(...spots);
  // Sum contributions first, so surviving lamps still illuminate the whole room.
  const light=lamps.map(([cx,cy,w,h],i)=>{
    const pool=(a,b,c,d)=>exp(-sq((x-a)/c)-sq((y-b)/d));
    const ceiling=pool(cx,cy-6,w*3,h*2.4), depth=[66,106,155,231,356][i];
    const wall=pool(540-depth,308,depth*.6,295)+pool(540+depth,298,depth*.67,310);
    const end=i===0?pool(553,329,86,123):0;
    const floor=pool(535,508+24*i,58+24*i,24+6*i);
    return [.68,.79,.92,1.05,1.23][i]+1.6*ceiling+.96*wall+1.04*end+.88*floor;
  });
  // Alpha plates composite multiplicatively. Remove only this fixture's share
  // of the remaining light; keep a trace of reflected light for the final fade.
  let remaining=light.reduce((a,b)=>a+b,.49);
  light.forEach((share,i)=>{
    const alpha=(share/remaining)*(1-protectedLight)+.985*spots[i];
    remaining-=share;
    plates[i][y*(W+1)+1+x]=Math.round(255*Math.min(1,alpha));
  });
}
const uint=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n>>>0);return b};
function chunk(name,data){const block=Buffer.concat([Buffer.from(name),data]);let c=-1;for(const b of block){c^=b;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0)}return Buffer.concat([uint(data.length),block,uint(~c)])}
plates.forEach((data,i)=>writeFileSync(new URL(`../hall-${i+1}.png`,import.meta.url),Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',Buffer.concat([uint(W),uint(H),Buffer.from([8,3,0,0,0])])),chunk('PLTE',Buffer.alloc(768)),chunk('tRNS',Buffer.from(Array.from({length:256},(_,j)=>j))),chunk('IDAT',deflateSync(data,{level:9})),chunk('IEND',Buffer.alloc(0))])));
