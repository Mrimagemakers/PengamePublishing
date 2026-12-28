/*
 * PenGame play counter (Cloudflare Worker "pengame-plays", D1 database "pengame-plays").
 *
 * Each game sends one tiny message when a player opens it (once per browser tab, see
 * public/pengame-count.js and public/pengame-gate.js). This Worker adds 1 to a daily tally:
 *
 *   plays(day, game, country, device) -> count
 *
 * Nothing personal is kept: no IP address, no cookie, no user agent, no account, no player id.
 * Country comes from Cloudflare's own lookup (two letters, e.g. US); it is the only detail about place.
 * Device is one of: vr, phone, tablet, computer, tv. Days are New York dates (the Sunday recap's clock).
 *
 * Routes
 *   POST /p   body "g=<game id>&t=<1 if touch screen>" (text/plain, sent with navigator.sendBeacon)
 *   GET  /    health check: {"ok":true}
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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const allowed = list(env.ALLOWED_ORIGINS);
    const cors = allowed.includes(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};
    const done = (status = 204) => new Response(null, { status, headers: { ...cors, 'Cache-Control': 'no-store' } });

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Max-Age': '86400' } });
    if (url.pathname === '/' && request.method === 'GET') return Response.json({ ok: true });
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

    await env.DB.prepare(
      'INSERT INTO plays (day, game, country, device, plays) VALUES (?1, ?2, ?3, ?4, 1) ' +
      'ON CONFLICT (day, game, country, device) DO UPDATE SET plays = plays + 1'
    ).bind(nyDay(), game, country, device).run();
    return done();
  },
};
