import test from 'node:test';
import assert from 'node:assert/strict';
const mem=new Map();globalThis.localStorage={getItem:k=>mem.has(k)?mem.get(k):null,setItem:(k,v)=>mem.set(k,String(v)),removeItem:k=>mem.delete(k)};
const {companionStem,needsSignIn}=await import('../msauth.mjs');
test('companion files of a video share its stem',()=>{
  const stem='1Pondo.2012.11.28.To.Your.Hearts.Content.More.and.More.720p';
  for(const n of [stem+'.nfo',stem+'.jpg',stem+'-fanart.jpg',stem+'-poster.jpg',stem+'.en.srt',stem+'.srt'])assert.equal(companionStem(n),stem,n);
  // A longer title that only starts with the same words is another video's file.
  assert.notEqual(companionStem(stem+'.Part.2.jpg'),stem);
  assert.notEqual(companionStem('Other.Title.nfo'),stem);
});
test('sign-in is needed only without tokens or after the 24-hour refresh window',()=>{
  mem.clear();assert.equal(needsSignIn(),true);
  mem.set('pc:ms:tokens2',JSON.stringify({access:'a',refresh:'r',exp:Date.now()+3600e3,at:Date.now()}));assert.equal(needsSignIn(),false);
  mem.set('pc:ms:tokens2',JSON.stringify({access:'a',refresh:'r',exp:Date.now()-1,at:Date.now()-3600e3}));assert.equal(needsSignIn(),false);
  mem.set('pc:ms:tokens2',JSON.stringify({access:'a',refresh:'r',exp:Date.now()-1,at:Date.now()-24*3600e3}));assert.equal(needsSignIn(),true);
  // 2-hour sign-in: over the limit even with a fresh access token.
  mem.set('pc:ms:tokens2',JSON.stringify({access:'a',refresh:'r',exp:Date.now()+3600e3,at:Date.now()-2.1*3600e3}));assert.equal(needsSignIn(),true);
});
