# PenGame Publishing Games Pass

## Play counter (December 2026)

Counts how many times each game is opened, so the weekly recap can show real plays instead of the Games Pass Worker's file loads.

- **What is counted:** one play each time a game opens for a player, once per browser tab (a reload in the same tab doesn't count again). The sign-in screen isn't a play; a locked game is counted when its locked copy opens.
- **What is kept:** a daily tally per game, country and device type, nothing else. No IP address, cookie, user agent, account or player id is stored. Country is Cloudflare's own two-letter lookup (`XX` when unknown). Device is `vr`, `phone`, `tablet`, `computer` or `tv`. Days are New York dates. Bots and link previews are skipped.
- **Store apps or web:** a second table, `sources(day, game, source, plays)`, splits the same plays into `app` (running as an installed app: the SideQuest and Meta Horizon Store builds, or a home-screen app) and `web`.
- **Owner page:** `https://pengamepublishing.com/play-stats.html` (`public/play-stats.html`, not linked anywhere, `noindex`). Sign in with the emailed link (the same Supabase sign-in as `/play`; its redirect is covered by the existing `https://pengamepublishing.com/play*` allow-list entry). It shows plays by game, country, device and store app vs web for 7 days, 4 weeks, 3 months or a year. The Worker's `GET /stats` only answers when the Games Pass Worker says the signed-in email is on its `OWNER_EMAILS` list (service binding `GAMEPASS`), so the numbers stay private.
- **Where:** Cloudflare Worker `pengame-plays` (`server/plays/worker.js`, `server/plays/wrangler.toml`) at `https://pengame-plays.mrimagemakers-414.workers.dev`, writing to the D1 database `pengame-plays` (id `ff00b696-6e25-4bdb-9e75-404e0993ba93`), table `plays(day, game, country, device, plays)`. Both run on Cloudflare's free plan.
- **In the games:** `public/pengame-gate.js` counts every game that already loads the gate. Games without the gate load `public/pengame-count.js` with one line: `<script src="https://pengamepublishing.com/pengame-count.js" data-item="<game id>" async></script>`.
- **Switch:** `playsUrl` in `src/data/gate-settings.json` goes into `gate-config.json` as `plays`. Set it to `""` (or the GitHub variable `VITE_PLAYS_URL` to empty, if added to the deploy workflow) and redeploy to stop counting everywhere.
- **New game:** add its id to `GAMES` in `server/plays/wrangler.toml` and redeploy the Worker (`npx wrangler deploy` from `server/plays`), or the Worker turns its plays away. A new site that sends plays goes in `ALLOWED_ORIGINS`.

Reading the numbers (D1 console in Cloudflare, `npx wrangler d1 execute pengame-plays --remote --command "..."`, or the Cloudflare API `POST /accounts/<account>/d1/database/<id>/query`), for the 7 days before a Sunday recap (Sunday through Saturday, so a 6 PM Sunday run never splits a day):

```sql
SELECT game, SUM(plays) AS plays FROM plays WHERE day BETWEEN '2026-12-27' AND '2027-01-02' GROUP BY game ORDER BY plays DESC;
SELECT country, SUM(plays) AS plays FROM plays WHERE day BETWEEN '2026-12-27' AND '2027-01-02' GROUP BY country ORDER BY plays DESC;
SELECT device, SUM(plays) AS plays FROM plays WHERE day BETWEEN '2026-12-27' AND '2027-01-02' GROUP BY device ORDER BY plays DESC;
SELECT game, country, device, SUM(plays) AS plays FROM plays WHERE day BETWEEN '2026-12-27' AND '2027-01-02' GROUP BY 1, 2, 3 ORDER BY plays DESC LIMIT 20;
```

Store dashboards: SideQuest and the Meta Horizon Store keep downloads, sales and ratings in their own dashboards behind the owner's sign-in. Neither documents an API for them. Meta's dashboard can download CSV files (Analytics > Download Your Data) once an app passes 100 lifetime users.

Limits: a player who blocks trackers, or a game opened with no network, isn't counted, so these are close to real but slightly low. Rap IQ City lives on claude.ai and can't load the counter.

## Meta Horizon Store build (December 2026)

Meta takes payment for store copies, so the store APK opens the game without the Games Pass sign-in.
- `/q/<key>/…` serves a game's files from the same KV copy as `/g/`. The key-to-game map lives only in the
  Worker secret `QUEST_KEYS` (`key:item-id`, comma-separated) and inside the store APK, never in this repo.
- `/.well-known/assetlinks.json` returns the `ASSET_LINKS` setting so the Trusted Web Activity verifies
  (no address bar in the store app). Add each store app's package name and signing fingerprint there.

## Owner pass (December 2026)

Emails listed in the Worker secret `OWNER_EMAILS` (comma-separated) get every game, book and the Games Pass when they sign in at `/play`, with no purchase and no Stripe lookup. It is a secret, not a `[vars]` entry, so owners' addresses never appear in this public repo. To add or change owners: Workers & Pages → pengame-gamepass → Settings → Variables and Secrets → `OWNER_EMAILS`, or `npx wrangler secret put OWNER_EMAILS`. Code: `ownerEmails` and the `/access` route in `server/gamepass/worker.js`; test in `tests/gate.test.mjs`.

## Full lock for Cruising USA (pilot, December 2026)

**What's new:** Cruising USA can now be played only from the Games Pass server, not from public GitHub Pages. Its files live in the Worker's private Cloudflare KV store `pengame-game-files` (free plan, under `games/cruising-usa/`), and the Worker serves them at `<worker>/g/cruising-usa/` only to a browser that signed in at `/play` and holds a 24-hour play cookie for that game. Without one, the player gets a "Sign in to play" page. Because the files no longer come from GitHub, the Cruising USA repo can be made private once this works.

- Server: `serveLockedGame` in `server/gamepass/worker.js`; the games it serves are listed in `LOCKED_GAMES` in `wrangler.toml` (now `cruising-usa`). Tests: `tests/locked.test.mjs`.
- Website: set the GitHub variable `VITE_LOCKED_GAMES=cruising-usa`. The members' library and `/play` then send players to the locked address, and the old public copy's gate script forwards anyone who still has its link.
- Getting the files in: `LOCKED_SOURCES` in `wrangler.toml` names each game's repo, commit and file sizes. Every 15 minutes the Worker's cron copies any game whose commit changed from GitHub into KV, checking each file's size. To publish a game update, run `node scripts/locked-source.mjs cruising-usa <path to a CrusingUSA checkout> Mrimagemakers/CrusingUSA`, paste the output into `LOCKED_SOURCES` and deploy. Once the repo is private, the copy already in KV keeps working; to publish later updates, add a read-only GitHub token for that repo as the Worker secret `GITHUB_TOKEN`.
- R2 is optional: if a private R2 bucket is bound as `LEVELS`, it is used instead of KV (`scripts/upload-locked-game.mjs` fills it). R2 needs billing turned on in Cloudflare, so the pilot doesn't use it.

**Status on Dec 8:** the Worker `pengame-gamepass` is deployed in Cloudflare (`https://pengame-gamepass.mrimagemakers-414.workers.dev`) with all the settings above, the KV store and the `GATE_SECRET` secret. Still to add: the `STRIPE_SECRET_KEY` secret (Workers & Pages → pengame-gamepass → Settings → Variables and Secrets → Add → type Secret).

**To switch it on (after the sign-in gate steps above):**

1. Add `STRIPE_SECRET_KEY` as above and check `<worker>/status` shows `"ready":true`.
2. In GitHub, set `VITE_GAMEPASS_API_URL` to the Worker address, `VITE_GATE_ENABLED=locked` (only the locked games ask for sign-in; `true` turns the sign-in gate on for every game that has the gate script, such as Changing the Channel) and `VITE_LOCKED_GAMES=cruising-usa`, and re-run the Pages deploy.
3. Test on a phone, a computer and the Quest: open Cruising USA from the members' library, sign in, drive a few minutes. Open `<worker>/g/cruising-usa/` in a private window and check you get the sign-in page, not the game.
4. Only then: make the CrusingUSA repo private and turn off its GitHub Pages.

**Worth knowing:**

- Best on a custom address such as `play.pengamepublishing.com` (Worker custom domain). On a `workers.dev` address the site's kid and teen modes aren't passed to the game.
- Cruising USA's own code and its two local models are what get locked. Its other 3D models and scenery images already load from outside storage (Supabase and Higgsfield's image host), which stays public; that's art, not the game's code.
- A locked game can't fall back to opening when the server is down, since its files are only on the server.
- A play token still isn't tied to one person: someone who copies a signed-in player's cookie gets 24 hours of that game. A device limit can come later.

## Sign-in gate and single-game sales (November 23, 2026)

**What's built:**

- **Single-game sales.** Every game on mrimagemakers.github.io except the free Queen of the Seas is sold on its own as a one-time purchase, and so are the two AR/VR books. They are live Stripe products and Payment Links in the PenGame Publishing, LLC account, all listed in `src/data/purchases.json`, the one list the site and the server share. Prices: $7.99 for World of Coasters, Cruising USA, First Flight, Great Outdoors Adventure, Ravenbrook Manor, ATL Nightclub Mogul and About Last Night; $4.99 for Nia's Number Garden World, Hue's Got Flow and Coloring Odyssey; $14.99 for Changing the Channel and $9.99 for Nia and the Number Garden. After paying, Stripe sends the buyer to `/play?item=<id>`.
- **`/play` page** (`src/pages/Play.jsx`). The player signs in with an emailed link (Supabase). The page asks the server for access, then sends them back into the game with a 24-hour play token. If they don't own the game, it offers "buy this game" or the Games Pass. While the gate is off, it simply opens the game.
- **Server** (`server/gamepass/worker.js`). `GET /access?item=` checks Stripe by the player's verified email for an active Games Pass subscription or a paid one-time checkout of that item, and returns a signed token. `POST /verify` checks a token. `GET /status` reports whether it's configured. Tests: `node --test tests/*.test.mjs`.
- **Gate script** (`public/pengame-gate.js`). Each game or book loads it with
  `<script src="https://pengamepublishing.com/pengame-gate.js" data-item="<id>"></script>`.
  It reads `gate-config.json` from the website. While the gate is off, it does nothing. When the gate is on, it covers the page until the player has a valid token. If the PenGame servers can't be reached, it opens the game rather than locking out paying players.
- **This is a sign-in gate, not a full lock.** Game files are still public on GitHub Pages, so a determined, technical person could get around it. Refunds aren't checked: a refunded one-time purchase still counts as owned until it's revoked by hand.

**To switch it on:**

1. **Supabase.** Done: project `PenGamePublishingSite` (`https://isdikaghisuptqthlqqw.supabase.co`). Its URL and publishable key are already in `src/lib/gamepass.js` and `wrangler.toml`. Still to do in Supabase: under Authentication → URL Configuration, set Site URL to `https://pengamepublishing.com` and add `https://pengamepublishing.com/play*` to the redirect allow list.
2. **Cloudflare Worker.** From `server/gamepass`, run `npx wrangler deploy`. Then set these secrets with `npx wrangler secret put <NAME>`:
   - `STRIPE_SECRET_KEY`: a restricted key with read access to Customers, Subscriptions and Checkout Sessions is enough.
   - `GATE_SECRET`: any long random string.
   Then check that `https://<worker>/status` returns `{"ready":true}`.
3. **GitHub.** In the PengamePublishing repo, go to Settings → Secrets and variables → Actions → Variables. Set `VITE_GAMEPASS_API_URL` (the Worker URL, no trailing slash) and `VITE_GATE_ENABLED=true`. Then re-run the Pages deploy.
4. **Test it.** Buy one $4.99 game with your own email, sign in at `/play`, check that it opens, then refund yourself in Stripe.

To switch it off again, set `VITE_GATE_ENABLED` to `false` and redeploy. Every game opens freely again.

Games hosted elsewhere (Turn Up Music, StoryScape XR, Rap IQ City, and Ravenbrook in Horizon Worlds) can't be gated or sold individually this way.

---

## Earlier notes (November 2026)

- `/game-pass` sells the Games Pass with two Stripe Payment Links: $4.99/month and $39.99/year (product "PenGame Games Pass"). The links live in `src/data/gamePass.js`.
- There are no free first levels. One game is free: the entry in `src/data/games.js` marked `free: true` (Queen of the Seas). Every other title is listed as part of the pass and has no play link on the sales page.
- `/game-pass/library` is the members' page with every play link. In Stripe, set each Payment Link's **After payment** option to redirect to `https://pengamepublishing.com/game-pass/library`. The page is unlisted (noindex), not protected.
- **Paying does not lock or unlock anything yet.** Every game is still public at its own address, so anyone who has a game's link can play it. Real access control needs the steps below.

## What real access control would take

1. Player sign-in: an email sign-in (for example the Supabase magic link already wired in `src/lib/gamepass.js`), using the same email the player paid with in Stripe.
2. A membership check: deploy `server/gamepass/worker.js` with the two new price IDs. It currently finds Stripe customers by `pengame_user_id` metadata, which Payment Link customers don't have, so it needs to look customers up by verified email instead.
3. Each game checks the membership before it loads, and its paid content moves off public hosting (a private repo and private storage served through the Worker). While a game's files stay in a public GitHub Pages repo, a check inside the game only stops casual players.
4. Games hosted elsewhere (Horizon Worlds, turnupmusic.online, storyscapexr.com, the Rap IQ City artifact) can't be gated by this setup.

The original level-by-level design follows for reference. Its "level 1 free" model is no longer the plan.

---

Implemented: `/game-pass` and `/games` arcade, Three.js objects, mobile layout, email-link accounts, Stripe subscription Checkout and billing portal, live Stripe entitlement checks, and protected level delivery. Pricing: USD $4.99/month or $39.99/year. Sales default OFF. Existing external games are NOT yet converted or protected by this website change.

## Activate infrastructure
1. Create/configure a Supabase Auth project for email magic links. Configure production SMTP and redirect allowlist for `https://pengamepublishing.com/game-pass` (and the actual Pages preview URL if used). No service role key is needed.
2. In Stripe, create a Game Pass product with recurring USD prices: 499 cents monthly and 3999 cents annually. Enable the customer billing portal, including cancellation and changes between these prices.
3. Deploy `server/gamepass/worker.js` using Cloudflare Workers and a PRIVATE R2 bucket named `pengame-private-levels`. Never enable public bucket access. From `server/gamepass`, use Wrangler secrets for `STRIPE_SECRET_KEY`, `STRIPE_PRICE_MONTHLY`, `STRIPE_PRICE_ANNUAL`, `SUPABASE_URL`, and `SUPABASE_ANON_KEY`. Set SITE_URL and exact ALLOWED_ORIGINS in wrangler.toml. Start with Stripe test mode.
4. Set GitHub Actions repository variables `VITE_GAMEPASS_API_URL` (Worker URL without trailing slash), `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY`. These are public client configuration, never Stripe secret keys. Rebuild the website.

## Connect EACH game before enabling sales
The external games currently bypass this site entirely. A landing-page lock cannot secure them. Do not sell memberships until integrated games are tested.

- Refactor the game's loader so level 1 is the free entry and all later level data/assets load from the Worker. Store files in private R2 under `game-id/level-number/filename`, including a manifest.json per level. Remove paid assets from publicly accessible hosting and source repositories; existing public copies cannot be revoked.
- Share the same Supabase Auth project. Sign in within each game's origin (sessions do not automatically cross origins). Fetch paid manifests and assets using `Authorization: Bearer <Supabase access token>`; never put tokens in URLs. Use fetch + blob URLs for textures/audio where necessary. Refresh expired tokens using Supabase's SDK.
- Request `/launch` with `{game, level}`. Its manifest URL is protected independently; a success URL, localStorage flag, or query parameter never grants membership. The public launch URL is only the game shell, and must not contain paid levels.
- After level 1 completes, request level 2. On 401 show sign-in; on 403 show membership choices linking to `/game-pass`. Never fall back to bundled paid content on API failure.
- Add exact game origins to ALLOWED_ORIGINS. Set GAME_CATALOG to a JSON array like `[{"id":"world-of-coasters","levels":3,"launchUrl":"https://mrimagemakers.github.io/WorldofCoasters/"}]` ONLY after implementing and testing that game's loader.
- Horizon Worlds and third-party hosted artifacts are not automatically gated by this backend. Leave them out of the paid catalog until a supported enforcement mechanism exists.

## Billing and validation
Every entitlement read queries Stripe live, so cancellations, delinquency, and renewals are reflected without relying on webhook delivery or a client success redirect. Only active subscriptions matching the configured price IDs grant access. A canceled-at-period-end subscription remains active until Stripe ends it. Trials are not enabled. No webhook is required for this implementation. Add rate limiting in Cloudflare before launch and monitor Stripe API usage; high volume should migrate to a signed-webhook entitlement store.

Run `node --test tests/gamepass.test.mjs` and `npm run build`. In test mode verify: anonymous level 1; anonymous and expired accounts blocked on level 2; successful purchase and cross-device sign-in; direct asset requests blocked; monthly/annual price totals; decline, abandoned Checkout, duplicate clicks, renewal failure, cancellation, and portal changes. Keep SALES_ENABLED false until all pass. Then use live Stripe prices/key and set SALES_ENABLED true.

GitHub Pages deploys only the frontend. Worker deployment, Stripe account setup, Supabase configuration, and individual game integrations are separate required steps. No DNS migration is included.

## AR/VR Books catalog

Changing the Channel and Nia and the Number Garden are listed under Books in Publications and in a dedicated Books section on both Game Pass pages. Their original print purchase links remain separate. Member launch buttons open ChangingtheChannel and NiaNumberGardenAR on GitHub Pages. This uses the existing unprotected library flow; it does not add subscription enforcement or make the public apps private.
