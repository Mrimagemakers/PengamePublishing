import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { pairCode, normCode, maskEmail, checkToken } from '../server/gamepass/worker.js';

const kv = () => { const m = new Map(); return { get: async k => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async k => { m.delete(k); }, m }; };
const base = (files) => ({ ALLOWED_ORIGINS: 'https://pengamepublishing.com', GATE_SECRET: 's3cret', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'anon', OWNER_EMAILS: 'boss@example.com', GAME_FILES: files });
const call = (env, path, { method = 'GET', body, auth, origin } = {}) => worker.fetch(new Request('https://api.example.com' + path, {
  method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(auth ? { Authorization: auth } : {}), ...(origin ? { Origin: origin } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }), env);
const asUser = (email) => { globalThis.fetch = async () => new Response(JSON.stringify({ email, email_confirmed_at: '2026-01-01' }), { status: 200 }); };

test('codes are six unambiguous characters and normalise typing', () => {
  for (let i = 0; i < 50; i++) assert.match(pairCode(), /^[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(normCode('k7q-4mx'), 'K7Q4MX');
  assert.equal(normCode('K7Q4M0'), null);   // 0 is not in the alphabet
  assert.equal(normCode('abc'), null);
  assert.equal(maskEmail('boss@example.com'), 'bo••@example.com');
});

test('owner links a game: start → claim on the website → poll returns owner and a token, once', async () => {
  const files = kv(), env = base(files);
  const s = await (await call(env, '/pair/start', { method: 'POST', origin: 'https://api.example.com' })).json();
  assert.ok(s.code && s.id);
  assert.equal((await (await call(env, `/pair/poll?code=${s.code}&id=${s.id}`)).json()).status, 'pending');
  asUser('Boss@Example.com');
  const c = await call(env, '/pair/claim', { method: 'POST', body: { code: s.code.toLowerCase() }, auth: 'Bearer t', origin: 'https://pengamepublishing.com' });
  assert.deepEqual(await c.json(), { ok: true, owner: true });
  const p = await (await call(env, `/pair/poll?code=${s.code}&id=${s.id}`)).json();
  assert.equal(p.status, 'done'); assert.equal(p.owner, true); assert.equal(p.who, 'bo••@example.com');
  assert.ok(await checkToken('s3cret', 'owner-unlock', p.token));
  assert.equal((await (await call(env, `/pair/poll?code=${s.code}&id=${s.id}`)).json()).status, 'expired');
});

test('a non-owner links but gets no unlock; wrong id cannot collect; used codes are refused', async () => {
  const files = kv(), env = base(files);
  const s = await (await call(env, '/pair/start', { method: 'POST' })).json();
  assert.equal((await (await call(env, `/pair/poll?code=${s.code}&id=nope`)).json()).status, 'expired');
  asUser('player@example.com');
  assert.deepEqual(await (await call(env, '/pair/claim', { method: 'POST', body: { code: s.code }, auth: 'Bearer t' })).json(), { ok: true, owner: false });
  const again = await call(env, '/pair/claim', { method: 'POST', body: { code: s.code }, auth: 'Bearer t' });
  assert.equal(again.status, 404);
  const p = await (await call(env, `/pair/poll?code=${s.code}&id=${s.id}`)).json();
  assert.equal(p.owner, false); assert.equal(p.token, undefined);
});

test('claiming needs a signed-in, verified account', async () => {
  const env = base(kv());
  const s = await (await call(env, '/pair/start', { method: 'POST' })).json();
  assert.equal((await call(env, '/pair/claim', { method: 'POST', body: { code: s.code } })).status, 401);
  globalThis.fetch = async () => new Response('{}', { status: 401 });
  assert.equal((await call(env, '/pair/claim', { method: 'POST', body: { code: s.code }, auth: 'Bearer bad' })).status, 401);
});

test('other websites still cannot call the API', async () => {
  const r = await call(base(kv()), '/pair/start', { method: 'POST', origin: 'https://evil.example' });
  assert.equal(r.status, 403);
});
