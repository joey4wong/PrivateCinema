import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {encryptCatalog,decryptCatalog,encryptImage,decryptImage} from '../crypto.mjs';
const root=resolve(import.meta.dirname,'..');
test('wrong password cannot decrypt the catalog; correct password can decrypt its cover',async()=>{
  const password='test-passphrase-not-real';
  const {envelope,key}=await encryptCatalog([{title:'Fictional title',video:''}],password);
  await assert.rejects(()=>decryptCatalog(envelope,'incorrect-password'));
  assert.equal((await decryptCatalog(envelope,password)).items[0].title,'Fictional title');
  const bytes=new Uint8Array([1,2,3,4]);
  assert.deepEqual(new Uint8Array(await decryptImage(await encryptImage(bytes,key),key)),bytes);
});
test('Peach exporter keeps paths and credentials out; encrypted cover uses catalog key',async()=>{
  const tmp=await mkdtemp(join(tmpdir(),'private-cinema-test-'));
  const jpeg=Buffer.from('ffd8ffd9','hex');
  const server=createServer((req,res)=>{
    assert.equal(req.headers['x-token'],'test-only-token');
    if(req.url.startsWith('/api/items')){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({items:[{id:42,name:'Fictional scene',code:'DEMO-001',path:'/private/never-export',location:'secret'}],has_more:false}));return;}
    if(req.url.startsWith('/cover')){res.setHeader('Content-Type','image/jpeg');res.end(jpeg);return;}
    res.statusCode=404;res.end();
  });
  try{
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
    const url=`http://127.0.0.1:${server.address().port}`;
    const result=await new Promise((resolve,reject)=>{
      const child=spawn(process.execPath,['scripts/export-peach.mjs','--url',url,'--out',join(tmp,'private')],{cwd:root,env:{...process.env,PEACH_TOKEN:'test-only-token',CATALOG_PASSWORD:'test-passphrase-not-real'}});
      let stderr='';child.stderr.on('data',x=>stderr+=x);child.on('close',code=>code===0?resolve(true):reject(new Error(stderr)));
    });
    assert.equal(result,true);
    const raw=await readFile(join(tmp,'private','catalog.enc.json'),'utf8');
    assert.ok(!raw.includes('Fictional scene')&&!raw.includes('never-export')&&!raw.includes('test-only-token'));
    const {items,key}=await decryptCatalog(JSON.parse(raw),'test-passphrase-not-real');
    assert.deepEqual(items,[{id:'42',title:'Fictional scene',subtitle:'DEMO-001',poster:'covers/000001.bin',video:'',posterType:'image/jpeg'}]);
    const cover=await readFile(join(tmp,'private',items[0].poster));
    assert.deepEqual(Buffer.from(await decryptImage(cover,key)),jpeg);
  }finally{server.close();await rm(tmp,{recursive:true,force:true});}
});
