import test from 'node:test';
import assert from 'node:assert/strict';
const lib=await import('../lib.mjs');
test('resume points: kept mid-way, dropped near the start, near the end, or when the video ends',()=>{
  const {nextPositions}=lib,now=1000;
  assert.deepEqual(nextPositions({},'a',600.7,3600,now),{a:{t:600,d:3600,at:now}});
  assert.deepEqual(nextPositions({a:{t:600,d:3600,at:1}},'a',5,3600,now),{});
  assert.deepEqual(nextPositions({a:{t:600,d:3600,at:1}},'a',3580,3600,now),{});
  assert.deepEqual(nextPositions({a:{t:600,d:3600,at:1}},'a',Infinity,3600,now),{});
  assert.deepEqual(nextPositions({a:{t:600,d:3600,at:1}},'a',NaN,3600,now),{a:{t:600,d:3600,at:1}});
  const all=nextPositions({x:{t:20,d:0,at:1},y:{t:20,d:0,at:2}},'z',50,0,3,2);
  assert.deepEqual(Object.keys(all).sort(),['y','z']);
});
test('cover candidates: alternatives in order, no duplicates, no unsafe URLs',()=>{
  const item={poster:'https://a.example/1.jpg',altPosters:['https://a.example/2.jpg','https://a.example/1.jpg'],
    scene:{posterAlt:['javascript:alert(1)','https://a.example/3.jpg']},fallback:{poster:'https://a.example/2.jpg'}};
  assert.deepEqual(lib.posterCandidates(item),['https://a.example/2.jpg','https://a.example/3.jpg']);
});
test('labels, clock and sizes',()=>{
  assert.equal(lib.clock(3725),'1:02:05');assert.equal(lib.clock(65),'1:05');
  assert.equal(lib.fmtSize(3.42*1024**3),'3.42 GB');assert.equal(lib.fmtSize(812*1024**2),'812 MB');
  assert.equal(lib.prettyLabel('MoodyzDiva'),'Moodyz Diva');assert.equal(lib.prettyLabel('Already Spaced'),'Already Spaced');
  const now=new Date(2026,11,19,22,0);
  assert.equal(lib.dayLabel(new Date(2026,11,19,8,0),true,now),'Today');
  assert.equal(lib.dayLabel(new Date(2026,11,18,23,0),true,now),'Yesterday');
  assert.equal(lib.dayLabel(new Date(2025,0,2),true,now),'Jan 2, 2025');
});
