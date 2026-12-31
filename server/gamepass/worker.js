// Deploy separately from GitHub Pages. All Stripe credentials remain here.
import PURCHASES from '../../src/data/purchases.json' with { type: 'json' };

// ── Sign-in gate ────────────────────────────────────────────────────────────
// A player signs in on pengamepublishing.com (Supabase email link). /access looks up,
// by that verified email, whether they have an active Games Pass subscription or a paid
// one-time purchase of the item, and if so returns a short-lived signed play token.
// The gate script in each game (public/pengame-gate.js) checks that token with /verify.
const TOKEN_HOURS = 24;
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
}
export async function signToken(secret, item, now = Date.now()) {
  const exp = Math.floor(now / 1000) + TOKEN_HOURS * 3600;
  return `${item}.${exp}.${await hmac(secret, `${item}.${exp}`)}`;
}
export async function checkToken(secret, item, token, now = Date.now()) {
  if (typeof token !== 'string' || token.length > 300) return false;
  const [tItem, tExp, sig] = token.split('.');
  if (tItem !== item || !/^\d+$/.test(tExp || '') || Number(tExp) < Math.floor(now / 1000) || !sig) return false;
  const expected = await hmac(secret, `${tItem}.${tExp}`);
  if (expected.length !== sig.length) return false;
  let diff = 0; for (let i = 0; i < sig.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}
export const itemById = (id) => PURCHASES.items.find(i => i.id === id);
// Owner pass: verified emails listed in the OWNER_EMAILS secret (comma-separated, set with
// `wrangler secret put OWNER_EMAILS`, never in this file) get every game, book and the Games Pass
// without a purchase. Kept as a secret so the owners' addresses stay out of the public repo.
export const ownerEmails = (env) => String(env.OWNER_EMAILS || '').toLowerCase().split(/[\s,;]+/).filter(e => e.includes('@'));
// Paid one-time purchases → item ids. Sessions come from Stripe's checkout session list.
export function ownedItems(sessions) {
  const owned = new Set();
  for (const s of sessions) {
    if (s.status !== 'complete' || s.payment_status !== 'paid') continue;
    for (const line of s.line_items?.data || []) {
      const item = PURCHASES.items.find(i => i.priceId === line.price?.id);
      if (item) owned.add(item.id);
    }
  }
  return [...owned];
}
// ── Locked games ────────────────────────────────────────────────────────────
// A game named in LOCKED_GAMES is no longer served from public GitHub Pages. Its files sit in
// the private R2 bucket under games/<id>/ and this Worker serves them at /g/<id>/..., only to a
// browser holding a valid play cookie for that game. /play hands a new player back here with
// ?pg_token=..., which is checked, swapped for an HttpOnly cookie, and dropped from the address.
export const lockedGames = (env) => (env.LOCKED_GAMES || '').split(',').map(s => s.trim()).filter(Boolean);
const TYPES = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', json: 'application/json', map: 'application/json', txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml', ico: 'image/x-icon',
  ktx2: 'image/ktx2', hdr: 'application/octet-stream', glb: 'model/gltf-binary', gltf: 'model/gltf+json', bin: 'application/octet-stream', fbx: 'application/octet-stream', obj: 'text/plain',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', mp4: 'video/mp4', webm: 'video/webm',
  wasm: 'application/wasm', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', webmanifest: 'application/manifest+json',
};
export function contentType(path) { return TYPES[(path.split('.').pop() || '').toLowerCase()] || 'application/octet-stream'; }
// The file path inside a locked game: '' or a folder means its index.html. Anything odd is refused.
export function gameFile(rest) {
  let path;
  try { path = decodeURIComponent(rest); } catch { return null; }
  if (path === '' || path.endsWith('/')) path += 'index.html';
  if (path.length > 300 || !/^[A-Za-z0-9 _.,()@+-]+(\/[A-Za-z0-9 _.,()@+-]+)*$/.test(path)) return null;
  if (path.split('/').some(seg => seg === '.' || seg === '..')) return null;
  return path;
}

// ── Device linking (like signing in a TV app) ──────────────────────────────
// A game shows a short code; the player signs in on pengamepublishing.com/link and enters it.
// The code lives 10 minutes in KV; only the game that asked for it (holding the random id) can collect the result.
const PAIR_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function pairCode(rand = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  const b = rand(6); let c = '';
  for (let i = 0; i < 6; i++) c += PAIR_ALPHABET[b[i] % PAIR_ALPHABET.length];
  return c;
}
export function normCode(raw) {
  const c = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.length === 6 && [...c].every(ch => PAIR_ALPHABET.includes(ch)) ? c : null;
}
export function maskEmail(email) { const [u, d] = String(email).split('@'); return d ? `${u.slice(0, 2)}${'•'.repeat(Math.max(1, u.length - 2))}@${d}` : ''; }
export function readCookie(header, name) {
  for (const part of (header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function gatePage(status, title, message, link, label) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:radial-gradient(ellipse at 70% 20%,#1d3566,#0a1730 70%);color:#f4f5ff;font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;text-align:center}main{max-width:420px}h1{margin:0 0 10px;font-size:28px;line-height:1.15;color:#F2D27A}p{margin:0 0 22px;color:#b4c0d8}a{display:inline-block;padding:14px 22px;border-radius:10px;background:#F2D27A;color:#0a1730;font-weight:800;text-decoration:none}a:focus-visible{outline:3px solid #fff;outline-offset:4px}</style></head>
<body><main><h1>${esc(title)}</h1><p>${esc(message)}</p>${link ? `<a href="${esc(link)}" autofocus>${esc(label)}</a>` : ''}</main></body></html>`;
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' } });
}
// Meta Horizon Store builds: Meta takes the payment, so the packaged app opens the game without the
// Games Pass sign-in. Its address carries an unguessable key kept only in the QUEST_KEYS secret
// ("key:item-id,key2:item-id") and inside the store APK, never in this repo.
export const questKeys = (env) => Object.fromEntries(String(env.QUEST_KEYS || '').split(',').map(p => p.trim().split(':')).filter(([k, i]) => /^[A-Za-z0-9_-]{16,64}$/.test(k || '') && i));
export async function serveQuestGame(request, env, url) {
  const m = url.pathname.match(/^\/q\/([A-Za-z0-9_-]{16,64})(?:\/(.*))?$/);
  const item = m && itemById(questKeys(env)[m[1]]);
  if (!item) return gatePage(404, 'Game not found', 'That PenGame world isn’t here.', env.SITE_URL, 'Go to PenGame Publishing');
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed.', { status: 405 });
  if (m[2] === undefined) return Response.redirect(`${url.origin}/q/${m[1]}/${url.search}`, 302);
  const path = gameFile(m[2]);
  if (!path || !env.GAME_FILES) return new Response('Not found.', { status: 404 });
  const { value, metadata } = await env.GAME_FILES.getWithMetadata(`games/${item.id}/${path}`, { type: 'stream' });
  if (value === null) return new Response('Not found.', { status: 404 });
  const etag = metadata?.etag ? `"${metadata.etag}"` : null;
  const headers = new Headers({ 'Content-Type': metadata?.type || contentType(path), 'Cache-Control': path.endsWith('.html') ? 'private, no-cache' : 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer' });
  if (etag) headers.set('ETag', etag);
  if (etag && request.headers.get('If-None-Match') === etag) { value.cancel?.(); return new Response(null, { status: 304, headers }); }
  return new Response(request.method === 'HEAD' ? null : value, { status: 200, headers });
}

export async function serveLockedGame(request, env, url) {
  const m = url.pathname.match(/^\/g\/([a-z0-9-]+)(?:\/(.*))?$/);
  const item = m && itemById(m[1]);
  if (!item || !lockedGames(env).includes(item.id)) return gatePage(404, 'Game not found', 'That PenGame world isn’t here.', env.SITE_URL, 'Go to PenGame Publishing');
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed.', { status: 405 });
  if (m[2] === undefined) return Response.redirect(`${url.origin}/g/${item.id}/${url.search}`, 302);
  if (!env.GATE_SECRET) return gatePage(503, 'Back soon', `${item.title} is being connected. Please try again shortly.`);
  const cookieName = `pg_${item.id}`;
  const site = (env.SITE_URL || 'https://pengamepublishing.com').replace(/\/$/, '');
  // Hand-back from /play: swap the token for a cookie scoped to this game, then load a clean address.
  const handed = url.searchParams.get('pg_token');
  if (handed !== null) {
    url.searchParams.delete('pg_token');
    if (!await checkToken(env.GATE_SECRET, item.id, handed)) return Response.redirect(url.toString(), 302);
    const exp = Number(handed.split('.')[1]);
    const maxAge = Math.max(0, exp - Math.floor(Date.now() / 1000));
    return new Response(null, { status: 302, headers: {
      Location: url.toString(), 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
      'Set-Cookie': `${cookieName}=${handed}; Path=/g/${item.id}/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`,
    } });
  }
  const path = gameFile(m[2]);
  if (!path) return new Response('Not found.', { status: 404 });
  if (!await checkToken(env.GATE_SECRET, item.id, readCookie(request.headers.get('Cookie'), cookieName))) {
    if (!path.endsWith('.html')) return new Response('Sign in to play.', { status: 401, headers: { 'Cache-Control': 'no-store' } });
    const back = `${url.origin}${url.pathname}${url.search}`;
    return gatePage(401, 'Sign in to play', `${item.title} is part of the Games Pass, or you can buy it on its own.`,
      `${site}/play?item=${encodeURIComponent(item.id)}&return=${encodeURIComponent(back)}`, 'Sign in or get access');
  }
  // No R2 bucket: serve from the free KV copy that importLockedGames() fills (whole files, no ranges).
  if (!env.LEVELS && env.GAME_FILES) {
    const { value, metadata } = await env.GAME_FILES.getWithMetadata(`games/${item.id}/${path}`, { type: 'stream' });
    if (value === null) return path.endsWith('.html') ? gatePage(404, 'Page not found', 'That part of the game isn’t here.', `${url.origin}/g/${item.id}/`, `Open ${item.title}`) : new Response('Not found.', { status: 404 });
    const etag = metadata?.etag ? `"${metadata.etag}"` : null;
    const headers = new Headers({ 'Content-Type': metadata?.type || contentType(path), 'Cache-Control': path.endsWith('.html') ? 'private, no-cache' : 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
    if (etag) headers.set('ETag', etag);
    if (etag && request.headers.get('If-None-Match') === etag) { value.cancel?.(); return new Response(null, { status: 304, headers }); }
    return new Response(request.method === 'HEAD' ? null : value, { status: 200, headers });
  }
  if (!env.LEVELS) return gatePage(503, 'Back soon', `${item.title} is being connected. Please try again shortly.`);
  const object = await env.LEVELS.get(`games/${item.id}/${path}`, { range: request.headers, onlyIf: request.headers });
  if (!object) return path.endsWith('.html') ? gatePage(404, 'Page not found', 'That part of the game isn’t here.', `${url.origin}/g/${item.id}/`, `Open ${item.title}`) : new Response('Not found.', { status: 404 });
  const headers = new Headers();
  object.writeHttpMetadata?.(headers);
  if (!headers.get('Content-Type') || headers.get('Content-Type') === 'application/octet-stream') headers.set('Content-Type', contentType(path));
  if (object.httpEtag) headers.set('ETag', object.httpEtag);
  headers.set('Cache-Control', path.endsWith('.html') ? 'private, no-cache' : 'private, max-age=3600');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Accept-Ranges', 'bytes');
  if (!('body' in object) || object.body === undefined) return new Response(null, { status: 304, headers });
  let status = 200;
  const r = object.range;
  if (r && request.headers.has('Range') && typeof object.size === 'number') {
    const start = 'suffix' in r ? object.size - r.suffix : (r.offset || 0);
    const length = 'suffix' in r ? r.suffix : (r.length ?? object.size - start);
    headers.set('Content-Range', `bytes ${start}-${start + length - 1}/${object.size}`);
    headers.set('Content-Length', String(length));
    status = 206;
  }
  return new Response(request.method === 'HEAD' ? null : object.body, { status, headers });
}
export function entitled(subscriptions, prices) {
  return subscriptions.some(s => s.status === 'active' && s.items.data.some(i => prices.includes(i.price.id)));
}
export function validLevel(value) { return Number.isInteger(value) && value >= 1 && value <= 999; }
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
// Copies each locked game's files from its GitHub repo into the GAME_FILES KV store, once per
// commit. LOCKED_SOURCES is JSON: { "<game-id>": { "repo": "owner/name", "ref": "<full commit sha>",
// "files": { "<path>": <size in bytes>, ... } } }. Runs from the cron trigger; a file whose size
// doesn't match is not stored. GITHUB_TOKEN (optional secret, read-only) lets it read a private repo.
export async function importLockedGames(env, fetcher = fetch) {
  if (!env.GAME_FILES) return { skipped: 'no GAME_FILES store' };
  const sources = JSON.parse(env.LOCKED_SOURCES || '{}');
  const report = {};
  for (const [id, src] of Object.entries(sources)) {
    if (!itemById(id) || !/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(src.repo || '') || !/^[0-9a-f]{40}$/.test(src.ref || '')) { report[id] = 'bad source'; continue; }
    const marker = `imported:${id}`;
    if (await env.GAME_FILES.get(marker) === src.ref) { report[id] = 'up to date'; continue; }
    let stored = 0; const problems = [];
    for (const [raw, size] of Object.entries(src.files || {})) {
      const path = gameFile(raw);
      if (!path) { problems.push(`${raw}: bad name`); continue; }
      const res = await fetcher(env.GITHUB_TOKEN
        ? `https://api.github.com/repos/${src.repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${src.ref}`
        : `https://raw.githubusercontent.com/${src.repo}/${src.ref}/${path.split('/').map(encodeURIComponent).join('/')}`,
        { headers: { 'User-Agent': 'pengame-gamepass', ...(env.GITHUB_TOKEN ? { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github.raw' } : {}) } });
      if (!res.ok) { problems.push(`${path}: HTTP ${res.status}`); continue; }
      const body = await res.arrayBuffer();
      if (body.byteLength !== size) { problems.push(`${path}: ${body.byteLength} bytes, expected ${size}`); continue; }
      const etag = [...new Uint8Array(await crypto.subtle.digest('SHA-256', body))].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
      await env.GAME_FILES.put(`games/${id}/${path}`, body, { metadata: { type: contentType(path), etag, ref: src.ref } });
      stored++;
    }
    if (!problems.length) await env.GAME_FILES.put(marker, src.ref);
    report[id] = problems.length ? { stored, problems } : `imported ${stored} files`;
  }
  return report;
}
export default {
  async fetch(request, env) {
    // Locked game files are same-origin page loads, so they skip the cross-origin API checks below.
    if (new URL(request.url).pathname.startsWith('/g/')) return serveLockedGame(request, env, new URL(request.url));
    if (new URL(request.url).pathname.startsWith('/q/')) return serveQuestGame(request, env, new URL(request.url));
    // Digital Asset Links for the store apps (Trusted Web Activity verification), from the ASSET_LINKS setting.
    if (new URL(request.url).pathname === '/.well-known/assetlinks.json' && env.ASSET_LINKS) return new Response(env.ASSET_LINKS, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600', 'Access-Control-Allow-Origin': '*' } });
    const origin = request.headers.get('Origin');
    const self = new URL(request.url).origin;
    const allowed = [...(env.ALLOWED_ORIGINS || '').split(','), self];
    const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Vary': 'Origin' };
    if (allowed.includes(origin)) Object.assign(headers, { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' });
    const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers });
    try {
      if (origin && !allowed.includes(origin)) fail(403, 'Origin not allowed.');
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
      const url = new URL(request.url);
      // ── Sign-in gate routes ──
      const gateReady = Boolean(env.STRIPE_SECRET_KEY && env.SUPABASE_URL && env.SUPABASE_ANON_KEY && env.GATE_SECRET);
      // ── Device linking: /pair/start (game) → /pair/claim (signed-in website) → /pair/poll (game) ──
      if (url.pathname.startsWith('/pair/')) {
        if (!env.GAME_FILES || !env.GATE_SECRET) fail(503, 'Linking is being connected. Please try again soon.');
        const readPair = async (code) => { try { return JSON.parse(await env.GAME_FILES.get(`pair:${code}`) || 'null'); } catch { return null; } };
        if (url.pathname === '/pair/start' && request.method === 'POST') {
          const code = pairCode(), id = b64url(crypto.getRandomValues(new Uint8Array(18)));
          await env.GAME_FILES.put(`pair:${code}`, JSON.stringify({ id, status: 'pending' }), { expirationTtl: 600 });
          return json({ code, id, expires: 600 });
        }
        if (url.pathname === '/pair/poll' && request.method === 'GET') {
          const code = normCode(url.searchParams.get('code')), rec = code && await readPair(code);
          if (!rec || rec.id !== url.searchParams.get('id')) return json({ status: 'expired' });
          if (rec.status !== 'done') return json({ status: 'pending' });
          await env.GAME_FILES.delete(`pair:${code}`);
          return json({ status: 'done', owner: rec.owner, who: rec.who, token: rec.owner ? await signToken(env.GATE_SECRET, 'owner-unlock') : undefined });
        }
        if (url.pathname === '/pair/claim' && request.method === 'POST') {
          if (!(env.SUPABASE_URL && env.SUPABASE_ANON_KEY)) fail(503, 'Sign-in is being connected. Please check back soon.');
          const auth = request.headers.get('Authorization');
          if (!auth?.startsWith('Bearer ')) fail(401, 'Please sign in first.');
          const who = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { Authorization: auth, apikey: env.SUPABASE_ANON_KEY } });
          if (!who.ok) fail(401, 'Please sign in again.');
          const player = await who.json();
          if (!player.email || !player.email_confirmed_at) fail(401, 'Verify your email to continue.');
          const email = String(player.email).toLowerCase();
          const body = await request.json().catch(() => ({}));
          const code = normCode(body.code), rec = code && await readPair(code);
          if (!rec || rec.status !== 'pending') fail(404, 'That code has expired or was already used. Get a new code in the game.');
          const owner = ownerEmails(env).includes(email);
          await env.GAME_FILES.put(`pair:${code}`, JSON.stringify({ ...rec, status: 'done', owner, who: maskEmail(email) }), { expirationTtl: 300 });
          return json({ ok: true, owner });
        }
        fail(404, 'Not found.');
      }
      if (url.pathname === '/status' && request.method === 'GET') return json({ ready: gateReady, locked: lockedGames(env) });
      if (url.pathname === '/verify' && request.method === 'POST') {
        if (!gateReady) fail(503, 'Sign-in is being connected.');
        const body = await request.json().catch(() => ({}));
        if (!itemById(body.item)) fail(404, 'Unknown game or book.');
        return json({ ok: await checkToken(env.GATE_SECRET, body.item, body.token) });
      }
      if (url.pathname === '/access' && request.method === 'GET') {
        if (!(env.SUPABASE_URL && env.SUPABASE_ANON_KEY && env.GATE_SECRET)) fail(503, 'Sign-in is being connected. Please check back soon.');
        const auth = request.headers.get('Authorization');
        if (!auth?.startsWith('Bearer ')) fail(401, 'Please sign in first.');
        const who = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { Authorization: auth, apikey: env.SUPABASE_ANON_KEY } });
        if (!who.ok) fail(401, 'Please sign in again.');
        const player = await who.json();
        if (!player.email || !player.email_confirmed_at) fail(401, 'Verify your email to continue.');
        const email = String(player.email).toLowerCase();
        const item = url.searchParams.get('item');
        if (item && !itemById(item)) fail(404, 'Unknown game or book.');
        if (ownerEmails(env).includes(email)) {
          const allowed = item ? true : undefined;
          return json({ email, owner: true, pass: true, owned: PURCHASES.items.map(i => i.id), allowed, token: allowed ? await signToken(env.GATE_SECRET, item) : undefined });
        }
        if (!gateReady) fail(503, 'Sign-in is being connected. Please check back soon.');
        const stripeGet = async (path) => {
          const r = await fetch(`https://api.stripe.com/v1/${path}`, { headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` } });
          const v = await r.json(); if (!r.ok) fail(502, 'Billing service temporarily unavailable. Please try again.'); return v;
        };
        let pass = false;
        const customers = (await stripeGet(`customers?email=${encodeURIComponent(email)}&limit=100`)).data;
        for (const c of customers) {
          const subs = await stripeGet(`subscriptions?customer=${c.id}&status=active&limit=100`);
          if (entitled(subs.data, PURCHASES.pass.prices)) { pass = true; break; }
        }
        const sessions = (await stripeGet(`checkout/sessions?customer_details[email]=${encodeURIComponent(email)}&status=complete&limit=100&expand[]=data.line_items`)).data;
        const owned = ownedItems(sessions);
        const allowed = item ? (pass || owned.includes(item)) : undefined;
        return json({ email, pass, owned, allowed, token: allowed ? await signToken(env.GATE_SECRET, item) : undefined });
      }
      const catalog = JSON.parse(env.GAME_CATALOG || '[]');
      const configured = Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_PRICE_MONTHLY && env.STRIPE_PRICE_ANNUAL && env.SUPABASE_URL && env.SUPABASE_ANON_KEY);
      const salesEnabled = configured && env.SALES_ENABLED === 'true' && catalog.length > 0;
      if (url.pathname === '/catalog' && request.method === 'GET') return json({ salesEnabled, games: catalog.map(({ id, levels }) => ({ id, levels })) });
      const stripe = async (path, data, key) => {
        const result = await fetch(`https://api.stripe.com/v1/${path}`, { method: data ? 'POST' : 'GET', headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, ...(data ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}), ...(key ? { 'Idempotency-Key': key } : {}) }, ...(data ? { body: new URLSearchParams(data) } : {}) });
        const value = await result.json();
        if (!result.ok) fail(502, 'Billing service temporarily unavailable. Please try again.');
        return value;
      };
      const user = async () => {
        if (!configured) fail(503, 'Game Pass is being connected. Please check back soon.');
        const token = request.headers.get('Authorization');
        if (!token?.startsWith('Bearer ')) fail(401, 'Please sign in first.');
        const result = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { Authorization: token, apikey: env.SUPABASE_ANON_KEY } });
        if (!result.ok) fail(401, 'Please sign in again.');
        const value = await result.json();
        if (!/^[a-f0-9-]{36}$/i.test(value.id) || !value.email_confirmed_at) fail(401, 'Verify your email to continue.');
        return value;
      };
      const customersFor = async (id) => (await stripe(`customers/search?query=${encodeURIComponent(`metadata['pengame_user_id']:'${id}'`)}&limit=100`)).data;
      const memberFor = async (customers) => {
        for (const customer of customers) {
          let after = '';
          do {
            const page = await stripe(`subscriptions?customer=${customer.id}&status=all&limit=100${after ? `&starting_after=${after}` : ''}`);
            if (entitled(page.data, [env.STRIPE_PRICE_MONTHLY, env.STRIPE_PRICE_ANNUAL])) return true;
            after = page.has_more ? page.data.at(-1).id : '';
          } while (after);
        }
        return false;
      };
      // Free level assets are public; every paid asset requires a verified active membership.
      const asset = url.pathname.match(/^\/level\/([a-z0-9-]+)\/(\d+)\/(.+)$/);
      if (asset && request.method === 'GET') {
        const [, id, rawLevel, filename] = asset;
        const level = Number(rawLevel);
        const game = catalog.find(g => g.id === id);
        if (!game || !validLevel(level) || level > game.levels || !/^[a-zA-Z0-9_./-]+$/.test(filename) || filename.split('/').includes('..')) fail(404, 'Level not found.');
        if (level > 1) { const player = await user(); if (!await memberFor(await customersFor(player.id))) fail(403, 'Game Pass is required for level 2 and beyond.'); }
        if (!env.LEVELS) fail(404, 'Level asset not found.');
        const object = await env.LEVELS.get(`${id}/${level}/${filename}`);
        if (!object) fail(404, 'Level asset not found.');
        const assetHeaders = new Headers(headers); object.writeHttpMetadata(assetHeaders); assetHeaders.set('Cache-Control', 'private, no-store'); assetHeaders.set('X-Content-Type-Options', 'nosniff');
        return new Response(object.body, { headers: assetHeaders });
      }
      if (request.method === 'POST' && request.headers.get('Content-Type')?.includes('application/json') !== true) fail(415, 'JSON required.');
      if (url.pathname === '/launch' && request.method === 'POST') {
        const body = await request.json();
        const game = catalog.find(g => g.id === body.game);
        if (!game || !validLevel(body.level) || body.level > game.levels) fail(404, 'This game is not connected to Game Pass yet.');
        if (body.level > 1) { const player = await user(); if (!await memberFor(await customersFor(player.id))) fail(403, 'Membership required.'); }
        return json({ url: game.launchUrl, manifest: `${url.origin}/level/${game.id}/${body.level}/manifest.json`, level: body.level });
      }
      if (!['/membership', '/checkout', '/portal'].includes(url.pathname)) fail(404, 'Not found.');
      if ((url.pathname === '/membership' && request.method !== 'GET') || (url.pathname !== '/membership' && request.method !== 'POST')) fail(405, 'Method not allowed.');
      const player = await user();
      const customers = await customersFor(player.id);
      if (url.pathname === '/membership') return json({ active: await memberFor(customers) });
      const returnUrl = env.SITE_URL.replace(/\/$/, '') + '/game-pass';
      if (url.pathname === '/portal') {
        if (!customers.length) fail(404, 'No billing account yet.');
        return json(await stripe('billing_portal/sessions', { customer: customers[0].id, return_url: returnUrl }));
      }
      if (!salesEnabled) fail(503, 'Membership sales are not open yet.');
      const { plan } = await request.json();
      if (!['monthly', 'annual'].includes(plan)) fail(400, 'Choose a monthly or annual pass.');
      if (await memberFor(customers)) fail(409, 'You already have Game Pass. Use Manage billing to change your plan.');
      const priceId = plan === 'monthly' ? env.STRIPE_PRICE_MONTHLY : env.STRIPE_PRICE_ANNUAL;
      const price = await stripe(`prices/${priceId}`);
      if (!price.active || price.currency !== 'usd' || price.unit_amount !== (plan === 'monthly' ? 499 : 3999) || price.recurring?.interval !== (plan === 'monthly' ? 'month' : 'year') || price.recurring?.interval_count !== 1) fail(503, 'Membership pricing is being configured.');
      const customer = customers[0] || await stripe('customers', { email: player.email, 'metadata[pengame_user_id]': player.id }, `pengame-customer-${player.id}`);
      // Reuse an open session across plans; do not allow concurrent subscriptions.
      const open = await stripe(`checkout/sessions?customer=${customer.id}&status=open&limit=100`);
      const existing = open.data.find(s => s.metadata?.pengame === 'game-pass');
      if (existing) return json({ url: existing.url });
      const checkout = await stripe('checkout/sessions', { mode: 'subscription', customer: customer.id, client_reference_id: player.id, 'line_items[0][price]': priceId, 'line_items[0][quantity]': '1', 'metadata[pengame]': 'game-pass', 'subscription_data[metadata][pengame_user_id]': player.id, success_url: `${returnUrl}?checkout=success`, cancel_url: `${returnUrl}?checkout=canceled` }, `pengame-checkout-${player.id}-${Math.floor(Date.now() / 1800000)}`);
      return json({ url: checkout.url });
    } catch (error) { return json({ error: error.status ? error.message : 'Service temporarily unavailable. Please try again.' }, error.status || 503); }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(importLockedGames(env).then(r => console.log('locked game import', JSON.stringify(r))));
  },
};
