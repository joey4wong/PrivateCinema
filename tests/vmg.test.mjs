import test from 'node:test';
import assert from 'node:assert/strict';
import {parseFilename,findScene,seconds} from '../vmg.mjs';

const node=(slug,title,date,models,extra={})=>({slug,title,releaseDate:date+'T17:00:00.000Z',runLength:extra.run||'00:30:00',
  models:models.map(name=>({name})),categories:(extra.cats||[]).map(name=>({name})),
  images:{poster:[{src:`https://cdn.example-label.com/${slug}.jpg`,width:1920}]}});
// Fictional catalog; site key must be one of the supported labels, posters are filtered by host.
const fake=(nodes)=>({calls:0,async search(){this.calls++;return nodes;},async scene(){return null;}});

test('filename parsing reads label, date and scene words',()=>{
  assert.deepEqual(parseFilename('BlackedRaw.18.07.16.Fictional.Person.Some.Title.XXX.2160p.mp4'),{site:'blackedraw',date:'2018-07-16',text:['fictional','person','some','title']});
  assert.deepEqual(parseFilename('Fictional Person Blacked Raw 4k.mp4'),{site:'blackedraw',date:'',text:['fictional','person']});
  assert.equal(parseFilename('Fictional Person Blacked.mp4').site,'blacked');
  assert.equal(parseFilename('Tushy 2024-13-40 a b.mp4').date,'');
  assert.equal(parseFilename('random home video.mp4').site,'');
  assert.equal(seconds('00:40:44'),2444);
});

test('release date picks the single scene; no date with two scenes stays ambiguous',async()=>{
  const nodes=[node('one','Scene One','2018-07-16',['Fictional Person','Other Actor']),node('two','Scene Two','2019-01-01',['Fictional Person'])];
  const dated=await findScene('blackedraw 18 07 16 fictional person scene one xxx.mp4',fake(nodes));
  assert.equal(dated.status,'matched');assert.equal(dated.scene.slug,'one');
  const undated=await findScene('Fictional Person BlackedRaw.mp4',fake(nodes));
  assert.equal(undated.status,'ambiguous');assert.equal(undated.candidates.length,2);
});

test('keywords and duration break ties; unsupported names never query',async()=>{
  const nodes=[node('a','Alpha','2020-01-01',['Fictional Person'],{run:'00:33:55'}),node('b','Bravo','2021-01-01',['Fictional Person'],{run:'00:48:29',cats:['gangbang']})];
  assert.equal((await findScene('Fictional Person BlackedRaw GangBang.mp4',fake(nodes))).scene.slug,'b');
  assert.equal((await findScene('Fictional Person BlackedRaw.mp4',fake(nodes),{durationSec:2034})).scene.slug,'a');
  assert.equal((await findScene('Fictional Person BlackedRaw.mp4',fake(nodes),{durationSec:2600})).status,'ambiguous');
  const client=fake(nodes);assert.equal((await findScene('holiday clip.mp4',client)).status,'unsupported');assert.equal(client.calls,0);
});

test('a lone scene for the performer is accepted only when the search was complete',async()=>{
  const one=[node('solo','Solo','2020-02-14',['Fictional Person'])];
  assert.equal((await findScene('Fictional Person Blacked.mp4',fake(one))).status,'matched');
  const full=[...one,...Array.from({length:29},(_,i)=>node('x'+i,'Other '+i,'2020-01-01',['Someone Else']))];
  assert.equal((await findScene('Fictional Person Blacked.mp4',fake(full))).status,'ambiguous');
});

test('poster URLs outside the label domain are dropped',async()=>{
  const n=node('one','Scene One','2018-07-16',['Fictional Person']);n.images.poster=[{src:'https://evil.test/x.jpg',width:1920},{src:'https://cdn.blackedraw.com/x.jpg',width:1920}];
  const r=await findScene('blackedraw 18 07 16 fictional person.mp4',fake([n]));
  assert.equal(r.scene.poster,'https://cdn.blackedraw.com/x.jpg');
});
