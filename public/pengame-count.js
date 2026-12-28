/*
 * PenGame play counter, for games that don't load the sign-in gate (games that do load
 * pengame-gate.js are counted by it). Add one line to the <head>:
 *   <script src="https://pengamepublishing.com/pengame-count.js" data-item="queen-of-the-seas" async></script>
 *
 * When the page opens it adds 1 to that game's play count for today, once per browser tab.
 * Sends only the game id, whether the screen is a touch screen and whether it runs as an installed
 * app (SideQuest or Meta Horizon Store build, or home-screen app). No cookies, no IP address,
 * no player id. The counter address comes from https://pengamepublishing.com/gate-config.json
 * ("plays"); an empty value switches counting off everywhere.
 */
(function () {
  var script = document.currentScript;
  var item = script && script.getAttribute('data-item');
  if (!item || !/^[a-z0-9-]+$/.test(item)) return;
  var SITE = 'https://pengamepublishing.com';
  fetch(SITE + '/gate-config.json', { cache: 'no-store' })
    .then(function (r) { return r.ok ? r.json() : {}; })
    .then(function (cfg) { if (cfg && cfg.plays) countPlay(item, cfg.plays); })
    .catch(function () {});

  function countPlay(id, url) {
    var key = 'pg_counted_' + id;
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch (e) {}
    var body = 'g=' + encodeURIComponent(id) + '&t=' + (navigator.maxTouchPoints > 1 ? '1' : '0') + '&a=' + ((function(){try{return matchMedia('(display-mode: standalone)').matches||matchMedia('(display-mode: fullscreen)').matches||/^android-app:/.test(document.referrer)}catch(e){return false}})() ? '1' : '0');
    var target = String(url).replace(/\/$/, '') + '/p';
    try { if (navigator.sendBeacon && navigator.sendBeacon(target, new Blob([body], { type: 'text/plain' }))) return; } catch (e) {}
    try { fetch(target, { method: 'POST', body: body, mode: 'no-cors', keepalive: true }); } catch (e) {}
  }
})();
