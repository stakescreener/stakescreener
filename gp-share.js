/*
 * gp-share.js - StakeScreener: "Share card" for HEX stakes (30 Nov 2026)
 *
 * Adds a "Share card" button next to "Load code" in the WALLETS header. It reads the HEX stakes of the
 * wallets in the list (localStorage gopulse_wallets) straight from the HEX contract on the chosen chain and
 * draws a 1200x675 card (drawn at 2x) on a canvas in the browser: value of the stakes today in HEX,
 * HEX staked, yield %, number of stakes, T-shares, days since the first stake, next end, longest stake.
 * No dollar values and no addresses on the card. Nothing is uploaded: the PNG is made in the browser and
 * can be downloaded, copied or shared (phone share sheet).
 *
 * Value today = principal + yield to date: sum over days [lockedDay, min(end, dailyDataCount)) of
 * shares x payout / sharesTotal from dailyDataRange (same maths as the Maximus Screener and the Safe
 * Manager, verified against StakeEnd events). Stakes that started before day 353 would miss the Big Pay
 * Day bonus in this sum; the card says so when such a stake is included.
 * app.js and wallets.js unchanged.
 */
(function () {
  'use strict';
  var HEX = '0x2b591e99afe9f32eaa6214f7b7629768c40eeb39';
  var RPC = {
    pls: ['https://pulsechain-rpc.publicnode.com', 'https://rpc.pulsechain.com'],
    eth: ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org']
  };
  var IME = { pls: 'PulseChain', eth: 'Ethereum' };
  var S = { day: '0x5c9302c9', globals: '0xc3124525', count: '0x33060d90', list: '0x2607443b', range: '0x6a210a0e' };
  var ZAGON = Date.UTC(2019, 11, 3);
  var M72 = (1n << 72n) - 1n;
  var W = 1200, H = 675, K = 2;

  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function p64(x) { return BigInt(x).toString(16).padStart(64, '0'); }
  function pa(a) { return a.slice(2).toLowerCase().padStart(64, '0'); }
  function w(r, i) { return BigInt('0x' + ((r || '0x').slice(2 + 64 * i, 2 + 64 * (i + 1)) || '0').padEnd(64, '0')); }
  function datum(d) { return new Date(ZAGON + Number(d) * 86400000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); }
  function stevilo(n, dec) { return n.toLocaleString('en-US', { maximumFractionDigits: dec == null ? 0 : dec, minimumFractionDigits: dec == null ? 0 : Math.min(dec, 2) }); }
  function denarnice() {
    try {
      var a = JSON.parse(localStorage.getItem('gopulse_wallets') || '[]');
      return Array.isArray(a) ? a.filter(function (x) { return /^0x[0-9a-fA-F]{40}$/.test(x); }).map(function (x) { return x.toLowerCase(); }) : [];
    } catch (e) { return []; }
  }
  function klic(id, data) { return { jsonrpc: '2.0', id: id, method: 'eth_call', params: [{ to: HEX, data: data }, 'latest'] }; }
  function rpc(ch, klici) {
    var urls = RPC[ch], i = 0;
    function poskus() {
      if (i >= urls.length) return Promise.reject(new Error('RPC not reachable'));
      return fetch(urls[i++], { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(klici) })
        .then(function (r) { return r.ok ? r.json() : Promise.reject(); })
        .then(function (j) {
          if (!Array.isArray(j)) return Promise.reject();
          var po = {}; j.forEach(function (x) { po[x.id] = x.result != null ? x.result : null; });
          return klici.map(function (k) { return po[k.id]; });
        }).catch(poskus);
    }
    return poskus();
  }
  function vKosih(ch, klici) {
    var out = [], kosi = [];
    for (var i = 0; i < klici.length; i += 40) kosi.push(klici.slice(i, i + 40));
    return kosi.reduce(function (p, k) { return p.then(function () { return rpc(ch, k).then(function (r) { out = out.concat(r); }); }); }, Promise.resolve())
      .then(function () { return out; });
  }

  /* ---------- reading the stakes ---------- */
  function preberi(ch, wal) {
    var k = [klic(0, S.day), klic(1, S.globals)];
    wal.forEach(function (a, i) { k.push(klic(2 + i, S.count + pa(a))); });
    return rpc(ch, k).then(function (r) {
      var dan = w(r[0], 0), ddc = w(r[1], 4);
      if (!dan) throw new Error('HEX contract did not answer');
      var kl = [], kje = [];
      wal.forEach(function (a, i) {
        var n = Number(w(r[2 + i], 0));
        for (var j = 0; j < n && j < 500; j++) { kl.push(klic(kl.length, S.list + pa(a) + p64(j))); kje.push(a); }
      });
      if (!kl.length) return { dan: dan, stakes: [] };
      return vKosih(ch, kl).then(function (rs) {
        var st = rs.map(function (o) {
          return { hearts: w(o, 1), shares: w(o, 2), locked: w(o, 3), days: w(o, 4) };
        }).filter(function (s) { return s.hearts > 0n; });
        var kr = st.map(function (s, i) {
          var konec = s.locked + s.days < ddc ? s.locked + s.days : ddc;
          return klic(i, S.range + p64(s.locked) + p64(konec > s.locked ? konec : s.locked));
        });
        return vKosih(ch, kr).then(function (rr) {
          st.forEach(function (s, i) {
            var o = rr[i], y = 0n;
            if (o && o.length >= 130) {
              var n = Number(w(o, 1));
              for (var d = 0; d < n; d++) { var x = w(o, 2 + d), pay = x & M72, sh = (x >> 72n) & M72; if (sh > 0n) y += s.shares * pay / sh; }
            }
            s.yield = y;
          });
          return { dan: dan, stakes: st };
        });
      });
    });
  }

  function povzetek(r) {
    var st = r.stakes, dan = Number(r.dan);
    if (!st.length) return null;
    var hearts = 0n, vred = 0n, shares = 0n, prvi = Infinity, naj = null, nasl = null, bpd = false;
    st.forEach(function (s) {
      hearts += s.hearts; vred += s.hearts + s.yield; shares += s.shares;
      var l = Number(s.locked), d = Number(s.days), e = l + d;
      if (l < prvi) prvi = l;
      if (l <= 352) bpd = true;
      if (!naj || d > naj.d) naj = { d: d, e: e };
      if (e > dan && (!nasl || e < nasl.e)) nasl = { e: e, p: Math.max(0, Math.min(1, (dan - l) / d)) };
    });
    var h = Number(hearts) / 1e8, v = Number(vred) / 1e8;
    return {
      n: st.length, hex: h, vrednost: v, donos: h > 0 ? (v / h - 1) : 0, tshares: Number(shares) / 1e12,
      dni: Math.max(0, dan - prvi), od: prvi, naslednji: nasl, najdaljsi: naj, dan: dan, bpd: bpd
    };
  }

  /* ---------- drawing ---------- */
  var ikona = null;
  function nalozIkono() {
    if (ikona) return Promise.resolve(ikona);
    return new Promise(function (ok) {
      var im = new Image();
      im.onload = function () { ikona = im; ok(im); };
      im.onerror = function () { ok(null); };
      im.src = './favicon.svg';
    });
  }
  function pisave() {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    return Promise.all(['800 100px Raleway', '700 30px Raleway', '700 30px Inter', '600 20px Inter', '500 20px Inter'].map(function (f) {
      return document.fonts.load(f).catch(function () {});
    }));
  }
  function grad(c, x0, x1) {
    var g = c.createLinearGradient(x0, 0, x1, 0);
    g.addColorStop(0, '#22d3ee'); g.addColorStop(0.3, '#4f86ff'); g.addColorStop(0.6, '#8b3cf6'); g.addColorStop(0.85, '#d946ef'); g.addColorStop(1, '#f43f5e');
    return g;
  }
  function zaobljen(c, x, y, ww, hh, r) {
    c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + ww, y, x + ww, y + hh, r); c.arcTo(x + ww, y + hh, x, y + hh, r);
    c.arcTo(x, y + hh, x, y, r); c.arcTo(x, y, x + ww, y, r); c.closePath();
  }
  function razmik(c, txt, x, y, sp) {   // letter-spaced capitals
    for (var i = 0; i < txt.length; i++) { c.fillText(txt[i], x, y); x += c.measureText(txt[i]).width + sp; }
    return x;
  }
  function sirinaRazmik(c, txt, sp) { var s = 0; for (var i = 0; i < txt.length; i++) s += c.measureText(txt[i]).width + sp; return s - sp; }

  function narisi(cv, p, ch) {
    cv.width = W * K; cv.height = H * K;
    var c = cv.getContext('2d');
    c.setTransform(K, 0, 0, K, 0, 0);
    // background
    var bg = c.createRadialGradient(W * 0.18, H * 0.15, 0, W * 0.18, H * 0.15, W * 0.95);
    bg.addColorStop(0, '#1d1446'); bg.addColorStop(0.55, '#0b0918'); bg.addColorStop(1, '#06050a');
    c.fillStyle = bg; c.fillRect(0, 0, W, H);
    c.fillStyle = grad(c, 0, W); c.fillRect(0, 0, W, 6);
    // header
    if (ikona) c.drawImage(ikona, 64, 52, 34, 34);
    c.fillStyle = '#f2f0fa'; c.font = '700 26px Raleway, Inter, sans-serif'; c.textBaseline = 'middle';
    c.fillText('StakeScreener', ikona ? 110 : 64, 70);
    var tag = ('MY HEX STAKES \u00b7 ' + IME[ch]).toUpperCase();
    c.font = '600 14px Inter, sans-serif';
    var tw = sirinaRazmik(c, tag, 3) + 34;
    c.strokeStyle = '#2a2350'; c.lineWidth = 1; zaobljen(c, W - 64 - tw, 52, tw, 36, 18); c.stroke();
    c.fillStyle = '#9a94b8'; razmik(c, tag, W - 64 - tw + 17, 71, 3);
    // main value
    c.textBaseline = 'alphabetic';
    c.font = '700 15px Inter, sans-serif'; c.fillStyle = '#8a84a8'; razmik(c, 'VALUE OF MY STAKES TODAY', 64, 160, 3);
    var vel = stevilo(p.vrednost);
    var fs = 104; c.font = '800 ' + fs + 'px Raleway, Inter, sans-serif';
    while (c.measureText(vel).width > 760 && fs > 60) { fs -= 4; c.font = '800 ' + fs + 'px Raleway, Inter, sans-serif'; }
    var vw = c.measureText(vel).width;
    c.fillStyle = grad(c, 64, 64 + vw); c.fillText(vel, 64, 262);
    c.font = '700 40px Raleway, Inter, sans-serif'; c.fillStyle = '#c9b8ff'; c.fillText('HEX', 64 + vw + 14, 262);
    c.font = '500 24px Inter, sans-serif'; c.fillStyle = '#b8b2d4';
    var t1 = 'from ' + stevilo(p.hex, 2) + ' HEX staked  ';
    c.fillText(t1, 64, 312);
    var t1w = c.measureText(t1).width;
    c.fillStyle = p.donos >= 0 ? '#3ef0a0' : '#ff6b81'; c.font = '700 24px Inter, sans-serif';
    c.fillText((p.donos >= 0 ? '+' : '') + stevilo(p.donos * 100) + '% yield', 64 + t1w, 312);
    // tiles
    var tiles = [
      ['STAKES', stevilo(p.n), stevilo(p.tshares, 4) + ' T-shares', null],
      ['DAYS STAKING', stevilo(p.dni), 'since ' + datum(p.od), null],
      p.naslednji ? ['NEXT END', datum(p.naslednji.e), null, p.naslednji.p] : ['NEXT END', 'all ended', null, null],
      ['LONGEST', stevilo(p.najdaljsi.d) + ' d', 'ends ' + datum(p.najdaljsi.e), null]
    ];
    var x = 64, tw2 = (W - 128 - 3 * 18) / 4, ty = 366, th = 130;
    tiles.forEach(function (t) {
      c.fillStyle = 'rgba(17,14,34,0.8)'; zaobljen(c, x, ty, tw2, th, 20); c.fill();
      c.strokeStyle = '#2a2350'; c.stroke();
      c.font = '700 15px Inter, sans-serif'; c.fillStyle = '#8a84a8'; razmik(c, t[0], x + 22, ty + 38, 3);
      c.font = '700 32px Inter, sans-serif'; c.fillStyle = '#f2f0fa';
      var v = t[1], fz = 32; while (c.measureText(v).width > tw2 - 40 && fz > 18) { fz -= 2; c.font = '700 ' + fz + 'px Inter, sans-serif'; }
      c.fillText(v, x + 22, ty + 82);
      if (t[2]) { c.font = '500 15px Inter, sans-serif'; c.fillStyle = '#8a84a8'; c.fillText(t[2], x + 22, ty + 110); }
      if (t[3] != null) {
        c.fillStyle = '#1a1533'; zaobljen(c, x + 22, ty + 100, tw2 - 44, 10, 5); c.fill();
        var bw = Math.max(10, (tw2 - 44) * t[3]); c.fillStyle = grad(c, x + 22, x + 22 + bw); zaobljen(c, x + 22, ty + 100, bw, 10, 5); c.fill();
      }
      x += tw2 + 18;
    });
    // footer
    c.font = '500 17px Inter, sans-serif'; c.fillStyle = '#6f6990';
    var lev = 'HEX day ' + stevilo(p.dan) + ' \u00b7 ' + datum(p.dan) + (p.bpd ? ' \u00b7 Big Pay Day bonus not included' : '');
    c.fillText(lev, 64, H - 40);
    c.font = '700 17px Inter, sans-serif'; var b1 = 'stakescreener.com'; var bw1 = c.measureText(b1).width;
    c.fillStyle = '#f2f0fa'; c.fillText(b1, W - 64 - bw1, H - 40);
    c.font = '500 17px Inter, sans-serif'; c.fillStyle = '#6f6990'; var b0 = 'made with '; c.fillText(b0, W - 64 - bw1 - c.measureText(b0).width, H - 40);
  }

  /* ---------- dialog ---------- */
  var dlg = null, cv, stat, gumbi = {}, ch = 'pls', tece = false;
  function zgradiDialog() {
    dlg = el('div', 'gps-ozadje'); dlg.hidden = true;
    var box = el('div', 'gps-box');
    var hd = el('div', 'gps-hd');
    hd.appendChild(el('span', 'gps-ti', 'Share card'));
    var chs = el('span', 'gps-chs');
    ['pls', 'eth'].forEach(function (k) {
      var b = el('button', 'wbal-btn gps-ch' + (k === ch ? ' on' : ''), IME[k]); b.type = 'button';
      b.addEventListener('click', function () { ch = k; [].slice.call(chs.children).forEach(function (x) { x.classList.toggle('on', x === b); }); pripravi(); });
      chs.appendChild(b);
    });
    hd.appendChild(chs);
    var x = el('button', 'wbal-btn gps-x', 'Close'); x.type = 'button'; x.addEventListener('click', zapri); hd.appendChild(x);
    box.appendChild(hd);
    cv = document.createElement('canvas'); cv.className = 'gps-cv'; cv.width = W; cv.height = H;
    box.appendChild(cv);
    stat = el('div', 'gps-stat'); box.appendChild(stat);
    var act = el('div', 'gps-act');
    gumbi.dl = el('button', 'wbal-btn gps-p', 'Download PNG');
    gumbi.cp = el('button', 'wbal-btn', 'Copy image');
    gumbi.sh = el('button', 'wbal-btn', 'Share\u2026');
    [gumbi.dl, gumbi.cp, gumbi.sh].forEach(function (b) { b.type = 'button'; b.disabled = true; act.appendChild(b); });
    gumbi.dl.addEventListener('click', prenesi); gumbi.cp.addEventListener('click', kopiraj); gumbi.sh.addEventListener('click', deli);
    if (!(navigator.share && navigator.canShare)) gumbi.sh.hidden = true;
    if (!(navigator.clipboard && window.ClipboardItem)) gumbi.cp.hidden = true;
    box.appendChild(act);
    box.appendChild(el('div', 'gps-note', 'Made in your browser from the HEX contract. No addresses and no dollar values on the card; nothing is uploaded.'));
    dlg.appendChild(box);
    dlg.addEventListener('click', function (e) { if (e.target === dlg) zapri(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && dlg && !dlg.hidden) zapri(); });
    document.body.appendChild(dlg);
  }
  function odpri() { if (!dlg) zgradiDialog(); dlg.hidden = false; pripravi(); }
  function zapri() { if (dlg) dlg.hidden = true; }
  function gumbiVkljuci(da) { gumbi.dl.disabled = gumbi.cp.disabled = gumbi.sh.disabled = !da; }
  function pripravi() {
    if (tece) return;
    var wal = denarnice();
    gumbiVkljuci(false);
    if (!wal.length) { stat.textContent = 'Add a wallet first.'; return; }
    tece = true;
    var k = ch;   // the chain this run is for; if the user switches meanwhile, run again
    stat.textContent = 'Reading HEX stakes on ' + IME[k] + '\u2026';
    var c0 = cv.getContext('2d'); c0.clearRect(0, 0, cv.width, cv.height);
    Promise.all([preberi(k, wal), nalozIkono(), pisave()]).then(function (o) {
      if (k !== ch) return;
      var p = povzetek(o[0]);
      if (!p) { stat.textContent = 'No HEX stakes in these wallets on ' + IME[k] + '.'; return; }
      narisi(cv, p, k);
      stat.textContent = p.n + ' stake' + (p.n === 1 ? '' : 's') + ' from ' + wal.length + ' wallet' + (wal.length === 1 ? '' : 's') + ' on ' + IME[k] + '.' +
        (p.bpd ? ' Stakes from before Big Pay Day (day 353) are shown without the BPD bonus.' : '');
      gumbiVkljuci(true);
    }).catch(function (e) {
      if (k === ch) stat.textContent = 'Could not read the stakes: ' + (e && e.message || e);
    }).then(function () { tece = false; if (k !== ch && dlg && !dlg.hidden) pripravi(); });
  }
  function blob() { return new Promise(function (ok, no) { cv.toBlob(function (b) { b ? ok(b) : no(new Error('no image')); }, 'image/png'); }); }
  function ime() { return 'stakescreener-hex-stakes-' + ch + '.png'; }
  function prenesi() {
    blob().then(function (b) {
      var u = URL.createObjectURL(b), a = document.createElement('a');
      a.href = u; a.download = ime(); document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(u); }, 4000);
    });
  }
  function kopiraj() {
    try {
      navigator.clipboard.write([new ClipboardItem({ 'image/png': blob() })])
        .then(function () { gumbi.cp.textContent = 'Copied'; setTimeout(function () { gumbi.cp.textContent = 'Copy image'; }, 1500); },
          function () { stat.textContent = 'Copy is not allowed here \u2014 use Download PNG.'; });
    } catch (e) { stat.textContent = 'Copy is not allowed here \u2014 use Download PNG.'; }
  }
  function deli() {
    blob().then(function (b) {
      var f = new File([b], ime(), { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [f] })) return navigator.share({ files: [f], text: 'My HEX stakes \u2014 stakescreener.com' });
      prenesi();
    }).catch(function () {});
  }

  /* ---------- button in the WALLETS header ---------- */
  function dodajGumb() {
    var sec = document.getElementById('wbal-sec');
    if (!sec) return;
    var hdr = sec.querySelector('.wbal-hdr');
    if (!hdr || hdr.querySelector('.gps-btn')) return;
    var load = [].slice.call(hdr.querySelectorAll('button')).filter(function (b) { return b.textContent === 'Load code'; })[0];
    var b = el('button', 'wbal-btn gps-btn', 'Share card'); b.type = 'button';
    b.addEventListener('click', odpri);
    if (load && load.nextSibling) hdr.insertBefore(b, load.nextSibling); else if (load) hdr.appendChild(b); else return;
  }
  function zacni() { dodajGumb(); setInterval(dodajGumb, 1500); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', zacni); else zacni();
})();
