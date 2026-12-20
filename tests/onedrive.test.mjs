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
