import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { signToken, gameFile, readCookie, contentType } from '../server/gamepass/worker.js';

const SECRET = 'test-secret';
const files = {
  'games/cruising-usa/index.html': '<h1>Cruising USA</h1>',
  'games/cruising-usa/game.js': 'console.log(1)',
  'games/cruising-usa/models/fabios_pizzeria.glb': '0123456789',
};
const LEVELS = {
  async get(key, opts = {}) {
    if (!(key in files)) return null;
    const body = files[key];
    const range = opts.range?.get?.('Range');
    const m = range && range.match(/bytes=(\d+)-(\d*)/);
    if (m) {
      const offset = Number(m[1]), end = m[2] ? Number(m[2]) : body.length - 1;
      return { body: body.slice(offset, end + 1), size: body.length, range: { offset, length: end - offset + 1 }, httpEtag: '"e"' };
    }
    return { body, size: body.length, httpEtag: '"e"' };
  },
};
const env = { GATE_SECRET: SECRET, LOCKED_GAMES: 'cruising-usa', SITE_URL: 'https://pengamepublishing.com', LEVELS, ALLOWED_ORIGINS: 'https://pengamepublishing.com' };
const get = (path, headers = {}) => worker.fetch(new Request('https://play.example.com' + path, { headers }), env);
const cookieFor = async (item = 'cruising-usa') => ({ Cookie: `pg_${item}=${await signToken(SECRET, item)}` });

test('without a play cookie, the game page shows a sign-in page and files are refused', async () => {
  const page = await get('/g/cruising-usa/');
  assert.equal(page.status, 401);
  const html = await page.text();
  assert.match(html, /Sign in to play/);
  assert.match(html, /pengamepublishing\.com\/play\?item=cruising-usa&amp;return=https%3A%2F%2Fplay\.example\.com%2Fg%2Fcruising-usa%2F/);
  assert.equal((await get('/g/cruising-usa/game.js')).status, 401);
  assert.equal((await get('/g/cruising-usa/models/fabios_pizzeria.glb')).status, 401);
});

test('a token handed back from /play becomes a cookie for that game only, and leaves the address', async () => {
  const token = await signToken(SECRET, 'cruising-usa');
  const res = await get(`/g/cruising-usa/?pg_mode=teen&pg_token=${encodeURIComponent(token)}`);
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('Location'), 'https://play.example.com/g/cruising-usa/?pg_mode=teen');
  const cookie = res.headers.get('Set-Cookie');
  assert.match(cookie, /^pg_cruising-usa=/);
  assert.match(cookie, /Path=\/g\/cruising-usa\//);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  const forged = await get('/g/cruising-usa/?pg_token=cruising-usa.9999999999.forged');
  assert.equal(forged.status, 302);
  assert.equal(forged.headers.get('Set-Cookie'), null);
  const other = await get(`/g/cruising-usa/?pg_token=${encodeURIComponent(await signToken(SECRET, 'hues-got-flow'))}`);
  assert.equal(other.headers.get('Set-Cookie'), null);
});

test('with a valid cookie, game files are served with the right type', async () => {
  const c = await cookieFor();
  const page = await get('/g/cruising-usa/', c);
  assert.equal(page.status, 200);
  assert.equal(await page.text(), '<h1>Cruising USA</h1>');
  assert.equal(page.headers.get('Content-Type'), 'text/html; charset=utf-8');
  const js = await get('/g/cruising-usa/game.js', c);
  assert.equal(js.headers.get('Content-Type'), 'text/javascript; charset=utf-8');
  assert.equal((await get('/g/cruising-usa/models/fabios_pizzeria.glb', c)).headers.get('Content-Type'), 'model/gltf-binary');
  assert.equal((await get('/g/cruising-usa/missing.js', c)).status, 404);
});

test('a cookie for one game does not open another, and only listed games are served', async () => {
  env.LOCKED_GAMES = 'cruising-usa,hues-got-flow';
  files['games/hues-got-flow/index.html'] = 'drive';
  assert.equal((await get('/g/hues-got-flow/', await cookieFor('cruising-usa'))).status, 401);
  env.LOCKED_GAMES = 'cruising-usa';
  assert.equal((await get('/g/hues-got-flow/', await cookieFor('hues-got-flow'))).status, 404);
  assert.equal((await get('/g/not-a-game/')).status, 404);
});

test('expired cookies are refused', async () => {
  const old = await signToken(SECRET, 'cruising-usa', Date.now() - 25 * 3600 * 1000);
  assert.equal((await get('/g/cruising-usa/', { Cookie: `pg_cruising-usa=${old}` })).status, 401);
});

test('audio and video can be streamed in parts', async () => {
  const res = await get('/g/cruising-usa/models/fabios_pizzeria.glb', { ...(await cookieFor()), Range: 'bytes=2-5' });
  assert.equal(res.status, 206);
  assert.equal(res.headers.get('Content-Range'), 'bytes 2-5/10');
  assert.equal(await res.text(), '2345');
});

test('the game address without a trailing slash is redirected, and odd paths are refused', async () => {
  const res = await get('/g/cruising-usa');
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('Location'), 'https://play.example.com/g/cruising-usa/');
  const c = await cookieFor();
  for (const bad of ['/g/cruising-usa/../secret', '/g/cruising-usa/%2e%2e/x.js', '/g/cruising-usa/a//b.js', '/g/cruising-usa/%00.js']) assert.equal((await get(bad, c)).status, 404, bad);
});

test('without the gate secret, locked games say they are being connected', async () => {
  const { GATE_SECRET, ...rest } = env;
  const res = await worker.fetch(new Request('https://play.example.com/g/cruising-usa/'), rest);
  assert.equal(res.status, 503);
});

test('helpers', () => {
  assert.equal(gameFile(''), 'index.html');
  assert.equal(gameFile('models/'), 'models/index.html');
  assert.equal(gameFile('a/../b'), null);
  assert.equal(readCookie('a=1; pg_x=tok.1.sig; b=2', 'pg_x'), 'tok.1.sig');
  assert.equal(readCookie('', 'pg_x'), null);
  assert.equal(contentType('x.WEBP'), 'image/webp');
  assert.equal(contentType('x.unknown'), 'application/octet-stream');
});

function memoryKV() {
  const store = new Map();
  return {
    store,
    async get(key) { return store.has(key) ? store.get(key).value : null; },
    async getWithMetadata(key) {
      if (!store.has(key)) return { value: null, metadata: null };
      const { value, metadata } = store.get(key);
      return { value: new Blob([value]).stream(), metadata };
    },
    async put(key, value, opts = {}) { store.set(key, { value, metadata: opts.metadata ?? null }); },
  };
}

test('the cron copies a locked game from GitHub into KV once per commit, checking sizes', async () => {
  const { importLockedGames } = await import('../server/gamepass/worker.js');
  const GAME_FILES = memoryKV();
  const ref = 'a'.repeat(40);
  const LOCKED_SOURCES = JSON.stringify({ 'cruising-usa': { repo: 'Mrimagemakers/CrusingUSA', ref, files: { 'index.html': 5, 'assets/car.glb': 3 } } });
  const fetched = [];
  const fetcher = async (u) => { fetched.push(u); return new Response(u.endsWith('index.html') ? 'hello' : 'abc'); };
  const r1 = await importLockedGames({ GAME_FILES, LOCKED_SOURCES }, fetcher);
  assert.equal(r1['cruising-usa'], 'imported 2 files');
  assert.equal(fetched[0], `https://raw.githubusercontent.com/Mrimagemakers/CrusingUSA/${ref}/index.html`);
  assert.equal(GAME_FILES.store.get('games/cruising-usa/assets/car.glb').metadata.type, 'model/gltf-binary');
  assert.equal(GAME_FILES.store.get('imported:cruising-usa').value, ref);
  const r2 = await importLockedGames({ GAME_FILES, LOCKED_SOURCES }, fetcher);
  assert.equal(r2['cruising-usa'], 'up to date');
  assert.equal(fetched.length, 2);
  const bad = memoryKV();
  const r3 = await importLockedGames({ GAME_FILES: bad, LOCKED_SOURCES }, async () => new Response('short'.slice(0, 2)));
  assert.equal(r3['cruising-usa'].stored, 0);
  assert.equal(bad.store.has('imported:cruising-usa'), false);
  const r4 = await importLockedGames({ GAME_FILES: memoryKV(), LOCKED_SOURCES: JSON.stringify({ 'not-a-game': { repo: 'a/b', ref, files: {} } }) }, fetcher);
  assert.equal(r4['not-a-game'], 'bad source');
});

test('with no R2 bucket, locked files come from KV, behind the same sign-in check', async () => {
  const GAME_FILES = memoryKV();
  for (const [k, v] of Object.entries(files)) await GAME_FILES.put(k, new TextEncoder().encode(v), { metadata: { type: k.endsWith('.glb') ? 'model/gltf-binary' : undefined, etag: 'abc' } });
  const kenv = { ...env, LEVELS: undefined, GAME_FILES };
  const kget = (path, headers = {}) => worker.fetch(new Request('https://play.example.com' + path, { headers }), kenv);
  assert.equal((await kget('/g/cruising-usa/game.js')).status, 401);
  const c = await cookieFor();
  const page = await kget('/g/cruising-usa/', c);
  assert.equal(page.status, 200);
  assert.equal(await page.text(), '<h1>Cruising USA</h1>');
  assert.equal(page.headers.get('Content-Type'), 'text/html; charset=utf-8');
  assert.equal(page.headers.get('Cache-Control'), 'private, no-cache');
  const glb = await kget('/g/cruising-usa/models/fabios_pizzeria.glb', c);
  assert.equal(glb.headers.get('Content-Type'), 'model/gltf-binary');
  assert.equal(await glb.text(), '0123456789');
  assert.equal((await kget('/g/cruising-usa/game.js', { ...c, 'If-None-Match': '"abc"' })).status, 304);
  assert.equal((await kget('/g/cruising-usa/missing.js', c)).status, 404);
  assert.equal((await kget('/g/cruising-usa/missing.html', c)).status, 404);
});
