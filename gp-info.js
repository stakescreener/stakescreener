/* gp-info.js — Copy button for the address (StakeScreener, 22 Nov 2026) */
(function () {
  var b = document.getElementById('ii-kopiraj'), n = document.getElementById('ii-naslov');
  if (!b || !n) return;
  b.addEventListener('click', function () {
    var t = n.textContent.trim();
    var ok = function () { b.textContent = 'Copied'; setTimeout(function () { b.textContent = 'Copy'; }, 1600); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(ok, function () {});
    else { var r = document.createRange(); r.selectNodeContents(n); var s = getSelection(); s.removeAllRanges(); s.addRange(r); try { document.execCommand('copy'); ok(); } catch (e) {} }
  });
})();

/* Verify this site — compares the SHA-256 of files as the browser receives them with the public record on GitHub (22 Nov 2026) */
(function () {
  var gumb = document.getElementById('ii-preveri'), izid = document.getElementById('ii-izid');
  if (!gumb || !izid || !window.crypto || !crypto.subtle) return;
  var ZAPIS = 'https://raw.githubusercontent.com/stakescreener/stakescreener/main/sums.json';
  // 27 Nov 2026: raw.githubusercontent.com caches a branch URL for up to 5 minutes and ignores ?t=,
  // so right after a publish the record could be stale. Ask the GitHub API for the latest commit
  // and read sums.json from that exact commit (immutable URL); fall back to the branch URL.
  var COMMIT = 'https://api.github.com/repos/stakescreener/stakescreener/commits/main';
  function zapisSvez() {
    return fetch(COMMIT, { cache: 'no-store', headers: { Accept: 'application/vnd.github.sha' } }).then(function (r) {
      if (!r.ok) throw new Error('API ' + r.status); return r.text();
    }).then(function (sha) {
      sha = sha.trim(); if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('bad sha');
      return fetch('https://raw.githubusercontent.com/stakescreener/stakescreener/' + sha + '/sums.json', { cache: 'no-store' });
    }).then(function (r) { if (!r.ok) throw new Error('GitHub HTTP ' + r.status); return r; })
      .catch(function () { return fetch(ZAPIS + '?t=' + Date.now(), { cache: 'no-store' }); });
  }
  function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; }
  function hexOf(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  gumb.addEventListener('click', function () {
    gumb.disabled = true; izid.textContent = 'Downloading the published record…';
    zapisSvez().then(function (r) {
      if (!r.ok) throw new Error('GitHub HTTP ' + r.status); return r.json();
    }).then(function (zapis) {
      var poti = Object.keys(zapis.files || {}).filter(function (p) { return (zapis.served || []).indexOf(p) >= 0; });
      var ok = [], slabo = [], napaka = [], i = 0;
      function naslednja() {
        if (i >= poti.length) return Promise.resolve();
        var p = poti[i++];
        izid.textContent = 'Checking ' + i + ' of ' + poti.length + ': ' + p;
        return fetch('/' + p + '?verify=' + Date.now(), { cache: 'no-store' }).then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer();
        }).then(function (b) { return crypto.subtle.digest('SHA-256', b); }).then(function (h) {
          (hexOf(h) === zapis.files[p] ? ok : slabo).push(p);
        }, function (e) { napaka.push(p + ' (' + e.message + ')'); }).then(naslednja);
      }
      return naslednja().then(function () {
        izid.textContent = '';
        var info = ok.indexOf('info.html') >= 0;
        var glava = el('div', 'ii-izid-h ' + (slabo.length ? 'slabo' : napaka.length ? 'delno' : 'dobro'),
          slabo.length ? '✗ ' + slabo.length + ' file(s) do NOT match the published source' :
          napaka.length ? '✓ ' + ok.length + ' of ' + poti.length + ' files match — ' + napaka.length + ' could not be downloaded' :
          '✓ All ' + ok.length + ' files match the published source');
        izid.appendChild(glava);
        izid.appendChild(el('div', 'ii-izid-p', 'Published record: ' + (zapis.commit ? 'commit ' + zapis.commit.slice(0, 12) + ', ' : '') + (zapis.generated || '')));
        if (info) izid.appendChild(el('div', 'ii-izid-p dobro', '✓ This page — including the support address — is the published version.'));
        if (slabo.length) {
          izid.appendChild(el('div', 'ii-izid-p slabo', 'Not matching: ' + slabo.join(', ') + '. Do not send anything to the support address and tell us at info@stakescreener.com.'));
        }
        if (napaka.length) izid.appendChild(el('div', 'ii-izid-p', 'Not downloaded (try again later): ' + napaka.join(', ')));
      });
    }).catch(function (e) {
      izid.textContent = 'Could not complete the check: ' + e.message;
    }).then(function () { gumb.disabled = false; });
  });
})();

/* Clear all saved data — wipes localStorage and sessionStorage of this site; second click confirms (30 Dec 2026) */
(function () {
  var g = document.getElementById('ii-pocisti'), iz = document.getElementById('ii-pocisti-izid'), t = null;
  if (!g || !iz) return;
  var NAPIS = g.textContent;
  function nazaj() { t = null; g.textContent = NAPIS; }
  g.addEventListener('click', function () {
    if (!t) {
      g.textContent = 'Click again to clear everything';
      iz.textContent = 'This removes all wallets, labels, tokens and validators saved in this browser. It cannot be undone.';
      t = setTimeout(function () { nazaj(); iz.textContent = ''; }, 8000);
      return;
    }
    clearTimeout(t); nazaj();
    try {
      localStorage.clear(); sessionStorage.clear();
      iz.textContent = 'Done. Nothing from StakeScreener is saved in this browser any more. Close or reload other open StakeScreener tabs.';
    } catch (e) { iz.textContent = 'Could not clear: ' + (e && e.message || e); }
  });
})();
