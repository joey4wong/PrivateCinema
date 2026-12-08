import test from 'node:test';
import assert from 'node:assert/strict';
import {parseGeneric,findTpdbScene} from '../tpdb.mjs';
const n=(id,title,date,site,perfs)=>({id,title,date,site:{name:site},performers:perfs.map(name=>({name})),background:{large:'https://cdn.example/'+id+'.jpg'}});
const fake=nodes=>({async search(){return nodes;}});
test('generic filename parsing',()=>{
  assert.deepEqual(parseGeneric('JulesJordan.2020.04.22.The.Anal.Queen.Riley.Reid.2160p.mp4'),{label:'julesjordan',date:'2020-04-22',text:['the','anal','queen','riley','reid']});
  assert.equal(parseGeneric('No date here.mp4').date,'');
});
test('unique match on label, date and title',async()=>{
  const r=await findTpdbScene('JulesJordan.2020.04.22.The.Anal.Queen.Riley.Reid.mp4',fake([n(1,'The Anal Queen Riley Reid','2020-04-22','Jules Jordan',['Riley Reid']),n(2,'Other','2020-04-22','Other Site',['X Y'])]));
  assert.equal(r.status,'matched');assert.equal(r.scene.title,'The Anal Queen Riley Reid');
});
test('label must match the site; BTS items are ignored',async()=>{
  const r=await findTpdbScene('CuckoldSessions.2018.05.27.Abella.Danger.mp4',fake([n(1,'Abella Danger','2018-05-27','Cuckold Sessions',['Abella Danger']),n(2,'Abella Danger BTS','2018-05-27','Cuckold Sessions',['Abella Danger'])]));
  assert.equal(r.status,'matched');assert.equal(r.scene.slug,'1');
  assert.equal((await findTpdbScene('Wrongsite.2018.05.27.Abella.Danger.mp4',fake([n(1,'Abella Danger','2018-05-27','Cuckold Sessions',['Abella Danger'])]))).status,'none');
});
test('two equal candidates stay ambiguous; no date is unsupported',async()=>{
  const r=await findTpdbScene('Site.Name.2020.01.01.Same.Title.mp4',fake([n(1,'Same Title','2020-01-01','Site Name',[]),n(2,'Same Title','2020-01-01','Site Name',[])]));
  assert.equal(r.status,'ambiguous');
  assert.equal((await findTpdbScene('Site.Same.Title.mp4',fake([]))).status,'unsupported');
});
