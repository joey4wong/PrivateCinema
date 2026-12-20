// Cache busting: rewrites every "./file.ext?v=..." reference (index.html, setup.html, app.js, setup.js and the
// modules) to a short hash of that file's content, so a changed file always gets a new URL and an unchanged one
// keeps its cached copy. Run before each deploy: node scripts/stamp-versions.mjs
// Repeats until nothing changes, because stamping app.js's imports changes app.js's own hash in index.html.
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const ROOT = new URL('..', import.meta.url);
const files = (await readdir(ROOT)).filter(f => /\.(html|m?js|css)$/.test(f));
const REF = /\.\/([\w-]+\.(?:m?js|css))\?v=[\w]+/g;
const hash = async f => createHash('sha256').update(await readFile(new URL(f, ROOT))).digest('hex').slice(0, 8);
for (let pass = 0; pass < 6; pass++) {
  let changed = 0;
  for (const f of files) {
    const path = new URL(f, ROOT), text = await readFile(path, 'utf8');
    const refs = [...new Set([...text.matchAll(REF)].map(m => m[1]))];
    let out = text;
    for (const r of refs) { if (!files.includes(r)) continue; const v = await hash(r); out = out.replace(new RegExp(`\\./${r.replace('.', '\\.')}\\?v=[\\w]+`, 'g'), `./${r}?v=${v}`); }
    if (out !== text) { await writeFile(path, out); changed++; }
  }
  if (!changed) { console.log("Versions stamped."); process.exit(0); }
}
throw new Error('Version stamping did not settle (circular imports?)');
