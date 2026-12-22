import test from 'node:test';import assert from 'node:assert/strict';import {groupByPerformer,performerName} from '../lib.mjs';
const v=(id,...p)=>({id,p});
test('folders: performers with enough videos, most first; two spellings are one person',()=>{
  const list=[v(1,'Ann A'),v(2,'ann a','Bea B'),v(3,'Ann A','Bea B'),v(4,'Bea B'),v(5,'Bea B'),v(6,'清野咲'),v(7,'清野咲'),v(8,'Saki Seino'),v(9,'Cat C')];
  const g=groupByPerformer(list,x=>x.p.map(performerName));
  assert.deepEqual(g.map(x=>[x.name,x.items.length]),[['Bea B',4],['Ann A',3],['Saki Seino',3]]);});
