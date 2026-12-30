/*
 * gp-ethsrc.js - StakeScreener: Ethereum stake history through /eth-logs.php (Dec 2026).
 *
 * app.js reads Ethereum HEX/HSI events from eth.blockscout.com/api. Blockscout now limits keyless use
 * to 10 requests per ~11 minutes per IP, so the Ethereum scan stopped at 1%. This wraps fetch and sends
 * those calls to /eth-logs.php on this site, which adds the site key server-side and caches answers.
 * 30 Dec 2026: sent as POST, so wallet addresses do not appear in the web server's access log.
 * Loaded before app.js. app.js is unchanged. Rollback: remove this <script>.
 */
(function () {
  'use strict';
  var BASE = 'https://eth.blockscout.com/api?';
  var orig = window.fetch;
  if (typeof orig !== 'function') return;
  window.fetch = function (input, init) {
    try {
      var u = typeof input === 'string' ? input : (input && input.url);
      if (u && u.indexOf(BASE) === 0 && u.indexOf('module=logs&action=getLogs') > 0) {
        return orig.call(this, '/eth-logs.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: u.slice(BASE.length),
          signal: init && init.signal
        });
      }
    } catch (e) { /* fall through to the original call */ }
    return orig.apply(this, arguments);
  };
})();
