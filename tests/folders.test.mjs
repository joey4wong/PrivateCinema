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
