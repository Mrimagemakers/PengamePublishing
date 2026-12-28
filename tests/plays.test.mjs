import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import worker, { deviceType, nyDay, SCHEMA, statsRange, shiftDay, readStats } from '../server/plays/worker.js';

const UA = {
  quest: 'Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/35.0 Chrome/126.0 VR Safari/537.36',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  androidPhone: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
  androidTablet: 'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  fireTv: 'Mozilla/5.0 (Linux; Android 9; AFTMM Build/PS7633) AppleWebKit/537.36 (KHTML, like Gecko) Silk/131 like Chrome/131.0 Safari/537.36',
  bot: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
};

test('device types come from the user agent', () => {
  assert.equal(deviceType(UA.quest), 'vr');
  assert.equal(deviceType(UA.iphone), 'phone');
  assert.equal(deviceType(UA.androidPhone), 'phone');
  assert.equal(deviceType(UA.androidTablet), 'tablet');
  assert.equal(deviceType(UA.mac, true), 'tablet'); // iPad asking for the desktop site
  assert.equal(deviceType(UA.mac, false), 'computer');
  assert.equal(deviceType(UA.windows), 'computer');
  assert.equal(deviceType(UA.fireTv), 'tv');
  assert.equal(deviceType(''), 'computer');
});

test('days are New York dates', () => {
  assert.equal(nyDay(new Date('2026-12-28T04:30:00Z')), '2026-12-27'); // 11:30 PM Sunday in New York
  assert.equal(nyDay(new Date('2026-12-28T05:30:00Z')), '2026-12-28');
});

// A tiny stand-in for D1 that keeps the tally in memory.
function fakeDb() {
  const rows = new Map();
  const sources = new Map();
  return {
    rows, sources,
    prepare(sql) {
      const table = sql.includes('INTO sources') ? sources : rows;
      if (table === rows) assert.match(sql, /ON CONFLICT \(day, game, country, device\) DO UPDATE SET plays = plays \+ 1/);
      else assert.match(sql, /ON CONFLICT \(day, game, source\) DO UPDATE SET plays = plays \+ 1/);
      return { bind: (...v) => ({ table, key: v.join('|') }) };
    },
    async batch(list) { for (const { table, key } of list) table.set(key, (table.get(key) || 0) + 1); },
  };
}
const env = (DB) => ({ DB, GAMES: 'cruising-usa,queen-of-the-seas', ALLOWED_ORIGINS: 'https://mrimagemakers.github.io,https://pengame-gamepass.mrimagemakers-414.workers.dev' });
const send = (DB, body, { origin = 'https://mrimagemakers.github.io', ua = UA.quest, country = 'US', method = 'POST', path = '/p' } = {}) => {
  const req = new Request('https://pengame-plays.example.workers.dev' + path, { method, headers: { Origin: origin, 'User-Agent': ua, 'Content-Type': 'text/plain' }, body: method === 'POST' ? body : undefined });
  Object.defineProperty(req, 'cf', { value: { country } });
  return worker.fetch(req, env(DB));
};

test('a play adds one to that day, game, country and device, and nothing personal is kept', async () => {
  const DB = fakeDb();
  assert.equal((await send(DB, 'g=cruising-usa&t=0')).status, 204);
  assert.equal((await send(DB, 'g=cruising-usa&t=0')).status, 204);
  assert.equal((await send(DB, 'g=queen-of-the-seas&t=1&a=1', { ua: UA.mac, country: 'GB' })).status, 204);
  const keys = [...DB.rows.keys()].map((k) => k.split('|').slice(1).join('|'));
  assert.deepEqual(keys.sort(), ['cruising-usa|US|vr', 'queen-of-the-seas|GB|tablet']);
  assert.equal([...DB.rows.values()].reduce((a, b) => a + b, 0), 3);
  for (const k of DB.rows.keys()) assert.equal(k.split('|').length, 4); // day, game, country, device only
  const src = [...DB.sources.entries()].map(([k, n]) => k.split('|').slice(1).join('|') + '=' + n);
  assert.deepEqual(src.sort(), ['cruising-usa|web=2', 'queen-of-the-seas|app=1']);
});

test('unknown games, other sites, bots and odd countries are handled', async () => {
  const DB = fakeDb();
  assert.equal((await send(DB, 'g=not-a-game')).status, 400);
  assert.equal((await send(DB, 'g=cruising-usa', { origin: 'https://evil.example' })).status, 403);
  assert.equal((await send(DB, 'g=cruising-usa', { origin: '' })).status, 403);
  assert.equal((await send(DB, 'g=cruising-usa', { ua: UA.bot })).status, 204);
  assert.equal(DB.rows.size, 0);
  assert.equal((await send(DB, 'g=cruising-usa', { country: 'not a country' })).status, 204);
  assert.ok([...DB.rows.keys()][0].includes('|XX|'));
  assert.equal((await send(DB, '', { method: 'GET' })).status, 405);
  assert.equal((await send(DB, '', { method: 'GET', path: '/' })).status, 200);
});

test('the D1 table has one row per day, game, country and device', () => {
  assert.match(SCHEMA, /PRIMARY KEY \(day, game, country, device\)/);
  assert.match(SCHEMA, /PRIMARY KEY \(day, game, source\)/);
  assert.doesNotMatch(SCHEMA, /ip|agent|email|user/i);
});

// Run the real browser scripts against a pretend page and record what they send.
async function runScript(file, { item = 'cruising-usa', config, origin = 'https://mrimagemakers.github.io', tab = new Map(), app = false } = {}) {
  const beacons = [];
  const bodies = [];
  const classes = new Set();
  const el = () => ({ setAttribute() {}, appendChild() {}, remove() {}, querySelector: () => ({ focus() {}, set href(v) {} }), classList: { add() {}, remove() {} } });
  const document = {
    currentScript: { getAttribute: (n) => (n === 'data-item' ? item : null) },
    documentElement: { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) } },
    head: { appendChild() {} }, body: { appendChild() {} },
    createElement: el, getElementById: () => null, addEventListener() {},
  };
  const location = { origin, href: origin + '/x/', hash: '', search: '', pathname: '/x/', replace: (u) => beacons.push('redirect ' + u) };
  const sandbox = {
    document, location, history: { replaceState() {} }, URL, Blob, encodeURIComponent, decodeURIComponent, JSON,
    navigator: { maxTouchPoints: 0, sendBeacon: (u, b) => { beacons.push(u); bodies.push(b); return true; } },
    matchMedia: (q) => ({ matches: app && q.includes('standalone') }),
    sessionStorage: { getItem: (k) => tab.get(k) ?? null, setItem: (k, v) => tab.set(k, v) },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    fetch: async (u) => { if (String(u).endsWith('/gate-config.json')) return { ok: true, json: async () => config }; throw new Error('unexpected fetch ' + u); },
  };
  vm.runInNewContext(readFileSync(new URL('../public/' + file, import.meta.url), 'utf8'), sandbox);
  await new Promise((r) => setTimeout(r, 20));
  return { beacons, locked: classes.has('pg-locked'), bodies: await Promise.all(bodies.map((x) => x.text())) };
}

const API = 'https://pengame-gamepass.mrimagemakers-414.workers.dev';
const PLAYS = 'https://pengame-plays.mrimagemakers-414.workers.dev';

test('the gate counts a play once per tab when the game opens, and never on the sign-in screen', async () => {
  const tab = new Map();
  const open = { enabled: false, apiUrl: '', locked: [], plays: PLAYS };
  assert.deepEqual((await runScript('pengame-gate.js', { item: 'hues-got-flow', config: open, tab })).beacons, [PLAYS + '/p']);
  assert.deepEqual((await runScript('pengame-gate.js', { item: 'hues-got-flow', config: open, tab })).beacons, []); // reload in the same tab
  // Locked game on github.io: sent to the locked copy, not counted here.
  const lockedCfg = { enabled: false, apiUrl: API, locked: ['cruising-usa'], plays: PLAYS };
  assert.deepEqual((await runScript('pengame-gate.js', { config: lockedCfg })).beacons, [`redirect ${API}/g/cruising-usa/`]);
  // The locked copy served by the access server: counted.
  assert.deepEqual((await runScript('pengame-gate.js', { config: lockedCfg, origin: API })).beacons, [PLAYS + '/p']);
  // Gate fully on and no token: sign-in screen, no count.
  const r = await runScript('pengame-gate.js', { item: 'first-flight', config: { enabled: true, apiUrl: API, locked: [], plays: PLAYS } });
  assert.equal(r.locked, true); assert.deepEqual(r.beacons, []);
  // Counting switched off.
  assert.deepEqual((await runScript('pengame-gate.js', { item: 'hues-got-flow', config: { ...open, plays: '' } })).beacons, []);
});

test('the standalone counter counts once per tab and respects the switch', async () => {
  const tab = new Map();
  const cfg = { enabled: false, apiUrl: '', locked: [], plays: PLAYS };
  assert.deepEqual((await runScript('pengame-count.js', { item: 'queen-of-the-seas', config: cfg, tab })).beacons, [PLAYS + '/p']);
  assert.deepEqual((await runScript('pengame-count.js', { item: 'queen-of-the-seas', config: cfg, tab })).beacons, []);
  assert.deepEqual((await runScript('pengame-count.js', { item: 'queen-of-the-seas', config: { ...cfg, plays: '' } })).beacons, []);
});

test('the stats range defaults to the last 7 New York days and refuses nonsense', () => {
  const p = (q) => new URLSearchParams(q);
  assert.deepEqual(statsRange(p(''), '2026-12-28'), { from: '2026-12-22', to: '2026-12-28' });
  assert.deepEqual(statsRange(p('days=28'), '2026-12-28'), { from: '2026-12-01', to: '2026-12-28' });
  assert.deepEqual(statsRange(p('from=2026-12-27&to=2027-01-02')), { from: '2026-12-27', to: '2027-01-02' });
  assert.equal(shiftDay('2027-01-02', 6), '2026-12-27');
  for (const bad of ['from=2027-01-02&to=2026-12-27', 'from=x&to=2026-12-27', 'from=2026-12-27', "from=2020-01-01&to=2026-12-27"]) assert.throws(() => statsRange(p(bad)));
});

test('stats are only for owners, checked with the Games Pass Worker', async () => {
  const calls = [];
  const GAMEPASS = { fetch: async (u, init) => { calls.push(init.headers.Authorization); return new Response(JSON.stringify({ owner: init.headers.Authorization === 'Bearer owner' })); } };
  const rows = { 'game, device': [{ game: 'cruising-usa', device: 'vr', plays: 5 }, { game: 'cruising-usa', device: 'phone', plays: 2 }, { game: 'queen-of-the-seas', device: 'tablet', plays: 3 }],
    country: [{ country: 'US', plays: 9 }, { country: 'GB', plays: 1 }], device: [{ device: 'vr', plays: 5 }], source: [{ source: 'app', plays: 4 }],
    day: [{ day: '2026-12-28', plays: 4 }, { day: '2026-12-27', plays: 6 }], 'game, source': [{ game: 'cruising-usa', source: 'app', plays: 4 }] };
  const DB = { prepare: (sql) => ({ bind: (from, to) => ({ all: async () => {
    assert.equal(from <= to, true);
    const cols = sql.match(/SELECT (.*), SUM/)[1];
    assert.equal(/FROM sources/.test(sql), cols.includes('source'));
    return { results: rows[cols] };
  } }) }) };
  const env2 = { DB, GAMEPASS, ALLOWED_ORIGINS: 'https://pengamepublishing.com' };
  const get = (auth, origin = 'https://pengamepublishing.com', q = '') => worker.fetch(new Request('https://x.workers.dev/stats' + q, { headers: { ...(auth ? { Authorization: auth } : {}), Origin: origin } }), env2);
  assert.equal((await get()).status, 401);
  assert.equal((await get('Bearer someone')).status, 403);
  assert.equal((await get('Bearer owner', 'https://evil.example')).status, 403);
  assert.equal((await get('Bearer owner', undefined, '?from=bad&to=2026-12-01')).status, 400);
  const res = await get('Bearer owner');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://pengamepublishing.com');
  const v = await res.json();
  assert.equal(v.total, 10);
  assert.deepEqual(v.byGame[0], { game: 'cruising-usa', plays: 7, devices: { vr: 5, phone: 2 }, sources: { app: 4 } });
  assert.deepEqual(v.byDay.map((d) => d.day), ['2026-12-27', '2026-12-28']);
  assert.ok(calls.includes('Bearer someone') && calls.includes('Bearer owner'));
});

test('installed store apps are marked as app plays', async () => {
  const tab = new Map();
  const cfg = { enabled: false, apiUrl: '', locked: [], plays: PLAYS };
  const r = await runScript('pengame-count.js', { item: 'queen-of-the-seas', config: cfg, tab, app: true });
  assert.deepEqual(r.bodies, ['g=queen-of-the-seas&t=0&a=1']);
  const web = await runScript('pengame-gate.js', { item: 'hues-got-flow', config: cfg });
  assert.deepEqual(web.bodies, ['g=hues-got-flow&t=0&a=0']);
  const appGate = await runScript('pengame-gate.js', { item: 'world-of-coasters', config: cfg, app: true });
  assert.deepEqual(appGate.bodies, ['g=world-of-coasters&t=0&a=1']);
});

test('the owner page script is valid and talks only to Supabase and the play counter', () => {
  const html = readFileSync(new URL('../public/play-stats.html', import.meta.url), 'utf8');
  const js = html.slice(html.lastIndexOf('<script>') + 8, html.lastIndexOf('</script>'));
  assert.doesNotThrow(() => new Function(js));
  assert.match(html, /noindex/);
  const hosts = [...js.matchAll(/https:\/\/([a-z0-9.-]+)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(hosts)].sort(), ['isdikaghisuptqthlqqw.supabase.co', 'pengame-plays.mrimagemakers-414.workers.dev']);
  assert.doesNotMatch(js, /innerHTML/);
});
