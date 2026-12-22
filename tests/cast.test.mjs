import test from 'node:test';import assert from 'node:assert/strict';
import {women,findTpdbScene} from '../tpdb.mjs';import {findScene} from '../vmg.mjs';
const p=(name,gender,extra)=>({name,extra:{gender:extra},parent:gender?{extras:{gender}}:null});
test('ThePornDB cast keeps women only, by the parent record',()=>{
  assert.deepEqual(women([p('Ann A','Female'),p('Bob B','Male','Female'),p('No Data',null,'Female')]),['Ann A']);});
test('a ThePornDB match never carries a male name',async()=>{
  const n={id:1,title:'Some Scene Title',date:'2020-01-02',site:{name:'Studio'},performers:[p('Ann A','Female'),p('Bob B','Male')]};
  const r=await findTpdbScene('Studio.2020.01.02.Some.Scene.Title.mp4',{search:async()=>[n]});
  assert.equal(r.status,'matched');assert.deepEqual(r.scene.performers,['Ann A']);});
test('the official catalog has no gender, so no names are kept from it',async()=>{
  const n={slug:'x',title:'Some Scene Title',releaseDate:'2020-01-02',models:[{name:'Ann A'},{name:'Bob B'}],images:{poster:[]}};
  const r=await findScene('BlackedRaw.2020.01.02.Some.Scene.Title.mp4',{search:async()=>[n]});
  assert.equal(r.status,'matched');assert.deepEqual(r.scene.performers,[]);});
