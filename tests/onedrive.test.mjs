import test from 'node:test';
import assert from 'node:assert/strict';
import {OneDriveSource} from '../onedrive.mjs';
test('range adapter assembles blocks and refreshes an expired URL',async()=>{
  const original=globalThis.fetch;const bytes=Uint8Array.from({length:10},(_,i)=>i);let expired=0;
  globalThis.fetch=async (url,options)=>{
    if(url==='https://example.test/expired'&&expired++===0)return {status:403};
    const [,a,b]=options.headers.Range.match(/bytes=(\d+)-(\d+)/);
    return {status:206,arrayBuffer:async()=>bytes.slice(Number(a),Number(b)+1).buffer};
  };
  try{
    const source=new OneDriveSource({id:'fictional',size:10,'@content.downloadUrl':'https://example.test/expired'},async()=> 'https://example.test/fresh');
    source.blockSize=4;
    assert.deepEqual(new Uint8Array(await source.read(2,6)),Uint8Array.from([2,3,4,5,6,7]));
    assert.equal(source.url,'https://example.test/fresh');
    source.close();
  }finally{globalThis.fetch=original;}
});
test('AVI files are listed and routed to movi-player; MP4 stays native',async()=>{
  const {isVideoName,needsMovi,startsInSoftware}=await import('../onedrive.mjs');
  assert.equal(isVideoName('1Pondo.2012.11.28.Title.720p.avi'),true);
  assert.equal(isVideoName('Label.2020.01.01.Title.MP4'),true);
  assert.equal(isVideoName('Title-fanart.jpg'),false);
  assert.equal(isVideoName('Title.wmv'),false);
  assert.equal(needsMovi('Title.AVI'),true);
  assert.equal(needsMovi('Title.mp4'),false);
  assert.equal(needsMovi('EMPIRE.2012.07.12.Title.mkv'),true);
  assert.equal(startsInSoftware('Title.avi'),true);
  assert.equal(startsInSoftware('Title.mkv'),false);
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
});
test('fanart pairs with its own video only, per folder',async()=>{
  const {artKey}=await import('../onedrive.mjs');
  const a={name:'Scene.One.mp4',parentReference:{id:'folderA'}},b={name:'scene.one.mkv',parentReference:{id:'folderB'}};
  const fanart={name:'Scene.One-fanart.jpg',parentReference:{id:'folderA'}};
  assert.equal(artKey(fanart,'Scene.One'),artKey(a));
  assert.notEqual(artKey(a),artKey(b));
});
