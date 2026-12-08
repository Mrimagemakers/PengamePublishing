// Prints the LOCKED_SOURCES entry for a game: its repo, current commit and file sizes.
//   node scripts/locked-source.mjs <game-id> <local clone folder> <owner/repo>
// e.g. node scripts/locked-source.mjs cruising-usa ../CrusingUSA Mrimagemakers/CrusingUSA
// Paste the output into LOCKED_SOURCES (server/gamepass/wrangler.toml) and deploy; the Worker's
// cron copies the files into its private KV store within 15 minutes.
import { readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { execFileSync } from 'node:child_process';
import { gameFile, itemById } from '../server/gamepass/worker.js';

const [id, folder, repo] = process.argv.slice(2);
if (!id || !folder || !repo || !itemById(id)) {
  console.error('Usage: node scripts/locked-source.mjs <game-id> <folder> <owner/repo>');
  process.exit(1);
}
const ref = execFileSync('git', ['-C', folder, 'rev-parse', 'HEAD']).toString().trim();
const files = {};
(function walk(dir) {
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith('.') || name === 'node_modules') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) { walk(full); continue; }
    const path = gameFile(relative(folder, full).split(sep).join('/'));
    if (path) files[path] = statSync(full).size; else console.error(`skipped (the server won't serve this name): ${full}`);
  }
})(folder);
console.log(JSON.stringify({ [id]: { repo, ref, files } }));
