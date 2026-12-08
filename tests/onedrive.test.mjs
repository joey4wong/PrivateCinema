import test from 'node:test';
import assert from 'node:assert/strict';
import {OneDriveSource} from '../onedrive.mjs';
test('range adapter assembles blocks and refreshes an expired URL',async()=>{
  const original=globalThis.fetch;const bytes=Uint8Array.from({length:10},(_,i)=>i);let expired=0;
  globalThis.fetch=async (url,options)=>{
    if(url==='https://example.test/expired'&&expired++===0)return {status:403};
    const [,a,b]=options.headers.Range.match(/bytes=(\d+)-(\d+)/);
    return {status:206,arrayBuffer:async()=>bytes.slice(Number(a),Number(b)+1).buffer};
  };
  try{
    const source=new OneDriveSource({id:'fictional',size:10,'@content.downloadUrl':'https://example.test/expired'},async()=> 'https://example.test/fresh');
    source.blockSize=4;
    assert.deepEqual(new Uint8Array(await source.read(2,6)),Uint8Array.from([2,3,4,5,6,7]));
    assert.equal(source.url,'https://example.test/fresh');
    source.close();
  }finally{globalThis.fetch=original;}
});
