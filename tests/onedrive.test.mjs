import test from 'node:test';
import assert from 'node:assert/strict';
test('video files are listed by extension',async()=>{
  const {isVideoName}=await import('../onedrive.mjs');
  assert.equal(isVideoName('Label.2020.01.01.Title.MP4'),true);
  assert.equal(isVideoName('Title-fanart.jpg'),false);
  assert.equal(isVideoName('Title.wmv'),false);
});
test('video is hidden until a nonzero upload has been quiet for 10 minutes',async()=>{
  const {isReadyVideo}=await import('../onedrive.mjs');
  const now=Date.parse('2026-12-16T15:00:00Z');
  const item={name:'new.mp4',size:500,file:{hashes:{quickXorHash:'committed'}},lastModifiedDateTime:'2026-12-16T14:49:00Z'};
  assert.equal(isReadyVideo(item,now),true);
  assert.equal(isReadyVideo({...item,size:0},now),false);
  assert.equal(isReadyVideo({...item,file:{}},now),false);
  assert.equal(isReadyVideo({...item,lastModifiedDateTime:'2026-12-16T14:55:00Z'},now),false);
  assert.equal(isReadyVideo({...item,name:'new.mp4.part'},now),false);
  assert.equal(isReadyVideo({...item,lastModifiedDateTime:undefined,createdDateTime:undefined},now),false);
  // Renamed long after upload: shown right away. A fresh upload still waits.
  assert.equal(isReadyVideo({...item,createdDateTime:'2026-12-16T13:00:00Z',lastModifiedDateTime:'2026-12-16T14:58:00Z'},now),true);
  assert.equal(isReadyVideo({...item,createdDateTime:'2026-12-16T14:40:00Z',lastModifiedDateTime:'2026-12-16T14:58:00Z'},now),false);
  assert.equal(isReadyVideo({...item,file:{},createdDateTime:'2026-12-16T13:00:00Z'},now),false);
});
test('fanart pairs with its own video only, per folder',async()=>{
  const {artKey}=await import('../onedrive.mjs');
  const a={name:'Scene.One.mp4',parentReference:{id:'folderA'}},b={name:'scene.one.mkv',parentReference:{id:'folderB'}};
  const fanart={name:'Scene.One-fanart.jpg',parentReference:{id:'folderA'}};
  assert.equal(artKey(fanart,'Scene.One'),artKey(a));
  assert.notEqual(artKey(a),artKey(b));
});
test('videos in a subfolder carry the top-level subfolder; root videos and dot-folders carry none',async()=>{
  const pages={};
  const vid=(id,name,parent)=>({id,name,size:5,file:{hashes:{quickXorHash:'h'}},createdDateTime:'2020-01-01T00:00:00Z',lastModifiedDateTime:'2020-01-01T00:00:00Z',parentReference:{driveId:'D',id:parent}});
  const dir=(id,name)=>({id,name,folder:{},parentReference:{driveId:'D'}});
  pages.root={value:[vid('v1','Root.mp4','root'),dir('a','Riley Reid'),dir('h','.hidden')]};
  pages.a={value:[vid('v2','A.mp4','a'),dir('a2','Deep')]};pages.a2={value:[vid('v3','Deep.mp4','a2')]};pages.h={value:[vid('v4','H.mp4','h')]};
  const ls=new Map([['pc:ms:tokens2',JSON.stringify({access:'t',exp:Date.now()+3600e3,refresh:'r',start:Date.now(),at:Date.now()})]]);
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>ls.has(k)?ls.get(k):null,setItem:(k,v)=>ls.set(k,String(v)),removeItem:k=>ls.delete(k)}});
  const real=globalThis.fetch;globalThis.fetch=async url=>{const m=String(url).match(/items\/([^/]+)\/children/);const id=m?decodeURIComponent(m[1]):'';const body=pages[id]||pages.root;if(!pages[id]&&id!=='7425753D42513F15!sffd6a19270b64e5a8f9dd0686ece6095')throw new Error('unexpected '+url);return new Response(JSON.stringify(body),{status:200,headers:{'content-type':'application/json'}});};
  try{const od=await import('../onedrive.mjs');const list=await od.listLibrary();
    const by=Object.fromEntries(list.map(x=>[x.id,x.pcFolder?.name||null]));
    assert.deepEqual(by,{v1:null,v2:'Riley Reid',v3:'Riley Reid',v4:null});}finally{globalThis.fetch=real;}});
test('the saved listing keeps only what the page reads',async()=>{
  const {slimItem,isReadyVideo,thumbnail,durationSeconds,artKey}=await import('../onedrive.mjs');
  const now=Date.parse('2026-12-30T15:00:00Z');
  const full={id:'D!s1',name:'A.2020.01.01.Title.mp4',size:900,eTag:'"e1"',cTag:'c',webUrl:'https://x',createdBy:{user:{}},lastModifiedBy:{user:{}},
    createdDateTime:'2026-12-01T00:00:00Z',lastModifiedDateTime:'2026-12-01T00:00:00Z','@content.downloadUrl':'https://dl','@microsoft.graph.downloadUrl':'https://dl',
    file:{mimeType:'video/mp4',hashes:{quickXorHash:'q',sha256Hash:'s'}},video:{duration:61000},parentReference:{driveId:'D',id:'D!p',path:'/drive/x'},pcFolder:{id:'D!f',name:'F'},
    thumbnails:[{id:'0',small:{url:'s'},medium:{url:'m'},large:{url:'L',width:800}}]};
  const slim=slimItem(full);
  assert.equal(isReadyVideo(slim,now),true);
  assert.equal(thumbnail(slim),'L');assert.equal(durationSeconds(slim),61);assert.equal(artKey(slim),artKey(full));
  assert.deepEqual(slim.pcFolder,{id:'D!f',name:'F'});
  for(const k of ['@content.downloadUrl','@microsoft.graph.downloadUrl','webUrl','createdBy','cTag'])assert.equal(k in slim,false);
  assert.deepEqual(slim.thumbnails,[{large:{url:"L"}}]);assert.deepEqual(slim.file.hashes,{quickXorHash:"q"});
});
