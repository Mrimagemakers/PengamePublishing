import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { signToken, gameFile, readCookie, contentType } from '../server/gamepass/worker.js';

const SECRET = 'test-secret';
const files = {
  'games/porch-war/index.html': '<h1>Porch War</h1>',
  'games/porch-war/game.js': 'console.log(1)',
  'games/porch-war/models/yard.glb': '0123456789',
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
const env = { GATE_SECRET: SECRET, LOCKED_GAMES: 'porch-war', SITE_URL: 'https://pengamepublishing.com', LEVELS, ALLOWED_ORIGINS: 'https://pengamepublishing.com' };
const get = (path, headers = {}) => worker.fetch(new Request('https://play.example.com' + path, { headers }), env);
const cookieFor = async (item = 'porch-war') => ({ Cookie: `pg_${item}=${await signToken(SECRET, item)}` });

test('without a play cookie, the game page shows a sign-in page and files are refused', async () => {
  const page = await get('/g/porch-war/');
  assert.equal(page.status, 401);
  const html = await page.text();
  assert.match(html, /Sign in to play/);
  assert.match(html, /pengamepublishing\.com\/play\?item=porch-war&amp;return=https%3A%2F%2Fplay\.example\.com%2Fg%2Fporch-war%2F/);
  assert.equal((await get('/g/porch-war/game.js')).status, 401);
  assert.equal((await get('/g/porch-war/models/yard.glb')).status, 401);
});

test('a token handed back from /play becomes a cookie for that game only, and leaves the address', async () => {
  const token = await signToken(SECRET, 'porch-war');
  const res = await get(`/g/porch-war/?pg_mode=teen&pg_token=${encodeURIComponent(token)}`);
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('Location'), 'https://play.example.com/g/porch-war/?pg_mode=teen');
  const cookie = res.headers.get('Set-Cookie');
  assert.match(cookie, /^pg_porch-war=/);
  assert.match(cookie, /Path=\/g\/porch-war\//);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  const forged = await get('/g/porch-war/?pg_token=porch-war.9999999999.forged');
  assert.equal(forged.status, 302);
  assert.equal(forged.headers.get('Set-Cookie'), null);
  const other = await get(`/g/porch-war/?pg_token=${encodeURIComponent(await signToken(SECRET, 'cruising-usa'))}`);
  assert.equal(other.headers.get('Set-Cookie'), null);
});

test('with a valid cookie, game files are served with the right type', async () => {
  const c = await cookieFor();
  const page = await get('/g/porch-war/', c);
  assert.equal(page.status, 200);
  assert.equal(await page.text(), '<h1>Porch War</h1>');
  assert.equal(page.headers.get('Content-Type'), 'text/html; charset=utf-8');
  const js = await get('/g/porch-war/game.js', c);
  assert.equal(js.headers.get('Content-Type'), 'text/javascript; charset=utf-8');
  assert.equal((await get('/g/porch-war/models/yard.glb', c)).headers.get('Content-Type'), 'model/gltf-binary');
  assert.equal((await get('/g/porch-war/missing.js', c)).status, 404);
});

test('a cookie for one game does not open another, and only listed games are served', async () => {
  env.LOCKED_GAMES = 'porch-war,cruising-usa';
  files['games/cruising-usa/index.html'] = 'drive';
  assert.equal((await get('/g/cruising-usa/', await cookieFor('porch-war'))).status, 401);
  env.LOCKED_GAMES = 'porch-war';
  assert.equal((await get('/g/cruising-usa/', await cookieFor('cruising-usa'))).status, 404);
  assert.equal((await get('/g/not-a-game/')).status, 404);
});

test('expired cookies are refused', async () => {
  const old = await signToken(SECRET, 'porch-war', Date.now() - 25 * 3600 * 1000);
  assert.equal((await get('/g/porch-war/', { Cookie: `pg_porch-war=${old}` })).status, 401);
});

test('audio and video can be streamed in parts', async () => {
  const res = await get('/g/porch-war/models/yard.glb', { ...(await cookieFor()), Range: 'bytes=2-5' });
  assert.equal(res.status, 206);
  assert.equal(res.headers.get('Content-Range'), 'bytes 2-5/10');
  assert.equal(await res.text(), '2345');
});

test('the game address without a trailing slash is redirected, and odd paths are refused', async () => {
  const res = await get('/g/porch-war');
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('Location'), 'https://play.example.com/g/porch-war/');
  const c = await cookieFor();
  for (const bad of ['/g/porch-war/../secret', '/g/porch-war/%2e%2e/x.js', '/g/porch-war/a//b.js', '/g/porch-war/%00.js']) assert.equal((await get(bad, c)).status, 404, bad);
});

test('without the gate secret, locked games say they are being connected', async () => {
  const { GATE_SECRET, ...rest } = env;
  const res = await worker.fetch(new Request('https://play.example.com/g/porch-war/'), rest);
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
