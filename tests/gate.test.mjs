import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { signToken, checkToken, ownedItems } from '../server/gamepass/worker.js';

const SECRET = 'test-secret';
const env = { ALLOWED_ORIGINS: 'https://pengamepublishing.com,https://mrimagemakers.github.io', GATE_SECRET: SECRET, STRIPE_SECRET_KEY: 'sk', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'anon' };
const post = (path, body, origin = 'https://mrimagemakers.github.io') =>
  worker.fetch(new Request('https://api.example.com' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(body) }), env);

test('play tokens only open the item they were issued for, until they expire', async () => {
  const now = Date.UTC(2026, 10, 23);
  const token = await signToken(SECRET, 'hues-got-flow', now);
  assert.equal(await checkToken(SECRET, 'hues-got-flow', token, now), true);
  assert.equal(await checkToken(SECRET, 'cruising-usa', token, now), false);
  assert.equal(await checkToken('other-secret', 'hues-got-flow', token, now), false);
  assert.equal(await checkToken(SECRET, 'hues-got-flow', token, now + 25 * 3600 * 1000), false);
  assert.equal(await checkToken(SECRET, 'hues-got-flow', token.replace(/.$/, c => (c === 'A' ? 'B' : 'A')), now), false);
  for (const bad of [undefined, '', 'hues-got-flow', 'hues-got-flow.1.x', 'x'.repeat(400)]) assert.equal(await checkToken(SECRET, 'hues-got-flow', bad, now), false);
});

test('only paid, completed checkouts count as owned', () => {
  const line = (price) => ({ data: [{ price: { id: price } }] });
  const sessions = [
    { status: 'complete', payment_status: 'paid', line_items: line('price_1UepakFYqbWqjN88qx5kdTZ5') },        // Hue's Got Flow
    { status: 'complete', payment_status: 'unpaid', line_items: line('price_1UepaTFYqbWqjN887fKvAPQR') },      // Coasters, unpaid
    { status: 'expired', payment_status: 'paid', line_items: line('price_1UepaVFYqbWqjN88Y16puD3L') },         // Cruising, expired
    { status: 'complete', payment_status: 'paid', line_items: line('price_unknown') },
    { status: 'complete', payment_status: 'paid', line_items: line('price_1UepT1FYqbWqjN88YvJSyblR') },        // Changing the Channel
  ];
  assert.deepEqual(ownedItems(sessions).sort(), ['changing-the-channel', 'hues-got-flow']);
});

test('the game origin may call /verify; a real token verifies and a forged one does not', async () => {
  const token = await signToken(SECRET, 'hues-got-flow');
  assert.equal((await (await post('/verify', { item: 'hues-got-flow', token })).json()).ok, true);
  assert.equal((await (await post('/verify', { item: 'hues-got-flow', token: 'hues-got-flow.9999999999.forged' })).json()).ok, false);
  assert.equal((await post('/verify', { item: 'not-a-game', token })).status, 404);
  assert.equal((await post('/verify', { item: 'hues-got-flow', token }, 'https://evil.example')).status, 403);
});

test('the gate stays closed until the server is configured, and /access requires sign-in', async () => {
  const bare = { ALLOWED_ORIGINS: env.ALLOWED_ORIGINS };
  assert.equal((await (await worker.fetch(new Request('https://api.example.com/status'), bare)).json()).ready, false);
  assert.equal((await worker.fetch(new Request('https://api.example.com/access?item=hues-got-flow'), bare)).status, 503);
  assert.equal((await worker.fetch(new Request('https://api.example.com/access?item=hues-got-flow'), env)).status, 401);
});

test('owner emails get every game and the Games Pass without Stripe', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u) => {
    if (String(u).includes('/auth/v1/user')) return new Response(JSON.stringify({ email: 'Owner@Example.com', email_confirmed_at: '2026-12-01' }));
    throw new Error('Stripe must not be called for an owner: ' + u);
  };
  try {
    const ownerEnv = { ...env, STRIPE_SECRET_KEY: '', OWNER_EMAILS: 'someone@else.com, owner@example.com' };
    const req = new Request('https://api.example.com/access?item=cruising-usa', { headers: { Authorization: 'Bearer abc' } });
    const res = await (await worker.fetch(req, ownerEnv)).json();
    assert.equal(res.owner, true); assert.equal(res.pass, true); assert.equal(res.allowed, true);
    assert.ok(res.owned.includes('cruising-usa'));
    assert.equal(await checkToken(SECRET, 'cruising-usa', res.token), true);
    // without the owner list the same sign-in still needs Stripe, which is not configured here
    const other = await worker.fetch(new Request('https://api.example.com/access?item=cruising-usa', { headers: { Authorization: 'Bearer abc' } }), { ...env, STRIPE_SECRET_KEY: '' });
    assert.equal(other.status, 503);
  } finally { globalThis.fetch = realFetch; }
});

test('store builds open the game by their private key, never without it', async () => {
  const { serveQuestGame } = await import('../server/gamepass/worker.js');
  const files = new Map([['games/cruising-usa/index.html', 'hello']]);
  const env = { QUEST_KEYS: 'abcdefghijklmnop1234:cruising-usa', GAME_FILES: { getWithMetadata: async (k) => ({ value: files.has(k) ? new Response(files.get(k)).body : null, metadata: { type: 'text/html' } }) } };
  const ok = await serveQuestGame(new Request('https://x/q/abcdefghijklmnop1234/index.html'), env, new URL('https://x/q/abcdefghijklmnop1234/index.html'));
  assert.equal(ok.status, 200); assert.equal(await ok.text(), 'hello');
  const bad = await serveQuestGame(new Request('https://x/q/wrongwrongwrongwrong/index.html'), env, new URL('https://x/q/wrongwrongwrongwrong/index.html'));
  assert.equal(bad.status, 404);
});
