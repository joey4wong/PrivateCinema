import test from 'node:test';import assert from 'node:assert/strict';import {groupByPerformer,performerName} from '../lib.mjs';
const v=(id,...p)=>({id,p});
test('folders: performers with enough videos, most first; two spellings are one person',()=>{
  const list=[v(1,'Ann A'),v(2,'ann a','Bea B'),v(3,'Ann A','Bea B'),v(4,'Bea B'),v(5,'Bea B'),v(6,'清野咲'),v(7,'清野咲'),v(8,'Saki Seino'),v(9,'Cat C')];
  const g=groupByPerformer(list,x=>x.p.map(performerName));
  assert.deepEqual(g.map(x=>[x.name,x.items.length]),[['Bea B',4],['Ann A',3],['Saki Seino',3]]);});
test('folders: given-name-first and family-name-first spellings are one folder',()=>{
  const list=[v(1,'Seino Saki'),v(2,'Seino Saki'),v(3,'清野咲'),v(4,'Saki No Saki'),v(5,'Hatano Yui'),v(6,'Yui Hatano'),v(7,'Yui Hatano')];
  const g=groupByPerformer(list,x=>x.p.map(performerName));
  assert.deepEqual(g.map(x=>x.items.length),[4,3]);
  assert.equal(performerName('Saki No Saki'),'Saki Seino');});
test('folders: own OneDrive subfolders come first, any size; a same-name performer joins it; others group as before',async()=>{
  const {groupLibrary}=await import('../lib.mjs');
  const d=(id,dir,...p)=>({id,dir,p});
  const A={id:'fA',name:'Riley Reid'},B={id:'fB',name:'Best of 2024'};
  const list=[d(1,A,'Riley Reid'),d(2,B,'Ann A'),d(3,null,'riley reid'),d(4,null,'Ann A'),d(5,null,'Ann A'),d(6,null,'Ann A'),d(7,null,'Cat C')];
  const g=groupLibrary(list,x=>x.dir,x=>x.p,3);
  assert.deepEqual(g.map(x=>[x.name,x.items.map(i=>i.id)]),[['Best of 2024',[2]],['Riley Reid',[1,3]],['Ann A',[4,5,6]]]);
  assert.equal(g[0].dir,true);assert.equal(g[2].dir,undefined);});
