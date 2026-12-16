// Keeps conflux/token.json fresh for the Conflux extension. The token is OneDrive's anonymous "Badger" token
// (the same one any visitor's browser gets for a share link; it is not tied to an account and opens nothing by itself).
// Conflux's ctx.http.post does not send request bodies, so the extension reads this file with a GET instead.
import { readFile, writeFile } from 'node:fs/promises';
const FILE = 'conflux/token.json', KEEP_MS = 3 * 86400000;
const old = JSON.parse(await readFile(FILE, 'utf8').catch(() => '{}'));
if (process.env.FORCE !== '1' && Date.parse(old.expiryTimeUtc) - Date.now() > KEEP_MS) { console.log('Token still valid until', old.expiryTimeUtc); process.exit(0); }
const r = await fetch('https://api-badgerp.svc.ms/v1.0/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ appId: '5cbed6ac-a083-4e14-b191-b4ba07653de2' }) });
const j = await r.json();
if (!r.ok || !j.token) throw new Error('Token request failed: HTTP ' + r.status);
await writeFile(FILE, JSON.stringify({ token: j.token, expiryTimeUtc: j.expiryTimeUtc }) + '\n');
console.log('New token until', j.expiryTimeUtc);
