#!/usr/bin/env node
// Export a minimal encrypted metadata snapshot from Peach. No filesystem/media-source scanning.
import {readFile, writeFile, mkdir, rm, rename} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {createInterface} from 'node:readline/promises';
import {stdin, stdout} from 'node:process';
import {encryptCatalog, encryptImage, resealCatalog} from '../crypto.mjs';

const args = process.argv.slice(2);
const value = flag => {const n=args.indexOf(flag); return n >= 0 ? args[n+1] : undefined;};
if (args.includes('--help')) {console.log('Usage: node scripts/export-peach.mjs --url http://127.0.0.1:8900 [--out ./private] [--password-file /private/path]'); process.exit(0);}
const base = value('--url') || process.env.PEACH_URL;
const token = process.env.PEACH_TOKEN || '';
const out = resolve(value('--out') || 'private');
if (!base) {console.error('Peach URL required via --url or PEACH_URL.'); process.exit(1);}
const server = new URL(base);
if (!['http:','https:'].includes(server.protocol) || server.username || server.password || server.search || server.hash) throw new Error('Use a clean HTTP(S) Peach origin');
if (server.protocol === 'http:' && !['localhost','127.0.0.1','[::1]'].includes(server.hostname)) throw new Error('Remote Peach must use HTTPS');
const origin = server.origin;
async function request(route, allowMissing = false) {
  const url = new URL(route, origin);
  const response = await fetch(url, {headers:token ? {'X-Token':token} : {},redirect:'error'});
  if (allowMissing && response.status === 404) return null;
  if (!response.ok) throw new Error(`Peach ${url.pathname}: HTTP ${response.status}`);
  return response;
}
let password = '';
if (value('--password-file')) password = (await readFile(value('--password-file'),'utf8')).trimEnd();
else if (process.env.CATALOG_PASSWORD) password = process.env.CATALOG_PASSWORD;
else if (stdin.isTTY) {
  const rl = createInterface({input:stdin,output:stdout});
  try { password = await rl.question('Catalog password (visible while typing; use --password-file to avoid this): '); }
  finally { rl.close(); }
}
if (password.length < 12) throw new Error('Catalog password must be at least 12 characters. Use --password-file for private input.');
const records=[]; let offset=0;
for (;;) {
  const response=await request(`/api/items?limit=200&offset=${offset}&count=0`);
  const data=await response.json();
  if (!Array.isArray(data.items)) throw new Error('Unexpected Peach list response');
  records.push(...data.items);
  offset += data.items.length;
  if (!data.has_more) break;
  if (!data.items.length || offset > 100000) throw new Error('Invalid Peach pagination');
}
// Fail rather than publish an accidentally empty snapshot of a previously populated library.
const previous = await readFile(join(out,'catalog.enc.json'),'utf8').catch(()=>null);
if (previous && !records.length && !args.includes('--allow-empty')) throw new Error('Peach returned no records; add --allow-empty only if intentional');
const entries=[];
for (const record of records) {
  const title=String(record.name || record.title || record.code || '').trim();
  if (!title) continue;
  const id=String(record.id ?? '');
  const code=typeof record.code === 'string' ? record.code.trim() : '';
  // Only explicitly allowlisted fields. Never include path, source URL, credentials or video bytes.
  entries.push({id,title,subtitle:code,poster:'',video:''});
}
const {envelope,key}=await encryptCatalog(entries,password);
const staging=out+'.staging-'+process.pid;
await rm(staging,{recursive:true,force:true}); await mkdir(join(staging,'covers'),{recursive:true});
const connection = await readFile(join(out,'connection.enc.json')).catch(e => e.code === 'ENOENT' ? null : Promise.reject(e));
if (connection) await writeFile(join(staging,'connection.enc.json'),connection);
let covers=0;
try {
  for (let i=0;i<entries.length;i++) {
    const code=entries[i].subtitle;
    if (!code) continue;
    const image=await request(`/cover?code=${encodeURIComponent(code)}&thumb=1`,true);
    if (!image) continue;
    const bytes=new Uint8Array(await image.arrayBuffer());
    if (!bytes.length || bytes.length > 8_000_000) continue;
    const type=image.headers.get('content-type')?.split(';')[0] || '';
    if (!['image/jpeg','image/png','image/webp'].includes(type)) continue;
    const name=String(i+1).padStart(6,'0')+'.bin';
    await writeFile(join(staging,'covers',name),await encryptImage(bytes,key));
    entries[i].poster=`covers/${name}`; entries[i].posterType=type;
    covers++;
  }
  // The manifest must be encrypted after poster references are assigned.
  const final=await resealCatalog(entries,key,envelope);
  await writeFile(join(staging,'catalog.enc.json'),JSON.stringify(final));
  await rm(out+'.previous',{recursive:true,force:true});
  try {await rename(out,out+'.previous');} catch(e) {if (e.code !== 'ENOENT') throw e;}
  await rename(staging,out);
  console.log(`Exported ${entries.length} records and ${covers} encrypted covers to ${out}. No video links exported.`);
} catch(e) {await rm(staging,{recursive:true,force:true}); throw e;}
