// Copies a game's files into the private bucket the Games Pass server reads from.
//   node scripts/upload-locked-game.mjs <game-id> <folder> [--dry-run]
// e.g. node scripts/upload-locked-game.mjs cruising-usa ../CrusingUSA
// Run it from a computer signed in to Cloudflare (npx wrangler login). Files land at
// pengame-private-levels/games/<game-id>/<path> and are served at <server>/g/<game-id>/<path>
// only to signed-in buyers and Games Pass members. Re-run it after every game update.
import { readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { contentType, gameFile, itemById } from '../server/gamepass/worker.js';

const BUCKET = 'pengame-private-levels';
const SKIP = new Set(['.git', '.github', 'node_modules', '.DS_Store']);
const [id, folder] = process.argv.slice(2).filter(a => !a.startsWith('--'));
const dryRun = process.argv.includes('--dry-run');
if (!id || !folder || !itemById(id)) {
  console.error('Usage: node scripts/upload-locked-game.mjs <game-id> <folder> [--dry-run]\nThe game id must be one of the ids in src/data/purchases.json.');
  process.exit(1);
}
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name) || name.startsWith('.')) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full); else files.push(full);
  }
})(folder);
if (!files.some(f => relative(folder, f) === 'index.html')) { console.error(`No index.html at the top of ${folder}.`); process.exit(1); }
let bytes = 0, failed = 0;
for (const file of files) {
  const path = relative(folder, file).split(sep).join('/');
  if (!gameFile(path)) { console.warn(`skipped (the server won't serve this name): ${path}`); continue; }
  bytes += statSync(file).size;
  const key = `${BUCKET}/games/${id}/${path}`;
  if (dryRun) { console.log(`${key}  (${contentType(path)})`); continue; }
  const r = spawnSync('npx', ['wrangler', 'r2', 'object', 'put', key, '--file', file, '--content-type', contentType(path), '--remote'], { stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) { failed++; console.error(`failed: ${path}`); }
}
console.log(`${dryRun ? 'Would upload' : 'Uploaded'} ${files.length - failed} files (${(bytes / 1e6).toFixed(1)} MB) for ${id}.${failed ? ` ${failed} failed; run it again.` : ''}`);
process.exit(failed ? 1 : 0);
