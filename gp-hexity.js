/*
 * gp-hexity.js - StakeScreener: "HEXITY Screener" section (11 Dec 2026)
 *
 * Read-only. Hexity (hexity.jolt.build) pooled HEX stakes: each pool stakes HEX once and issues stHEX
 * receipt tokens 1:1 for the HEX deposited. Pools are created by factories (no owner, no admin keys,
 * verified source; the V2 factory clones one fixed implementation):
 *   PulseChain V1 (legacy pools #1-8)  0xA66294b2C0404b893ECea61d99a533798A03a038
 *   PulseChain V2 (pools #9 and up)    0xf843311AF46340080Eb7b38ca5ce3506961dD022
 *   Ethereum V2                        0xcc55B027b902955f94E1bC3a8582fDDF15dD750f
 *
 * HEX per stHEX, as in HexityPool (V2):
 *  - before the stake starts: HEX in the pool / supply (deposits can still be withdrawn);
 *  - during the stake: (principal + yield to date - creator fee) / supply. Yield to date is the sum over the
 *    stake's days of shares x payout / sharesTotal from HEX dailyDataRange (same method as gp-maximus.js);
 *    the creator fee is CREATOR_FEE basis points of the yield only (endStake());
 *  - after the stake ended: HEX in the pool / outstanding supply (redeemSH() pays amount x balance / supply).
 * Unredeemed HEX starts to bleed 14 days after STAKE_END_DAY (1% per 7 days, to the pool creator and the
 * protocol - bleedHex()), so the redeem deadline is shown. Redeeming also costs a small PLS/ETH fee
 * (stake-end gas refund + 5%), and 20% of redeemed Hedron goes to the protocol.
 * Not added to TOTAL: stHEX is a receipt, its HEX is not in the wallet. app.js and wallets.js unchanged.
 */
(function () {
  'use strict';
  var HEX = '0x2b591e99afe9f32eaa6214f7b7629768c40eeb39';
  var FAC = {
    pls: [{ a: '0xa66294b2c0404b893ecea61d99a533798a03a038', v2: false, prvi: 1 },
          { a: '0xf843311af46340080eb7b38ca5ce3506961dd022', v2: true, prvi: 0, id0: 9 }],
    eth: [{ a: '0xcc55b027b902955f94e1bc3a8582fddf15dd750f', v2: true, prvi: 0, id0: 1 }]
  };
  var RPC = {
    pls: ['https://pulsechain-rpc.publicnode.com', 'https://rpc.pulsechain.com'],
    eth: ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org']
  };
  var IME = { pls: 'PulseChain', eth: 'Ethereum' };
  var DS = { pls: 'pulsechain', eth: 'ethereum' };
  var ZAGON = Date.UTC(2019, 11, 3);   // HEX day 0
  var SEL = {
    bal: '0x70a08231', sup: '0x18160ddd', dan: '0x5c9302c9', glob: '0xc3124525', list: '0x2607443b',
    range: '0x6a210a0e', cnt: '0xf525cb68', adr: '0xda9da526', sym: '0x95d89b41',
    zac: '0x76073b40', kon: '0xed8db1c5', dZac: '0xfecf706e', dKon: '0x3d720dda', dolz: '0xb4a2bc0e',
    fee: '0x1a7dfa9f', mintEnd: '0x07bd6322'
  };
  var K_WAL = 'gopulse_wallets', K_LAB = 'gopulse_labels';
  var E8 = 100000000n;
  var BLEED_PO = 14n;   // bleedHex(): HEX_BLEED_DAY = STAKE_END_DAY + 14

  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function p64(x) { return BigInt(x).toString(16).padStart(64, '0'); }
  function pa(a) { return a.slice(2).toLowerCase().padStart(64, '0'); }
  function b(r, i) { return BigInt('0x' + (r || '0x').slice(2 + 64 * i, 2 + 64 * (i + 1)).padEnd(64, '0')); }
  function niz(r) {
    try {
      if (!r || r.length < 130) return '';
      var n = Number(b(r, 1)), h = r.slice(130, 130 + n * 2), s = '';
      for (var i = 0; i < h.length; i += 2) s += String.fromCharCode(parseInt(h.substr(i, 2), 16));
      return s.replace(/[^\x20-\x7e]/g, '');
    } catch (e) { return ''; }
  }
  function kompakt(n) {
    if (n >= 1e12) return (n / 1e12).toLocaleString('en-US', { maximumFractionDigits: 2 }) + 'T';
    if (n >= 1e9) return (n / 1e9).toLocaleString('en-US', { maximumFractionDigits: 2 }) + 'B';
    if (n >= 1e6) return (n / 1e6).toLocaleString('en-US', { maximumFractionDigits: 2 }) + 'M';
    if (n >= 1e4) return (n / 1e3).toLocaleString('en-US', { maximumFractionDigits: 1 }) + 'K';
    return n.toLocaleString('en-US', { maximumFractionDigits: n < 1 ? 4 : 2 });
  }
  function t8(x) { return Number(x) / 1e8; }
  function usd(n) {
    if (n == null || !isFinite(n)) return '';
    if (n > 0 && n < 0.01) return '<$0.01';
    return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function datum(d) { return new Date(ZAGON + Number(d) * 86400000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); }
  function datumUnix(s) { return new Date(Number(s) * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); }
  function kratko(a) { return a.slice(0, 6) + '…' + a.slice(-4); }
  function beri(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  function denarnice() {
    var a = beri(K_WAL, []);
    return Array.isArray(a) ? a.filter(function (x) { return /^0x[0-9a-fA-F]{40}$/.test(x); }).map(function (x) { return x.toLowerCase(); }) : [];
  }
  function oznaka(a) { var l = beri(K_LAB, {}); return (l && l[a]) || ''; }
  function klic(id, to, data) { return { jsonrpc: '2.0', id: id, method: 'eth_call', params: [{ to: to, data: data }, 'latest'] }; }
  function rpc(chain, klici) {
    var urls = RPC[chain], i = 0;
    function poskus() {
      if (i >= urls.length) return Promise.reject(new Error('RPC ' + chain));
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
  function rpcVKosih(chain, klici) {
    var kosi = [], out = [];
    for (var i = 0; i < klici.length; i += 60) kosi.push(klici.slice(i, i + 60));
    return kosi.reduce(function (p, k) { return p.then(function () { return rpc(chain, k).then(function (r) { out = out.concat(r); }); }); }, Promise.resolve())
      .then(function () { return out; });
  }
  function cenaHex(ch) {
    return fetch('https://api.dexscreener.com/tokens/v1/' + DS[ch] + '/' + HEX)
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (arr) {
        var naj = null;
        (Array.isArray(arr) ? arr : []).forEach(function (p) {
          if (!p || !p.baseToken || p.baseToken.address.toLowerCase() !== HEX) return;
          var l = (p.liquidity && p.liquidity.usd) || 0, px = Number(p.priceUsd);
          if (isFinite(px) && px > 0 && (!naj || l > naj.l)) naj = { l: l, px: px };
        });
        return naj ? naj.px : null;
      }).catch(function () { return null; });
  }
  // HEX dailyData entry: payoutTotal = bits 0..71, stakeSharesTotal = bits 72..143
  function donos(rr, shares) {
    if (!rr || rr.length < 130) return 0n;
    var n = Number(b(rr, 1)), vs = 0n, M = (1n << 72n) - 1n;
    for (var i = 0; i < n; i++) {
      var d = b(rr, 2 + i), pay = d & M, sh = (d >> 72n) & M;
      if (sh > 0n) vs += shares * pay / sh;
    }
    return vs;
  }

  /* ---------- reading ---------- */
  function seznamBazenov(ch) {
    var k = [];
    FAC[ch].forEach(function (f, i) { k.push(klic(i, f.a, SEL.cnt)); });
    return rpc(ch, k).then(function (r) {
      var k2 = [], meta = [], id = 0;
      FAC[ch].forEach(function (f, i) {
        var n = Number(b(r[i], 0));
        // V1: ids 1..poolCount-1 (poolCount is the next id); V2: indexes 0..poolCount-1
        var od = f.prvi, doo = f.v2 ? n - 1 : n - 1;
        for (var j = od; j <= doo; j++) {
          k2.push(klic(id++, f.a, SEL.adr + p64(j)));
          meta.push({ v2: f.v2, st: f.v2 ? f.id0 + j : j });
        }
      });
      if (!k2.length) return [];
      return rpcVKosih(ch, k2).then(function (r2) {
        var out = [];
        r2.forEach(function (x, i) {
          if (!x || x.length < 66) return;
          var a = '0x' + x.slice(-40).toLowerCase();
          if (/^0x0{40}$/.test(a)) return;
          out.push({ a: a, v2: meta[i].v2, st: meta[i].st });
        });
        return out;
      });
    });
  }

  function veriga(ch, wal) {
    return seznamBazenov(ch).then(function (bazeni) {
      var k = [klic(0, HEX, SEL.dan), klic(1, HEX, SEL.glob)], id = 2;
      bazeni.forEach(function (p) {
        p.id0 = id;
        [SEL.sym, SEL.sup, SEL.zac, SEL.kon, SEL.dZac, SEL.dKon, SEL.dolz, SEL.fee, SEL.mintEnd].forEach(function (s) { k.push(klic(id++, p.a, s)); });
        k.push(klic(id++, HEX, SEL.bal + pa(p.a)));
        k.push(klic(id++, HEX, SEL.list + pa(p.a) + p64(0)));
      });
      var wId = id;
      wal.forEach(function (a) { bazeni.forEach(function (p) { k.push(klic(id++, p.a, SEL.bal + pa(a))); }); });
      return rpcVKosih(ch, k).then(function (r) {
        var dan = b(r[0], 0), ddc = b(r[1], 4);
        bazeni.forEach(function (p) {
          var j = p.id0;
          p.sym = niz(r[j]) || ('stHEX' + p.st);
          p.sup = b(r[j + 1], 0); p.zacet = b(r[j + 2], 0) !== 0n; p.koncan = b(r[j + 3], 0) !== 0n;
          p.dZac = b(r[j + 4], 0); p.dKon = b(r[j + 5], 0); p.dolz = b(r[j + 6], 0); p.fee = b(r[j + 7], 0);
          p.mintEnd = b(r[j + 8], 0); p.hexBal = b(r[j + 9], 0);
          var sl = r[j + 10];
          p.stake = p.zacet && !p.koncan && sl && sl.length >= 2 + 64 * 7 ? { hearts: b(sl, 1), shares: b(sl, 2), locked: b(sl, 3), days: b(sl, 4) } : null;
        });
        var hold = [], j = wId;
        wal.forEach(function (a) {
          var h = { chain: ch, a: a, t: {} };
          bazeni.forEach(function (p) { h.t[p.a] = b(r[j++], 0); });
          hold.push(h);
        });
        // yield to date for running stakes
        var k2 = [], ref = [];
        bazeni.forEach(function (p, i) {
          if (p.stake && ddc > p.stake.locked) {
            var konecD = p.stake.locked + p.stake.days < ddc ? p.stake.locked + p.stake.days : ddc;
            ref.push(p); k2.push(klic(i, HEX, SEL.range + p64(p.stake.locked) + p64(konecD)));
          }
        });
        return (k2.length ? rpc(ch, k2) : Promise.resolve([])).then(function (r2) {
          r2.forEach(function (rr, i) { ref[i].donos = donos(rr, ref[i].stake.shares); });
          bazeni.forEach(function (p) {
            if (!p.sup) { p.podloga = null; return; }
            if (!p.zacet || p.koncan) { p.podloga = p.hexBal * E8 / p.sup; return; }
            if (!p.stake || p.donos == null) { p.podloga = null; return; }
            var endV = p.hexBal + p.stake.hearts + p.donos;
            var fee = endV > p.sup ? (endV - p.sup) * p.fee / 10000n : 0n;
            p.feeHex = fee;
            p.podloga = (endV - fee) * E8 / p.sup;
          });
          return { ch: ch, dan: dan, bazeni: bazeni, hold: hold };
        });
      });
    });
  }

  /* ---------- display ---------- */
  function stanje(p, dan) {
    if (!p.zacet) {
      var now = BigInt(Math.floor(Date.now() / 1000));
      return { t: now <= p.mintEnd ? 'deposits open until ' + datumUnix(p.mintEnd) + ' — withdrawable before the stake starts'
        : 'deposits closed — waiting for someone to start the stake', c: '' };
    }
    if (!p.koncan) {
      if (dan >= p.dKon) return { t: 'stake can be ended now (day ' + p.dKon + ')', c: '' };
      return { t: 'stake ends ' + datum(p.dKon) + ' (in ' + (p.dKon - dan) + ' days) · redeem within 14 days after it is ended', c: '' };
    }
    var rok = p.dKon + BLEED_PO;
    if (!p.v2) return { t: 'stake ended — legacy V1 pool, redeem as soon as possible', c: 'gphx-bleed' };
    if (dan < rok) return { t: 'stake ended — redeem before ' + datum(rok) + ' (in ' + (rok - dan) + ' days), then unredeemed HEX bleeds 1% per 7 days', c: 'gphx-rok' };
    return { t: 'BLEEDING since ' + datum(rok) + ' — unredeemed HEX loses 1% per 7 days, redeem now', c: 'gphx-bleed' };
  }

  // A pool is listed while it holds stHEX, or while deposits are still open (empty, expired pools are not)
  function odprt(p) {
    if (p.sup > 0n) return true;
    return !p.zacet && BigInt(Math.floor(Date.now() / 1000)) <= p.mintEnd;
  }

  var sec, statEl, vsebEl, tabEl, tabSum, tabNot, zadnji = null, tece = false;
  // Short plain-language intro shown at the top of the section (13 Dec 2026)
  function uvod(naslov, glavno, tocke) {
    var u = el('div', 'gp-uvod'), p = el('p');
    p.appendChild(el('b', null, naslov + ' ')); p.appendChild(document.createTextNode(glavno));
    u.appendChild(p);
    var ul = el('ul'); tocke.forEach(function (t) { ul.appendChild(el('li', null, t)); }); u.appendChild(ul);
    return u;
  }
  // Long explanation folded under "How it is calculated"; official site + disclaimer stay visible (13 Dec 2026)
  function zlozi(op) {
    var VIR = ['hexity.jolt.build', 'https://hexity.jolt.build/'];
    var d = el('details', 'wbal-more gpc-vec gp-zlozi');
    d.appendChild(el('summary', null, 'How it is calculated'));
    d.appendChild(op); sec.appendChild(d);
    var v = el('div', 'wbal-note gpv-opomba gp-vir');
    if (VIR) {
      v.appendChild(document.createTextNode('Official site: '));
      var a = el('a', null, VIR[0]); a.href = VIR[1]; a.target = '_blank'; a.rel = 'noopener';
      v.appendChild(a); v.appendChild(document.createTextNode(' \u00b7 '));
    }
    v.appendChild(document.createTextNode('Read-only \u00b7 Informational only, not financial advice.'));
    sec.appendChild(v);
  }
  function zgradi() {
    sec = el('div', null); sec.id = 'gphx-sec';
    var hdr = el('div', 'wbal-hdr gpv-hdr');
    hdr.appendChild(el('span', 'wbal-title', 'HEXITY'));
    hdr.appendChild(el('span', 'wbal-title2', 'Screener'));
    hdr.appendChild(el('span', 'gpv-veriga', 'pooled HEX stakes · stHEX'));
    sec.appendChild(hdr);
    sec.appendChild(uvod("What is Hexity?", "Pool your HEX with others into one big HEX stake and get stHEX — a token you can hold or sell.", ["Each pool stakes once, for a fixed length. Deposit HEX before the stake starts and get 1 stHEX per HEX.", "While the stake runs, stHEX can be sold on a DEX. After it ends, redeem stHEX for the pool’s HEX (plus Hedron).", "Redeem within 14 days of the stake end — after that, unredeemed HEX loses 1% every 7 days.", "Pool contracts are verified, with no owner or admin keys."]));
    statEl = el('div', 'wbal-note gpv-stanje'); sec.appendChild(statEl);
    vsebEl = el('div', 'gpc-den'); sec.appendChild(vsebEl);
    tabEl = el('details', 'wbal-more gpc-vec gp-zlozi');
    tabSum = el('summary', null, 'All open pools'); tabEl.appendChild(tabSum);
    tabNot = el('div', 'gpv-tab gpm-tab'); tabEl.appendChild(tabNot);
    tabEl.hidden = true; sec.appendChild(tabEl);
    var op = el('div', 'wbal-note gpv-opomba');
    op.appendChild(document.createTextNode(
      'Read-only. Each Hexity pool stakes HEX once and issues stHEX 1:1 for the HEX deposited. ' +
      'HEX per stHEX = principal + yield to date, minus the pool creator’s fee on the yield, divided by the stHEX supply ' +
      '— calculated from the HEX contract the same way the pool contract does when the stake ends. ' +
      'After the stake ends, stHEX is redeemed for the pool’s HEX (plus Hedron, 20% of which goes to the protocol) for a small fee in the chain’s coin. ' +
      'Unredeemed HEX starts to bleed 14 days after the stake end day (1% per 7 days), so do not wait. ' +
      'Settled pools with no stHEX left are not listed. stHEX is not added to the total. Pools and redeem: '));
    var a = el('a', null, 'hexity.jolt.build'); a.href = 'https://hexity.jolt.build/'; a.target = '_blank'; a.rel = 'noopener';
    op.appendChild(a);
    op.appendChild(document.createTextNode(' (official site). Informational only, not financial advice.'));
    zlozi(op);
    sec.appendChild(el('div', 'gp-loc'));
  }
  // Directly after the MAXIMUS Screener (before Liquid Loans, which also follows MAXIMUS)
  function vstavi(n) {
    var ll = document.getElementById('gpl-sec'), mx = document.getElementById('gpm-sec');
    if (ll && ll.parentNode && mx) { ll.parentNode.insertBefore(sec, ll); return true; }
    if (n > 40 && mx && mx.parentNode) { mx.parentNode.insertBefore(sec, mx.nextSibling); return true; }
    var drugo = n > 80 ? (document.getElementById('gpi-sec') || document.getElementById('wbal-sec')) : null;
    if (drugo && drugo.parentNode) { drugo.parentNode.insertBefore(sec, drugo.nextSibling); return true; }
    return false;
  }

  function kartica(h, v) {
    var pHex = v.cena;
    var k = el('div', 'gpc-k');
    var hh = el('div', 'gpc-k-h', (oznaka(h.a) || kratko(h.a)) + ' · ' + IME[h.chain]); hh.title = h.a; k.appendChild(hh);
    v.bazeni.forEach(function (p) {
      var amt = h.t[p.a]; if (!(amt > 0n)) return;
      var r = el('div', 'gpc-vr');
      r.appendChild(el('span', null, kompakt(t8(amt)) + ' ' + p.sym));
      if (p.podloga == null) {
        r.appendChild(el('b', null, '—')); r.appendChild(el('em', null, 'value could not be read'));
        k.appendChild(r); return;
      }
      var hexV = amt * p.podloga / E8;
      r.appendChild(el('b', null, '≈ ' + kompakt(t8(hexV)) + ' HEX'));
      var deli = [];
      if (pHex) deli.push(usd(t8(hexV) * pHex));
      deli.push(t8(p.podloga).toFixed(4) + ' HEX per stHEX' + (p.zacet && !p.koncan ? ' so far' : ''));
      if (p.fee > 0n) deli.push('creator fee ' + (Number(p.fee) / 100) + '% of yield');
      r.appendChild(el('em', null, deli.join(' · ')));
      k.appendChild(r);
      var s = stanje(p, v.dan);
      k.appendChild(el('div', 'gpm-pod' + (s.c ? ' ' + s.c : ''), s.t));
    });
    return k;
  }

  function tabela(vsi) {
    tabNot.textContent = '';
    var vrst = [];
    vsi.forEach(function (v) {
      v.bazeni.forEach(function (p) { if (odprt(p)) vrst.push([v, p]); });
    });
    tabEl.hidden = !vrst.length;
    if (!vrst.length) return;
    tabSum.textContent = 'All open pools (' + vrst.length + ')';
    var t = el('table', 'wbal-tbl gpv-tbl gpm-t'), th = el('tr');
    [['Pool'], ['Chain'], ['Stake', 'gpm-skrij'], ['HEX in pool'], ['stHEX', 'gpm-skrij'], ['HEX per stHEX'], ['Fee', 'gpm-skrij'], ['Status']].forEach(function (s) { th.appendChild(el('th', s[1] || null, s[0])); });
    var thead = el('thead'); thead.appendChild(th); t.appendChild(thead);
    var tb = el('tbody');
    vrst.forEach(function (z) {
      var v = z[0], p = z[1], r = el('tr');
      r.appendChild(el('td', null, p.sym + (p.v2 ? '' : ' (V1)')));
      var cv = el('td'); cv.appendChild(el('span', 'gpm-dolgo', IME[v.ch])); cv.appendChild(el('span', 'gpm-kratko', v.ch.toUpperCase())); r.appendChild(cv);
      r.appendChild(el('td', 'gpm-skrij', p.zacet ? p.dolz + ' days, ' + datum(p.dZac) + ' – ' + datum(p.dKon) : p.dolz + ' days, not started'));
      var hexIn = p.stake ? p.stake.hearts + (p.donos || 0n) + p.hexBal : p.hexBal;
      var ch = el('td', null, kompakt(t8(hexIn)));
      if (p.stake && p.donos) ch.appendChild(el('span', 'gpm-inc', ' (incl. ' + kompakt(t8(p.donos)) + ' yield)'));
      r.appendChild(ch);
      r.appendChild(el('td', 'gpm-skrij', kompakt(t8(p.sup))));
      r.appendChild(el('td', null, p.podloga != null ? t8(p.podloga).toFixed(4) : '—'));
      r.appendChild(el('td', 'gpm-skrij', p.v2 ? (Number(p.fee) / 100) + '%' : '—'));
      var s = stanje(p, v.dan);
      var kratekStatus = !p.zacet ? 'deposits' : !p.koncan ? 'ends ' + datum(p.dKon) : (s.c === 'gphx-bleed' ? 'redeem now' : 'redeem by ' + datum(p.dKon + BLEED_PO));
      var sc = el('td', s.c || null, kratekStatus); sc.title = s.t; r.appendChild(sc);
      tb.appendChild(r);
    });
    t.appendChild(tb);
    var ovoj = el('div', 'wbal-scroll gpv-scroll'); ovoj.appendChild(t); tabNot.appendChild(ovoj);
  }

  function nalozi() {
    if (tece) return;
    var wal = denarnice();
    zadnji = localStorage.getItem(K_WAL);
    vsebEl.textContent = ''; tabNot.textContent = '';
    tece = true;
    statEl.textContent = 'Reading Hexity pools…';
    var vsi = [], napake = [];
    ['pls', 'eth'].reduce(function (p, ch) {
      return p.then(function () {
        return Promise.all([veriga(ch, wal), cenaHex(ch)]).then(function (o) { o[0].cena = o[1]; vsi.push(o[0]); },
          function (e) { napake.push(IME[ch] + ': ' + (e && e.message || e)); });
      });
    }, Promise.resolve())
      .then(function () {
        var z = [];
        vsi.forEach(function (v) {
          v.hold.forEach(function (h) {
            if (v.bazeni.some(function (p) { return h.t[p.a] > 0n; })) z.push([h, v]);
          });
        });
        var nA = {}, nC = {}; z.forEach(function (x) { nA[x[0].a] = 1; nC[x[0].chain] = 1; });
        var nW = Object.keys(nA).length, nCh = Object.keys(nC).length;
        var vseh = 0, akt = 0; vsi.forEach(function (v) { vseh += v.bazeni.length; v.bazeni.forEach(function (p) { if (odprt(p)) akt++; }); });
        var st = [!wal.length ? 'Add a wallet above to see your stHEX — open pools below'
          : !z.length ? 'No stHEX in these wallets — open pools below'
          : nW + ' wallet' + (nW === 1 ? '' : 's') + ' with stHEX on ' + (nCh === 2 ? 'PulseChain and Ethereum' : IME[Object.keys(nC)[0]])];
        st.push(akt + ' of ' + vseh + ' pools still open');
        if (napake.length) st.push('could not read: ' + napake.join('; '));
        statEl.textContent = st.join(' · ');
        z.forEach(function (x) { vsebEl.appendChild(kartica(x[0], x[1])); });
        tabela(vsi);
      })
      .catch(function (e) { statEl.textContent = 'Could not read Hexity: ' + (e && e.message || e); })
      .then(function () { tece = false; });
  }

  function zacni() {
    zgradi();
    var n = 0;
    (function cakaj() {
      if (vstavi(n)) {
        setTimeout(nalozi, 9000);   // after the other sections, so the RPC is not overloaded
        setInterval(function () { if (!tece && localStorage.getItem(K_WAL) !== zadnji) nalozi(); }, 5000);
        return;
      }
      if (++n < 480) setTimeout(cakaj, 250);
    })();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', zacni);
  else zacni();
})();
