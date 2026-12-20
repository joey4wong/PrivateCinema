// Cache busting: rewrites every "./file.ext?v=..." reference (index.html, setup.html, app.js and the modules) to
// one release version: a short hash of all those files with their ?v= values removed. Any change gives every file
// a new URL; an unchanged release keeps the same URLs (running this twice changes nothing).
// One shared version, not one per file, because the app modules import each other in a cycle, and a file whose
// dependency changed must get a new URL too. Run before each deploy: node scripts/stamp-versions.mjs
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const ROOT = new URL('..', import.meta.url);
const files = (await readdir(ROOT)).filter(f => /\.(html|m?js|css)$/.test(f)).sort();
const REF = /(\.\/[\w-]+\.(?:m?js|css))\?v=\w+/g;
const texts = new Map();
for (const f of files) texts.set(f, await readFile(new URL(f, ROOT), 'utf8'));
const h = createHash('sha256');
for (const f of files) h.update(f + '\0' + texts.get(f).replace(REF, '$1?v=') + '\0');
const v = h.digest('hex').slice(0, 8);
let changed = 0;
for (const f of files) {
  const t = texts.get(f), out = t.replace(REF, `$1?v=${v}`);
  if (out !== t) { await writeFile(new URL(f, ROOT), out); changed++; }
}
console.log(`Release ${v}: ${changed} file${changed === 1 ? '' : 's'} updated.`);
