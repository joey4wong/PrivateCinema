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
test('subtitles: SRT becomes WebVTT',()=>{
  const {srtToVtt}=lib;
  const srt='\uFEFF1\r\n00:00:01,500 --> 00:00:04,000 X1:10\r\n{\\an8}<font color="#fff">Hello</font>\r\nthere\r\n\r\n2\r\n0:00:05,2 --> 0:01:06,25\r\n第二行\r\n\r\n\r\n3\r\n00:00:07,000 --> 00:00:08,000\r\n\r\n';
  assert.equal(srtToVtt(srt),'WEBVTT\n\n00:00:01.500 --> 00:00:04.000\nHello\nthere\n\n00:00:05.200 --> 00:01:06.250\n第二行\n');
  assert.equal(srtToVtt('WEBVTT\n\n00:01.000 --> 00:02.000\nx\n'),'WEBVTT\n\n00:01.000 --> 00:02.000\nx\n');
});
test('subtitles: UTF-8, BOM and GBK files decode',()=>{
  const {decodeSubtitle}=lib;
  assert.equal(decodeSubtitle(new TextEncoder().encode('中文')),'中文');
  assert.equal(decodeSubtitle(new Uint8Array([0xEF,0xBB,0xBF,0x41])),'A');
  assert.equal(decodeSubtitle(new Uint8Array([0xD6,0xD0,0xCE,0xC4])),'中文'); // GBK
});
test('subtitles pair with their own video, Chinese first',()=>{
  const {subtitlesFor}=lib;
  const v={name:'Scene.One.mp4',parentReference:{id:'A'}};
  const subs={A:[{name:'Scene.One.en.srt'},{name:'Scene.One.srt'},{name:'scene.one.chs.srt'},{name:'Scene.One.Two.srt'},{name:'Scene.Onex.srt'}],B:[{name:'Scene.One.srt'}]};
  assert.deepEqual(subtitlesFor(v,subs).map(s=>[s.name,s.label,s.lang]),[['scene.one.chs.srt','Chinese','zh'],['Scene.One.srt','Subtitles',''],['Scene.One.en.srt','English','en'],['Scene.One.Two.srt','Two','']]);
  assert.deepEqual(subtitlesFor({name:'x.mp4',parentReference:{id:'A'}},subs),[]);
});
