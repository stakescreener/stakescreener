/*
 * gp-actuator.js - StakeScreener: "ACTUATOR Screener" section (13 Dec 2026)
 *
 * Read-only. Actuator (actuator.finance) wraps a HEX stake instance (Hedron HSI) and lets the stake owner
 * mint HEX Time Tokens (HTT) against the stake's HEX: at most 1 HTT per 1 HEX, redeemable 1:1 for HEX
 * from the redemption day on. PulseChain contracts are verified, not proxies, with no owner or admin
 * functions (the only special role is the team address that can claim its vested ACTR):
 *   HEXTimeTokenManager 0x0d5d61FDDf84feFAB26f98164D8009022d740206
 *   Actuator (ACTR)     0x85DF7cE20A4CE0cF859804b45cB540FFE42074Da
 *
 * How the contracts count days:
 *  - contract maturity M is a HEX currentDay; its token is named HTT-(M+1)
 *    (getOrCreateHEXTimeToken: new HEXTimeToken(maturity + 1, ...));
 *  - HTT can be redeemed from day M on (redeemHEXTimeTokens: currentDay >= maturity), but only up to the
 *    HEX that ended stakes have already put in for that maturity (maturityToInfo.hexBalance);
 *  - a collateralized stake can be ended by its owner once served, and by anyone from day M on. After
 *    M + 3 days the caller gets an end-stake subsidy (1% of the stake's rewards per day late, up to 10%),
 *    paid first from the unlocked HEX; HTT holders are paid second and the stake owner last
 *    (endCollateralizedHEXStake). HEX's own late-end penalty starts 14 days after the stake end day.
 * Stake value so far = staked HEX + yield to date from HEX dailyDataRange (same method as gp-hexity.js).
 * Not added to TOTAL: HTT and wrapped stakes are not HEX in the wallet. app.js and wallets.js unchanged.
 */
(function () {
  'use strict';
  var HEX = '0x2b591e99afe9f32eaa6214f7b7629768c40eeb39';
  var MGR = '0x0d5d61fddf84fefab26f98164d8009022d740206';
  var ACTR = '0x85df7ce20a4ce0cf859804b45cb540ffe42074da';
  var RPC = ['https://pulsechain-rpc.publicnode.com', 'https://rpc.pulsechain.com'];
  var RPC_LOGS = 'https://rpc.pulsechain.com';   // publicnode limits eth_getLogs to 50k blocks
  var ZAGON = Date.UTC(2019, 11, 3);   // HEX day 0
  var SEL = {
    bal: '0x70a08231', sup: '0x18160ddd', dan: '0x5c9302c9', glob: '0xc3124525', range: '0x6a210a0e',
    stCnt: '0x33060d90', share: '0x6cba5c3d', info: '0xa3c34e54', vCnt: '0x9038ff80', vMat: '0xff9609f2',
    user: '0x1959a002', acc: '0x9cdcfb2b'
  };
  // CreateHEXTimeToken(uint16 indexed maturity)
  var T_CREATE = '0x25880aa7789133c57ce31b95a3528d1223309bfc95f24daa00eb9ded9b8ba550';
  var K_WAL = 'gopulse_wallets', K_LAB = 'gopulse_labels', K_MAT = 'gopulse_actuator_maturities';
  var BLK0 = 21607000;   // just before the manager's first CreateHEXTimeToken (block 21607920)
  // Maturities known on 13 Dec 2026 (66 tokens) - used if the event log cannot be read
  var ZNANE = [1772, 1786, 1787, 1804, 1859, 1878, 2339, 2369, 2399, 2429, 2459, 2489, 2519, 2549, 2579, 2609,
    2639, 2669, 2699, 2729, 2759, 2789, 2819, 2849, 2879, 2909, 2939, 2969, 2999, 3029, 3059, 3089, 3119, 3149,
    3179, 3209, 3239, 3269, 3299, 3329, 3332, 3359, 3389, 3419, 3449, 3479, 3509, 3539, 3569, 3599, 3629, 3659,
    3689, 3999, 4443, 4999, 5554, 5999, 6665, 6999, 7776, 7899, 7908, 7999, 8069, 8099];
  var ZNANE_BLK = 28170760;
  var E8 = 100000000n, ACC = 10000000000000000000000n;   // ACC_HTT_PRECISION = 1e22
  var GRACE = 14, SUBS = 3;

  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function p64(x) { return BigInt(x).toString(16).padStart(64, '0'); }
  function pa(a) { return a.slice(2).toLowerCase().padStart(64, '0'); }
  function b(r, i) { return BigInt('0x' + (r || '0x').slice(2 + 64 * i, 2 + 64 * (i + 1)).padEnd(64, '0')); }
  function kompakt(n) {
    if (n >= 1e12) return (n / 1e12).toLocaleString('en-US', { maximumFractionDigits: 2 }) + 'T';
    if (n >= 1e9) return (n / 1e9).toLocaleString('en-US', { maximumFractionDigits: 2 }) + 'B';
    if (n >= 1e6) return (n / 1e6).toLocaleString('en-US', { maximumFractionDigits: 2 }) + 'M';
    if (n >= 1e4) return (n / 1e3).toLocaleString('en-US', { maximumFractionDigits: 1 }) + 'K';
    return n.toLocaleString('en-US', { maximumFractionDigits: n < 1 ? 4 : 2 });
  }
  function t8(x) { return Number(x) / 1e8; }
  function t18(x) { return Number(x / 10000000000n) / 1e8; }
  function usd(n) {
    if (n == null || !isFinite(n)) return '';
    if (n > 0 && n < 0.01) return '<$0.01';
    return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function datum(d) { return new Date(ZAGON + Number(d) * 86400000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); }
  function kratko(a) { return a.slice(0, 6) + '…' + a.slice(-4); }
  function ime(m) { return 'HTT-' + (m + 1); }
  function beri(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  function pisi(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage may be unavailable */ } }
  function denarnice() {
    var a = beri(K_WAL, []);
    return Array.isArray(a) ? a.filter(function (x) { return /^0x[0-9a-fA-F]{40}$/.test(x); }).map(function (x) { return x.toLowerCase(); }) : [];
  }
  function oznaka(a) { var l = beri(K_LAB, {}); return (l && l[a]) || ''; }
  function klic(id, to, data) { return { jsonrpc: '2.0', id: id, method: 'eth_call', params: [{ to: to, data: data }, 'latest'] }; }
  function rpc(klici) {
    var i = 0;
    function poskus() {
      if (i >= RPC.length) return Promise.reject(new Error('RPC'));
      return fetch(RPC[i++], { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(klici) })
        .then(function (r) { return r.ok ? r.json() : Promise.reject(); })
        .then(function (j) {
          if (!Array.isArray(j)) return Promise.reject();
          var po = {}; j.forEach(function (x) { po[x.id] = x.result != null ? x.result : null; });
          return klici.map(function (k) { return po[k.id]; });
        }).catch(poskus);
    }
    return poskus();
  }
  function rpcVKosih(klici) {
    var kosi = [], out = [];
    for (var i = 0; i < klici.length; i += 60) kosi.push(klici.slice(i, i + 60));
    return kosi.reduce(function (p, k) { return p.then(function () { return rpc(k).then(function (r) { out = out.concat(r); }); }); }, Promise.resolve())
      .then(function () { return out; });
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

  /* ---------- token list (CreateHEXTimeToken events), cached for 24 h ---------- */
  function seznamRokov() {
    var c = beri(K_MAT, null);
    var mat = c && Array.isArray(c.m) ? c.m.slice() : ZNANE.slice();
    var od = c && c.blk ? c.blk : ZNANE_BLK;
    if (c && c.t && Date.now() - c.t < 86400000) return Promise.resolve(mat);
    var q = { jsonrpc: '2.0', id: 1, method: 'eth_getLogs',
      params: [{ address: MGR, topics: [T_CREATE], fromBlock: '0x' + Math.max(BLK0, od - 1).toString(16), toBlock: 'latest' }] };
    return fetch(RPC_LOGS, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(q) })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(); })
      .then(function (j) {
        if (!j || !Array.isArray(j.result)) return mat;
        var top = od;
        j.result.forEach(function (l) {
          var m = Number(BigInt(l.topics[1])); if (mat.indexOf(m) < 0) mat.push(m);
          var bn = parseInt(l.blockNumber, 16); if (bn > top) top = bn;
        });
        mat.sort(function (x, y) { return x - y; });
        pisi(K_MAT, { t: Date.now(), blk: top, m: mat });
        return mat;
      })
      .catch(function () { return mat; });
  }

  /* ---------- reading ---------- */
  function preberi(wal) {
    return seznamRokov().then(function (mats) {
      var k = [klic(0, HEX, SEL.dan), klic(1, HEX, SEL.glob)], id = 2;
      var infoId = id; mats.forEach(function (m) { k.push(klic(id++, MGR, SEL.info + p64(m))); });
      var wId = id;
      wal.forEach(function (a) {
        k.push(klic(id++, MGR, SEL.stCnt + pa(a)));
        k.push(klic(id++, ACTR, SEL.vCnt + pa(a)));
        k.push(klic(id++, ACTR, SEL.bal + pa(a)));
      });
      return rpcVKosih(k).then(function (r) {
        var dan = Number(b(r[0], 0)), ddc = b(r[1], 4);
        var tok = mats.map(function (m, i) {
          var x = r[infoId + i];
          return { m: m, hexBal: b(x, 0), a: x && x.length >= 130 ? '0x' + x.slice(66 + 24, 130).toLowerCase() : null };
        }).filter(function (t) { return t.a && !/^0x0{40}$/.test(t.a); });
        var ws = wal.map(function (a, i) {
          var j = wId + 3 * i;
          return { a: a, nSt: Math.min(Number(b(r[j], 0)), 200), nV: Math.min(Number(b(r[j + 1], 0)), 100), actr: b(r[j + 2], 0), st: [], htt: {}, vault: [] };
        });
        // round 2: supplies, HTT balances, stakes, vault maturities
        var k2 = [], id2 = 0;
        tok.forEach(function (t) { t.sId = id2; k2.push(klic(id2++, t.a, SEL.sup)); });
        ws.forEach(function (w) {
          w.bId = id2; tok.forEach(function (t) { k2.push(klic(id2++, t.a, SEL.bal + pa(w.a))); });
          w.sId = id2; for (var s = 0; s < w.nSt; s++) k2.push(klic(id2++, MGR, SEL.share + pa(w.a) + p64(s)));
          w.vId = id2; for (var v = 0; v < w.nV; v++) k2.push(klic(id2++, ACTR, SEL.vMat + pa(w.a) + p64(v)));
        });
        return rpcVKosih(k2).then(function (r2) {
          tok.forEach(function (t) { t.sup = b(r2[t.sId], 0); });
          ws.forEach(function (w) {
            tok.forEach(function (t, i) { var x = b(r2[w.bId + i], 0); if (x > 0n) w.htt[t.m] = x; });
            for (var s = 0; s < w.nSt; s++) {
              var x = r2[w.sId + s]; if (!x || x.length < 2 + 64 * 8) continue;
              w.st.push({ id: b(x, 0), hearts: b(x, 1), shares: b(x, 2), locked: Number(b(x, 3)), days: Number(b(x, 4)),
                coll: b(x, 5), m: Number(b(x, 6)), hsi: '0x' + x.slice(2 + 64 * 7 + 24, 2 + 64 * 8).toLowerCase() });
            }
            for (var v = 0; v < w.nV; v++) { var y = r2[w.vId + v]; if (y) w.vault.push({ m: Number(b(y, 0)) }); }
          });
          // round 3: vault deposits + fee accumulators, yield to date for wrapped stakes
          var k3 = [], id3 = 0, poM = {};
          tok.forEach(function (t) { poM[t.m] = t; });
          ws.forEach(function (w) {
            w.vault.forEach(function (v) {
              var t = poM[v.m]; if (!t) return;
              v.t = t; v.uId = id3; k3.push(klic(id3++, t.a, SEL.user + pa(w.a))); k3.push(klic(id3++, t.a, SEL.acc));
            });
            w.st.forEach(function (s) {
              var konec = Math.min(s.locked + s.days, Number(ddc));
              if (konec > s.locked) { s.rId = id3; k3.push(klic(id3++, HEX, SEL.range + p64(s.locked) + p64(konec))); }
            });
          });
          return (k3.length ? rpcVKosih(k3) : Promise.resolve([])).then(function (r3) {
            ws.forEach(function (w) {
              w.vault.forEach(function (v) {
                if (v.uId == null) return;
                var u = r3[v.uId], acc = b(r3[v.uId + 1], 0);
                v.amount = b(u, 0);
                var dolg = b(u, 1), vse = v.amount * acc / ACC;
                v.fee = vse > dolg ? vse - dolg : 0n;
              });
              w.st.forEach(function (s) { s.donos = s.rId != null ? donos(r3[s.rId], s.shares) : 0n; });
            });
            return { dan: dan, tok: tok, poM: poM, ws: ws };
          });
        });
      });
    });
  }

  function cene(tok, dan) {
    // HTT price in HEX from the deepest PulseX pair with HEX; ACTR and HEX in USD
    var adr = tok.filter(function (t) { return t.sup > 0n && t.m > dan; }).map(function (t) { return t.a; });
    var kosi = [[HEX, ACTR]];
    for (var i = 0; i < adr.length; i += 28) kosi.push(adr.slice(i, i + 28));
    var out = { hex: null, actr: null, htt: {} }, naj = {};
    return Promise.all(kosi.map(function (k) {
      return fetch('https://api.dexscreener.com/tokens/v1/pulsechain/' + k.join(','))
        .then(function (r) { return r.ok ? r.json() : []; })
        .then(function (arr) {
          (Array.isArray(arr) ? arr : []).forEach(function (p) {
            if (!p || !p.baseToken || !p.quoteToken) return;
            var ba = p.baseToken.address.toLowerCase(), qa = p.quoteToken.address.toLowerCase();
            var l = (p.liquidity && p.liquidity.usd) || 0, pu = Number(p.priceUsd), pn = Number(p.priceNative);
            var kljuc = null, vr = null;
            if (ba === HEX || ba === ACTR) { kljuc = ba; vr = pu; }
            else if (qa === HEX && adr.indexOf(ba) >= 0) { kljuc = ba; vr = pn; }
            if (!kljuc || !isFinite(vr) || vr <= 0) return;
            if (!naj[kljuc] || l > naj[kljuc].l) naj[kljuc] = { l: l, v: vr };
          });
        }).catch(function () {});
    })).then(function () {
      out.hex = naj[HEX] ? naj[HEX].v : null; out.actr = naj[ACTR] ? naj[ACTR].v : null;
      adr.forEach(function (a) { if (naj[a]) out.htt[a] = naj[a].v; });
      return out;
    });
  }

  /* ---------- status texts ---------- */
  function stanjeStake(s, dan) {
    var konec = s.locked + s.days;
    if (!(s.coll > 0n)) {
      if (dan < konec) return { t: 'no HTT minted · ends ' + datum(konec) + ' (in ' + (konec - dan) + ' days)', c: '' };
      if (dan <= konec + GRACE) return { t: 'can be ended now — end by ' + datum(konec + GRACE) + ', then the HEX late penalty starts', c: 'gphx-rok' };
      return { t: 'HEX late penalty running since ' + datum(konec + GRACE) + ' — end the stake', c: 'gphx-bleed' };
    }
    var m = s.m, rok = m + SUBS;
    if (m < konec) {
      if (dan < m) return { t: ime(m) + ' mature ' + datum(m) + ', before the stake ends (' + datum(konec) + ') — from that day anyone can end the stake early (HEX early-end penalty applies)', c: dan >= m - 30 ? 'gphx-rok' : '' };
      return { t: ime(m) + ' matured ' + datum(m) + ' — anyone can end this stake early now', c: 'gphx-bleed' };
    }
    // the owner can end it once served; HEX late penalty from end + 14 days, anyone (with subsidy) after M + 3
    var rokL = Math.min(konec + GRACE, rok);
    var zakaj = rokL === rok ? ', then anyone can end it for up to 10% of its rewards' : ', then the HEX late penalty starts';
    if (dan < konec) return { t: 'ends ' + datum(konec) + ' (in ' + (konec - dan) + ' days) · end by ' + datum(rokL) + zakaj, c: '' };
    if (dan <= rokL) return { t: 'can be ended now — end by ' + datum(rokL) + ' (in ' + (rokL - dan) + ' days)' + zakaj, c: 'gphx-rok' };
    if (dan <= rok) return { t: 'HEX late penalty running since ' + datum(konec + GRACE) + ' — end the stake; from ' + datum(rok) + ' anyone can end it and take up to 10% of its rewards', c: 'gphx-bleed' };
    return { t: 'more than 3 days past ' + ime(m) + ' maturity — anyone can end this stake and take up to 10% of its rewards', c: 'gphx-bleed' };
  }
  function stanjeHtt(t, dan) {
    if (dan < t.m) return { t: 'redeemable 1:1 for HEX from ' + datum(t.m) + ' (in ' + (t.m - dan) + ' days)', kr: 'in ' + (t.m - dan) + ' days', c: '' };
    // matured: HEX for ended stakes is already in the contract and can be redeemed at any time
    if (t.hexBal >= t.sup) return { t: 'redeemable since ' + datum(t.m) + ' · all HEX is in the contract, redeem at any time', kr: 'redeemable', c: '' };
    var rdy = kompakt(t8(t.hexBal)) + ' HEX ready, ' + kompakt(t8(t.sup - t.hexBal)) + ' HTT wait for their stakes to be ended (anyone can end them)';
    if (dan <= t.m + GRACE) return { t: 'redeemable since ' + datum(t.m) + ' · ' + rdy, kr: 'partly ready', c: 'gphx-rok' };
    return { t: 'redeemable since ' + datum(t.m) + ' · ' + rdy + ' — more than 14 days, the HEX late penalty can reduce those stakes', kr: 'stakes not ended', c: 'gphx-bleed' };
  }

  /* ---------- display ---------- */
  var sec, statEl, vsebEl, tabEl, tabSum, tabNot, zadnji = null, tece = false;
  // Short plain-language intro shown at the top of the section
  function uvod(naslov, glavno, tocke) {
    var u = el('div', 'gp-uvod'), p = el('p');
    p.appendChild(el('b', null, naslov + ' ')); p.appendChild(document.createTextNode(glavno));
    u.appendChild(p);
    var ul = el('ul'); tocke.forEach(function (t) { ul.appendChild(el('li', null, t)); }); u.appendChild(ul);
    return u;
  }
  // Long explanation folded under "How it is calculated"; official site + disclaimer stay visible (13 Dec 2026)
  function zlozi(op) {
    var VIR = ['actuator.finance/app', 'https://www.actuator.finance/app'];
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
    sec = el('div', null); sec.id = 'gpac-sec';
    var hdr = el('div', 'wbal-hdr gpv-hdr');
    hdr.appendChild(el('span', 'wbal-title', 'ACTUATOR'));
    hdr.appendChild(el('span', 'wbal-title2', 'Screener'));
    hdr.appendChild(el('span', 'gpv-veriga', 'HEX Time Tokens · HTT'));
    sec.appendChild(hdr);
    sec.appendChild(uvod('What is Actuator?', 'Sell the HEX your stake will pay out in the future — today, without ending the stake.', [
      'Works with HEX stakes that are a Hedron HSI: an existing HSI, or a new stake started through Actuator. Ordinary stakes from go.hex.com cannot be moved in.',
      'Against the stake you mint HEX Time Tokens: HTT-N is worth 1 HEX on HEX day N. Sell them on PulseX for liquidity now.',
      'Buyers get HEX at a discount: HTT trade below 1 HEX and redeem 1:1 on their date.',
      'Contracts are verified, with no admin keys; audited by Dedaub and SourceHat.'
    ]));
    statEl = el('div', 'wbal-note gpv-stanje'); sec.appendChild(statEl);
    vsebEl = el('div', 'gpc-den'); sec.appendChild(vsebEl);
    tabEl = el('details', 'wbal-more gpc-vec gp-zlozi');
    tabSum = el('summary', null, 'All HTT in circulation'); tabEl.appendChild(tabSum);
    tabNot = el('div', 'gpv-tab gpm-tab'); tabEl.appendChild(tabNot);
    tabEl.hidden = true; sec.appendChild(tabEl);
    var op = el('div', 'wbal-note gpv-opomba');
    op.appendChild(document.createTextNode(
      'Read-only, PulseChain. Actuator wraps a HEX stake that is a Hedron HSI (an existing HSI, or a new stake started through Actuator — ordinary HEX stakes cannot be moved in) and lets its owner mint HEX Time Tokens (HTT) against it — ' +
      'at most 1 HTT per 1 HEX of the stake, with a 1% creation fee to ACTR holders. HTT-N can be redeemed 1:1 for HEX from HEX day N (the date shown), ' +
      'once the stakes behind it are ended; anyone can end them from that day, and after 3 more days the one who ends a stake gets up to 10% of its rewards ' +
      '(taken from the stake owner’s share first). Stake value so far = staked HEX + yield to date from the HEX contract; ' +
      '“your part” is that value minus the HTT minted against it, if the stake is ended on time. HTT prices are from the deepest PulseX pair with HEX. ' +
      'ACTR farm (LP) deposits are not shown. Nothing here is added to the total. ' +
      'Mint, redeem and end stakes with the official app — three ways to open it: the hosted app ('));
    var a1 = el('a', null, 'app.actuator.finance'); a1.href = 'https://app.actuator.finance/'; a1.target = '_blank'; a1.rel = 'noopener';
    op.appendChild(a1);
    op.appendChild(document.createTextNode('), the same build pinned on IPFS, or a local runner you download and start on your own computer (SHA-256 listed). All three on '));
    var a2 = el('a', null, 'actuator.finance/app'); a2.href = 'https://www.actuator.finance/app'; a2.target = '_blank'; a2.rel = 'noopener';
    op.appendChild(a2);
    op.appendChild(document.createTextNode(' (official site). Informational only, not financial advice.'));
    zlozi(op);
    sec.appendChild(el('div', 'gp-loc'));
  }
  // Directly after the HEXITY Screener
  function vstavi(n) {
    var hx = document.getElementById('gphx-sec');
    if (hx && hx.parentNode) { hx.parentNode.insertBefore(sec, hx.nextSibling); return true; }
    var ll = document.getElementById('gpl-sec');
    if (n > 40 && ll && ll.parentNode) { ll.parentNode.insertBefore(sec, ll); return true; }
    var drugo = n > 80 ? (document.getElementById('gpm-sec') || document.getElementById('wbal-sec')) : null;
    if (drugo && drugo.parentNode) { drugo.parentNode.insertBefore(sec, drugo.nextSibling); return true; }
    return false;
  }

  function vrstica(k, levo, sredina, desno, pod) {
    var r = el('div', 'gpc-vr');
    r.appendChild(el('span', null, levo)); r.appendChild(el('b', null, sredina));
    if (desno) r.appendChild(el('em', null, desno));
    k.appendChild(r);
    if (pod) k.appendChild(el('div', 'gpm-pod' + (pod.c ? ' ' + pod.c : ''), pod.t));
  }

  function kartica(w, v, c) {
    var k = el('div', 'gpc-k');
    var hh = el('div', 'gpc-k-h', (oznaka(w.a) || kratko(w.a)) + ' · PulseChain'); hh.title = w.a; k.appendChild(hh);
    w.st.slice().sort(function (x, y) { return (x.locked + x.days) - (y.locked + y.days); }).forEach(function (s) {
      var vred = s.hearts + s.donos, deli = [];
      deli.push(kompakt(t8(s.hearts)) + ' + ' + kompakt(t8(s.donos)) + ' yield');
      if (s.coll > 0n) {
        deli.push(kompakt(t8(s.coll)) + ' ' + ime(s.m) + ' minted');
        var del = vred > s.coll ? vred - s.coll : 0n;
        var nd = t8(del);
        deli.push('your part ≈ ' + (nd < 1 ? '0 HEX' : kompakt(nd) + ' HEX' + (c.hex ? ' (' + usd(nd * c.hex) + ')' : '')));
      }
      vrstica(k, 'Stake #' + s.id + ' · ' + s.days + ' days', '≈ ' + kompakt(t8(vred)) + ' HEX', deli.join(' · '), stanjeStake(s, v.dan));
    });
    Object.keys(w.htt).map(Number).sort(function (x, y) { return x - y; }).forEach(function (m) {
      var t = v.poM[m], amt = w.htt[m], deli = [];
      if (c.hex) deli.push('at maturity ' + usd(t8(amt) * c.hex));
      var px = c.htt[t.a];
      if (px && v.dan < m) deli.push('PulseX ≈ ' + px.toFixed(3) + ' HEX each' + (c.hex ? ' (' + usd(t8(amt) * px * c.hex) + ' now)' : ''));
      vrstica(k, kompakt(t8(amt)) + ' ' + ime(m), kompakt(t8(amt)) + ' HEX at maturity', deli.join(' · '), stanjeHtt(t, v.dan));
    });
    var vVse = 0n, fees = [];
    w.vault.forEach(function (x) {
      if (!(x.amount > 0n)) return;
      vVse += x.amount;
      if (x.fee > 0n) fees.push(kompakt(t8(x.fee)) + ' ' + ime(x.m));
    });
    if (w.actr > 0n || vVse > 0n) {
      var sk = w.actr + vVse;
      vrstica(k, kompakt(t18(sk)) + ' ACTR', c.actr ? usd(t18(sk) * c.actr) : '—',
        'in wallet ' + kompakt(t18(w.actr)) + ' · in vaults ' + kompakt(t18(vVse)),
        fees.length ? { t: 'uncollected HTT fees: ' + fees.join(', '), c: '' } : null);
    }
    return k;
  }

  function tabela(v, c) {
    tabNot.textContent = '';
    var vrst = v.tok.filter(function (t) { return t.sup > 0n; }).sort(function (x, y) { return x.m - y.m; });
    tabEl.hidden = !vrst.length;
    if (!vrst.length) return;
    tabSum.textContent = 'All HTT in circulation (' + vrst.length + ')';
    var t = el('table', 'wbal-tbl gpv-tbl gpm-t'), th = el('tr');
    [['Token'], ['Redeem from'], ['In circulation', 'gpm-skrij'], ['HEX ready', 'gpm-skrij'], ['PulseX price'], ['Status']].forEach(function (s) { th.appendChild(el('th', s[1] || null, s[0])); });
    var thead = el('thead'); thead.appendChild(th); t.appendChild(thead);
    var tb = el('tbody');
    vrst.forEach(function (x) {
      var r = el('tr');
      r.appendChild(el('td', null, ime(x.m)));
      r.appendChild(el('td', null, datum(x.m)));
      r.appendChild(el('td', 'gpm-skrij', kompakt(t8(x.sup))));
      r.appendChild(el('td', 'gpm-skrij', x.hexBal > 0n ? kompakt(t8(x.hexBal)) : '—'));
      var px = c.htt[x.a];
      r.appendChild(el('td', null, px && v.dan < x.m ? px.toFixed(3) + ' HEX' : '—'));
      var s = stanjeHtt(x, v.dan), sc = el('td', s.c || null, s.kr); sc.title = s.t; r.appendChild(sc);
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
    statEl.textContent = 'Reading Actuator…';
    preberi(wal)
      .then(function (v) { return cene(v.tok, v.dan).then(function (c) { return [v, c]; }); })
      .then(function (o) {
        var v = o[0], c = o[1];
        var z = v.ws.filter(function (w) {
          return w.st.length || Object.keys(w.htt).length || w.actr > 0n || w.vault.some(function (x) { return x.amount > 0n; });
        });
        var odprti = v.tok.filter(function (t) { return t.sup > 0n; }).length;
        var st = [!wal.length ? 'Add a wallet above to see your Actuator stakes and HTT'
          : !z.length ? 'No Actuator stakes, HTT or ACTR in these wallets'
          : z.length + ' wallet' + (z.length === 1 ? '' : 's') + ' with Actuator stakes, HTT or ACTR'];
        st.push(odprti + ' HTT tokens in circulation');
        statEl.textContent = st.join(' · ');
        z.forEach(function (w) { vsebEl.appendChild(kartica(w, v, c)); });
        tabela(v, c);
      })
      .catch(function (e) { statEl.textContent = 'Could not read Actuator: ' + (e && e.message || e); })
      .then(function () { tece = false; });
  }

  function zacni() {
    zgradi();
    var n = 0;
    (function cakaj() {
      if (vstavi(n)) {
        setTimeout(nalozi, 11000);   // after the other sections, so the RPC is not overloaded
        setInterval(function () { if (!tece && localStorage.getItem(K_WAL) !== zadnji) nalozi(); }, 5000);
        return;
      }
      if (++n < 480) setTimeout(cakaj, 250);
    })();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', zacni);
  else zacni();
})();
