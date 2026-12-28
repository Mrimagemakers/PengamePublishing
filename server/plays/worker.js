/*
 * PenGame play counter (Cloudflare Worker "pengame-plays", D1 database "pengame-plays").
 *
 * Each game sends one tiny message when a player opens it (once per browser tab, see
 * public/pengame-count.js and public/pengame-gate.js). This Worker adds 1 to a daily tally:
 *
 *   plays(day, game, country, device) -> count      and      sources(day, game, source) -> count
 *
 * Nothing personal is kept: no IP address, no cookie, no user agent, no account, no player id.
 * Country comes from Cloudflare's own lookup (two letters, e.g. US); it is the only detail about place.
 * Device is one of: vr, phone, tablet, computer, tv. Source is "app" when the game runs as an installed
 * app (a SideQuest or Meta Horizon Store build, or a home-screen app) and "web" in a browser.
 * Days are New York dates (the Sunday recap's clock).
 *
 * Routes
 *   POST /p      body "g=<game id>&t=<1 if touch screen>&a=<1 if installed app>" (text/plain, sendBeacon)
 *   GET  /stats  plays for a date range, owners only: "Authorization: Bearer <Supabase sign-in token>",
 *                checked against the Games Pass Worker's owner list (service binding GAMEPASS -> /access).
 *                ?from=YYYY-MM-DD&to=YYYY-MM-DD (New York days, at most 366 days) or ?days=N (default 7).
 *   GET  /       health check: {"ok":true}
 *
 * Settings (wrangler.toml [vars]): GAMES (ids that may be counted), ALLOWED_ORIGINS (sites that may send).
 * Read the numbers with SQL on the D1 database (see GAME_PASS_SETUP.md, "Play counter").
 */

export const SCHEMA = `CREATE TABLE IF NOT EXISTS plays (
  day TEXT NOT NULL,
  game TEXT NOT NULL,
  country TEXT NOT NULL,
  device TEXT NOT NULL,
  plays INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, game, country, device)
);
CREATE TABLE IF NOT EXISTS sources (
  day TEXT NOT NULL,
  game TEXT NOT NULL,
  source TEXT NOT NULL,
  plays INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, game, source)
)`;

const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|pagespeed|facebookexternalhit|embedly/i;

// Sort a browser's user agent into a device type. The user agent itself is never stored.
export function deviceType(ua = '', touch = false) {
  if (/OculusBrowser|Quest|Pico|Wolvic|VRBrowser|Vive|VisionOS/i.test(ua)) return 'vr';
  if (/SmartTV|SMART-TV|Tizen|Web0S|WebOS|BRAVIA|AFT[A-Z]|GoogleTV|Google TV|Android TV|CrKey|Roku|AppleTV|HbbTV|Viera|AQUOS/i.test(ua)) return 'tv';
  if (/iPad|Tablet|Silk|Kindle|PlayBook/i.test(ua)) return 'tablet';
  if (/Android/i.test(ua) && !/Mobile/i.test(ua)) return 'tablet';
  if (/Macintosh/i.test(ua) && touch) return 'tablet'; // iPads ask for desktop sites and look like a Mac
  if (/Mobi|iPhone|iPod|Android|Windows Phone/i.test(ua)) return 'phone';
  return 'computer';
}

// The calendar day in New York for a moment in time, as YYYY-MM-DD.
export function nyDay(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

const list = (s) => (s || '').split(',').map((x) => x.trim()).filter(Boolean);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

// The New York day `n` days before `day` (YYYY-MM-DD), as YYYY-MM-DD.
export function shiftDay(day, n) {
  const d = new Date(day + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

// Work out the date range a /stats request asks for. Throws on nonsense.
export function statsRange(params, today = nyDay()) {
  let from = params.get('from'); let to = params.get('to');
  if (from || to) {
    if (!DAY.test(from || '') || !DAY.test(to || '') || from > to) throw new Error('bad range');
  } else {
    const days = Math.min(Math.max(parseInt(params.get('days') || '7', 10) || 7, 1), 366);
    to = today; from = shiftDay(today, days - 1);
  }
  if (from < shiftDay(to, 365)) throw new Error('bad range');
  return { from, to };
}

// Is the signed-in person behind this token an owner? Asks the Games Pass Worker, which keeps the owner list.
async function isOwner(env, auth) {
  if (!env.GAMEPASS || !auth || !auth.startsWith('Bearer ')) return false;
  const r = await env.GAMEPASS.fetch('https://pengame-gamepass/access', { headers: { Authorization: auth } });
  if (!r.ok) return false;
  const v = await r.json().catch(() => ({}));
  return v.owner === true;
}

export async function readStats(db, from, to) {
  const q = (cols, table = 'plays') => db.prepare(`SELECT ${cols}, SUM(plays) AS plays FROM ${table} WHERE day BETWEEN ?1 AND ?2 GROUP BY ${cols} ORDER BY plays DESC`).bind(from, to).all().then((r) => r.results || []);
  const [byGameDevice, byCountry, byDevice, bySource, byDay, byGameSource] = await Promise.all([
    q('game, device'), q('country'), q('device'), q('source', 'sources'), q('day'), q('game, source', 'sources'),
  ]);
  const games = {};
  for (const r of byGameDevice) { const g = games[r.game] ||= { game: r.game, plays: 0, devices: {}, sources: {} }; g.plays += r.plays; g.devices[r.device] = r.plays; }
  for (const r of byGameSource) { const g = games[r.game]; if (g) g.sources[r.source] = r.plays; }
  const byGame = Object.values(games).sort((a, b) => b.plays - a.plays);
  return { from, to, total: byGame.reduce((n, g) => n + g.plays, 0), byGame, byCountry, byDevice, bySource, byDay: byDay.sort((a, b) => (a.day < b.day ? -1 : 1)) };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const allowed = list(env.ALLOWED_ORIGINS);
    const cors = allowed.includes(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};
    const done = (status = 204) => new Response(null, { status, headers: { ...cors, 'Cache-Control': 'no-store' } });
    const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Authorization', 'Access-Control-Max-Age': '86400' } });
    if (url.pathname === '/' && request.method === 'GET') return Response.json({ ok: true });

    if (url.pathname === '/stats') {
      if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);
      if (origin && !allowed.includes(origin)) return json({ error: 'Origin not allowed.' }, 403);
      let range;
      try { range = statsRange(url.searchParams); } catch { return json({ error: 'Pick a date range of up to a year.' }, 400); }
      const auth = request.headers.get('Authorization') || '';
      if (!auth.startsWith('Bearer ')) return json({ error: 'Please sign in first.' }, 401);
      if (!(await isOwner(env, auth))) return json({ error: 'This page is only for PenGame owners.' }, 403);
      return json(await readStats(env.DB, range.from, range.to));
    }

    if (url.pathname !== '/p') return done(404);
    if (request.method !== 'POST') return done(405);
    if (!allowed.includes(origin)) return done(403);

    const text = (await request.text()).slice(0, 200);
    const form = new URLSearchParams(text);
    const game = form.get('g') || '';
    if (!list(env.GAMES).includes(game)) return done(400);

    const ua = request.headers.get('User-Agent') || '';
    if (BOT.test(ua)) return done(); // previews and crawlers are not players

    const raw = (request.cf && request.cf.country) || '';
    const country = /^[A-Z][A-Z0-9]$/.test(raw) ? raw : 'XX';
    const device = deviceType(ua, form.get('t') === '1');
    const source = form.get('a') === '1' ? 'app' : 'web';

    const day = nyDay();
    await env.DB.batch([
      env.DB.prepare(
        'INSERT INTO plays (day, game, country, device, plays) VALUES (?1, ?2, ?3, ?4, 1) ' +
        'ON CONFLICT (day, game, country, device) DO UPDATE SET plays = plays + 1'
      ).bind(day, game, country, device),
      env.DB.prepare(
        'INSERT INTO sources (day, game, source, plays) VALUES (?1, ?2, ?3, 1) ' +
        'ON CONFLICT (day, game, source) DO UPDATE SET plays = plays + 1'
      ).bind(day, game, source),
    ]);
    return done();
  },
};
