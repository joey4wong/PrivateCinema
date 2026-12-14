import test from 'node:test';
import assert from 'node:assert/strict';
import {detectJav,parseNamed,findJavScene} from '../jav.mjs';
test('codes from raw and renamed names', () => {
  const c=n=>detectJav(n)?.code||null;
  assert.equal(c('HEYZO.2013.11.08.HEYZO-0496.A.Submissive.Girl.Tied.Up.Tight.1080p.mp4'),'HEYZO-0496');
  assert.equal(c('1Pondo.2025.12.27.122725_001.Welcome.to.the.Creampie.1080p.mp4'),'122725_001');
  assert.equal(detectJav('1Pondo.2025.12.27.122725_001.Welcome.mp4').studio,'1pondo');
  assert.equal(detectJav('Caribbeancom.2015.05.15.051515-877.Cumshot.mp4').studio,'caribbeancom');
  assert.equal(c('Catwalk.2015.11.07.CWPBD-138.Catwalk.Poison.138.mp4'),'CWPBD-138');
  assert.equal(c('MugenEntertainment.2015.03.13.MKBD-S94.Kirari.94.mp4'),'MKBD-S94');
  assert.equal(c('SSIS-001.mp4'),'SSIS-001');
  assert.equal(c('Blacked.2020.02.14.So.Deep.1080p.mp4'),null);
  assert.equal(c('InterracialPass.2019.07.24.Tiny.Piper.Perri.Takes.Dredd.12.Inch.Big.Black.Cock.1080p.mp4'),null);
});
test('named title is English only, quality dropped', () => {
  assert.deepEqual(parseNamed('HEYZO.2013.11.08.HEYZO-0496.A.Submissive.Girl.1080p.mp4','HEYZO-0496'),{label:'HEYZO',date:'2013-11-08',title:'A Submissive Girl'});
  assert.equal(parseNamed('FC2.2020.03.04.FC2-PPV-1.妖艶.mp4','FC2-PPV-1').title,'');
});
test('uncensored cover from code; censored jacket from ThePornDB', async () => {
  const h=await findJavScene('HEYZO.2013.11.08.HEYZO-0496.A.Submissive.Girl.1080p.mp4',null);
  assert.equal(h.scene.poster,'https://www.heyzo.com/contents/3000/0496/images/player_thumbnail.jpg');
  assert.equal(h.scene.title,'A Submissive Girl');
  const fake=async()=>[{external_id:'cwpbd-138',date:'2015-11-07',title:'CWPBD-138 - Catwalk Poison 138',site:{name:'Catwalk'},performers:[{name:'Yui Hatano'}],image:'https://img/j.webp',background:{full:'https://img/b.jpg'}},
    {external_id:'cwpbd-1380',date:'2016-01-01',title:'x',site:{name:'y'}}];
  const r=await findJavScene('CWPBD-138.mp4',fake);
  assert.equal(r.status,'matched');assert.equal(r.scene.poster,'https://imgs02.aventertainments.com/new/bigcover/dvd1cwpbd-138.webp');assert.ok(r.scene.posterAlt.includes('https://img/j.webp'));assert.equal(r.scene.jacket,true);
  assert.equal(r.scene.title,'Catwalk Poison 138');assert.deepEqual(r.scene.performers,['Yui Hatano']);
});
import {cleanTitle} from '../jav.mjs';
test('title cleanup', () => {
  assert.deepEqual(cleanTitle('Mkbd-S94 - Kirari 94 Cream Pie Fun : Yui Hatano (Blu-Ray)',[],'MKBD-S94'),{title:'Kirari 94 Cream Pie Fun',performers:['Yui Hatano']});
  assert.deepEqual(cleanTitle('S2Mbd-028 - Encore Vol.28 : Hatano Yui (Blu-Ray Disc)',['Yui Hatano'],'S2MBD-028'),{title:'Encore Vol.28',performers:['Yui Hatano']});
  assert.deepEqual(cleanTitle('Kirari 94 Cream Pie Fun Yui Hatano Blu Ray',['Yui Hatano']),{title:'Kirari 94 Cream Pie Fun',performers:['Yui Hatano']});
  assert.equal(cleanTitle('Sky Angel Vol.93 Yui Hatano',['Yui Hatano']).title,'Sky Angel Vol.93');
});
test('uncensored cast only from a matching title', async () => {
  const scenes=async()=>[{title:'Welcome To The Creampie Cum Toilet: Mio Futaba',site:{name:'1Pondo'},performers:[{name:'Mio Futaba'}]},
    {title:'Some Other Scene',site:{name:'1Pondo'},performers:[{name:'X Y'}]}];
  const r=await findJavScene('1Pondo.2025.12.27.122725_001.Welcome.to.the.Creampie.Cum.Toilet.Mio.Futaba.1080p.mp4',null,scenes);
  assert.equal(r.scene.title,'Welcome to the Creampie Cum Toilet');assert.deepEqual(r.scene.performers,['Mio Futaba']);
  const h=await findJavScene('HEYZO.2015.11.18.HEYZO-1048.After.6.Beautiful.Office.Worker.Gets.Naughty.1080p.mp4',null,async()=>[{title:'Sex Heaven - Risa Shimizu',site:{name:'HEYZO'},performers:[{name:'Risa Shimizu'}]}]);
  assert.deepEqual(h.scene.performers,[]);
});
