/*
 * safe.js - StakeScreener Safe Manager (27 Nov 2026)
 *
 * Manages HEX stakes held in a Safe contract (Staker app smart accounts are Safe 1.3.0).
 * Read-only parts use public RPCs; transactions go only through the wallet injected in the
 * browser (window.ethereum). No WalletConnect, no third-party SDK, no tracking.
 *
 * Transactions: the inner call is wrapped in Safe.execTransaction(to, value, data, 0, 0, 0, 0,
 * 0x0, 0x0, signature) with a "pre-validated" signature (r = owner, s = 0, v = 1). The Safe accepts
 * it when msg.sender is that owner and the threshold is 1 - one transaction, one confirmation.
 * Every action is simulated with eth_call first; a reverted simulation is never sent.
 * Verified 27 Nov 2026: execTransaction simulation from an owner returns true on PulseChain and
 * Ethereum; from a non-owner it reverts with GS025.
 *
 * Early-end penalty = HEX _calcPayoutAndEarlyPenalty, verified 8/8 against real StakeEnd events
 * (payout and penalty equal to the heart, both branches). Late penalty: 1/700 of the return per day
 * after the 14-day grace period.
 *
 * 1.1.0 (18 Dec 2026): "Start a stake" - HEX.stakeStart(hearts, days) from the Safe's own HEX. No approval is
 * needed (HEX burns the amount from the staker). Shares shown are an estimate from the current share rate
 * and the HEX bonus formula (longer pays better up to 3,641 days, bigger pays better up to 150M HEX);
 * the contract fixes the exact shares when the stake starts.
 *
 * 1.2.0 (18 Dec 2026): "Find Safes by owner" - read-only lookup of Safes that have a given owner, for people who
 * lost the Safe address. Candidates come from the PulseChain explorer (the owner's transactions) and the Safe
 * Transaction Service (Ethereum); each is confirmed on chain with getOwners. Keccak-256 below is only used for
 * the EIP-55 checksum that the Safe API requires.
 *
 * 1.3.0 (19 Dec 2026): SAFE token (SafeDAO airdrop) on Ethereum - shows each allocation of the loaded Safe (from Safe's
 * own allocation files, checked on chain) and claims vested tokens with claimVestedTokens, to the Safe or straight to
 * the connected owner wallet. Simulated first like every other action. SAFE balance added for Ethereum Safes.
 *
 * 1.4.0 (19 Dec 2026): owners and threshold - add, replace or remove an owner and change the signatures needed
 * (Safe OwnerManager: addOwnerWithThreshold, swapOwner, removeOwner, changeThreshold, executed by the Safe on itself).
 * Before/after preview; the connected owner can't be removed or replaced here; threshold > 1 needs an extra confirmation.
 * 1.4.1: the signatures field always shows its label ("Signatures needed after:").
 * 1.5.0: after a confirmed transaction the "Find Safes by owner" results are refreshed too; texts updated
 * (Staker app shut down, owner-change risk, SafeDAO) and the version is shown in the footer.
 *
 * 1.6.0 (19 Dec 2026): create a new Safe (official Safe 1.3.0 SafeProxyFactory + singleton + fallback handler, the
 * same contracts as Staker app accounts) with the address computed in advance (CREATE2) and checked against the
 * simulation; "create the same Safe on another chain" reuses the salt so the address is the same. PulseChain testnet
 * v4 (943) added as a chain for safe testing. Find Safes by owner also reads ProxyCreation events from the owner's
 * own factory transactions on PulseChain, so Safes an owner created are found too.
 *
 * 1.6.1 (19 Dec 2026): Find Safes by owner also searches the PulseChain testnet (943). Its explorer API is often
 * down, so it uses RPC only: ProxyCreation events of the official Safe 1.3.0 factory in the last ~3,000,000 blocks
 * (about a year), each confirmed with getOwners.
 *
 * 1.6.2 (19 Dec 2026): "Deposit to the Safe" card - the Safe address with a Copy button, and a deposit of the
 * native coin or a token from the connected wallet (simulated first). Send says so when the Safe is empty.
 *
 * 1.6.3 (19 Dec 2026): a transaction that is not confirmed within 6 minutes is no longer reported as "FAILED on
 * chain" (it may still be pending, or was sped up or cancelled in the wallet); only a reverted one is. Send notes
 * that the gas is paid by the connected wallet, not by the Safe.
 *
 * 1.7.0 (20 Dec 2026): in the local package only (127.0.0.1 / localhost) you can set your own PulseChain RPC, e.g.
 * PulseChain Lite RPC; it is checked (chain id 369), tried first, and the public RPCs remain the fallback.
 *
 * 1.8.0 (20 Dec 2026): Security check (official singleton and fallback handler, modules, guard, 1-of-N warning)
 * and a read-only History of the Safe's executed transactions, described in plain words (PulseChain: explorer +
 * receipts; Ethereum: Safe Transaction Service; testnet: the Safe's own events).
 *
 * 1.9.0 (20 Dec 2026): Batch - several stake actions (mint HDRN, mint COM, end) in one Safe transaction through the
 * official MultiSendCallOnly 1.3.0 (delegatecall, plain calls only), simulated as a whole first. History decodes
 * MultiSend batches and flags a DELEGATECALL to anything but the official MultiSend contracts.
 *
 * 2.0.0 (20 Dec 2026): Safes that need several signatures. An owner signs the Safe transaction (EIP-712, no gas) and
 * passes a signing request (text or a #sign= link) to the other owners; they see it decoded, sign, and the last one
 * executes. Signatures are checked with the ecrecover precompile against the owners; execution is simulated first.
 *
 * 2.0.2 (20 Dec 2026): a contract owner (for example another Safe) cannot sign on this page. Owners and Create now
 * say so plainly and block a change or a new Safe whose threshold could only be reached with that contract's approval.
 * After an independent review: the signing request card shows the full target, exact value, operation and raw data;
 * a DELEGATECALL to anything but MultiSendCallOnly needs a confirmation; a batch that cannot be shown in full is not
 * signed or executed; each owner counts once; an RPC failure no longer drops signatures; actions stay on the chain they
 * started on; no stale Safe data while a new one loads; stricter checks of the request.
 *
 * 2.0.3 (20 Dec 2026): the Copy buttons confirm on the button itself ("Copied \u2713", or "Press Ctrl+C to copy").
 * 2.0.4 (20 Dec 2026): when the wallet replaces (speeds up) a Safe transaction, the page still sees it executed: it also
 * watches the Safe nonce and looks for ExecutionSuccess with this exact Safe transaction hash.
 * 2.0.5 (20 Dec 2026): PulseChain testnet only: the page suggests a priority fee (2 gwei) so wallets do not send a
 * transaction that is never mined. Creating a Safe and depositing also notice a replaced (sped up) transaction: the new
 * Safe's code appears at its address, or the Safe balance goes up.
 * 2.0.6 (20 Dec 2026): a #sign= or #0x… link pasted into a tab where this page is already open now opens (hashchange).
 * The chain chosen at the top is also preselected for a new Safe, and a button waiting for "I understand" says so.
 * 2.0.7 (20 Dec 2026): after a second round of automated tests: messages also appear at the bottom of the screen; an
 * invalid Safe address no longer leaves the previous Safe on the page; a damaged request says so plainly; a request
 * with a used nonce shows only that; another request can be pasted while one is open; owners shown with checksum;
 * Max rounds to 6 decimals; no red text in Owners before anything is typed.
 * 2.0.8 (20 Dec 2026): the last needed signer can also "Sign only" and leave execution to another owner; the nonce of
 * the next signing request can be chosen, so several requests can be queued (executed in nonce order). A request whose
 * signature does not match its content now says it was changed after signing; a transfer() on a contract that is not a
 * known token is flagged.
 * 2.0.9 (20 Dec 2026): the nonce choice for the next signing request is shown in its own box; Activity names the Safe
 * also for "Signed the request".
 * 2.0.10 (20 Dec 2026): after a free-form automated test: amounts in descriptions are exact (no "Send 0" for tiny
 * amounts); more decimals than the asset has are refused; Send to the Safe itself and a burn address as owner are refused;
 * "n of T — enough to execute"; Activity describes what was signed; requests opened or signed in this tab stay listed
 * (memory only), so signing another one does not make the previous one disappear; a doubled SMTX1. prefix is tolerated.
 * 2.0.11 (20 Dec 2026): until a chain is chosen, a Safe is loaded or a request is opened, the page follows the wallet's
 * chain; balances in the Safe card show up to 6 decimals; executed requests are marked USED in the request list; the first
 * signature is logged in the same form as later ones; Create clears the previous result when owners or threshold change.
 * 2.1.0 (21 Dec 2026): Find by owner names the sources it is still waiting for and gives up on each after 15 s; executed
 * requests in the list no longer show a signature count; "Create the same Safe on …" names mainnet and its real coin; the
 * Send form keeps what was typed when the card is redrawn; on phones the address fields use the full width.
 * 2.1.1 (21 Dec 2026): after a wallet switch, the addresses the page filled in itself (first owner in Create, Find by
 * owner) follow the new wallet; addresses that were typed are never changed.
 * 2.1.2 (21 Dec 2026): "How it works" and the longer part of the disclaimer fold open (index.html, safe.css only).
 * 2.1.3 (21 Dec 2026): the Disclaimer link opens the folded part and scrolls to it, and keeps the Safe address in the
 * page address; a #disclaimer link from elsewhere opens it too (2.1.4: no longer opens it; footer links removed in 2.1.4-2.1.5). "Verify this page" compares every file of this page, as
 * the browser received it, with the public record on GitHub (CSP connect-src: 'self', api.github.com, raw.githubusercontent.com).
 * 2.1.4 (21 Dec 2026): footer "Disclaimer" removed (the card is right above it); footer "Verify" scrolls to the
 * "Verify this page" button instead of leaving for stakescreener.com; the disclaimer details open only with their button.
 * 2.1.5 (21 Dec 2026): footer "Verify" link removed (index.html only).
 * 2.1.6 (21 Dec 2026): History also shows deposits (native coin and known tokens; unknown tokens only counted, as they are
 * often spam) and the creation of the Safe; Find by owner shows other owners in checksum form; "Verify this page" checks
 * again twice, 30 s apart, before it warns (the record on GitHub can lag right after an update).
 * 2.1.7 (22 Dec 2026): Safes older than 1.3.0 (for example 1.1.1): warning above the stake buttons, a gas limit checked by
 * simulation is suggested to the wallet, and the result is read from the Safe's own event, so a failed action inside a
 * "successful" transaction is no longer shown as confirmed. Safe 1.3.0 and newer: the wallet's own gas estimate as before.
 * 2.1.8 (25 Dec 2026): the page can be installed as an app (site.webmanifest and icons; CSP manifest-src 'self'). There is no
 * service worker: nothing is stored for offline use and the app always loads the current page. No change in this file.
 * 2.1.9 (30 Dec 2026): signing requests also work for Safes older than 1.3.0 (1.0.0 - 1.2.0), whose EIP-712 domain has no
 * chainId. Before the wallet is asked to sign, the page computes the Safe transaction hash itself and compares it with the
 * hash from the Safe contract; if they differ, nothing is signed. A warning says that a signature for such an old Safe does
 * not name the chain. Safe 1.3.0 and newer: the same signature as before. The security check names the official contracts
 * of Safe 1.0.0 - 1.2.0, reads the modules of Safe 1.0.0 too, and says when a line could not be read (before, an unread
 * module list was shown as "none"); executed requests are marked USED also while another Safe is open; owner addresses wrap on phones
 * (safe.css). index.html: corrected privacy text.
 */
(function () {
  'use strict';

  var CH = {
    pls: { id: 369, hex: '0x171', name: 'PulseChain', sym: 'PLS', rpc: ['https://pulsechain-rpc.publicnode.com', 'https://rpc.pulsechain.com'], tx: 'https://scan.pulsefusion.io/tx/' },
    eth: { id: 1, hex: '0x1', name: 'Ethereum', sym: 'ETH', rpc: ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org'], tx: 'https://etherscan.io/tx/' },
    tpls: { id: 943, hex: '0x3af', name: 'PulseChain testnet', sym: 'tPLS', rpc: ['https://rpc.v4.testnet.pulsechain.com'], tx: 'https://scan.v4.testnet.pulsechain.com/#/tx/',
      add: { chainId: '0x3af', chainName: 'PulseChain Testnet v4', nativeCurrency: { name: 'Test PLS', symbol: 'tPLS', decimals: 18 }, rpcUrls: ['https://rpc.v4.testnet.pulsechain.com'], blockExplorerUrls: ['https://scan.v4.testnet.pulsechain.com'] } }
  };
  var HEX = '0x2b591e99afe9f32eaa6214f7b7629768c40eeb39';
  var HDRN = '0x3819f64f282bf135d62168c1e513280daf905e06';
  var COM = '0x5a9780bfe63f3ec57f01b087cd65bd656c9034a8';
  var SAFE_TOK = { k: 'SAFE', a: '0x5afe3855358e112b5647b952709e6165e1c1eeee', dec: 18 };
  function tokZa(ch) { return ch === 'eth' ? TOK.concat([SAFE_TOK]) : TOK; }
  var TOK = [
    { k: 'HEX', a: HEX, dec: 8 },
    { k: 'HDRN', a: HDRN, dec: 9 },
    { k: 'COM', a: COM, dec: 12 }
  ];
  var S = {
    exec: '0x6a761202', stakeEnd: '0x343009a2', transfer: '0xa9059cbb', mintNative: '0xf812b9a4',
    mintStart: '0x67350ffe', mintEnd: '0xe107625d', nonce: '0xaffed0e0', owners: '0xa0e67e2b',
    threshold: '0xe75235b8', version: '0xffa1ad74', day: '0x5c9302c9', globals: '0xc3124525',
    count: '0x33060d90', stakeStart: '0x52a438b8', list: '0x2607443b', range: '0x6a210a0e', bal: '0x70a08231'
  };
  var ZAGON = Date.UTC(2019, 11, 3);
  var ZERO = '0x0000000000000000000000000000000000000000';

  var st = { ch: 'pls', safe: null, d: null, acc: null, busy: false };

  /* ---------- helpers ---------- */
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function p64(x) { return BigInt(x).toString(16).padStart(64, '0'); }
  function pa(a) { return a.slice(2).toLowerCase().padStart(64, '0'); }
  function w(r, i) { return BigInt('0x' + ((r || '0x').slice(2 + 64 * i, 2 + 64 * (i + 1)) || '0')); }
  function kratko(a) { a = String(a); if (/^0x[0-9a-fA-F]{40}$/.test(a)) a = checksum(a); return a.slice(0, 6) + '\u2026' + a.slice(-4); }   // 2.0.8: addresses with checksum
  function datum(d) { return new Date(ZAGON + Number(d) * 86400000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); }
  function fmt(v, dec, maks) {
    var n = Number(v) / Math.pow(10, dec);
    return n.toLocaleString('en-US', { maximumFractionDigits: maks == null ? (n >= 1000 ? 2 : 4) : maks });
  }
  function jeNaslov(a) { return /^0x[0-9a-fA-F]{40}$/.test(a || ''); }
  function enako(a, b) { return a && b && a.toLowerCase() === b.toLowerCase(); }
  function stat(t, err) { var s = $('sm-stat'); s.textContent = t || ''; s.className = 'sm-stat' + (err ? ' err' : ''); if (err && t) obvesti(t, 'err'); }
  // 2.0.7: messages also appear at the bottom of the screen, so they are seen next to the button that was pressed
  function obvesti(t, cls) {
    var b = $('sm-toast');
    if (!b) { b = el('div'); b.id = 'sm-toast'; b.setAttribute('role', 'status'); b.setAttribute('aria-live', 'polite'); b.addEventListener('click', function () { b.className = ''; }); document.body.appendChild(b); }
    b.textContent = t; b.className = 'on' + (cls ? ' ' + cls : ''); clearTimeout(b._t);
    b._t = setTimeout(function () { b.className = ''; }, cls === 'err' ? 9000 : 6000);
  }
  // 1.6.3: no receipt after the wait is not a failure - the transaction may still be pending or was replaced
  var NEPOTRJENO = ': not confirmed after 6 minutes \u2014 it may still be pending, or was replaced in your wallet (sped up or cancelled). Press Load to check.';
  function log(t, cls, link) {
    var box = $('sm-log'); box.hidden = false;
    var li = el('div', 'sm-li' + (cls ? ' ' + cls : ''), new Date().toLocaleTimeString() + '  ' + t);
    if (link) { li.appendChild(document.createTextNode(' ')); var a = el('a', null, 'view \u2197'); a.href = link; a.target = '_blank'; a.rel = 'noopener'; li.appendChild(a); }
    $('sm-logi').insertBefore(li, $('sm-logi').firstChild);
    obvesti(t, cls);
  }

  function rpc(ch, klici) {
    var urls = CH[ch].rpc, i = 0;
    if (ch === 'pls' && mojRpc()) urls = [mojRpc()].concat(urls);   // 1.7.0: own node first (local package only)
    function poskus() {
      if (i >= urls.length) return Promise.reject(new Error('RPC not reachable (' + CH[ch].name + ')'));
      var ac = new AbortController(), t = setTimeout(function () { ac.abort(); }, 20000);
      return fetch(urls[i++], { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(klici), signal: ac.signal })
        .then(function (r) { clearTimeout(t); return r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)); })
        .then(function (j) { if (!Array.isArray(j)) return Promise.reject(new Error('bad answer')); var po = {}; j.forEach(function (x) { po[x.id] = x; }); return klici.map(function (k) { return po[k.id] || {}; }); })
        .catch(poskus);
    }
    return poskus();
  }
  function klic(id, to, data, from) { var p = { to: to, data: data }; if (from) p.from = from; return { jsonrpc: '2.0', id: id, method: 'eth_call', params: [p, 'latest'] }; }
  function res(x) { return x && x.result != null ? x.result : null; }
  function napaka(x) { var e = x && x.error; if (!e) return null; var m = e.message || 'reverted'; if (e.data && typeof e.data === 'string' && e.data.length > 10) { var r = razlog(e.data); if (r) m += ': ' + r; } return m; }
  function razlog(data) { // Error(string)
    try { if (data.slice(0, 10) !== '0x08c379a0') return ''; var n = parseInt(data.slice(74, 138), 16); var h = data.slice(138, 138 + n * 2), s = ''; for (var i = 0; i < h.length; i += 2) s += String.fromCharCode(parseInt(h.substr(i, 2), 16)); return s; } catch (e) { return ''; }
  }

  /* ---------- HEX maths (as in the HEX contract) ---------- */
  var M72 = (1n << 72n) - 1n;
  function vsota(rr, shares) {
    if (!rr || rr.length < 130) return 0n;
    var n = Number(w(rr, 1)), s = 0n;
    for (var i = 0; i < n; i++) { var d = w(rr, 2 + i), pay = d & M72, sh = (d >> 72n) & M72; if (sh > 0n) s += shares * pay / sh; }
    return s;
  }
  // payout over [b, e) from a dailyData array that starts at day `od`
  function izplacilo(arr, od, shares, b, e) {
    var s = 0n;
    for (var d = b; d < e; d++) { var x = arr[d - od]; if (x == null) break; var pay = x & M72, sh = (x >> 72n) & M72; if (sh > 0n) s += shares * pay / sh; }
    return s;
  }
  function razbij(rr) { var n = rr && rr.length >= 130 ? Number(w(rr, 1)) : 0, a = []; for (var i = 0; i < n; i++) a.push(w(rr, 2 + i)); return a; }
  // value if ended now: { payout, penalty, ret, early, late }
  function koncajZdaj(s, dan, arr) {
    var locked = Number(s.locked), staked = Number(s.days), served = Math.max(0, Number(dan) - locked);
    var hearts = s.hearts, shares = s.shares, payout = 0n, pen = 0n;
    if (served < staked) {
      if (served === 0) return { payout: 0n, penalty: 0n, ret: hearts, early: true, served: 0, nopen: true };
      var pd = Math.floor((staked + 1) / 2); if (pd < 90) pd = 90;
      if (pd < served) { pen = izplacilo(arr, locked, shares, locked, locked + pd); payout = pen + izplacilo(arr, locked, shares, locked + pd, locked + served); }
      else { payout = izplacilo(arr, locked, shares, locked, locked + served); pen = pd === served ? payout : payout * BigInt(pd) / BigInt(served); }
      var ret = hearts + payout, cap = pen;
      if (pen > ret) { cap = ret; ret = 0n; } else ret -= pen;
      return { payout: payout, penalty: cap, ret: ret, early: true, served: served };
    }
    payout = izplacilo(arr, locked, shares, locked, locked + staked);
    var r = hearts + payout, lateDays = Number(dan) - (locked + staked) - 14, lp = 0n;
    if (lateDays > 0) { lp = r * BigInt(lateDays) / 700n; if (lp > r) lp = r; }
    return { payout: payout, penalty: lp, ret: r - lp, early: false, late: lateDays > 0, served: staked };
  }

  /* ---------- Safe transaction ---------- */
  function execData(to, value, data, owner, op) {
    var body = (data || '0x').slice(2), len = body.length / 2;
    var padded = body + '0'.repeat((64 - (body.length % 64)) % 64);
    var sig = pa(owner) + p64(0) + '01';
    var sigPad = sig + '0'.repeat((64 - (sig.length % 64)) % 64);
    var dataOff = 10 * 32, sigOff = dataOff + 32 + padded.length / 2;
    return S.exec + pa(to) + p64(value || 0) + p64(dataOff) + p64(op || 0) + p64(0) + p64(0) + p64(0) + pa(ZERO) + pa(ZERO) + p64(sigOff) +
      p64(len) + padded + p64(65) + sigPad;
  }

  // 2.1.7: Safes older than 1.3.0 (for example 1.1.1). There execTransaction does not revert when the action inside fails:
  // the transaction shows "success", the nonce is used and nothing happened (event ExecutionFailure). A wallet that
  // estimates gas only for the outer transaction can pick a limit that is too low for the action inside.
  function verIz(v) {
    try { var L = parseInt(v.slice(66, 130), 16), h = v.slice(130, 130 + L * 2), t = ''; for (var j = 0; j < h.length; j += 2) t += String.fromCharCode(parseInt(h.substr(j, 2), 16)); return t || '?'; } catch (e) { return '?'; }
  }
  function starSafe(ver) { var m = /^(\d+)\.(\d+)/.exec(ver || ''); return !m || Number(m[1]) < 1 || (Number(m[1]) === 1 && Number(m[2]) < 3); }
  var GAS_MAX = 16777216n;   // the most gas one Ethereum transaction may use (EIP-7825)
  // Gas limit for an old Safe: start from the estimate, raise it until execTransaction itself returns true with exactly
  // that limit, then add 25%. Returns null for Safe 1.3.0 and newer (the wallet's own estimate is right there).
  function gasZaStar(ch, safe, from, ex) {
    return rpc(ch, [klic(0, safe, S.version)]).then(function (r) {
      if (napaka(r[0])) throw new Error('could not read the Safe version \u2014 nothing was sent');
      if (!starSafe(verIz(res(r[0])))) return null;
      return rpc(ch, [{ jsonrpc: '2.0', id: 0, method: 'eth_estimateGas', params: [{ from: from, to: safe, data: ex }] }]).then(function (r2) {
        var g = BigInt(res(r2[0]) || '0x30d40'); if (g > GAS_MAX) g = GAS_MAX;
        function poskus() {
          var k = klic(0, safe, ex, from); k.params[0].gas = '0x' + g.toString(16);
          return rpc(ch, [k]).then(function (r3) {
            if (!napaka(r3[0]) && res(r3[0]) && w(res(r3[0]), 0) === 1n) { var m = g * 5n / 4n; return m > GAS_MAX ? GAS_MAX : m; }
            if (g >= GAS_MAX) throw new Error('no gas limit up to ' + GAS_MAX + ' makes the action inside succeed \u2014 nothing was sent');
            g = g * 3n / 2n; if (g > GAS_MAX) g = GAS_MAX;
            return poskus();
          });
        }
        return poskus();
      });
    });
  }
  function zGas(ch, tx) {   // the transaction, with a checked gas limit if the Safe is older than 1.3.0
    return gasZaStar(ch, tx.to, tx.from, tx.data).then(function (g) {
      if (g == null) return tx;
      log('This Safe is older than 1.3.0: suggested gas limit ' + g.toLocaleString('en-US') + ', checked by simulation. Do not lower it in your wallet.', 'ok');
      tx.gas = '0x' + g.toString(16); return tx;
    });
  }

  /* ---------- reading ---------- */
  function preberi() {
    var ch = st.ch, a = st.safe;
    var k = [
      { jsonrpc: '2.0', id: 0, method: 'eth_getCode', params: [a, 'latest'] },
      klic(1, a, S.owners), klic(2, a, S.threshold), klic(3, a, S.nonce), klic(4, a, S.version),
      { jsonrpc: '2.0', id: 5, method: 'eth_getBalance', params: [a, 'latest'] },
      klic(6, HEX, S.day), klic(7, HEX, S.globals), klic(8, HEX, S.count + pa(a))
    ];
    var T = tokZa(ch);
    T.forEach(function (t, i) { k.push(klic(9 + i, t.a, S.bal + pa(a))); });
    return rpc(ch, k).then(function (r) {
      var code = res(r[0]);
      if (!code || code === '0x') throw new Error('This address is not a contract on ' + CH[ch].name + '.');
      var ow = res(r[1]), th = res(r[2]);
      if (!ow || ow.length < 130 || !th) throw new Error('This contract is not a Safe (no getOwners / getThreshold).');
      var n = Number(w(ow, 1)), owners = [];
      for (var i = 0; i < n; i++) owners.push('0x' + ow.slice(2 + 64 * (2 + i) + 24, 2 + 64 * (3 + i)));
      var ver = verIz(res(r[4]));
      var d = {
        owners: owners, threshold: Number(w(th, 0)), nonce: Number(w(res(r[3]), 0)), version: ver,
        native: BigInt(res(r[5]) || '0x0'), dan: w(res(r[6]), 0), ddc: w(res(r[7]), 4), shareRate: w(res(r[7]), 2), nSt: Number(w(res(r[8]), 0)),
        tok: T.map(function (t, i) { return w(res(r[9 + i]), 0); }), tokList: T, stakes: []
      };
      if (!d.nSt) return d;
      var k2 = [];
      for (var s = 0; s < d.nSt; s++) k2.push(klic(s, HEX, S.list + pa(a) + p64(s)));
      return rpc(ch, k2).then(function (r2) {
        r2.forEach(function (x, i) {
          var o = res(x);
          d.stakes.push({ idx: i, id: w(o, 0), hearts: w(o, 1), shares: w(o, 2), locked: w(o, 3), days: w(o, 4), unlocked: w(o, 5) });
        });
        // daily data + simulations (Hedron mint, Communis bonuses) per stake
        var k3 = [], id = 0;
        d.stakes.forEach(function (s) {
          var konec = s.locked + s.days < d.ddc ? s.locked + s.days : d.ddc;
          s.kRange = id; k3.push(klic(id++, HEX, S.range + p64(s.locked) + p64(konec > s.locked ? konec : s.locked)));
          s.kHdrn = id; k3.push(klic(id++, HDRN, S.mintNative + p64(s.idx) + p64(s.id), a));
          s.kComS = id; k3.push(klic(id++, COM, S.mintStart + p64(s.idx) + p64(s.id) + p64(0) + pa(a) + p64(0), a));
          s.kComE = id; k3.push(klic(id++, COM, S.mintEnd + p64(s.idx) + p64(s.id) + pa(a) + p64(0), a));
        });
        return rpc(ch, k3).then(function (r3) {
          d.stakes.forEach(function (s) {
            var rr = res(r3[s.kRange]);
            s.arr = razbij(rr);
            s.yieldNow = vsota(rr, s.shares);
            s.end = koncajZdaj(s, d.dan, s.arr);
            var h = r3[s.kHdrn]; s.hdrn = res(h) ? w(res(h), 0) : null; s.hdrnErr = napaka(h);
            s.comS = !!res(r3[s.kComS]) && !r3[s.kComS].error; s.comE = !!res(r3[s.kComE]) && !r3[s.kComE].error;
          });
          return d;
        });
      });
    });
  }

  /* ---------- display ---------- */
  function dOk() { return !!(st.d && st.d.ch === st.ch && enako(st.d.safe, st.safe)); }   // 2.0.2: data matches the selected Safe and chain
  function jazLastnik() { return st.acc && dOk() && st.d.owners.some(function (o) { return enako(o, st.acc); }); }
  function lahkoPisem() { return jazLastnik() && st.d.threshold === 1 && st.walletCh === CH[st.ch].hex; }

  function risiInfo() {
    var d = st.d, c = CH[st.ch], box = $('sm-info'); box.hidden = false; box.textContent = '';
    box.appendChild(el('div', 'sm-lbl', 'Safe \u00b7 ' + c.name + ' \u00b7 version ' + d.version + ' \u00b7 nonce ' + d.nonce));
    var g = el('div', 'sm-grid');
    function kv(k, v, sub) { var x = el('div'); x.appendChild(el('div', 'sm-k', k)); var vv = el('div', 'sm-v', v); if (sub) vv.appendChild(el('small', null, ' ' + sub)); x.appendChild(vv); g.appendChild(x); }
    kv(c.sym, fmt(d.native, 18, 6));   // 2.0.11: 6 decimals (0.499997 was shown as 0.5)
    d.tokList.forEach(function (t, i) { kv(t.k, fmt(d.tok[i], t.dec, Math.min(6, t.dec))); });
    kv('HEX stakes', String(d.nSt));
    kv('Signatures needed', d.threshold + ' of ' + d.owners.length);
    box.appendChild(g);
    var o = el('div', 'sm-own'); o.appendChild(el('div', 'sm-k', 'Owners'));
    d.owners.forEach(function (x) { o.appendChild(el('div', enako(x, st.acc) ? 'sm-me' : null, checksum(x) + (enako(x, st.acc) ? '  \u2190 connected' : ''))); });
    box.appendChild(o);
    var msg;
    if (d.threshold !== 1 && jazLastnik()) msg = el('div', 'sm-ok', 'This Safe needs ' + d.threshold + ' of ' + d.owners.length + ' signatures. Each action you start here is signed by you (no gas) and becomes a signing request for the other owners; the last one executes it.');
    else if (d.threshold !== 1 && !st.acc) msg = el('div', 'sm-warn', 'This Safe needs ' + d.threshold + ' signatures. Connect an owner wallet to start a signing request, or open one another owner sent you.');
    else if (!st.acc) msg = el('div', 'sm-warn', 'Connect a wallet that is one of the owners above to start or end stakes, mint or send.');
    else if (!jazLastnik()) msg = el('div', 'sm-warn', 'The connected wallet ' + kratko(st.acc) + ' is not an owner of this Safe on ' + c.name + '. Switch to an owner account in your wallet.');
    else if (st.walletCh !== c.hex) msg = el('div', 'sm-warn', 'Your wallet is on another network. Actions will ask it to switch to ' + c.name + '.');
    else msg = el('div', 'sm-ok', 'Connected as owner ' + kratko(st.acc) + ' \u2014 each action is one transaction confirmed in your wallet.');
    box.appendChild(msg);
    if (d.threshold !== 1 && jazLastnik()) {   // 2.0.8: queue requests - choose the nonce of the next signing request
      var kljuc = st.ch + ':' + st.safe.toLowerCase(), izb = st.nonceIzbira && st.nonceIzbira[kljuc];
      if (izb == null || izb < d.nonce) izb = st.pend && st.pend.ch === st.ch && enako(st.pend.safe, st.safe) && st.pend.nonce >= d.nonce ? st.pend.nonce + 1 : d.nonce;
      (st.nonceIzbira = st.nonceIzbira || {})[kljuc] = izb;
      var okv = el('div', 'sm-nonce'), rn = el('label'); rn.style.cssText = 'display:flex;align-items:center;gap:10px;flex-wrap:wrap';   // 2.0.9: easy to see
      rn.appendChild(el('b', null, 'Nonce for your next signing request'));
      var sn = el('select', 'sm-in'); sn.style.cssText = 'flex:0 0 auto;width:auto';
      for (var k = d.nonce; k <= d.nonce + 5; k++) { var op = el('option', null, k === d.nonce ? k + ' (next to execute)' : k + ' (queued after nonce ' + (k - 1) + ')'); op.value = String(k); if (k === izb) op.selected = true; sn.appendChild(op); }
      sn.addEventListener('change', function () { st.nonceIzbira[kljuc] = Number(sn.value); });
      rn.appendChild(sn); okv.appendChild(rn);
      okv.appendChild(el('div', 'sm-stat', 'Choose it here before you start an action. Use the next free nonce to prepare several requests in a row; they can only be executed in nonce order. Using a nonce that another request already has makes the two alternatives: only one of them can be executed.'));
      box.appendChild(okv);
    }
  }

  function kopiraj(b, txt) {   // 2.0.3: copy with a visible confirmation on the button
    if (!b._izv) b._izv = b.textContent;
    function pokazi(t) { b.textContent = t; clearTimeout(b._t); b._t = setTimeout(function () { b.textContent = b._izv; }, 2000); }
    function rocno() {
      var t = el('textarea'); t.value = txt; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
      document.body.appendChild(t); t.select(); var ok = false; try { ok = document.execCommand('copy'); } catch (e) {} document.body.removeChild(t);
      pokazi(ok ? 'Copied \u2713' : 'Press Ctrl+C to copy');
    }
    try { navigator.clipboard.writeText(txt).then(function () { pokazi('Copied \u2713'); }, rocno); } catch (e) { rocno(); }
  }
  function gumb(txt, cls, fn, dis) { var b = el('button', 'sm-btn sm-btn-s' + (cls ? ' ' + cls : ''), txt); b.type = 'button'; b.disabled = !!dis; b.addEventListener('click', fn); return b; }

  function risiStake() {
    var d = st.d, box = $('sm-stakes'); box.hidden = false; box.textContent = '';
    box.appendChild(el('div', 'sm-lbl', 'HEX stakes \u2014 HEX day ' + d.dan + ' (' + datum(d.dan) + ')'));
    if (!d.stakes.length) { box.appendChild(el('div', 'sm-stat', 'No HEX stakes in this Safe on ' + CH[st.ch].name + '.')); return; }
    if (starSafe(d.version)) box.appendChild(el('div', 'sm-warn', 'This Safe is version ' + d.version + ', older than 1.3.0. With such a Safe a transaction can show \u201csuccess\u201d although the action inside failed: the stake then stays open. This page suggests a gas limit that it has checked by simulation \u2014 do not lower it in your wallet. Afterwards check in Activity and in this list that the stake has really ended.'));
    var tw = el('div', 'sm-tw'), t = el('table', 'sm-t'), th = el('tr');
    [['Stake'], ['Principal'], ['Served'], ['Value now'], ['If ended now'], ['HDRN to mint'], ['Actions']].forEach(function (x) { th.appendChild(el('th', x[1] || null, x[0])); });
    var thead = el('thead'); thead.appendChild(th); t.appendChild(thead);
    var tb = el('tbody');
    d.stakes.forEach(function (s) {
      var r = el('tr'), served = Math.max(0, Number(d.dan - s.locked)), dni = Number(s.days), konec = s.locked + s.days;
      var c1 = el('td'); c1.appendChild(el('b', null, '#' + s.id)); c1.appendChild(el('span', 'sm-sub', datum(s.locked) + ' \u2192 ' + datum(konec))); r.appendChild(c1);
      var c2 = el('td', null, fmt(s.hearts, 8) + ' HEX'); c2.appendChild(el('span', 'sm-sub', (Number(s.shares) / 1e12).toFixed(4) + ' T-shares')); r.appendChild(c2);
      var c4 = el('td', null, Math.min(served, dni) + ' / ' + dni + ' d'); var bar = el('div', 'sm-bar'), bi = el('i'); bi.style.width = Math.min(100, served / dni * 100).toFixed(1) + '%'; bar.appendChild(bi); c4.appendChild(bar); r.appendChild(c4);
      r.appendChild(el('td', null, fmt(s.hearts + s.yieldNow, 8) + ' HEX'));
      var e = s.end, c6 = el('td');
      if (e.early) { c6.appendChild(el('span', null, fmt(e.ret, 8) + ' HEX')); c6.appendChild(el('span', 'sm-sub', 'penalty ' + fmt(e.penalty, 8) + ' HEX')); }
      else { c6.appendChild(el('span', null, fmt(e.ret, 8) + ' HEX')); c6.appendChild(el('span', 'sm-sub', e.late ? 'late penalty ' + fmt(e.penalty, 8) : 'no penalty \u2014 due')); }
      r.appendChild(c6);
      r.appendChild(el('td', null, s.hdrn != null ? fmt(s.hdrn, 9, 0) : '\u2014'));
      var c8 = el('td', 'sm-act'), acts = el('div', 'sm-acts'), ok = jazLastnik();
      if (e.early) acts.appendChild(gumb('Emergency end (EES)', 'sm-btn-w', function () { eesPotrdi(s, c8); }, !ok));
      else acts.appendChild(gumb('End stake', 'sm-btn-p', function () { izvedi(HEX, 0n, S.stakeEnd + p64(s.idx) + p64(s.id), 'End stake #' + s.id); }, !ok));
      acts.appendChild(gumb('Mint HDRN', null, function () { izvedi(HDRN, 0n, S.mintNative + p64(s.idx) + p64(s.id), 'Mint HDRN for #' + s.id); }, !ok || !(s.hdrn > 0n)));
      if (s.comS) acts.appendChild(gumb('Mint COM start bonus', null, function () { izvedi(COM, 0n, S.mintStart + p64(s.idx) + p64(s.id) + p64(0) + pa(st.safe) + p64(0), 'Mint COM start bonus for #' + s.id); }, !ok));
      if (s.comE) acts.appendChild(gumb('Mint COM end bonus', null, function () { izvedi(COM, 0n, S.mintEnd + p64(s.idx) + p64(s.id) + pa(st.safe) + p64(0), 'Mint COM end bonus for #' + s.id); }, !ok));
      c8.appendChild(acts); r.appendChild(c8);
      // labels for the phone layout (cells become rows)
      ['Stake', 'Principal', 'Served', 'Value now', 'If ended now', 'HDRN to mint', 'Actions'].forEach(function (l, i) { if (r.children[i]) r.children[i].setAttribute('data-l', l); });
      tb.appendChild(r);
    });
    t.appendChild(tb); tw.appendChild(t); box.appendChild(tw);
    risiBatch(box);
    box.appendChild(el('div', 'sm-stat', 'Value now = principal + yield to date. HDRN and COM buttons appear active only when the contract simulation says the mint would succeed. Communis bonuses follow the Communis rules (start bonus \u2265180 days; end bonus within 37 days after the end date). Mint COM before ending a stake.'));
  }

  function eesPotrdi(s, celica) {
    var stara = celica.querySelector('.sm-ees'); if (stara) { stara.parentNode.removeChild(stara); return; }
    var e = s.end, box = el('div', 'sm-ees');
    box.appendChild(el('div', null, 'Ending #' + s.id + ' early, ' + e.served + ' of ' + Number(s.days) + ' days served:'));
    var b = el('div'); b.appendChild(document.createTextNode('You receive about ')); b.appendChild(el('b', null, fmt(e.ret, 8) + ' HEX')); b.appendChild(document.createTextNode(' \u2014 HEX keeps a penalty of ')); b.appendChild(el('b', null, fmt(e.penalty, 8) + ' HEX')); b.appendChild(document.createTextNode('.')); box.appendChild(b);
    box.appendChild(el('div', null, 'If you wait until ' + datum(s.locked + s.days) + ', there is no penalty. The amount above uses the HEX data stored up to now; the contract updates it to the exact day when the stake ends.'));
    var row = el('div', 'sm-acts'); row.style.marginTop = '8px';
    row.appendChild(gumb('Confirm emergency end', 'sm-btn-w', function () { izvedi(HEX, 0n, S.stakeEnd + p64(s.idx) + p64(s.id), 'Emergency end #' + s.id); }));
    row.appendChild(gumb('Cancel', null, function () { box.parentNode.removeChild(box); }));
    box.appendChild(row); celica.appendChild(box);
  }

  function risiStart() {
    var d = st.d, box = $('sm-start'); box.hidden = false; box.textContent = '';
    var bal = d.tok[0];
    box.appendChild(el('div', 'sm-lbl', 'Start a HEX stake from the Safe'));
    var row = el('div', 'sm-row');
    var amt = el('input', 'sm-in sm-sm'); amt.placeholder = 'HEX amount'; amt.inputMode = 'decimal';
    var max = gumb('Max', null, function () { amt.value = (Number(bal) / 1e8).toString(); prikazi(); });
    var dni = el('input', 'sm-in sm-sm'); dni.placeholder = 'Days (1-5555)'; dni.inputMode = 'numeric';
    var info = el('div', 'sm-stat');
    var ok = jazLastnik();
    function preveri() {
      var h = vNajmanjse(amt.value, 8), t = String(dni.value).trim(), n = Number(t);
      if (h == null || h <= 0n) return { e: 'Enter a HEX amount.' };
      if (h > bal) return { e: 'Amount is larger than the HEX in the Safe (' + fmt(bal, 8) + ').' };
      if (!/^\d+$/.test(t) || n < 1 || n > 5555) return { e: 'Days must be a whole number from 1 to 5555.' };
      return { h: h, n: n };
    }
    function prikazi() {
      var v = preveri(); info.textContent = '';
      if (v.e) { if (amt.value || dni.value) info.textContent = v.e; return; }
      // HEX _stakeStartBonusHearts: LPB = 1820, max 3640 extra days; BPB = 1.5e17 hearts, capped at 150M HEX
      var ld = BigInt(Math.min(v.n - 1, 3640)), cap = v.h < 15000000000000000n ? v.h : 15000000000000000n;
      var bonus = v.h * ld / 1820n + v.h * cap / 150000000000000000n;
      var shares = d.shareRate > 0n ? (v.h + bonus) * 100000n / d.shareRate : 0n;
      var konec = d.dan + 1n + BigInt(v.n);
      info.appendChild(document.createTextNode('Locks ' + fmt(v.h, 8) + ' HEX for ' + v.n + ' days, until about ' + datum(konec) + '. About '));
      info.appendChild(el('b', null, (Number(shares) / 1e12).toFixed(4) + ' T-shares'));
      info.appendChild(document.createTextNode(' (bonus ' + (Number(bonus * 10000n / v.h) / 100).toFixed(2) + ' %). Ending it before that date costs a penalty. ' +
        (v.n >= 180 ? 'With 180+ days it can also mint a Communis start bonus.' : 'A Communis start bonus needs 180 days or more.')));
    }
    amt.addEventListener('input', prikazi); dni.addEventListener('input', prikazi);
    var go = gumb('Start stake', 'sm-btn-p', function () {
      var v = preveri(); if (v.e) { stat(v.e, true); return; }
      izvedi(HEX, 0n, S.stakeStart + p64(v.h) + p64(v.n), 'Start stake: ' + fmt(v.h, 8) + ' HEX for ' + v.n + ' days');
    }, !ok || !(bal > 0n));
    row.appendChild(amt); row.appendChild(max); row.appendChild(dni); row.appendChild(go);
    box.appendChild(row); box.appendChild(info);
    box.appendChild(el('div', 'sm-stat', 'Uses the HEX already in the Safe; no token approval is needed. The new stake belongs to the Safe, so you end it here later. The transaction is simulated first and sent only after you confirm it in your wallet.'));
  }

  function risiSend() {
    var d = st.d, c = CH[st.ch], box = $('sm-send'); box.hidden = false; box.textContent = '';
    box.appendChild(el('div', 'sm-lbl', 'Send from the Safe'));
    var row = el('div', 'sm-row');
    var sel = el('select', 'sm-in');
    var opts = [{ k: c.sym, dec: 18, bal: d.native, a: null }].concat(d.tokList.map(function (t, i) { return { k: t.k, dec: t.dec, bal: d.tok[i], a: t.a }; }));
    opts.forEach(function (o, i) { var op = el('option', null, o.k + ' \u2014 ' + fmt(o.bal, o.dec)); op.value = i; sel.appendChild(op); });
    var to = el('input', 'sm-in'); to.placeholder = 'Recipient 0x\u2026'; to.spellcheck = false; if (st.acc) to.value = st.acc;
    var amt = el('input', 'sm-in sm-sm'); amt.placeholder = 'Amount'; amt.inputMode = 'decimal';
    // 2.1.0: what was typed stays when the card is redrawn (account switch, refresh); an untouched recipient follows the wallet
    st.sendVnos = st.sendVnos || {}; var kv0 = (st.ch + '|' + st.safe).toLowerCase(), sv = st.sendVnos[kv0];
    if (sv) { if (sv.sel != null && opts[sv.sel]) sel.value = String(sv.sel); if (sv.to != null) to.value = sv.to; amt.value = sv.amt || ''; }
    function shrani(ime) { return function () { var x = st.sendVnos[kv0] = st.sendVnos[kv0] || {}; if (ime === 'to') x.to = to.value; else if (ime === 'amt') x.amt = amt.value; else x.sel = sel.value; }; }
    to.addEventListener('input', shrani('to')); amt.addEventListener('input', shrani('amt')); sel.addEventListener('change', shrani('sel'));
    var max = gumb('Max', null, function () { var o = opts[sel.value]; amt.value = tocnoGolo(o.bal, o.dec); shrani('amt')(); });   // 2.0.10: exact balance
    var send = gumb('Send', 'sm-btn-p', function () {
      var o = opts[sel.value];
      if (!jeNaslov(to.value.trim())) { stat('Recipient is not a valid address.', true); return; }
      if (enako(to.value.trim(), st.safe)) { stat('The recipient is this Safe itself \u2014 nothing would move. Enter another address.', true); return; }   // 2.0.10
      var ed = prevecDec(amt.value, o.dec); if (ed) { stat(ed, true); return; }
      var v = vNajmanjse(amt.value, o.dec); if (v == null || v <= 0n) { stat('Enter an amount.', true); return; }
      if (v > o.bal) { stat('Amount is larger than the Safe balance.', true); return; }
      var rcp = to.value.trim();
      if (o.a) izvedi(o.a, 0n, S.transfer + pa(rcp) + p64(v), 'Send ' + amt.value + ' ' + o.k + ' to ' + kratko(rcp));
      else izvedi(rcp, v, '0x', 'Send ' + amt.value + ' ' + o.k + ' to ' + kratko(rcp));
    }, !jazLastnik());
    row.appendChild(sel); row.appendChild(to); row.appendChild(amt); row.appendChild(max); row.appendChild(send);
    box.appendChild(row);
    var prazen = opts.every(function (o) { return !(o.bal > 0n); });
    if (prazen) { send.disabled = true; max.disabled = true; box.appendChild(el('div', 'sm-warn', 'The Safe has nothing to send on ' + c.name + ' yet. Deposit first (see "Deposit to the Safe" above).')); }
    box.appendChild(el('div', 'sm-stat', 'The recipient defaults to your connected wallet. Double-check it: a transfer cannot be undone. The gas is paid by your connected wallet, not by the Safe, so Max sends the whole balance.'));
  }
  function prevecDec(s, dec) {   // 2.0.10: refuse more decimals than the asset has (no silent cut)
    var t = String(s || '').trim().replace(',', '.'), m = t.split('.')[1];
    return m && m.length > dec ? 'Too many decimals: this asset has at most ' + dec + '.' : null;
  }
  function tocnoGolo(v, dec) { return tocno(v, dec).replace(/,/g, ''); }   // exact, without thousands separators (for input fields)
  var BURN = ['0x000000000000000000000000000000000000dead', '0xdead000000000000000042069420694206942069'];
  function jeBurn(a) { return BURN.indexOf(String(a || '').toLowerCase()) >= 0; }
  function vNajmanjse(s, dec) {
    s = String(s || '').trim().replace(',', '.'); if (!/^\d*\.?\d*$/.test(s) || s === '' || s === '.') return null;
    var p = s.split('.'), f = (p[1] || '').slice(0, dec).padEnd(dec, '0');
    return BigInt(p[0] || '0') * (10n ** BigInt(dec)) + BigInt(f || '0');
  }

  /* ---------- 1.6.2: deposit to the Safe ---------- */
  // Shows the Safe address to copy and lets the connected wallet send the native coin or a token straight to the
  // Safe (a plain transfer; Safe 1.3.0 accepts native coins). Simulated first, then confirmed in the wallet.
  function risiDeposit() {
    var d = st.d, c = CH[st.ch], box = $('sm-deposit'), a = checksum(st.safe);
    box.hidden = false; box.textContent = '';
    box.appendChild(el('div', 'sm-lbl', 'Deposit to the Safe \u2014 ' + c.name));
    var r1 = el('div', 'sm-row');
    var ai = el('input', 'sm-in'); ai.readOnly = true; ai.value = a; ai.spellcheck = false;
    var cp = gumb('Copy', null, function () { kopiraj(cp, a); });
    r1.appendChild(ai); r1.appendChild(cp); box.appendChild(r1);
    box.appendChild(el('div', 'sm-stat', 'Send ' + c.sym + ', HEX or tokens to this address on ' + c.name + ' only. The same address on another chain may be a different Safe, or no Safe at all.'));
    var r2 = el('div', 'sm-row'); r2.style.marginTop = '10px';
    var sel = el('select', 'sm-in');
    var opts = [{ k: c.sym, dec: 18, a: null, bal: null }].concat(d.tokList.map(function (t) { return { k: t.k, dec: t.dec, a: t.a, bal: null }; }));
    function napolni() { sel.textContent = ''; opts.forEach(function (o, i) { var op = el('option', null, o.k + (o.bal == null ? '' : ' \u2014 you have ' + fmt(o.bal, o.dec))); op.value = i; sel.appendChild(op); }); }
    napolni();
    var amt = el('input', 'sm-in sm-sm'); amt.placeholder = 'Amount'; amt.inputMode = 'decimal';
    var max = gumb('Max', null, function () {
      var o = opts[sel.value]; if (o.bal == null) return;
      if (o.a) { amt.value = (Number(o.bal) / Math.pow(10, o.dec)).toString(); return; }
      // gas reserve from the base fee (eth_gasPrice on the testnet RPC reports a bogus priority fee)
      rpc(st.ch, [{ jsonrpc: '2.0', id: 0, method: 'eth_getBlockByNumber', params: ['latest', false] }]).then(function (r) {
        var bl = res(r[0]) || {}, gp = BigInt(bl.baseFeePerGas || '0x0') * 2n + 2000000000n, v = o.bal - gp * 200000n;   // leave gas for this and a few more transactions
        amt.value = v > 0n ? (Number(v / 1000000000000n) / 1e6).toString() : '0';   // 2.0.7: at most 6 decimals, rounded down
      });
    }, !st.acc);
    var go = gumb('Deposit', 'sm-btn-p', polog, !st.acc);
    r2.appendChild(sel); r2.appendChild(amt); r2.appendChild(max); r2.appendChild(go); box.appendChild(r2);
    box.appendChild(el('div', 'sm-stat', st.acc ? 'From your connected wallet ' + kratko(st.acc) + '. Anyone can deposit; only the owners can send it out again.' : 'Connect your wallet (top right) to deposit from it, or send to the address above from any wallet.'));
    if (st.acc) {
      var k = [{ jsonrpc: '2.0', id: 0, method: 'eth_getBalance', params: [st.acc, 'latest'] }];
      d.tokList.forEach(function (t, i) { k.push(klic(i + 1, t.a, S.bal + pa(st.acc))); });
      rpc(st.ch, k).then(function (r) { opts[0].bal = BigInt(res(r[0]) || '0x0'); d.tokList.forEach(function (t, i) { opts[i + 1].bal = w(res(r[i + 1]), 0); }); var v = sel.value; napolni(); sel.value = v; }, function () {});
    }
    function polog() {
      if (st.busy) return; if (!st.acc) { povezi(); return; }
      var o = opts[sel.value], ed = prevecDec(amt.value, o.dec); if (ed) { stat(ed, true); return; }   // 2.0.10
      var v = vNajmanjse(amt.value, o.dec);
      if (v == null || v <= 0n) { stat('Enter an amount to deposit.', true); return; }
      if (o.bal != null && v > o.bal) { stat('Amount is larger than your wallet balance.', true); return; }
      var safe = st.safe, ch = st.ch, opis = 'Deposit ' + amt.value + ' ' + o.k + ' to the Safe ' + kratko(safe);
      var tx = o.a ? { from: st.acc, to: o.a, data: S.transfer + pa(safe) + p64(v), value: '0x0' } : { from: st.acc, to: safe, data: '0x', value: '0x' + v.toString(16) };
      st.busy = true; log(opis + ': simulating\u2026');
      var stanjeKlic = function (id) { return o.a ? klic(id, o.a, S.bal + pa(safe)) : { jsonrpc: '2.0', id: id, method: 'eth_getBalance', params: [safe, 'latest'] }; }, b0 = null;
      var preveri = function () { return b0 == null ? Promise.resolve(false) : rpc(ch, [stanjeKlic(0)]).then(function (r) { var x = res(r[0]); return x != null && x !== '0x' && BigInt(x) >= b0 + v; }); };
      rpc(ch, [{ jsonrpc: '2.0', id: 0, method: 'eth_call', params: [tx, 'latest'] }, stanjeKlic(1)]).then(function (r) {
        var e = napaka(r[0]); var bx = res(r[1]); b0 = bx != null && bx !== '0x' ? BigInt(bx) : null;
        if (e || res(r[0]) == null) throw new Error('simulation failed \u2014 nothing was sent (' + (e || 'no result') + ')');
        if (o.a && res(r[0]) !== '0x' && w(res(r[0]), 0) !== 1n) throw new Error('simulation failed \u2014 the token transfer returned false');
        log(opis + ': simulation OK, confirm in your wallet', 'ok');
        return verigaZa(ch);
      }).then(function () { return poslji(ch, tx); })
        .then(function (hash) {
          log(opis + ': sent ' + kratko(hash), 'ok', c.tx + hash);
          return cakajNa(ch, hash, preveri).then(function (rc) {
            var ok = rc && rc.status === '0x1';
            log(opis + (ok ? (rc.zamenjana ? ': confirmed (the Safe balance went up; your wallet may have replaced or sped up the transaction)' : ': confirmed') : !rc ? NEPOTRJENO : ': FAILED on chain'), ok ? 'ok' : !rc ? 'wait' : 'err', c.tx + hash);
            if (st.safe === safe && st.ch === ch) nalozi();
          });
        }).catch(function (e) { log(opis + ': ' + (e && (e.message || e.code) || e), 'err'); })
        .then(function () { st.busy = false; });
    }
  }


  /* ---------- 2.0.0: Safes that need several signatures - no server ---------- */
  // Owner A builds the action as usual; instead of sending, A signs the Safe transaction (EIP-712, no gas) and gets a
  // "signing request" (text or a link whose data sits after "#", which browsers never send to a server). Owner B opens
  // it, sees in plain words what it does (decoded from the data itself), and signs too - or, if B's signature is the
  // last one needed, executes it directly. Every signature is checked on chain (ecrecover precompile) against the
  // owners, and the final transaction is simulated before it is sent.
  var MS = { getHash: '0xd8d11f78', ecrec: '0x0000000000000000000000000000000000000001' };
  function b64u(s) { return btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function odB64u(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return decodeURIComponent(escape(atob(s))); }
  function zapakiraj(p) { return 'SMTX1.' + b64u(JSON.stringify({ ch: p.ch, safe: p.safe, to: p.to, value: String(p.value), data: p.data, op: p.op, nonce: p.nonce, sigs: p.sigs })); }
  function odpakiraj(t) {
    t = String(t || '').trim(); var i = t.lastIndexOf('SMTX1.'); if (i < 0) throw new Error('this is not a Safe Manager signing request');   // 2.0.10: lastIndexOf tolerates a doubled prefix
    var o; try { o = JSON.parse(odB64u(t.slice(i + 6).replace(/[^A-Za-z0-9\-_]/g, ''))); } catch (e) { throw new Error('the signing request is damaged or incomplete \u2014 copy it again from the other owner'); }
    if (!o || typeof o !== 'object' || !Object.prototype.hasOwnProperty.call(CH, o.ch) || !jeNaslov(o.safe) || !jeNaslov(o.to) || typeof o.data !== 'string' || o.data.length > 400002 || !/^0x([0-9a-fA-F]{2})*$/.test(o.data) || !(o.op === 0 || o.op === 1) || !/^\d{1,78}$/.test(String(o.value)) || !Number.isSafeInteger(o.nonce) || o.nonce < 0) throw new Error('the signing request is damaged');
    o.value = BigInt(o.value); o.sigs = (Array.isArray(o.sigs) ? o.sigs.slice(0, 50) : []).filter(function (x) { return x && jeNaslov(x.o) && /^0x[0-9a-fA-F]{130}$/.test(x.s); });
    return o;
  }
  // 2.1.9: the EIP-712 domain of a Safe older than 1.3.0 has no chainId (brezCh = true)
  function tipski(p, brezCh) {
    var polja = [{ name: 'verifyingContract', type: 'address' }], dom = { verifyingContract: checksum(p.safe) };
    if (!brezCh) { polja.unshift({ name: 'chainId', type: 'uint256' }); dom = { chainId: CH[p.ch].id, verifyingContract: checksum(p.safe) }; }
    return { types: { EIP712Domain: polja,
      SafeTx: [{ name: 'to', type: 'address' }, { name: 'value', type: 'uint256' }, { name: 'data', type: 'bytes' }, { name: 'operation', type: 'uint8' }, { name: 'safeTxGas', type: 'uint256' }, { name: 'baseGas', type: 'uint256' }, { name: 'gasPrice', type: 'uint256' }, { name: 'gasToken', type: 'address' }, { name: 'refundReceiver', type: 'address' }, { name: 'nonce', type: 'uint256' }] },
      primaryType: 'SafeTx', domain: dom,
      message: { to: checksum(p.to), value: String(p.value), data: p.data, operation: p.op, safeTxGas: '0', baseGas: '0', gasPrice: '0', gasToken: ZERO, refundReceiver: ZERO, nonce: String(p.nonce) } };
  }
  function hashKlic(id, p) {
    var body = p.data.slice(2), pad = body + '0'.repeat((64 - (body.length % 64)) % 64);
    return klic(id, p.safe, MS.getHash + pa(p.to) + p64(p.value) + p64(320) + p64(p.op) + p64(0) + p64(0) + p64(0) + pa(ZERO) + pa(ZERO) + p64(p.nonce) + p64(body.length / 2) + pad);
  }
  // 2.1.9: the same hash computed on this page: keccak(0x1901, domain separator, SafeTx struct hash)
  var TH = { sCh: '47e79534a245952e8b16893a336b85a3d9ea9fa8c573f3d803afb92a79469218', brezCh: '035aff83d86937d35b32e04f0ddc6ff469290eef2f1b692d8a815c89404d4749', safeTx: 'bb8310d486368db6bd6f849402fdd73ad53d316b5a4b2644ad6efe0f941286d8' };
  function hashTukaj(p, brezCh) {
    var dom = keccak256(hb(brezCh ? TH.brezCh + pa(p.safe) : TH.sCh + p64(CH[p.ch].id) + pa(p.safe)));
    var tx = keccak256(hb(TH.safeTx + pa(p.to) + p64(p.value) + keccak256(hb(p.data.slice(2))) + p64(p.op) + p64(0) + p64(0) + p64(0) + pa(ZERO) + pa(ZERO) + p64(p.nonce)));
    return '0x' + keccak256(hb('1901' + dom + tx));
  }
  // which domain this Safe uses: false = with chainId (1.3.0 and newer), true = without (1.0.0 - 1.2.0), null = neither
  function brezVerige(p, hash) { return enako(hash, hashTukaj(p, false)) ? false : enako(hash, hashTukaj(p, true)) ? true : null; }
  var STAR_PODPIS = 'This Safe is older than 1.3.0, so its signatures do not name the chain. If a Safe with the same address and owners also exists on another chain (for example on both Ethereum and PulseChain), anyone who has the signatures can execute the same transaction there too, once that Safe reaches the same nonce. Check the Safe on the other chain before you sign.';
  function ecKlic(id, hash, sig) {   // ecrecover(hash, v, r, s) through the precompile
    var s = sig.slice(2); return klic(id, MS.ecrec, hash + p64(parseInt(s.slice(128, 130), 16)) + s.slice(0, 64) + s.slice(64, 128));
  }
  function execSig(p, sigs) {   // execTransaction with the given signature bytes
    var body = p.data.slice(2), len = body.length / 2, pad = body + '0'.repeat((64 - (body.length % 64)) % 64), sg = sigs.slice(2);
    var sgPad = sg + '0'.repeat((64 - (sg.length % 64)) % 64), dataOff = 320, sigOff = dataOff + 32 + pad.length / 2;
    return S.exec + pa(p.to) + p64(p.value) + p64(dataOff) + p64(p.op) + p64(0) + p64(0) + p64(0) + pa(ZERO) + pa(ZERO) + p64(sigOff) + p64(len) + pad + p64(sg.length / 2) + sgPad;
  }
  function povezava(koda) { return location.origin + location.pathname + '#sign=' + koda.slice(6); }
  function zacniPodpis(to, value, data, opis, op) {
    if (st.busy) return; if (!st.acc) { povezi(); return; }
    if (!jazLastnik()) { stat('The connected wallet is not an owner of this Safe on ' + CH[st.ch].name + '.', true); return; }
    var nz = st.nonceIzbira && st.nonceIzbira[st.ch + ':' + st.safe.toLowerCase()];   // 2.0.8: chosen nonce (queue)
    var p = { ch: st.ch, safe: st.safe.toLowerCase(), to: to.toLowerCase(), value: BigInt(value || 0), data: data || '0x', op: op || 0, nonce: nz != null && nz >= st.d.nonce ? nz : st.d.nonce, sigs: [] };
    st.busy = true; log(opis + ': checking\u2026');
    var pre = op ? Promise.resolve() : rpc(p.ch, [klic(0, to, p.data, p.safe)]).then(function (r) { var e = napaka(r[0]); if (e) throw new Error('the action would fail \u2014 nothing was signed (' + e + ')'); });
    pre.then(function () { return verigaZa(p.ch); })
      .then(function () { log(opis + ': sign it in your wallet (no gas, nothing is sent)', 'ok'); return podpisiP(p); })
      .then(function () { st.pend = p; hraniZahtevo(p); if (st.nonceIzbira) st.nonceIzbira[p.ch + ':' + p.safe] = p.nonce + 1; if (dOk()) risiInfo(); log('Signed: ' + opisi(p.ch, p.to, p.value, p.data, p.op) + ' (nonce ' + p.nonce + ') \u2014 Safe ' + kratko(p.safe) + ' \u2014 pass the signing request to the other owners', 'ok'); /* 2.0.11: same form as later signatures */ risiPend(); try { $('sm-pend').scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {} })
      .catch(function (e) { log(opis + ': ' + (e && (e.message || e.code) || e), 'err'); })
      .then(function () { st.busy = false; });
  }
  function podpisiP(p) {   // ask the wallet for an EIP-712 signature and check who signed it
    var hash;
    return rpc(p.ch, [hashKlic(0, p)]).then(function (r) {
      hash = res(r[0]); if (!hash || hash.length !== 66) throw new Error('could not compute the Safe transaction hash');
      var brezCh = brezVerige(p, hash);   // 2.1.9: sign only what this page can recompute
      if (brezCh === null) throw new Error('the transaction hash from this Safe does not match the one computed on this page (a Safe older than 1.0.0, a modified contract, or a wrong RPC answer) \u2014 nothing was signed');
      return eth().request({ method: 'eth_signTypedData_v4', params: [st.acc, JSON.stringify(tipski(p, brezCh))] });
    }).then(function (sig) {
      sig = String(sig || ''); if (!/^0x[0-9a-fA-F]{130}$/.test(sig)) throw new Error('the wallet returned no valid signature');
      var v = parseInt(sig.slice(130), 16); if (v < 27) sig = sig.slice(0, 130) + (v + 27).toString(16);
      return rpc(p.ch, [ecKlic(0, hash, sig)]).then(function (r) {
        var who = naslovIz(res(r[0]) || '');
        if (!enako(who, st.acc)) throw new Error('the signature is not from ' + kratko(st.acc) + ' \u2014 not saved');
        p.sigs = p.sigs.filter(function (x) { return !enako(x.o, st.acc); }).concat([{ o: st.acc.toLowerCase(), s: sig }]);
      });
    });
  }
  function odpriZahtevo(t) {
    var p; try { p = odpakiraj(t); } catch (e) { stat(e.message || String(e), true); return; }
    st.pend = p; hraniZahtevo(p); st.ch = p.ch; st.verRocno = true;
    [].slice.call(document.querySelectorAll('.sm-ch[data-ch]')).forEach(function (x) { x.classList.toggle('on', x.getAttribute('data-ch') === p.ch); });
    $('sm-addr').value = checksum(p.safe); nalozi();
  }
  function tocno(v, dec) {   // exact amount, no rounding (2.0.2)
    v = BigInt(v); var s = v.toString().padStart(dec + 1, '0'), cel = s.slice(0, s.length - dec), dr = s.slice(s.length - dec).replace(/0+$/, '');
    return cel.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (dr ? '.' + dr : '');
  }
  // 2.0.10: requests opened or signed in this tab stay listed (memory only, nothing is stored in the browser), so signing
  // another request - for example a second owner in the same wallet - does not make the previous one disappear
  st.zahteve = []; st.znani = {};   // 2.0.11: last known Safe nonce per chain|Safe, to mark executed requests
  function kljucZ(x) { return [x.ch, x.safe, x.nonce, x.to, String(x.value), x.data, x.op].join('|').toLowerCase(); }
  function hraniZahtevo(x) {
    var k = kljucZ(x), z = st.zahteve.filter(function (y) { return kljucZ(y) === k; })[0];
    if (!z) { z = { ch: x.ch, safe: x.safe, to: x.to, value: x.value, data: x.data, op: x.op, nonce: x.nonce, sigs: [] }; st.zahteve.unshift(z); if (st.zahteve.length > 20) st.zahteve.pop(); }
    (x.sigs || []).forEach(function (g) { if (!z.sigs.some(function (h) { return enako(h.o, g.o); })) z.sigs.push({ o: g.o, s: g.s }); });
  }
  function seznamZahtev(box, p) {
    var ostale = st.zahteve.filter(function (x) { return !p || kljucZ(x) !== kljucZ(p); });
    if (!ostale.length) return;
    var w = el('div'); w.style.marginTop = '12px'; w.appendChild(el('div', 'sm-k', 'Other requests in this tab (kept only until you close or reload the page)'));
    ostale.forEach(function (x) {
      var r = el('div', 'sm-row'); r.style.marginTop = '6px'; r.style.alignItems = 'center';
      var cn = st.znani[(x.ch + '|' + x.safe).toLowerCase()];
      if (st.d && st.ch === x.ch && enako(st.safe, x.safe)) cn = Math.max(cn == null ? 0 : cn, st.d.nonce);
      var used = cn != null && Number(x.nonce) < cn;
      r.appendChild(el('span', 'sm-stat', (used ? 'USED \u2014 ' : '') + CH[x.ch].name + ' \u00b7 Safe ' + kratko(x.safe) + ' \u00b7 nonce ' + x.nonce + ' \u00b7 ' + opisi(x.ch, x.to, x.value, x.data, x.op) + (used ? ' \u00b7 executed or replaced' : ' \u00b7 ' + x.sigs.length + (x.sigs.length === 1 ? ' signature' : ' signatures'))));
      r.appendChild(gumb('Open', null, function () { odpriZahtevo(zapakiraj(x)); })); w.appendChild(r);
    });
    box.appendChild(w);
  }
  function risiPend() {
    var box = $('sm-pend'), p = st.pend; box.hidden = false; box.textContent = '';
    box.appendChild(el('div', 'sm-lbl', 'Signing request \u2014 Safe transactions that need several signatures'));
    if (!p) {
      box.appendChild(el('div', 'sm-stat', 'Got a signing request from another owner? Paste it here (or open the link they sent).'));
      if (dOk() && st.d.threshold > 1 && starSafe(st.d.version)) box.appendChild(el('div', 'sm-warn', STAR_PODPIS));   // 2.1.9: before the first signature
      var r0 = el('div', 'sm-row'), ta = el('input', 'sm-in'); ta.placeholder = 'SMTX1.\u2026'; ta.spellcheck = false;
      r0.appendChild(ta); r0.appendChild(gumb('Open', 'sm-btn-p', function () { odpriZahtevo(ta.value); })); box.appendChild(r0); seznamZahtev(box, null); return;
    }
    var c = CH[p.ch], d = st.d, ok = d && enako(d.safe, p.safe) && d.ch === p.ch && enako(st.safe, p.safe) && st.ch === p.ch;
    var g = el('div', 'sm-pg');
    function vr(k, v, cls) { var x = el('div', 'sm-prow'); x.appendChild(el('span', 'sm-k', k)); x.appendChild(el('span', cls || null, v)); g.appendChild(x); return x; }
    // 2.0.2: besides the plain-words line, show exactly what is signed: full target, exact value, operation, data
    var tuj = p.op === 1 && !enako(p.to, MULTI.callOnly), sel = p.data.slice(0, 10).toLowerCase(), pod = null;
    if (sel === '0x8d80ff0a') { try { pod = razberiMulti(p.data); } catch (e) { pod = null; } }
    var nepopoln = sel === '0x8d80ff0a' && (!pod || pod.vseh > pod.length);
    vr('Chain', c.name); vr('Safe', checksum(p.safe));
    vr('What', opisi(p.ch, p.to, p.value, p.data, p.op), tuj ? 'sm-bees' : 'sm-pwhat');
    vr('To', checksum(p.to)); vr('Value', tocno(p.value, 18) + ' ' + c.sym);
    vr('Operation', p.op === 1 ? 'DELEGATECALL \u26a0' : 'CALL', p.op === 1 ? 'sm-bees' : null);
    var dr = vr('Data', ((p.data.length - 2) / 2) + ' bytes' + (p.data === '0x' ? '' : ' \u00b7 function ' + sel));
    if (p.data !== '0x') { var raw = el('details'), sm = el('summary', null, 'show raw data'), rt = el('textarea', 'sm-in sm-code'); rt.readOnly = true; rt.value = p.data; raw.appendChild(sm); raw.appendChild(rt); dr.appendChild(raw); }
    box.appendChild(g);
    var stv = el('div', 'sm-stat'); box.appendChild(stv);
    if (!ok) {
      if ((dOk() || st.pendErr) && !(st.ch === p.ch && enako(st.safe, p.safe))) {   // another Safe or chain is selected now
        stv.textContent = 'This request is for ' + checksum(p.safe) + ' on ' + c.name + ', not for the Safe shown below.'; stv.className = 'sm-stat err';
        var ra = el('div', 'sm-acts'); ra.style.marginTop = '6px';
        ra.appendChild(gumb('Open its Safe', 'sm-btn-p', function () { odpri(checksum(p.safe), p.ch); }));
        ra.appendChild(gumb('Close', null, function () { st.pend = null; risiPend(); })); box.appendChild(ra);
      } else { stv.textContent = st.pendErr ? 'Could not load the Safe: ' + st.pendErr : 'Loading the Safe\u2026'; if (st.pendErr) stv.className = 'sm-stat err'; }
      return;
    }
    var potrdi = null;
    if (tuj) {   // 2.0.2: DELEGATECALL to anything but MultiSendCallOnly needs an explicit confirmation
      potrdi = el('label', 'sm-stat err'); var chk = el('input'); chk.type = 'checkbox'; potrdi.appendChild(chk);
      potrdi.appendChild(document.createTextNode(' I understand: DELEGATECALL lets ' + checksum(p.to) + ' run its own code as this Safe, with full control over everything the Safe holds and over its owners. Only continue if you know this contract.'));
      box.appendChild(potrdi); potrdi.chk = chk;
    }
    if (nepopoln) box.appendChild(el('div', 'sm-warn', 'This batch could not be shown completely (more than 50 actions, or damaged data), so Safe Manager will not sign or execute it.'));
    var lst = el('div'); box.appendChild(lst);
    var act = el('div', 'sm-acts'); act.style.marginTop = '8px'; box.appendChild(act);
    var izhod = el('div'); box.appendChild(izhod);
    function drugaZahteva() {   // 2.0.7: another request can be pasted while one is open
      var r4 = el('div', 'sm-row'); r4.style.marginTop = '8px'; var ta2 = el('input', 'sm-in'); ta2.placeholder = 'Paste another signing request (SMTX1.\u2026)'; ta2.spellcheck = false;
      r4.appendChild(ta2); r4.appendChild(gumb('Open', null, function () { odpriZahtevo(ta2.value); })); izhod.appendChild(r4);
    }
    rpc(p.ch, [hashKlic(0, p)]).then(function (r) {
      var hash = res(r[0]); if (!hash) throw new Error('could not compute the transaction hash');
      return (p.sigs.length ? rpc(p.ch, p.sigs.map(function (x, i) { return ecKlic(i, hash, x.s); })) : Promise.resolve([])).then(function (r2) {
        if (st.pend !== p) return;
        // 2.0.2: drop a signature from the request only when ecrecover answered with another address;
        // count each owner once; a missing RPC answer keeps the signature but does not count it
        var veljavni = [], videni = {}, neujem = [], tuji = [], dvojni = [];
        p.sigs = p.sigs.filter(function (x, i) { var rr = res(r2[i]); if (!rr) return true; var who = naslovIz(rr); if (!enako(who, x.o)) { neujem.push(x.o); return false; }
          if (!d.owners.some(function (o) { return enako(o, who); })) tuji.push(who);
          else if (videni[who.toLowerCase()]) dvojni.push(who); else { videni[who.toLowerCase()] = 1; veljavni.push(x); } return true; });
        var dvojniki = {}; p.sigs = p.sigs.filter(function (x) { var k = x.o.toLowerCase(); if (dvojniki[k]) return false; dvojniki[k] = 1; return true; });
        p.ok = veljavni;
        var T = d.threshold, n = veljavni.length, jaz = jazLastnik(), podpisal = jaz && veljavni.some(function (x) { return enako(x.o, st.acc); });
        var nn = Number(p.nonce), cn = d.nonce; st.znani[(p.ch + '|' + p.safe).toLowerCase()] = cn;
        stv.textContent = 'Nonce ' + nn + (nn === cn ? ' (next to execute)' : nn < cn ? ' \u2014 ALREADY USED: this request was executed or replaced and can no longer be executed' : ' \u2014 waits until nonce ' + cn + ' is executed first') + ' \u00b7 hash ' + hash.slice(0, 10) + '\u2026' + hash.slice(-6);
        stv.className = 'sm-stat' + (nn !== cn ? ' err' : '');
        if (nn < cn) {   // 2.0.7: a used nonce can never be executed - show only that, and Close
          var rz = el('div', 'sm-acts'); rz.style.marginTop = '8px'; rz.appendChild(gumb('Close', null, function () { st.pend = null; risiPend(); })); izhod.appendChild(rz);
          izhod.appendChild(el('div', 'sm-stat', 'Nothing to sign or execute here. Check the History card below to see what was executed with nonce ' + nn + '.'));
          drugaZahteva(); seznamZahtev(izhod, p); return;
        }
        var bv = brezVerige(p, hash);   // 2.1.9
        if (bv === true) lst.appendChild(el('div', 'sm-warn', STAR_PODPIS));
        if (bv === null) lst.appendChild(el('div', 'sm-warn', 'The transaction hash from this Safe does not match the one computed on this page, so it cannot be signed here.'));
        lst.appendChild(el('div', 'sm-k', 'Signatures: ' + n + ' of ' + T + (n >= T ? ' \u2014 enough to execute' : ' needed')));   // 2.0.10
        // 2.0.8: say why a signature does not count
        if (neujem.length) lst.appendChild(el('div', 'sm-warn', '\u26a0 ' + neujem.length + (neujem.length === 1 ? ' signature in this request does' : ' signatures in this request do') + ' not match its content (' + neujem.map(kratko).join(', ') + '). The request was changed after it was signed, or the signature is damaged. Ask the owner to send the request again; do not rely on what is shown here.'));
        if (tuji.length) lst.appendChild(el('div', 'sm-warn', tuji.length + (tuji.length === 1 ? ' signature is' : ' signatures are') + ' from an address that is not an owner of this Safe (' + tuji.map(kratko).join(', ') + ') and does not count.'));
        if (dvojni.length) lst.appendChild(el('div', 'sm-stat', 'A duplicate signature from ' + dvojni.map(kratko).join(', ') + ' was ignored.'));
        d.owners.forEach(function (o) { var s = veljavni.some(function (x) { return enako(x.o, o); }); lst.appendChild(el('div', s ? 'sm-chk ok' : 'sm-chk', (s ? '\u2713 ' : '\u2014 ') + checksum(o) + (enako(o, st.acc) ? '  \u2190 connected' : ''))); });
        var zadnji = jaz && !podpisal && n < T && n + 1 >= T, gumbi = [];
        if (jaz && !podpisal) gumbi.push([act.appendChild(gumb(zadnji ? 'Sign only' : 'Sign', zadnji ? null : 'sm-btn-p', function () {   // 2.0.8: the last signer can also only sign and leave execution (and gas) to another owner
          if (st.busy || !dovoli()) return; st.busy = true;
          verigaZa(p.ch).then(function () { return podpisiP(p); }).then(function () { log('Signed: ' + opisi(p.ch, p.to, p.value, p.data, p.op) + ' (nonce ' + nn + ') \u2014 Safe ' + kratko(p.safe), 'ok'); hraniZahtevo(p); risiPend(); }, function (e) { log('Sign: ' + (e && (e.message || e.code) || e), 'err'); }).then(function () { st.busy = false; });
        })), nn < cn]);
        var lahkoIzv = nn === cn && (n >= T || zadnji);
        gumbi.push([act.appendChild(gumb(zadnji ? 'Sign and execute' : 'Execute', 'sm-btn-p', function () { if (dovoli()) izvediPend(p, T); })), !lahkoIzv || !st.acc]);
        function dovoli() { return !nepopoln && (!potrdi || potrdi.chk.checked); }
        function osvezi() { gumbi.forEach(function (x) { x[0].disabled = x[1] || !dovoli(); }); }
        if (potrdi) potrdi.chk.addEventListener('change', osvezi);
        osvezi();
        if (!st.acc) act.appendChild(el('span', 'sm-stat', 'Connect a wallet to sign or execute.'));
        else if (!jaz && n < T) act.appendChild(el('span', 'sm-stat', 'Your connected wallet is not an owner; it can execute once ' + T + ' owners have signed.'));
        // the request to pass on
        var koda = zapakiraj(p);
        izhod.appendChild(el('div', 'sm-k', 'Pass this on to the other owners (it contains no secret):'));
        var tx = el('textarea', 'sm-in sm-code'); tx.readOnly = true; tx.value = povezava(koda); izhod.appendChild(tx);
        var r3 = el('div', 'sm-acts'); r3.style.marginTop = '6px';
        var cl = gumb('Copy link', null, function () { kopiraj(cl, povezava(koda)); }), ct = gumb('Copy request text', null, function () { kopiraj(ct, koda); });
        r3.appendChild(cl); r3.appendChild(ct);
        r3.appendChild(gumb('Close', null, function () { st.pend = null; risiPend(); }));
        izhod.appendChild(r3);
        izhod.appendChild(el('div', 'sm-stat', 'The link carries the request after "#", which a browser never sends to a server. Whoever opens it sees what the transaction does, decoded from its data. A signature only approves exactly this transaction with this nonce. Only one request per nonce can be executed: once another request with nonce ' + nn + ' is executed, this one becomes invalid.'));
        drugaZahteva(); seznamZahtev(izhod, p);
      });
    }).catch(function (e) { stv.textContent = 'Could not check the request: ' + (e.message || e); stv.className = 'sm-stat err'; });
  }
  function izvediPend(p, T) {
    if (st.busy) return; if (!st.acc) { povezi(); return; }
    var sigs = (p.ok || []).slice(), jaz = jazLastnik();
    if (sigs.length < T && jaz && !sigs.some(function (x) { return enako(x.o, st.acc); })) sigs.push({ o: st.acc.toLowerCase(), s: '0x' + pa(st.acc) + p64(0) + '01' });   // approved by the sender
    if (sigs.length < T) return;
    sigs.sort(function (a, b) { var x = BigInt(a.o), y = BigInt(b.o); return x < y ? -1 : x > y ? 1 : 0; });
    var ex = execSig(p, '0x' + sigs.slice(0, T).map(function (x) { return x.s.slice(2); }).join('')), c = CH[p.ch], opis = 'Execute: ' + opisi(p.ch, p.to, p.value, p.data, p.op) + ' \u2014 Safe ' + kratko(p.safe);
    st.busy = true; log(opis + ': simulating\u2026'); var sh = null, acc0 = st.acc, tx = null;
    rpc(p.ch, [klic(0, p.safe, ex, st.acc), hashKlic(1, p)]).then(function (r) {
      sh = res(r[1]) || null; var e = napaka(r[0]); if (e || !(res(r[0]) && w(res(r[0]), 0) === 1n)) throw new Error('simulation failed \u2014 nothing was sent (' + (e || 'execTransaction returned false') + ')');
      return zGas(p.ch, { from: acc0, to: p.safe, data: ex, value: '0x0' });
    }).then(function (t) { tx = t; log(opis + ': simulation OK, confirm in your wallet', 'ok'); return verigaZa(p.ch);
    }).then(function () { return poslji(p.ch, tx); })
      .then(function (hash) {
        log(opis + ': sent ' + kratko(hash), 'ok', c.tx + hash);
        return cakajSafe(p.ch, p.safe, p.nonce, hash, sh).then(function (ok) { var iz = izidSafe(ok, p.nonce); log(opis + iz[0], iz[1], c.tx + hash); if ((ok === true || ok === 'zamenjana' || ok === 'drug' || ok === 'notranja') && st.pend === p) st.pend = null; if (st.ch === p.ch && enako(st.safe, p.safe)) nalozi(); else risiPend(); });
      }).catch(function (e) { log(opis + ': ' + (e && (e.message || e.code) || e), 'err'); })
      .then(function () { st.busy = false; });
  }

  /* ---------- 1.9.0: batch - several stake actions in one transaction ---------- */
  // The Safe delegatecalls the official MultiSendCallOnly 1.3.0 contract (same address on every chain here), which can
  // only make plain CALLs. Mints go first (HDRN and COM need the stake still running), then the stake ends from the
  // highest index down (HEX moves the last stake into a freed slot, so lower indexes stay valid).
  var MULTI = { callOnly: '0x40a2accbd92bca938b02010e17a5b8929b49130d', full: '0xa238cbeb142c10ef7ad8442c6d1f9e89e07e7761', sel: '0x8d80ff0a' };
  function multiData(klici) {   // [{to, value, data}] -> multiSend(bytes) calldata
    var b = klici.map(function (k) { var d = (k.data || '0x').slice(2); return '00' + k.to.slice(2).toLowerCase() + p64(k.value || 0) + p64(d.length / 2) + d; }).join('');
    return MULTI.sel + p64(32) + p64(b.length / 2) + b + '0'.repeat((64 - (b.length % 64)) % 64);
  }
  function razberiMulti(data) {   // multiSend calldata -> [{op, to, value, data}]
    var h = String(data).slice(10), off = parseInt(h.slice(0, 64), 16) * 2, len = parseInt(h.slice(off, off + 64), 16) * 2, b = h.slice(off + 64, off + 64 + len), out = [], i = 0;
    var vseh = 0;
    while (i < b.length) {   // 2.0.2: count every item; show at most 50
      var op = parseInt(b.substr(i, 2), 16), to = '0x' + b.substr(i + 2, 40), v = BigInt('0x' + (b.substr(i + 42, 64) || '0')), l = parseInt(b.substr(i + 106, 64), 16) * 2;
      if (!(l >= 0) || i + 170 + l > b.length) throw new Error('damaged batch data');
      vseh++; if (out.length < 50) out.push({ op: op, to: to, value: v, data: '0x' + b.substr(i + 170, l) }); i += 170 + l;
    }
    out.vseh = vseh;
    return out;
  }
  function risiBatch(box) {
    var d = st.d, ok = jazLastnik(), izb = [];
    var moznosti = 0; d.stakes.forEach(function (s) { moznosti += 1 + (s.hdrn > 0n ? 1 : 0) + (s.comS ? 1 : 0) + (s.comE ? 1 : 0); });
    if (moznosti < 2) return;
    var bx = el('div', 'sm-batch'); bx.appendChild(el('div', 'sm-lbl', 'Batch \u2014 several actions in one transaction'));
    d.stakes.forEach(function (s) {
      var vr = el('div', 'sm-brow'); vr.appendChild(el('b', null, '#' + s.id));
      function cb(txt, kind, cls) {
        var l = el('label', 'sm-bchk' + (cls ? ' ' + cls : '')), c = el('input'); c.type = 'checkbox'; c.disabled = !ok;
        c.addEventListener('change', function () { if (c.checked) izb.push({ s: s, kind: kind }); else izb = izb.filter(function (x) { return !(x.s === s && x.kind === kind); }); povzetek(); });
        l.appendChild(c); l.appendChild(document.createTextNode(' ' + txt)); vr.appendChild(l);
      }
      if (s.hdrn > 0n) cb('Mint HDRN', 'hdrn');
      if (s.comS) cb('Mint COM start bonus', 'comS');
      if (s.comE) cb('Mint COM end bonus', 'comE');
      cb(s.end.early ? 'Emergency end (penalty ' + fmt(s.end.penalty, 8) + ' HEX)' : 'End stake', 'end', s.end.early ? 'sm-bees' : null);
      bx.appendChild(vr);
    });
    var pov = el('div', 'sm-stat'), potrdi = el('label', 'sm-stat sm-bees'), chk = el('input'); chk.type = 'checkbox'; potrdi.appendChild(chk); potrdi.hidden = true;
    var potTxt = document.createTextNode(''); potrdi.appendChild(potTxt); chk.addEventListener('change', povzetek);
    var go = gumb('Review and send batch', 'sm-btn-p', poslji, true);
    var r = el('div', 'sm-acts'); r.style.marginTop = '8px'; r.appendChild(go);
    bx.appendChild(pov); bx.appendChild(potrdi); bx.appendChild(r);
    bx.appendChild(el('div', 'sm-stat', 'All selected actions go in one Safe transaction through the official MultiSendCallOnly 1.3.0 contract (it can only make plain calls). Mints run first, then the stakes end. The whole batch is simulated first; if any part would fail, nothing is sent.'));
    box.appendChild(bx);
    function vrsta() {
      var mint = izb.filter(function (x) { return x.kind !== 'end'; }), konec = izb.filter(function (x) { return x.kind === 'end'; });
      konec.sort(function (a, b) { return b.s.idx - a.s.idx; });
      return mint.concat(konec).map(function (x) {
        var s = x.s;
        if (x.kind === 'hdrn') return { to: HDRN, data: S.mintNative + p64(s.idx) + p64(s.id), t: 'Mint HDRN #' + s.id };
        if (x.kind === 'comS') return { to: COM, data: S.mintStart + p64(s.idx) + p64(s.id) + p64(0) + pa(st.safe) + p64(0), t: 'Mint COM start #' + s.id };
        if (x.kind === 'comE') return { to: COM, data: S.mintEnd + p64(s.idx) + p64(s.id) + pa(st.safe) + p64(0), t: 'Mint COM end #' + s.id };
        return { to: HEX, data: S.stakeEnd + p64(s.idx) + p64(s.id), t: (s.end.early ? 'Emergency end #' : 'End stake #') + s.id };
      });
    }
    function povzetek() {
      var l = vrsta(), ees = izb.filter(function (x) { return x.kind === 'end' && x.s.end.early; });
      var kazen = ees.reduce(function (a, x) { return a + x.s.end.penalty; }, 0n);
      pov.textContent = l.length ? l.length + ' action' + (l.length === 1 ? '' : 's') + ', in this order: ' + l.map(function (x) { return x.t; }).join(' \u2192 ') : 'Select at least two actions.';
      potrdi.hidden = !ees.length; if (!ees.length) chk.checked = false;
      potTxt.nodeValue = ' I accept ending ' + ees.length + ' stake' + (ees.length === 1 ? '' : 's') + ' early; HEX keeps a penalty of about ' + fmt(kazen, 8) + ' HEX.';
      go.disabled = !ok || l.length < 2 || (ees.length > 0 && !chk.checked);
    }
    function poslji() { var l = vrsta(); if (l.length < 2) return; izvedi(MULTI.callOnly, 0n, multiData(l), 'Batch: ' + l.map(function (x) { return x.t; }).join(', '), 1); }
    povzetek();
  }

  /* ---------- 1.8.0: security check + transaction history (read-only) ---------- */
  var SEC = {
    singletons: ['0xd9db270c1b5e3bd161e8c8503c55ceabee709552', '0x3e5c63644e683549055b9be8653de26e0b4cd36e'],
    // 2.1.9: official singletons of older versions (safe-deployments; same address and code on every chain here)
    stari: { '0xb6029ea3b2c51d09a50b53ca8012feeb05bda35a': '1.0.0', '0x34cfac646f301356faa8b21e94227e3583fe3f5f': '1.1.1', '0x6851d6fdfafd08c0295c392436245e5bc78b0185': '1.2.0' },
    fallback: '0xf48f2b2d2a534e402487b3ee7c18c33aec0fe5e4',
    slotFallback: '0x6c9a6c4a39284e37ed1cf53d337577d14212a4870fb976a4366c693b939918d5',
    slotGuard: '0x4a204f620c8c5ccdca3fd54d003badd85ba500436a431f0cbda4f558c93c34c8',
    modules: '0xcc2f8452', modules100: '0xb2494df3', okEv: '0x442e715f626346e8c54381002da614f62bee8d27386535b2521ec8540898556e',
    failEv: '0x23428b18acfb3ea64b08dc0c1d296ea9c09702c09083ca5272e64d115b687d23'
  };
  function naslovIz(word) { return '0x' + String(word || '').slice(-40).toLowerCase(); }
  function risiVarnost() {
    var box = $('sm-sec'), ch = st.ch, a = st.safe; box.hidden = false; box.textContent = '';
    box.appendChild(el('div', 'sm-lbl', 'Security check \u2014 ' + CH[ch].name));
    var lst = el('div'); box.appendChild(lst); lst.appendChild(el('div', 'sm-stat', 'Reading\u2026'));
    rpc(ch, [{ jsonrpc: '2.0', id: 0, method: 'eth_getStorageAt', params: [a, '0x0', 'latest'] },
      { jsonrpc: '2.0', id: 1, method: 'eth_getStorageAt', params: [a, SEC.slotFallback, 'latest'] },
      { jsonrpc: '2.0', id: 2, method: 'eth_getStorageAt', params: [a, SEC.slotGuard, 'latest'] },
      klic(3, a, SEC.modules + pa(SENTINEL) + p64(20)), klic(4, a, SEC.modules100)]).then(function (r) {
      if (st.safe !== a || st.ch !== ch) return;
      lst.textContent = '';
      var sing = naslovIz(res(r[0])), fb = naslovIz(res(r[1])), gd = naslovIz(res(r[2])), mods = null;
      // 2.1.9: null = could not be read (never shown as "none"). Safe 1.0.0 has no getModulesPaginated, only getModules().
      function seznam(x, naj) {
        if (!x || x.length < naj) return null;
        var off = Number(w(x, 0)) / 32, n = Number(w(x, off)), l = [];
        if (!Number.isInteger(off) || off < 1 || x.length < 2 + 64 * (off + 1 + n)) return null;
        for (var i = 0; i < n && i < 20; i++) l.push(naslovIz(x.slice(2 + 64 * (off + 1 + i), 2 + 64 * (off + 2 + i))));
        return l;
      }
      mods = seznam(res(r[3]), 194) || seznam(res(r[4]), 130);
      function prebran(x) { return /^0x[0-9a-fA-F]{64}$/.test(res(x) || ''); }
      function niPrebrano(kaj) { return ['warn', kaj + ': could not be read. Press Load to try again before you rely on this check.']; }
      var vrst = [];
      vrst.push(!prebran(r[0]) ? niPrebrano('Contract') : SEC.singletons.indexOf(sing) >= 0 ? ['ok', 'Contract: official Safe ' + st.d.version + (sing === SEC.singletons[1] ? ' (L2)' : '') + ' singleton'] : SEC.stari[sing] ? ['ok', 'Contract: official Safe ' + SEC.stari[sing] + ' singleton (an older version)'] : ['warn', 'Contract: NOT the official Safe 1.3.0 singleton (' + sing + '). Be careful: the Safe may behave differently.']);
      vrst.push(!prebran(r[1]) ? niPrebrano('Fallback handler') : fb === SEC.fallback ? ['ok', 'Fallback handler: official CompatibilityFallbackHandler'] : enako(fb, ZERO) ? ['ok', 'Fallback handler: none'] : ['warn', 'Fallback handler: not the official one (' + fb + '). It answers calls the Safe itself does not know.']);
      vrst.push(!mods ? ['warn', 'Modules: could not be read \u2014 a module can move funds WITHOUT the owners\u2019 signatures, so do not assume there is none. Press Load to try again.'] : !mods.length ? ['ok', 'Modules: none \u2014 only the owners can move funds'] : ['warn', 'Modules: ' + mods.join(', ') + ' \u2014 a module can move funds WITHOUT the owners\u2019 signatures. Remove it unless you know exactly what it is.']);
      vrst.push(!prebran(r[2]) ? niPrebrano('Guard') : enako(gd, ZERO) ? ['ok', 'Guard: none'] : ['warn', 'Guard: ' + gd + ' \u2014 a guard checks (and can block) every transaction of this Safe.']);
      vrst.push(st.d.threshold === 1 && st.d.owners.length > 1 ? ['warn', 'Signatures: 1 of ' + st.d.owners.length + ' \u2014 each owner alone can move everything. Make sure you know and control all of them.'] : ['ok', 'Signatures: ' + st.d.threshold + ' of ' + st.d.owners.length]);
      vrst.forEach(function (v) { lst.appendChild(el('div', v[0] === 'ok' ? 'sm-chk ok' : 'sm-chk warn', (v[0] === 'ok' ? '\u2713 ' : '\u26a0 ') + v[1])); });
    }, function (e) { lst.textContent = 'Could not read: ' + (e.message || e); });
  }

  // describe a Safe transaction (to, value, data, operation) in plain words
  function opisi(ch, to, value, data, op) {
    var c = CH[ch], d = String(data || '0x').toLowerCase(), sel = d.slice(0, 10), v = BigInt(value || 0), t = String(to || '').toLowerCase();
    var tok = tokZa(ch).filter(function (x) { return x.a.toLowerCase() === t; })[0];
    var arg = function (i) { return '0x' + d.slice(10 + 64 * i, 10 + 64 * (i + 1)); };
    var s;
    if (d === '0x' || d === '') s = 'Send ' + tocno(v, 18) + ' ' + c.sym + ' to ' + kratko(to);   // 2.0.10: exact amount
    else if (sel === S.transfer) s = tok ? 'Send ' + tocno(w(d.replace(/^0x.{8}/, '0x'), 1), tok.dec) + ' ' + tok.k + ' to ' + kratko(naslovIz(arg(0))) : '\u26a0 transfer() on ' + kratko(to) + ', which is not a token this page knows: amount ' + BigInt(arg(1)) + ' (raw units) to ' + kratko(naslovIz(arg(0)));   // 2.0.8
    else if (sel === S.stakeEnd && t === HEX) s = 'End HEX stake #' + BigInt(arg(1));
    else if (sel === S.stakeStart && t === HEX) s = 'Start HEX stake: ' + fmt(BigInt(arg(0)), 8) + ' HEX for ' + BigInt(arg(1)) + ' days';
    else if (sel === S.mintNative) s = 'Mint HDRN (stake #' + BigInt(arg(1)) + ')';
    else if (sel === '0x7de7edef') s = SEC.singletons.indexOf(naslovIz(arg(0))) >= 0 ? 'Upgrade the Safe contract to the official Safe 1.3.0' : '\u26a0 Change the Safe contract to ' + kratko(naslovIz(arg(0)));
    else if (sel === '0xbd86e508') s = 'Set SafeDAO voting delegate to ' + kratko(naslovIz(arg(1)));
    else if (sel === '0xbf6213e4') s = 'Redeem SAFE airdrop allocation';
    else if (sel === '0x0087b83f') s = 'Claim SAFE tokens to ' + kratko(naslovIz(arg(1)));
    else if (sel === '0xb488dbc6') s = 'Claim HDRN (stake #' + BigInt(arg(1)) + ')';
    else if (sel === '0x3d13f874') s = 'Claim (airdrop) from ' + kratko(to);
    else if (sel === S.mintStart || sel === S.mintEnd) s = 'Mint COM (' + (sel === S.mintStart ? 'start' : 'end') + ' bonus, stake #' + BigInt(arg(1)) + ')';
    else if (sel === SV.claim) s = 'Claim SAFE tokens to ' + kratko(naslovIz(arg(1)));
    else if (sel === '0x0d582f13') s = 'Add owner ' + kratko(naslovIz(arg(0))) + ', signatures ' + BigInt(arg(1));
    else if (sel === '0xf8dc5dd9') s = 'Remove owner ' + kratko(naslovIz(arg(1))) + ', signatures ' + BigInt(arg(2));
    else if (sel === '0xe318b52b') s = 'Replace owner ' + kratko(naslovIz(arg(1))) + ' with ' + kratko(naslovIz(arg(2)));
    else if (sel === '0x694e80c3') s = 'Change signatures needed to ' + BigInt(arg(0));
    else if (sel === '0x610b5925') s = '\u26a0 Enable MODULE ' + kratko(naslovIz(arg(0)));
    else if (sel === '0xe19a9dd9') s = '\u26a0 Set GUARD ' + kratko(naslovIz(arg(0)));
    else if (sel === '0xf08a0323') s = 'Set fallback handler ' + kratko(naslovIz(arg(0)));
    else if (sel === '0x8d80ff0a') { try { var pod = razberiMulti(d); s = 'Batch: ' + pod.map(function (x) { return (x.op === 1 ? '\u26a0 DELEGATECALL ' : '') + opisi(ch, x.to, x.value, x.data, 0); }).join('; ') + (pod.vseh > pod.length ? '; \u26a0 \u2026 and ' + (pod.vseh - pod.length) + (pod.vseh - pod.length === 1 ? ' more action' : ' more actions') + ' not shown' : ''); } catch (e) { s = '\u26a0 Batch (MultiSend) that could not be decoded'; } }
    else if (sel === '0x095ea7b3') s = 'Approve ' + (tok ? tok.k : kratko(to)) + ' spending by ' + kratko(naslovIz(arg(0)));
    else s = 'Call ' + sel + ' on ' + kratko(to);
    if (v > 0n && d !== '0x' && d !== '') s += ' (+ ' + tocno(v, 18) + ' ' + c.sym + ')';
    if (Number(op) === 1 && !(sel === '0x8d80ff0a' && (t === MULTI.callOnly || t === MULTI.full))) s = '\u26a0 DELEGATECALL to ' + kratko(to) + ': ' + s;
    return s;
  }
  function razberiExec(input) {   // execTransaction calldata -> to, value, data, operation
    var h = '0x' + input.slice(10);
    var off = Number(w(h, 2)) / 32, len = Number(w(h, off));
    return { to: naslovIz(h.slice(2 + 0, 2 + 64)), value: w(h, 1), data: '0x' + h.slice(2 + 64 * (off + 1), 2 + 64 * (off + 1) + len * 2), op: Number(w(h, 3)) };
  }
  function zgodovinaPls(a) {
    var i = 0;
    function poskus() {
      if (i >= ISCI.pls.length) return Promise.reject(new Error('explorer not reachable'));
      return jsonGet(ISCI.pls[i++] + '?module=account&action=txlist&sort=desc&page=1&offset=200&address=' + a).then(function (j) {
        if (!j || !Array.isArray(j.result)) throw new Error('bad answer');
        return j.result.filter(function (t) { return t && enako(t.to, a) && String(t.input || '').slice(0, 10) === S.exec; }).slice(0, 25)
          .map(function (t) { var x = razberiExec(t.input); return { hash: t.hash, cas: Number(t.timeStamp) * 1000, to: x.to, value: x.value, data: x.data, op: x.op, revert: t.isError === '1' }; });
      }).catch(poskus);
    }
    return poskus().then(function (l) {
      if (!l.length) return l;
      // receipts of older transactions: rpc.pulsechain.com keeps the full history (publicnode only recent ones)
      var kl = l.map(function (t, k) { return { jsonrpc: '2.0', id: k, method: 'eth_getTransactionReceipt', params: [t.hash] }; });
      var arhiv = fetch('https://rpc.pulsechain.com', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(kl) })
        .then(function (x) { return x.json(); }).then(function (j) { if (!Array.isArray(j)) throw new Error('bad answer'); var po = {}; j.forEach(function (y) { po[y.id] = y; }); return kl.map(function (k) { return po[k.id] || {}; }); })
        .catch(function () { return rpc('pls', kl); });
      return arhiv.then(function (r) {
        l.forEach(function (t, k) { var rc = res(r[k]); t.ok = null; (rc && rc.logs || []).forEach(function (g) { if (enako(g.address, a) && g.topics) { if (g.topics[0] === SEC.okEv) t.ok = true; if (g.topics[0] === SEC.failEv) t.ok = false; } }); if (t.revert) t.ok = false; });
        return l;
      }, function () { return l; });
    });
  }
  function zgodovinaEth(a) {
    return jsonGet(ISCI.eth.replace('/owners/', '/safes/') + checksum(a) + '/multisig-transactions/?executed=true&limit=25').then(function (j) {
      return (j && j.results || []).map(function (t) { return { hash: t.transactionHash, cas: Date.parse(t.executionDate), to: t.to, value: t.value, data: t.data || '0x', op: t.operation, ok: t.isSuccessful, nonce: t.nonce }; });
    });
  }
  function zgodovinaRpc(ch, a) {   // testnet: Safe events over the last ~3M blocks
    return rpc(ch, [{ jsonrpc: '2.0', id: 0, method: 'eth_blockNumber', params: [] }]).then(function (r) {
      var b = Number(res(r[0]) || 0), k = [];
      for (var do_ = b, i = 0; do_ > 0 && b - do_ < 3000000; do_ -= 1000000, i++) k.push({ jsonrpc: '2.0', id: i, method: 'eth_getLogs', params: [{ address: a, topics: [[SEC.okEv, SEC.failEv]], fromBlock: '0x' + Math.max(0, do_ - 999999).toString(16), toBlock: '0x' + do_.toString(16) }] });
      return rpc(ch, k);
    }).then(function (r) {
      var ev = []; r.forEach(function (x) { (res(x) || []).forEach(function (g) { ev.push(g); }); });
      ev.sort(function (x, y) { return parseInt(y.blockNumber, 16) - parseInt(x.blockNumber, 16); }); ev = ev.slice(0, 25);
      if (!ev.length) return [];
      var k = []; ev.forEach(function (g, i) { k.push({ jsonrpc: '2.0', id: 2 * i, method: 'eth_getTransactionByHash', params: [g.transactionHash] }); k.push({ jsonrpc: '2.0', id: 2 * i + 1, method: 'eth_getBlockByNumber', params: [g.blockNumber, false] }); });
      return rpc(ch, k).then(function (r2) {
        return ev.map(function (g, i) {
          var tx = res(r2[2 * i]) || {}, bl = res(r2[2 * i + 1]) || {}, inp = String(tx.input || '');
          var o = { hash: g.transactionHash, cas: parseInt(bl.timestamp, 16) * 1000, ok: g.topics[0] === SEC.okEv };
          if (enako(tx.to, a) && inp.slice(0, 10) === S.exec) { var x = razberiExec(inp); o.to = x.to; o.value = x.value; o.data = x.data; o.op = x.op; } else o.via = tx.to;
          return o;
        });
      });
    });
  }
  // 2.1.6: deposits (native coin and tokens the page knows) and the creation of the Safe, next to executed transactions.
  // Transfers of unknown tokens are only counted: their names are often spam with links ("Visit … to claim").
  var EV_SETUP = '0x141df868a6331af528e38c83b7aa03edc19be66e37ae67f9285bf4f8e3c6a1a8', EV_REC = '0x3d0ce9bfc3ed7d6862dbb28b2dea94561fe714a1b4d019aa8af39730d1ad7c3d', EV_TR = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  function razberiSetup(data, top1) {
    var n = Number(w(data, 4)), ow = []; for (var i = 0; i < n && i < 50; i++) ow.push('0x' + String(data).slice(2 + 64 * (5 + i) + 24, 2 + 64 * (6 + i)));
    var by = top1 ? '0x' + top1.slice(26) : null; if (by && enako(by, SF.factory)) by = null;   // the factory is not who created it
    return { T: Number(w(data, 1)), ow: ow, by: by };
  }
  function opisSetup(x) { return 'Safe created' + (x.T && x.ow.length ? ': ' + x.T + ' of ' + x.ow.length + ' owners' : '') + (x.by ? ', by ' + kratko(x.by) : ''); }
  function plsApi(q) {
    var i = 0;
    function poskus() { if (i >= ISCI.pls.length) return Promise.reject(new Error('explorer not reachable')); return jsonGet(ISCI.pls[i++] + q, 15000).then(function (j) { if (!j || (!Array.isArray(j.result) && j.status !== '0')) throw new Error('bad answer'); return Array.isArray(j.result) ? j.result : []; }).catch(poskus); }
    return poskus();
  }
  function prejeto(ch, a, znani) {   // -> { l: [{cas, hash, kind, opis}], skrito: n }
    var c = CH[ch], zn = {}; znani.forEach(function (t) { zn[t.a.toLowerCase()] = t; });
    var out = [], skrito = 0;
    function dodajTok(tok, v, od, cas, hash) {
      var t = zn[String(tok).toLowerCase()]; if (!t) { skrito++; return; }
      out.push({ cas: cas, hash: hash, kind: 'in', opis: 'Received ' + tocno(BigInt(v), t.dec) + ' ' + t.k + (od ? ' from ' + kratko(od) : '') });
    }
    if (ch === 'pls') {
      var base = '?module=logs&action=getLogs&fromBlock=0&toBlock=latest&address=' + a + '&topic0=';
      return Promise.all([plsApi(base + EV_SETUP), plsApi(base + EV_REC), plsApi('?module=account&action=tokentx&sort=desc&page=1&offset=100&address=' + a)]).then(function (r) {
        r[0].slice(0, 1).forEach(function (g) { out.push({ cas: parseInt(g.timeStamp, 16) * 1000, hash: g.transactionHash, kind: 'create', opis: opisSetup(razberiSetup(g.data, g.topics && g.topics[1])) }); });
        r[1].slice(-25).forEach(function (g) { out.push({ cas: parseInt(g.timeStamp, 16) * 1000, hash: g.transactionHash, kind: 'in', opis: 'Received ' + tocno(w(g.data, 0), 18) + ' ' + c.sym + (g.topics && g.topics[1] ? ' from ' + kratko('0x' + g.topics[1].slice(26)) : '') }); });
        r[2].filter(function (t) { return enako(t.to, a); }).slice(0, 25).forEach(function (t) { dodajTok(t.contractAddress, t.value, t.from, Number(t.timeStamp) * 1000, t.hash); });
        return { l: out, skrito: skrito };
      });
    }
    if (ch === 'eth') {
      var api = ISCI.eth.replace('/owners/', '/safes/') + checksum(a);
      // one request after the other, and once more after 2 s on HTTP 429 (the Safe service limits bursts)
      var vlj = function (u) { return jsonGet(u, 15000).catch(function (e) { if (!/429/.test(e && e.message)) throw e; return new Promise(function (ok) { setTimeout(ok, 2000); }).then(function () { return jsonGet(u, 15000); }); }); };
      return vlj(api + '/incoming-transfers/?limit=25').then(function (inc) { return vlj(api + '/creation/').catch(function () { return null; }).then(function (cr) { return [inc, cr]; }); }).then(function (r) {
        (r[0] && r[0].results || []).forEach(function (t) {
          var cas = Date.parse(t.executionDate);
          if (t.type === 'ETHER_TRANSFER') out.push({ cas: cas, hash: t.transactionHash, kind: 'in', opis: 'Received ' + tocno(BigInt(t.value || 0), 18) + ' ETH' + (t.from ? ' from ' + kratko(t.from) : '') });
          else if (t.type === 'ERC20_TRANSFER' && t.tokenAddress) dodajTok(t.tokenAddress, t.value || 0, t.from, cas, t.transactionHash);
          else skrito++;
        });
        if (r[1] && r[1].transactionHash) out.push({ cas: Date.parse(r[1].created), hash: r[1].transactionHash, kind: 'create', opis: 'Safe created' + (r[1].creator ? ', by ' + kratko(r[1].creator) : '') });
        return { l: out, skrito: skrito };
      });
    }
    // testnet: events over the last ~3M blocks
    return rpc(ch, [{ jsonrpc: '2.0', id: 0, method: 'eth_blockNumber', params: [] }]).then(function (r) {
      var b = Number(res(r[0]) || 0), k = [], id = 0;
      for (var do_ = b; do_ > 0 && b - do_ < 3000000; do_ -= 1000000) {
        var od = '0x' + Math.max(0, do_ - 999999).toString(16), dok = '0x' + do_.toString(16);
        k.push({ jsonrpc: '2.0', id: id++, method: 'eth_getLogs', params: [{ address: a, topics: [[EV_SETUP, EV_REC]], fromBlock: od, toBlock: dok }] });
        k.push({ jsonrpc: '2.0', id: id++, method: 'eth_getLogs', params: [{ topics: [EV_TR, null, '0x' + pa(a)], fromBlock: od, toBlock: dok }] });
      }
      return rpc(ch, k);
    }).then(function (r) {
      var ev = []; r.forEach(function (x) { (res(x) || []).forEach(function (g) { ev.push(g); }); });
      ev.sort(function (x, y) { return parseInt(y.blockNumber, 16) - parseInt(x.blockNumber, 16); });
      var vz = []; ev.forEach(function (g) {
        if (g.topics[0] === EV_TR) { if (!zn[String(g.address).toLowerCase()]) { skrito++; return; } }
        if (vz.length < 26) vz.push(g);
      });
      if (!vz.length) return { l: out, skrito: skrito };
      var bl = {}; vz.forEach(function (g) { bl[g.blockNumber] = 1; });
      var bk = Object.keys(bl).map(function (x, i) { return { jsonrpc: '2.0', id: i, method: 'eth_getBlockByNumber', params: [x, false] }; });
      return rpc(ch, bk).then(function (r2) {
        var t = {}; bk.forEach(function (x, i) { var b = res(r2[i]); if (b) t[x.params[0]] = parseInt(b.timestamp, 16) * 1000; });
        vz.forEach(function (g) {
          var cas = t[g.blockNumber] || null;
          if (g.topics[0] === EV_SETUP) out.push({ cas: cas, hash: g.transactionHash, kind: 'create', opis: opisSetup(razberiSetup(g.data, g.topics[1])) });
          else if (g.topics[0] === EV_REC) out.push({ cas: cas, hash: g.transactionHash, kind: 'in', opis: 'Received ' + tocno(w(g.data, 0), 18) + ' ' + c.sym + (g.topics[1] ? ' from ' + kratko('0x' + g.topics[1].slice(26)) : '') });
          else dodajTok(g.address, w(g.data, 0), g.topics[1] ? '0x' + g.topics[1].slice(26) : null, cas, g.transactionHash);
        });
        return { l: out, skrito: skrito };
      });
    });
  }
  function risiZgodovino() {
    var box = $('sm-hist'), ch = st.ch, a = st.safe; box.hidden = false; box.textContent = '';
    box.appendChild(el('div', 'sm-lbl', 'History \u2014 ' + CH[ch].name));
    var vsebina = el('div');
    var znani = (st.d && st.d.tokList || []).slice();
    var g = gumb('Show the history', null, function () {
      g.disabled = true; vsebina.textContent = ''; vsebina.appendChild(el('div', 'sm-stat', 'Loading\u2026'));
      var p = ch === 'pls' ? zgodovinaPls(a) : ch === 'eth' ? zgodovinaEth(a) : zgodovinaRpc(ch, a);
      var pin = prejeto(ch, a, znani).catch(function (e) { return { l: [], skrito: 0, err: e && e.message || String(e) }; });   // 2.1.6
      Promise.all([p, pin]).then(function (rr) {
        var l = rr[0].concat(rr[1].l); l.sort(function (x, y) { return (y.cas || 0) - (x.cas || 0); });
        var inInfo = rr[1];
        if (st.safe !== a || st.ch !== ch) return;
        vsebina.textContent = ''; g.disabled = false;
        if (!l.length) { vsebina.appendChild(el('div', 'sm-stat', 'No Safe transactions, deposits or creation found.' + (inInfo.err ? ' Deposits could not be loaded: ' + inInfo.err : ''))); return; }
        var tw = el('div', 'sm-tw'), t = el('table', 'sm-t'), th = el('tr');
        ['Date', 'What', 'Result', ''].forEach(function (x) { th.appendChild(el('th', null, x)); });
        var thead = el('thead'); thead.appendChild(th); t.appendChild(thead); var tb = el('tbody');
        l.forEach(function (x) {
          var r = el('tr');
          r.appendChild(el('td', null, x.cas ? new Date(x.cas).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '\u2014'));
          r.appendChild(el('td', null, x.kind ? x.opis : x.to ? opisi(ch, x.to, x.value, x.data, x.op) : 'Executed through another contract (' + kratko(x.via || '?') + ')'));
          if (x.kind) r.appendChild(el('td', 'sm-good', x.kind === 'in' ? 'received' : 'created'));
          else r.appendChild(el('td', x.ok === false ? 'sm-bad' : x.ok ? 'sm-good' : null, x.ok === false ? 'failed' : x.ok ? 'done' : '?'));
          var c4 = el('td', 'sm-act'); var ln = el('a', null, 'view \u2197'); ln.href = CH[ch].tx + x.hash; ln.target = '_blank'; ln.rel = 'noopener'; c4.appendChild(ln); r.appendChild(c4);
          ['Date', 'What', 'Result', ''].forEach(function (lb, i) { if (lb) r.children[i].setAttribute('data-l', lb); });
          tb.appendChild(r);
        });
        t.appendChild(tb); tw.appendChild(t); vsebina.appendChild(tw);
        vsebina.appendChild(el('div', 'sm-stat', ch === 'pls' ? 'From the explorer: Safe transactions sent directly to the Safe (newest 25). One executed through another contract is not listed.' : ch === 'eth' ? 'From the Safe Transaction Service (newest 25).' : 'From the Safe\u2019s own events over about the last year (newest 25).'));
        // 2.1.6: deposits note
        vsebina.appendChild(el('div', 'sm-stat', inInfo.err ? 'Deposits and creation could not be loaded: ' + inInfo.err + '.' :
          'Deposits: ' + CH[ch].sym + ' and the tokens this page knows' + (znani.length ? ' (' + znani.map(function (t) { return t.k; }).join(', ') + ')' : '') + ', newest 25.' +
          (inInfo.skrito ? ' ' + inInfo.skrito + ' transfer(s) of other tokens are not shown: unknown tokens sent to a Safe are often spam, never open links in their names.' : '')));
      }, function (e) { g.disabled = false; vsebina.textContent = ''; vsebina.appendChild(el('div', 'sm-stat err', 'Could not load the history: ' + (e.message || e))); });
    });
    box.appendChild(g); box.appendChild(vsebina);
    box.appendChild(el('div', 'sm-stat', 'Read-only. The explorer or Safe service sees which Safe you look up.'));
  }

  function risi() { if (!dOk()) return; risiPend(); risiInfo(); risiVarnost(); risiDeposit(); risiStake(); risiStart(); risiSafeTok(); risiSend(); risiOwners(); risiZgodovino(); }

  function nalozi() {
    var a = $('sm-addr').value.trim();
    if (!jeNaslov(a)) {
      ['sm-info', 'sm-sec', 'sm-hist', 'sm-deposit', 'sm-stakes', 'sm-start', 'sm-safetok', 'sm-send', 'sm-owners'].forEach(function (id) { $(id).hidden = true; });   // 2.0.7
      st.d = null; st.zap = (st.zap || 0) + 1; if (st.pend) risiPend();
      stat('Enter a Safe address (0x\u2026, 40 hex characters).', true); return;
    }
    st.safe = a; try { history.replaceState(null, '', '#' + a + (st.ch === 'pls' ? '' : '&' + st.ch)); } catch (e) {}
    stat('Reading the Safe on ' + CH[st.ch].name + '\u2026');
    ['sm-info', 'sm-sec', 'sm-hist', 'sm-deposit', 'sm-stakes', 'sm-start', 'sm-safetok', 'sm-send', 'sm-owners'].forEach(function (id) { $(id).hidden = true; });
    var zap = st.zap = (st.zap || 0) + 1;   // 16 Dec 2026: ignore results of an older, overlapping load
    var ch0 = st.ch; st.d = null; st.pendErr = null; if (st.pend) risiPend();   // 2.0.2: no stale data while loading
    preberi().then(function (d) { if (zap !== st.zap) return; d.ch = ch0; d.safe = a; st.d = d;
      var kz = (ch0 + '|' + a).toLowerCase(); st.znani[kz] = Math.max(st.znani[kz] || 0, d.nonce);   // 2.1.9: the last known nonce also when no request is open
      stat(KOT_DATOTEKA ? NAVODILO_DAT : '', KOT_DATOTEKA); risi(); }, function (e) { if (zap !== st.zap) return; st.d = null; st.pendErr = e.message || String(e); stat(e.message || String(e), true); if (st.pend) risiPend(); });
  }

  /* ---------- wallet ---------- */
  function eth() { return window.ethereum; }
  // 16 Dec 2026: opened as a local file (file://) -> wallets are not injected; say how to start it
  var KOT_DATOTEKA = location.protocol === 'file:';
  var NAVODILO_DAT = 'Opened as a file, so your wallet cannot connect here. Start the local version with start-mac.command (Mac), start-linux.sh (Linux) or start-windows.bat (Windows), or run "python3 serve.py", then use http://127.0.0.1:8765';
  function povezi() {
    if (!eth() && KOT_DATOTEKA) { stat(NAVODILO_DAT, true); return; }
    if (!eth()) { stat('No wallet found in this browser. Install or unlock MetaMask, Rabby or OKX Wallet.', true); return; }
    eth().request({ method: 'eth_requestAccounts' }).then(function (acc) {
      st.acc = acc && acc[0] || null;
      return eth().request({ method: 'eth_chainId' });
    }).then(function (cid) { st.walletCh = String(cid).toLowerCase(); poDenarnici(); osveziAcc(); if (dOk()) risi(); })
      .catch(function (e) { stat('Wallet: ' + (e && e.message || e), true); });
  }
  function osveziAcc() {
    var imeVer = st.walletCh === '0x171' ? 'PulseChain' : st.walletCh === '0x1' ? 'Ethereum' : st.walletCh === '0x3af' ? 'PulseChain testnet' : st.walletCh ? 'chain ' + parseInt(st.walletCh, 16) : '';   // 2.0.8: no "chain NaN" before the chain is known
    $('sm-acc').textContent = st.acc ? kratko(st.acc) + (imeVer ? ' \u00b7 ' + imeVer : '') : '';
    $('sm-connect').textContent = st.acc ? 'Connected' : 'Connect wallet';
    var fo = $('sm-fown');   // 2.1.1: a value the page filled in itself follows the wallet; a typed one stays
    if (st.acc && fo && (!fo.value || (fo.dataset.auto && !enako(fo.value.trim(), st.acc)))) { fo.value = st.acc; fo.dataset.auto = '1'; }
    if (st.osveziCreate) st.osveziCreate();
  }
  function zamenjajVerigo() { return verigaZa(st.ch); }
  // 2.0.11: until a chain is chosen at the top, a Safe is loaded or a request is opened, the page follows the wallet's chain
  // (before, Create and Load stayed on PulseChain while the wallet was on the testnet)
  function poDenarnici() {
    if (st.verRocno || st.d || st.pend) return;
    var k = Object.keys(CH).filter(function (x) { return CH[x].hex === st.walletCh; })[0];
    if (!k || k === st.ch) return;
    st.ch = k; [].slice.call(document.querySelectorAll('.sm-ch[data-ch]')).forEach(function (x) { x.classList.toggle('on', x.getAttribute('data-ch') === k); });
    if (st.izberiCreateCh) st.izberiCreateCh(k);
  }

  function izvedi(to, value, data, opis, op) {
    if (st.busy) return;
    if (!st.acc) { povezi(); return; }
    if (!jazLastnik()) { stat('The connected wallet is not an owner of this Safe on ' + CH[st.ch].name + '.', true); return; }
    opis = opis + ' \u2014 Safe ' + kratko(st.safe);   // 2.0.8: which Safe, in Activity
    if (st.d.threshold !== 1) { zacniPodpis(to, value, data, opis, op); return; }   // 2.0.0: collect signatures
    st.busy = true;
    var ch = st.ch, safe = st.safe, c = CH[ch], ex = execData(to, value, data, st.acc, op);   // 2.0.2: chain and Safe fixed for this action
    var n0 = st.d.nonce, sh = null, acc0 = st.acc, tx = null;
    log(opis + ': simulating\u2026');
    rpc(ch, [klic(0, safe, ex, st.acc), klic(1, to, data, safe), hashKlic(2, { safe: safe, to: to, value: BigInt(value || 0), data: data || '0x', op: op || 0, nonce: n0 })]).then(function (r) {
      sh = res(r[2]) || null;
      var napE = napaka(r[0]), ok = res(r[0]) && w(res(r[0]), 0) === 1n;
      if (napE || !ok) {
        var inner = op ? null : napaka(r[1]);   // a direct call says nothing for a delegatecall batch
        throw new Error('simulation failed \u2014 nothing was sent (' + (inner || napE || 'execTransaction returned false') + ')');
      }
      return zGas(ch, { from: acc0, to: safe, data: ex, value: '0x0' });
    }).then(function (t) {
      tx = t; log(opis + ': simulation OK, confirm in your wallet', 'ok');
      return verigaZa(ch);
    }).then(function () {
      return poslji(ch, tx);
    }).then(function (hash) {
      log(opis + ': sent ' + kratko(hash), 'ok', c.tx + hash);
      return cakajSafe(ch, safe, n0, hash, sh).then(function (ok) {
        var iz = izidSafe(ok, n0); log(opis + iz[0], iz[1], c.tx + hash); ok = ok === true || ok === 'zamenjana';
        if (st.ch === ch && enako(st.safe, safe)) nalozi();
        if (ok && $('sm-fres').childNodes.length && jeNaslov($('sm-fown').value.trim())) najdi();
      });
    }).catch(function (e) {
      log(opis + ': ' + (e && (e.message || e.code) || e), 'err');
    }).then(function () { st.busy = false; });
  }
  function cakaj(hash, ch) {
    ch = ch || st.ch;   // 2.0.2: poll the chain the transaction was sent on
    return new Promise(function (ok) {
      var n = 0;
      (function poll() {
        rpc(ch, [{ jsonrpc: '2.0', id: 0, method: 'eth_getTransactionReceipt', params: [hash] }]).then(function (r) {
          var rc = res(r[0]);
          if (rc) { ok(rc.status === '0x1'); return; }
          if (++n < 90) setTimeout(poll, 4000); else ok(null);
        }, function () { if (++n < 90) setTimeout(poll, 4000); else ok(null); });
      })();
    });
  }  // 2.0.4: a wallet may replace (speed up) a transaction, so its first hash is never mined. Besides that hash,
  // watch the Safe nonce; once it moves, find ExecutionSuccess / ExecutionFailure for exactly this Safe transaction.
  // Resolves true (mined), 'zamenjana' (executed by a replacement), false (failed), 'drug' (nonce used by another
  // Safe transaction) or null (nothing seen in time).
  function cakajSafe(ch, safe, nonce, hashTx, safeHash) {
    return new Promise(function (ok) {
      var n = 0;
      function naprej() { if (++n < 90) setTimeout(poll, 4000); else ok(null); }
      function poisci() {
        rpc(ch, [{ jsonrpc: '2.0', id: 0, method: 'eth_blockNumber', params: [] }]).then(function (r) {
          var b = BigInt(res(r[0]) || '0x0'), od = b > 5000n ? b - 5000n : 0n;
          return rpc(ch, [{ jsonrpc: '2.0', id: 0, method: 'eth_getLogs', params: [{ address: safe, fromBlock: '0x' + od.toString(16), toBlock: 'latest', topics: [[SEC.okEv, SEC.failEv]] }] }]);
        }).then(function (r) {
          var L = res(r[0]) || [], m = L.filter(function (l) { return String(l.data || '').slice(0, 66).toLowerCase() === String(safeHash).toLowerCase(); })[0];
          ok(m ? (m.topics[0] === SEC.okEv ? 'zamenjana' : 'notranja') : 'drug');
        }, function () { ok(null); });
      }
      function poll() {
        rpc(ch, [{ jsonrpc: '2.0', id: 0, method: 'eth_getTransactionReceipt', params: [hashTx] }, klic(1, safe, S.nonce)]).then(function (r) {
          var rc = res(r[0]);
          if (rc) {   // 2.1.7: "success" is not enough: an old Safe reports a failed action only with ExecutionFailure
            if (rc.status !== '0x1') { ok(false); return; }
            var nap = (rc.logs || []).some(function (l) { return enako(l.address, safe) && l.topics && l.topics[0] === SEC.failEv && (!safeHash || String(l.data || '').slice(0, 66).toLowerCase() === String(safeHash).toLowerCase()); });
            ok(nap ? 'notranja' : true); return;
          }
          var cn = res(r[1]); if (cn && safeHash && BigInt(cn) > BigInt(nonce)) { poisci(); return; }
          naprej();
        }, naprej);
      }
      poll();
    });
  }
  function izidSafe(ok, nonce) {   // text and log class for cakajSafe results
    if (ok === true) return [': confirmed', 'ok'];
    if (ok === 'zamenjana') return [': confirmed (your wallet replaced the transaction, for example sped it up)', 'ok'];
    if (ok === 'drug') return [': nonce ' + nonce + ' was used by another Safe transaction \u2014 this one was NOT executed', 'err'];
    if (ok === null) return [NEPOTRJENO, 'wait'];
    if (ok === 'notranja') return [': the transaction went through, but the action inside FAILED \u2014 nothing changed except that nonce ' + nonce + ' is used. A gas limit that is too low is a common cause; you can start the action again', 'err'];
    return [': FAILED on chain', 'err'];
  }


  /* ---------- EIP-55 checksum (needs Keccak-256; small self-contained implementation) ---------- */
  var KRC = ['0x1', '0x8082', '0x800000000000808a', '0x8000000080008000', '0x808b', '0x80000001', '0x8000000080008081', '0x8000000000008009', '0x8a', '0x88', '0x80008009', '0x8000000a', '0x8000808b', '0x800000000000008b', '0x8000000000008089', '0x8000000000008003', '0x8000000000008002', '0x8000000000000080', '0x800a', '0x800000008000000a', '0x8000000080008081', '0x8000000000008080', '0x80000001', '0x8000000080008008'].map(BigInt);
  var KROT = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14];
  var M64 = (1n << 64n) - 1n;
  function rol(v, n) { return n ? ((v << BigInt(n)) | (v >> BigInt(64 - n))) & M64 : v; }
  function keccak256(bytes) {
    var s = []; for (var i = 0; i < 25; i++) s.push(0n);
    var rate = 136, p = bytes.slice(); p.push(1); while (p.length % rate) p.push(0); p[p.length - 1] |= 0x80;
    for (var off = 0; off < p.length; off += rate) {
      for (i = 0; i < rate / 8; i++) { var v = 0n; for (var b = 7; b >= 0; b--) v = (v << 8n) | BigInt(p[off + i * 8 + b]); s[i] ^= v; }
      for (var r = 0; r < 24; r++) {
        var C = [], D = [], x, y, B = [];
        for (x = 0; x < 5; x++) C[x] = s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20];
        for (x = 0; x < 5; x++) D[x] = C[(x + 4) % 5] ^ rol(C[(x + 1) % 5], 1);
        for (i = 0; i < 25; i++) s[i] ^= D[i % 5];
        for (x = 0; x < 5; x++) for (y = 0; y < 5; y++) B[y + 5 * ((2 * x + 3 * y) % 5)] = rol(s[x + 5 * y], KROT[x + 5 * y]);
        for (i = 0; i < 25; i++) { x = i % 5; y = (i - x) / 5; s[i] = B[i] ^ ((~B[(x + 1) % 5 + 5 * y] & M64) & B[(x + 2) % 5 + 5 * y]); }
        s[0] ^= KRC[r];
      }
    }
    var out = ''; for (i = 0; i < 4; i++) for (b = 0; b < 8; b++) out += Number((s[i] >> BigInt(8 * b)) & 0xffn).toString(16).padStart(2, '0');
    return out;
  }
  function checksum(a) {
    var lo = a.slice(2).toLowerCase(), h = keccak256(lo.split('').map(function (ch) { return ch.charCodeAt(0); })), o = '0x';
    for (var i = 0; i < 40; i++) o += parseInt(h[i], 16) >= 8 ? lo[i].toUpperCase() : lo[i];
    return o;
  }

  /* ---------- 1.2.0: find Safes by owner (read-only) ---------- */
  // PulseChain: the owner's own transactions (block explorer API) give candidate addresses; Ethereum: the
  // Safe Transaction Service lists Safes by owner. Every candidate is then checked on both chains with
  // getOwners/getThreshold over RPC, so a list is only shown if the chain itself confirms the owner.
  var ISCI = { pls: ['https://scan.pulsefusion.io/api', 'https://api.scan.pulsechain.com/api'], eth: 'https://api.safe.global/tx-service/eth/api/v1/owners/' };
  function jsonGet(u, ms) {   // 2.1.0: optional timeout (Find by owner uses 15 s per source)
    var ac = new AbortController(), t = setTimeout(function () { ac.abort(); }, ms || 30000);
    return fetch(u, { signal: ac.signal, cache: 'no-store' }).then(function (r) { clearTimeout(t); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  }
  function kandPls(owner) {
    var i = 0;
    function poskus() {
      if (i >= ISCI.pls.length) return Promise.reject(new Error('explorer not reachable'));
      return jsonGet(ISCI.pls[i++] + '?module=account&action=txlist&sort=asc&address=' + owner, 15000).then(function (j) {
        if (!j || !Array.isArray(j.result)) throw new Error('bad answer');
        var set = {}, tov = [];
        j.result.forEach(function (t) { if (t && t.to && enako(t.from, owner)) { set[t.to.toLowerCase()] = 1; if (enako(t.to, SF.factory) && t.hash) tov.push(t.hash); } });
        if (!tov.length) return Object.keys(set);
        // 1.6.0: Safes this owner created itself (transaction to the factory): read ProxyCreation from the receipts
        return rpc('pls', tov.slice(-40).map(function (h, i) { return { jsonrpc: '2.0', id: i, method: 'eth_getTransactionReceipt', params: [h] }; })).then(function (r) {
          r.forEach(function (x) { var rc = res(x); (rc && rc.logs || []).forEach(function (l) { if (enako(l.address, SF.factory) && l.topics && l.topics[0] === SF.evCreate && l.data) set[('0x' + l.data.slice(26, 66)).toLowerCase()] = 1; }); });
          return Object.keys(set);
        }, function () { return Object.keys(set); });
      }).catch(poskus);
    }
    return poskus();
  }
  // 1.6.1: testnet - RPC only (its explorer API is often down): Safes created by the official factory, newest first
  var TN_BLOKI = 3000000, TN_KOS = 1000000, TN_MAX = 300;
  function kandTpls() {
    return rpc('tpls', [{ jsonrpc: '2.0', id: 0, method: 'eth_blockNumber', params: [] }]).then(function (r) {
      var b = Number(res(r[0]) || 0); if (!b) throw new Error('no block number');
      var k = [];
      for (var do_ = b, i = 0; do_ > 0 && b - do_ < TN_BLOKI; do_ -= TN_KOS, i++) {
        k.push({ jsonrpc: '2.0', id: i, method: 'eth_getLogs', params: [{ address: SF.factory, topics: [SF.evCreate], fromBlock: '0x' + Math.max(0, do_ - TN_KOS + 1).toString(16), toBlock: '0x' + do_.toString(16) }] });
      }
      return rpc('tpls', k);
    }).then(function (r) {
      var set = {}, vrsta = [];
      r.forEach(function (x) {
        if (x && x.error) throw new Error(x.error.message || 'getLogs failed');
        (res(x) || []).forEach(function (l) { if (l && l.data) { var a = ('0x' + l.data.slice(26, 66)).toLowerCase(); if (!set[a]) { set[a] = 1; vrsta.push({ a: a, b: parseInt(l.blockNumber, 16) || 0 }); } } });
      });
      vrsta.sort(function (x, y) { return y.b - x.b; });
      return vrsta.slice(0, TN_MAX).map(function (x) { return x.a; });
    });
  }
  function kandEth(owner) {
    return jsonGet(ISCI.eth + checksum(owner) + '/safes/', 15000).then(function (j) { return (j && j.safes || []).map(function (a) { return String(a).toLowerCase(); }); });
  }
  function preveriKand(ch, owner, list) {
    var out = [], kos = [];
    for (var i = 0; i < list.length; i += 40) kos.push(list.slice(i, i + 40));
    return kos.reduce(function (pr, part) {
      return pr.then(function () {
        var k = []; part.forEach(function (a, j) { k.push(klic(j * 2, a, S.owners)); k.push(klic(j * 2 + 1, a, S.threshold)); });
        return rpc(ch, k).then(function (r) {
          part.forEach(function (a, j) {
            var ow = res(r[j * 2]), th = res(r[j * 2 + 1]);
            if (!ow || ow.length < 130 || !th || th.length < 66) return;
            var n = Number(w(ow, 1)); if (!(n > 0 && n < 50) || ow.length < 2 + 64 * (2 + n)) return;
            var owners = []; for (var q = 0; q < n; q++) owners.push('0x' + ow.slice(2 + 64 * (2 + q) + 24, 2 + 64 * (3 + q)));
            if (!owners.some(function (o) { return enako(o, owner); })) return;
            out.push({ ch: ch, a: a, owners: owners, th: Number(w(th, 0)) });
          });
        });
      });
    }, Promise.resolve()).then(function () {
      if (!out.length) return out;
      var k = [];
      out.forEach(function (s, j) { k.push({ jsonrpc: '2.0', id: j * 3, method: 'eth_getBalance', params: [s.a, 'latest'] }); k.push(klic(j * 3 + 1, HEX, S.count + pa(s.a))); k.push(klic(j * 3 + 2, HEX, S.bal + pa(s.a))); });
      return rpc(ch, k).then(function (r) { out.forEach(function (s, j) { s.nat = BigInt(res(r[j * 3]) || '0x0'); s.st = Number(w(res(r[j * 3 + 1]), 0)); s.hex = w(res(r[j * 3 + 2]), 0); }); return out; });
    });
  }
  function fstat(t, err) { var s = $('sm-fstat'); s.textContent = t || ''; s.className = 'sm-stat' + (err ? ' err' : ''); }
  function najdi() {
    var owner = $('sm-fown').value.trim(), box = $('sm-fres');
    if (!jeNaslov(owner)) { fstat('Enter an owner address (0x\u2026, 40 hex characters).', true); return; }
    if (st.isce) return;
    st.isce = true; box.textContent = ''; fstat('Searching PulseChain, Ethereum and the PulseChain testnet\u2026');
    var opombe = [];
    // 2.1.0: the status names the sources still being asked, so a slow or unreachable one is visible (no silent wait)
    var caka = ['PulseChain explorer', 'Safe API (Ethereum)', 'PulseChain testnet'];
    function konec(ime) { return function (x) { caka = caka.filter(function (y) { return y !== ime; }); if (caka.length) fstat('Searching\u2026 still waiting for: ' + caka.join(', ') + ' (each gives up after 15\u201330 s).'); return x; }; }
    function sporoci(e) { return e && e.name === 'AbortError' ? 'no answer in time' : (e && e.message || String(e)); }
    var pP = kandPls(owner).catch(function (e) { opombe.push('PulseChain explorer: ' + sporoci(e)); return []; }).then(konec('PulseChain explorer'));
    var pE = kandEth(owner).catch(function (e) { opombe.push('Safe API (Ethereum): ' + sporoci(e)); return []; }).then(konec('Safe API (Ethereum)'));
    var pT = kandTpls().catch(function (e) { opombe.push('PulseChain testnet RPC: ' + sporoci(e)); return []; }).then(konec('PulseChain testnet'));
    Promise.all([pP, pE, pT]).then(function (r) {
      var vsi = {}; r[0].concat(r[1]).forEach(function (a) { if (jeNaslov(a)) vsi[a] = 1; });
      var list = Object.keys(vsi);
      var tn = r[2].filter(function (a) { return jeNaslov(a); });
      fstat('Checking ' + (list.length + tn.length) + ' candidate address' + (list.length + tn.length === 1 ? '' : 'es') + '\u2026');
      return Promise.all([
        preveriKand('pls', owner, list).catch(function (e) { opombe.push('PulseChain RPC: ' + e.message); return []; }),
        preveriKand('eth', owner, list).catch(function (e) { opombe.push('Ethereum RPC: ' + e.message); return []; }),
        preveriKand('tpls', owner, tn).catch(function (e) { opombe.push('PulseChain testnet RPC: ' + e.message); return []; })
      ]);
    }).then(function (r) { risiNajdene(r[0].concat(r[1], r[2]), owner, opombe); })
      .catch(function (e) { fstat(e.message || String(e), true); })
      .then(function () { st.isce = false; });
  }
  function risiNajdene(list, owner, opombe) {
    var box = $('sm-fres'); box.textContent = '';
    var RED = { pls: 0, eth: 1, tpls: 2 };
    list.sort(function (a, b) { return (b.st - a.st) || (RED[a.ch] - RED[b.ch]); });
    var meja = 'PulseChain: found from the owner\u2019s own transactions, so a Safe this owner never sent a transaction to is not listed. Ethereum: from the Safe Transaction Service. PulseChain testnet: Safes created with the official Safe 1.3.0 factory in about the last year. Every result is confirmed on chain (getOwners).';
    if (!list.length) { fstat('No Safes found where ' + kratko(owner) + ' is an owner.' + (opombe.length ? ' (' + opombe.join('; ') + ')' : ''), !!opombe.length); box.appendChild(el('div', 'sm-stat', meja)); return; }
    fstat(list.length + ' Safe' + (list.length === 1 ? '' : 's') + ' with ' + kratko(owner) + ' as owner.' + (opombe.length ? ' Partly incomplete: ' + opombe.join('; ') + '.' : ''), !!opombe.length);
    var tw = el('div', 'sm-tw'), t = el('table', 'sm-t'), th = el('tr');
    ['Safe', 'Chain', 'Signatures', 'HEX stakes', 'Balance', 'Other owners', ''].forEach(function (x) { th.appendChild(el('th', null, x)); });
    var thead = el('thead'); thead.appendChild(th); t.appendChild(thead);
    var tb = el('tbody');
    list.forEach(function (s) {
      var c = CH[s.ch], r = el('tr');
      var c1 = el('td'); var b = el('b', null, kratko(s.a)); b.title = s.a; c1.appendChild(b); r.appendChild(c1);
      r.appendChild(el('td', null, c.name));
      r.appendChild(el('td', null, s.th + ' of ' + s.owners.length));
      r.appendChild(el('td', null, String(s.st)));
      var c5 = el('td', null, fmt(s.nat, 18) + ' ' + c.sym); if (s.hex > 0n) c5.appendChild(el('span', 'sm-sub', fmt(s.hex, 8) + ' HEX')); r.appendChild(c5);
      var drugi = s.owners.filter(function (o) { return !enako(o, owner); });
      var c6 = el('td'); drugi.forEach(function (o) { c6.appendChild(el('span', 'sm-sub', checksum(o))); }); /* 2.1.6: checksum */ if (!drugi.length) c6.textContent = '\u2014'; r.appendChild(c6);
      var c7 = el('td', 'sm-act'); c7.appendChild(gumb('Open', 'sm-btn-p', function () { odpri(s.a, s.ch); })); r.appendChild(c7);
      ['Safe', 'Chain', 'Signatures', 'HEX stakes', 'Balance', 'Other owners', ''].forEach(function (l, i) { if (r.children[i] && l) r.children[i].setAttribute('data-l', l); });
      tb.appendChild(r);
    });
    t.appendChild(tb); tw.appendChild(t); box.appendChild(tw);
    box.appendChild(el('div', 'sm-stat', meja + ' With 1 signature needed, every owner listed can act alone: make sure you know all of them.'));
  }
  function odpri(a, ch) {
    st.ch = ch;
    [].slice.call(document.querySelectorAll('.sm-ch[data-ch]')).forEach(function (x) { x.classList.toggle('on', x.getAttribute('data-ch') === ch); });
    $('sm-addr').value = a; nalozi();
    try { $('sm-addr').scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
  }

  /* ---------- 1.3.0: SAFE token (SafeDAO) allocations, Ethereum only ---------- */
  // Allocation files are Safe's own (the same ones Safe{Wallet}'s governance app reads); amounts and claims are
  // then read from the vesting contracts on chain. Only the Safe itself (the vesting owner) can claim.
  var SAFEDATA = 'https://safe-claiming-app-data.safe.global/allocations/1/';
  var SV = { vest: '0x9fb0c41d', calc: '0xd7faa145', deadline: '0x8899f311', claim: '0x166bbd3b' };
  var MAX128 = (1n << 128n) - 1n;
  var IME_DOD = { user: 'User airdrop (2022)', user_v2: 'User airdrop 2 (SEP #5)', ecosystem: 'Ecosystem', investor: 'Investor', sap_boosted: 'Safe Activity Rewards', sap_unboosted: 'Safe Activity Rewards' };
  function risiSafeTok() {
    var box = $('sm-safetok');
    if (st.ch !== 'eth') { box.hidden = true; box.textContent = ''; return; }
    box.hidden = false; box.textContent = '';
    box.appendChild(el('div', 'sm-lbl', 'SAFE tokens (SafeDAO airdrop) \u2014 Ethereum'));
    var s1 = el('div', 'sm-stat', 'Reading allocations\u2026'); box.appendChild(s1);
    var safe = st.safe, zap = st.zap;
    jsonGet(SAFEDATA + checksum(safe) + '.json').catch(function (e) { if (/HTTP 40[34]/.test(e.message)) return []; throw e; }).then(function (al) {
      if (!Array.isArray(al)) al = [];
      al = al.filter(function (a) { return a && jeNaslov(a.contract) && /^0x[0-9a-fA-F]{64}$/.test(a.vestingId || ''); });
      if (!al.length) return [];
      var k = [];
      al.forEach(function (a, j) { var id = a.vestingId.slice(2); k.push(klic(j * 3, a.contract, SV.vest + id)); k.push(klic(j * 3 + 1, a.contract, SV.calc + id)); k.push(klic(j * 3 + 2, a.contract, SV.deadline)); });
      return rpc('eth', k).then(function (r) {
        return al.map(function (a, j) {
          var v = res(r[j * 3]), c = res(r[j * 3 + 1]), dl = Number(w(res(r[j * 3 + 2]), 0));
          var redeemed = !!v && v.length >= 2 + 64 * 9 && !enako('0x' + v.slice(26, 66), ZERO);
          var amount = redeemed ? w(v, 5) : BigInt(a.amount || 0), claimed = redeemed ? w(v, 6) : 0n;
          var vested = redeemed && c ? w(c, 0) : 0n;
          return { a: a, redeemed: redeemed, amount: amount, claimed: claimed, vested: vested, claimable: vested > claimed ? vested - claimed : 0n,
            cancelled: redeemed && w(v, 8) === 1n, expired: !redeemed && dl * 1000 < Date.now(), deadline: dl };
        });
      });
    }).then(function (list) {
      if (zap !== st.zap || !enako(safe, st.safe) || st.ch !== 'eth') return;
      risiSafeTokTab(box, s1, list);
    }).catch(function (e) { s1.textContent = 'Could not read SAFE allocations: ' + (e.message || e); s1.className = 'sm-stat err'; });
  }
  function risiSafeTokTab(box, s1, list) {
    if (!list.length) { s1.textContent = 'No SAFE allocation for this Safe.'; return; }
    s1.textContent = '';
    var ok = jazLastnik();
    var H = ['Allocation', 'Total', 'Claimed', 'Claimable now', 'Status', 'Actions'];
    var tw = el('div', 'sm-tw'), t = el('table', 'sm-t'), th = el('tr');
    H.forEach(function (x) { th.appendChild(el('th', null, x)); });
    var thead = el('thead'); thead.appendChild(th); t.appendChild(thead);
    var tb = el('tbody');
    list.forEach(function (x) {
      var r = el('tr'), c1 = el('td');
      c1.appendChild(el('b', null, IME_DOD[x.a.tag] || x.a.tag || 'Allocation'));
      c1.appendChild(el('span', 'sm-sub', 'contract ' + kratko(x.a.contract)));
      r.appendChild(c1);
      r.appendChild(el('td', null, fmt(x.amount, 18, 2) + ' SAFE'));
      r.appendChild(el('td', null, fmt(x.claimed, 18, 2)));
      r.appendChild(el('td', null, x.claimable > 0n ? fmt(x.claimable, 18, 2) + ' SAFE' : '\u2014'));
      var stt;
      if (x.cancelled) stt = 'Cancelled';
      else if (x.redeemed) stt = x.claimable > 0n ? (x.vested < x.amount ? 'Claimable (still vesting)' : 'Claimable') : (x.vested < x.amount ? 'Vesting' : 'Fully claimed');
      else stt = x.expired ? 'Expired ' + new Date(x.deadline * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) + ' (never activated)' : 'Not activated yet \u2014 activate it in Safe{Wallet}';
      r.appendChild(el('td', null, stt));
      var c6 = el('td', 'sm-act'), acts = el('div', 'sm-acts');
      if (x.redeemed && x.claimable > 0n && !x.cancelled) {
        var id = x.a.vestingId.slice(2), kol = fmt(x.claimable, 18, 2);
        acts.appendChild(gumb('Claim to the Safe', 'sm-btn-p', function () { izvedi(x.a.contract, 0n, SV.claim + id + pa(st.safe) + p64(MAX128), 'Claim ' + kol + ' SAFE to the Safe'); }, !ok));
        acts.appendChild(gumb('Claim to my wallet', null, function () { if (!st.acc) { povezi(); return; } izvedi(x.a.contract, 0n, SV.claim + id + pa(st.acc) + p64(MAX128), 'Claim ' + kol + ' SAFE to ' + kratko(st.acc)); }, !ok));
      }
      c6.appendChild(acts); r.appendChild(c6);
      H.forEach(function (l, i) { if (r.children[i]) r.children[i].setAttribute('data-l', l); });
      tb.appendChild(r);
    });
    t.appendChild(tb); tw.appendChild(t); box.appendChild(tw);
    box.appendChild(el('div', 'sm-stat', 'Allocations come from Safe\u2019s own allocation files (the same ones Safe{Wallet} uses) and are checked on chain. Claiming calls claimVestedTokens on the SafeDAO vesting contract from the Safe \u2014 only the Safe itself can claim. "Claim to my wallet" sends the SAFE straight to your connected wallet. "Expired": the allocation was never activated before its deadline and can no longer be claimed.'));
  }

  /* ---------- 1.4.0: owners and threshold (Safe OwnerManager, called by the Safe on itself) ---------- */
  // prevOwner comes from the linked list order returned by getOwners (first owner -> SENTINEL 0x..01).
  // Guards: the connected owner can never be removed or swapped out here (no self lock-out), the last owner
  // can't be removed, threshold must stay within 1..owners, and a threshold above 1 needs an extra confirmation
  // because this page only executes for threshold-1 Safes.
  var SO = { add: '0x0d582f13', remove: '0xf8dc5dd9', swap: '0xe318b52b', thr: '0x694e80c3' };
  var SENTINEL = '0x0000000000000000000000000000000000000001';
  function risiOwners() {
    var d = st.d, c = CH[st.ch], box = $('sm-owners'); box.hidden = false; box.textContent = '';
    var ok = jazLastnik();
    box.appendChild(el('div', 'sm-lbl', 'Owners and signatures \u2014 ' + c.name));
    var row = el('div', 'sm-row');
    var akc = el('select', 'sm-in');
    [['add', 'Add an owner'], ['swap', 'Replace an owner'], ['remove', 'Remove an owner'], ['thr', 'Change signatures needed']].forEach(function (x) { var o = el('option', null, x[1]); o.value = x[0]; akc.appendChild(o); });
    var nov = el('input', 'sm-in'); nov.placeholder = 'New owner address 0x\u2026'; nov.spellcheck = false;
    var star = el('select', 'sm-in');
    d.owners.forEach(function (o) { var op = el('option', null, kratko(o) + (enako(o, st.acc) ? ' (connected)' : '')); op.value = o; star.appendChild(op); });
    var prag = el('input', 'sm-in sm-sm'); prag.inputMode = 'numeric'; prag.placeholder = 'Signatures needed'; prag.value = String(d.threshold);
    var pragL = el('label'); pragL.style.cssText = 'display:flex;align-items:center;gap:8px;flex:0 0 auto;font-size:13px;color:#a7a1c4;white-space:nowrap';
    pragL.appendChild(document.createTextNode('Signatures needed after:')); prag.style.flex = '0 0 90px'; prag.style.minWidth = '0'; pragL.appendChild(prag);
    row.appendChild(akc); row.appendChild(star); row.appendChild(nov); row.appendChild(pragL);
    box.appendChild(row);
    var pred = el('div', 'sm-stat'); box.appendChild(pred);
    var potrdi = el('label', 'sm-stat'); var chk = el('input'); chk.type = 'checkbox'; potrdi.appendChild(chk);
    potrdi.appendChild(document.createTextNode(' I understand: with more than 1 signature needed, every later action needs that many owners to sign (this page passes a signing request between them).'));
    potrdi.hidden = true; box.appendChild(potrdi);
    var opozorilo = el('div', 'sm-warn'); opozorilo.hidden = true; box.appendChild(opozorilo);
    var go = gumb('Review and send', 'sm-btn-p', poslji, true);
    var vrsta2 = el('div', 'sm-acts'); vrsta2.style.marginTop = '10px'; vrsta2.appendChild(go); box.appendChild(vrsta2);
    box.appendChild(el('div', 'sm-stat', 'Changes apply only on ' + c.name + '. The same Safe address on the other chain keeps its own owners. You cannot remove or replace the wallet you are connected with here: add the new owner first, connect with it, then remove the old one. Simulated first, then confirmed in your wallet.'));
    var kodaPomnilnik = {};
    function plan() {
      var a = akc.value, N = d.owners.length, T = Number(String(prag.value).trim());
      nov.hidden = !(a === 'add' || a === 'swap'); star.hidden = !(a === 'remove' || a === 'swap'); pragL.style.display = a === 'swap' ? 'none' : 'flex';
      if (a === 'swap') T = d.threshold;
      var ow = d.owners.slice(), n = nov.value.trim(), s = star.value, e = null, data = null, opis = '';
      var idx = ow.findIndex(function (o) { return enako(o, s); }), prev = idx > 0 ? ow[idx - 1] : SENTINEL;
      if (!/^\d+$/.test(String(T)) ) e = 'Signatures needed must be a whole number.';
      if (!e && (a === 'add' || a === 'swap')) {
        if (!jeNaslov(n)) e = 'Enter the new owner address (0x\u2026, 40 hex characters).';
        else if (enako(n, ZERO) || enako(n, SENTINEL) || enako(n, st.safe)) e = 'This address cannot be an owner.';
        else if (jeBurn(n)) e = 'This is a burn address that nobody controls \u2014 it cannot be an owner.';   // 2.0.10
        else if (ow.some(function (o) { return enako(o, n); })) e = 'This address is already an owner.';
      }
      if (!e && (a === 'remove' || a === 'swap') && enako(s, st.acc)) e = 'You are connected with this owner. Connect with another owner to remove or replace it.';
      if (!e && a === 'remove' && N < 2) e = 'The last owner cannot be removed.';
      if (!e) {
        if (a === 'add') { ow.push(n); if (T < 1 || T > ow.length) e = 'Signatures needed must be from 1 to ' + ow.length + '.'; else { data = SO.add + pa(n) + p64(T); opis = 'Add owner ' + kratko(n) + ', ' + T + ' of ' + ow.length; } }
        else if (a === 'remove') { ow.splice(idx, 1); if (T < 1 || T > ow.length) e = 'Signatures needed must be from 1 to ' + ow.length + '.'; else { data = SO.remove + pa(prev) + pa(s) + p64(T); opis = 'Remove owner ' + kratko(s) + ', ' + T + ' of ' + ow.length; } }
        else if (a === 'swap') { ow[idx] = n; data = SO.swap + pa(prev) + pa(s) + pa(n); opis = 'Replace owner ' + kratko(s) + ' with ' + kratko(n); }
        else { if (T < 1 || T > N) e = 'Signatures needed must be from 1 to ' + N + '.'; else if (T === d.threshold) e = 'That is the current value.'; else { data = SO.thr + p64(T); opis = 'Change signatures needed to ' + T + ' of ' + N; } }
      }
      return { e: e, data: data, opis: opis, ow: ow, T: T, a: a, n: n };
    }
    function prikazi() {
      var p = plan(); pred.textContent = ''; opozorilo.hidden = true;
      potrdi.hidden = !(p.data && p.T > 1); if (potrdi.hidden) chk.checked = false;
      if (p.e) { pred.textContent = p.e; pred.className = 'sm-stat' + ((p.a === 'add' || p.a === 'swap') && !nov.value.trim() ? '' : ' err'); go.disabled = true; return; }   // 2.0.7: no red text before typing
      pred.className = 'sm-stat';
      pred.appendChild(el('div', null, 'Before: ' + d.threshold + ' of ' + d.owners.length + ' \u2014 ' + d.owners.map(kratko).join(', ')));
      var po = el('div'); po.appendChild(el('b', null, 'After: ' + p.T + ' of ' + p.ow.length + ' \u2014 ' + p.ow.map(kratko).join(', '))); pred.appendChild(po);
      go.disabled = !ok || (p.T > 1 && !chk.checked);
      if (ok && p.T > 1 && !chk.checked) pred.appendChild(el('div', null, 'Tick \u201cI understand\u201d below to continue.'));   // 2.0.6
      if ((p.a === 'add' || p.a === 'swap') && jeNaslov(p.n)) {
        var key = p.n.toLowerCase() + st.ch;
        if (key in kodaPomnilnik) {
          var code = kodaPomnilnik[key];
          if (code && code !== '0x') {   // 2.0.2: this page cannot sign for a contract owner (e.g. another Safe)
            var brez = p.ow.length - 1, nujen = p.T > brez;
            opozorilo.textContent = 'The new owner ' + kratko(p.n) + ' is a contract on ' + c.name + ' (for example another Safe), not a regular wallet. Safe Manager cannot sign for a contract owner: its approval can only come from Safe{Wallet} or another tool. ' +
              (nujen ? 'With ' + p.T + ' of ' + p.ow.length + ' its approval would be needed for every transaction, so this change is blocked here: you could lock this Safe for Safe Manager. Lower the signatures needed to at most ' + brez + ', or use Safe{Wallet}.' : (brez === 1 ? 'The other owner' : 'The other ' + brez + ' owners') + ' can still reach ' + p.T + (p.T === 1 ? ' signature' : ' signatures') + ' without it, as long as ' + (brez === 1 ? 'it is a regular wallet.' : 'they are regular wallets.'));
            opozorilo.hidden = false;
            if (nujen) go.disabled = true;
          }
        } else rpc(st.ch, [{ jsonrpc: '2.0', id: 0, method: 'eth_getCode', params: [p.n, 'latest'] }]).then(function (r) { kodaPomnilnik[key] = res(r[0]); if (nov.value.trim().toLowerCase() === p.n.toLowerCase()) prikazi(); }, function () {});
      }
    }
    function poslji() {
      var p = plan(); if (p.e || !p.data) { prikazi(); return; }
      if (go.disabled) return;
      if (p.T > 1 && !chk.checked) return;
      izvedi(st.safe, 0n, p.data, p.opis);
    }
    [akc, star, prag, chk].forEach(function (x) { x.addEventListener('change', prikazi); });
    [nov, prag].forEach(function (x) { x.addEventListener('input', prikazi); });
    prikazi();
  }

  /* ---------- 1.6.0: create a new Safe (Safe 1.3.0, official contracts, same addresses on every chain here) ---------- */
  // createProxyWithNonce(singleton, setup(...), saltNonce) on SafeProxyFactory. The new address is computed in advance
  // with CREATE2 and must match what the simulation returns; otherwise nothing is sent.
  var SF = {
    factory: '0xa6b71e26c5e0845f74c812102ca7114b6a896ab2', singleton: '0xd9db270c1b5e3bd161e8c8503c55ceabee709552',
    fallback: '0xf48f2b2d2a534e402487b3ee7c18c33aec0fe5e4', setup: '0xb63e800d', create: '0x1688f0b9', code: '0x53e5d935',
    evCreate: '0x4f51faf6c4561ff95f067657e43439f0f856d97c04d9ec9070a6199ad418e235'
  };
  function hb(h) { h = h.replace(/^0x/, ''); var a = []; for (var i = 0; i < h.length; i += 2) a.push(parseInt(h.substr(i, 2), 16)); return a; }
  function setupData(owners, T) {
    var N = owners.length, dataOff = 32 * 8 + 32 * (1 + N);
    var s = SF.setup + p64(256) + p64(T) + pa(ZERO) + p64(dataOff) + pa(SF.fallback) + pa(ZERO) + p64(0) + pa(ZERO);
    s += p64(N); owners.forEach(function (o) { s += pa(o); });
    return s + p64(0);
  }
  function createData(init, salt) {
    var b = init.slice(2), len = b.length / 2, pad = b + '0'.repeat((64 - (b.length % 64)) % 64);
    return SF.create + pa(SF.singleton) + p64(96) + p64(salt) + p64(len) + pad;
  }
  function napovej(init, salt, proxyCode) {
    var s = keccak256(hb(keccak256(hb(init)) + p64(salt)));
    var h = keccak256(hb(proxyCode + pa(SF.singleton)));
    return checksum('0x' + keccak256(hb('ff' + SF.factory.slice(2) + s + h)).slice(24));
  }
  function verigaZa(ch) {
    var c = CH[ch];
    function stikalo() { return eth().request({ method: 'wallet_switchEthereumChain', params: [{ chainId: c.hex }] }); }
    if (st.walletCh === c.hex) return Promise.resolve();
    return stikalo().catch(function (e) {
      if (!(e && (e.code === 4902 || /unrecognized|not added|unknown chain/i.test(e.message || ''))) || !c.add) throw e;
      return eth().request({ method: 'wallet_addEthereumChain', params: [c.add] }).then(stikalo);
    }).then(function () { st.walletCh = c.hex; osveziAcc(); });
  }
  // 2.0.5: optional preveri() -> Promise<boolean>: true once the result is visible on chain even if the wallet
  // replaced (sped up) the transaction, so this hash is never mined
  function cakajNa(ch, hash, preveri) {
    return new Promise(function (ok) {
      var n = 0;
      function naprej() { if (++n < 90) setTimeout(poll, 4000); else ok(null); }
      function poll() {
        rpc(ch, [{ jsonrpc: '2.0', id: 0, method: 'eth_getTransactionReceipt', params: [hash] }]).then(function (r) {
          var rc = res(r[0]); if (rc) { ok(rc); return; }
          if (!preveri) { naprej(); return; }
          // 2.0.8: the result may be visible on one RPC node before the receipt is - ask for the receipt once more
          preveri().then(function (da) {
            if (!da) { naprej(); return; }
            rpc(ch, [{ jsonrpc: '2.0', id: 0, method: 'eth_getTransactionReceipt', params: [hash] }]).then(function (r2) { var rc2 = res(r2[0]); ok(rc2 || { status: '0x1', logs: [], zamenjana: true }); }, function () { ok({ status: '0x1', logs: [], zamenjana: true }); });
          }, naprej);
        }, naprej);
      }
      poll();
    });
  }
  // 2.0.5: on the PulseChain testnet wallets often pick a priority fee of ~0 (its RPC suggests nonsense fees), and the
  // transaction never gets mined. There this page suggests 2 gwei priority and 2 x base fee + 2 gwei max; the wallet can
  // still change it. On PulseChain and Ethereum nothing is added: the wallet's own estimate is used.
  function poslji(ch, tx) {
    var t = {}; Object.keys(tx).forEach(function (k) { t[k] = tx[k]; });
    var pred = ch !== 'tpls' ? Promise.resolve() : rpc(ch, [{ jsonrpc: '2.0', id: 0, method: 'eth_getBlockByNumber', params: ['latest', false] }]).then(function (r) {
      var bl = res(r[0]); if (!bl || !bl.baseFeePerGas) return;
      var tip = 2000000000n; t.maxPriorityFeePerGas = '0x' + tip.toString(16); t.maxFeePerGas = '0x' + (BigInt(bl.baseFeePerGas) * 2n + tip).toString(16);
    }, function () {});
    return pred.then(function () { return eth().request({ method: 'eth_sendTransaction', params: [t] }); });
  }
  function risiCreate() {
    var box = $('sm-create'); box.textContent = '';
    box.appendChild(el('div', 'sm-lbl', 'Create a new Safe'));
    var cr = { ch: 'pls', rows: [], salt: null, last: null };
    var chs = el('div', 'sm-chains');
    Object.keys(CH).forEach(function (k) { var b = el('button', 'sm-ch' + (k === cr.ch ? ' on' : ''), CH[k].name); b.type = 'button'; b.setAttribute('data-crch', k); b.addEventListener('click', function () { cr.ch = k; [].slice.call(chs.children).forEach(function (x) { x.classList.toggle('on', x === b); }); prikazi(); }); chs.appendChild(b); });
    // 2.0.6: the chain chosen at the top also becomes the chain for a new Safe (it can still be changed here)
    st.izberiCreateCh = function (k) { if (!CH[k] || cr.ch === k) return; cr.ch = k; [].slice.call(chs.children).forEach(function (x) { x.classList.toggle('on', x.getAttribute('data-crch') === k); }); prikazi(); };
    box.appendChild(chs);
    var lst = el('div'); lst.style.marginTop = '10px'; box.appendChild(lst);
    function vrstica(v) {
      var r = el('div', 'sm-row'); r.style.marginTop = '8px';
      var i = el('input', 'sm-in'); i.placeholder = 'Owner address 0x\u2026'; i.spellcheck = false; i.value = v || ''; i.addEventListener('input', function () { delete i.dataset.auto; prikazi(); });
      var x = gumb('Remove', null, function () { if (cr.rows.length > 1) { lst.removeChild(r); cr.rows.splice(cr.rows.indexOf(i), 1); prikazi(); } });
      r.appendChild(i); r.appendChild(x); lst.appendChild(r); cr.rows.push(i);
    }
    vrstica(st.acc || ''); if (st.acc) cr.rows[0].dataset.auto = '1';   // 2.1.1: filled by the page, not typed
    var r2 = el('div', 'sm-row'); r2.style.marginTop = '10px';
    r2.appendChild(gumb('+ Add owner', null, function () { vrstica(''); prikazi(); }));
    var pl = el('label'); pl.style.cssText = 'display:flex;align-items:center;gap:8px;flex:0 0 auto;font-size:13px;color:#a7a1c4;white-space:nowrap';
    pl.appendChild(document.createTextNode('Signatures needed:'));
    var prag = el('input', 'sm-in sm-sm'); prag.inputMode = 'numeric'; prag.value = '1'; prag.style.flex = '0 0 90px'; prag.style.minWidth = '0'; prag.addEventListener('input', prikazi);
    pl.appendChild(prag); r2.appendChild(pl); box.appendChild(r2);
    var pred = el('div', 'sm-stat'); box.appendChild(pred);
    var potrdi = el('label', 'sm-stat'); var chk = el('input'); chk.type = 'checkbox'; chk.addEventListener('change', prikazi); potrdi.appendChild(chk);
    potrdi.appendChild(document.createTextNode(' I understand: with more than 1 signature needed, every action of the new Safe needs that many owners to sign (this page passes a signing request between them).'));
    box.appendChild(potrdi);
    var opoz = el('div', 'sm-warn'); opoz.hidden = true; box.appendChild(opoz);
    var go = gumb('Review and create', 'sm-btn-p', function () { ustvari(null); }, true);
    var r3 = el('div', 'sm-acts'); r3.style.marginTop = '10px'; r3.appendChild(go); box.appendChild(r3);
    var rez = el('div'); box.appendChild(rez);
    box.appendChild(el('div', 'sm-stat', 'Uses the official Safe 1.3.0 contracts (the same version as Staker app accounts). You pay the gas from your connected wallet. The new address is computed in advance and checked against a simulation before anything is sent. After it is created you can create the same Safe on another chain: it then gets the same address there.'));
    var crKoda = {};
    function plan() {
      var ow = cr.rows.map(function (i) { return i.value.trim(); }), T = String(prag.value).trim(), e = null;
      if (ow.some(function (o) { return !jeNaslov(o); })) e = 'Every owner must be a valid address (0x\u2026, 40 hex characters).';
      else if (ow.some(function (o) { return enako(o, ZERO) || enako(o, SENTINEL); })) e = 'The zero address cannot be an owner.';
      else if (ow.some(jeBurn)) e = 'A burn address that nobody controls cannot be an owner.';   // 2.0.10
      else if (ow.some(function (o, i) { return ow.findIndex(function (q) { return enako(q, o); }) !== i; })) e = 'The same owner is listed twice.';
      else if (!/^\d+$/.test(T) || Number(T) < 1 || Number(T) > ow.length) e = 'Signatures needed must be from 1 to ' + ow.length + '.';
      return { e: e, ow: ow, T: Number(T) };
    }
    function prikazi() {
      if (st.acc && cr.rows.length && !cr.rows.some(function (i) { return i.value.trim(); })) { cr.rows[0].value = st.acc; cr.rows[0].dataset.auto = '1'; }
      // 2.1.1: after a wallet switch the owner the page filled in itself follows the wallet (typed owners are never changed;
      // if the new wallet is already listed, the previous one stays so no owner is lost)
      if (st.acc) cr.rows.forEach(function (i) { if (i.dataset.auto && !enako(i.value.trim(), st.acc) && !cr.rows.some(function (o) { return o !== i && enako(o.value.trim(), st.acc); })) i.value = st.acc; });
      var p = plan(); pred.textContent = ''; opoz.hidden = true;
      // 2.0.11: the result of the previous creation is removed once owners or the threshold no longer match it
      if (cr.last && !st.busy && rez.querySelector('.sm-ok') && (p.T !== cr.last.T || p.ow.length !== cr.last.ow.length || p.ow.some(function (o, i) { return !enako(o, cr.last.ow[i]); }))) rez.textContent = '';
      potrdi.hidden = !(!p.e && p.T > 1); if (potrdi.hidden) chk.checked = false;
      if (p.e && !st.acc && cr.rows.length === 1 && !cr.rows[0].value.trim()) { pred.textContent = 'Connect your wallet (top right): it becomes the first owner and pays the gas. You can add more owners.'; pred.className = 'sm-stat'; go.disabled = true; return; }
      if (p.e) { pred.textContent = p.e; pred.className = 'sm-stat err'; go.disabled = true; return; }
      pred.className = 'sm-stat';
      pred.appendChild(el('b', null, 'New Safe on ' + CH[cr.ch].name + ': ' + p.T + ' of ' + p.ow.length + ' \u2014 ' + p.ow.map(kratko).join(', ')));
      var w = [];
      if (st.acc && !p.ow.some(function (o) { return enako(o, st.acc); })) w.push('Your connected wallet ' + kratko(st.acc) + ' is not an owner: you will not be able to use the new Safe with it.');
      // 2.0.2: owners that are contracts (e.g. another Safe) cannot sign on this page
      var neznani = p.ow.filter(function (o) { return !((o.toLowerCase() + cr.ch) in crKoda); });
      if (neznani.length) rpc(cr.ch, neznani.map(function (o, i) { return { jsonrpc: '2.0', id: i, method: 'eth_getCode', params: [o, 'latest'] }; })).then(function (r) { neznani.forEach(function (o, i) { crKoda[o.toLowerCase() + cr.ch] = res(r[i]) || '0x'; }); prikazi(); }, function () {});
      var pog = p.ow.filter(function (o) { var k = crKoda[o.toLowerCase() + cr.ch]; return k && k !== '0x'; }), blok = pog.length > 0 && p.T > p.ow.length - pog.length;
      if (pog.length) w.push('Owner ' + pog.map(kratko).join(', ') + ' is a contract on ' + CH[cr.ch].name + ' (for example another Safe), not a regular wallet. Safe Manager cannot sign for a contract owner. ' + (blok ? 'With ' + p.T + ' of ' + p.ow.length + ' its approval would be needed for every transaction, so creating this Safe is blocked here. Lower the signatures needed to at most ' + (p.ow.length - pog.length) + ', or use Safe{Wallet}.' : 'The other owners can still reach ' + p.T + (p.T === 1 ? ' signature' : ' signatures') + ' without it.'));
      if (w.length) { opoz.textContent = w.join(' '); opoz.hidden = false; }
      go.disabled = !st.acc || (p.T > 1 && !chk.checked) || blok;
      if (st.acc && !blok && p.T > 1 && !chk.checked) pred.appendChild(el('div', null, 'Tick \u201cI understand\u201d below to continue.'));   // 2.0.6
      if (!st.acc) { pred.appendChild(el('div', null, 'Connect your wallet (top right) to create it; it pays the gas.')); }
    }
    function ustvari(pon) {
      var p = pon ? { e: null, ow: pon.ow, T: pon.T } : plan(); if (p.e || st.busy) return;
      if (!st.acc) { povezi(); return; }
      var ch = pon ? pon.ch : cr.ch, c = CH[ch], salt = pon ? pon.salt : BigInt(Date.now()), init = setupData(p.ow, p.T), data = createData(init, salt), naslov = null;
      var opis = 'Create Safe ' + p.T + ' of ' + p.ow.length + ' on ' + c.name;
      st.busy = true; rez.textContent = '';
      log(opis + ': simulating\u2026');
      var k = [klic(0, SF.factory, SF.code), klic(1, SF.factory, data, st.acc)];
      p.ow.forEach(function (o, i) { k.push({ jsonrpc: '2.0', id: 2 + i, method: 'eth_getCode', params: [o, 'latest'] }); });
      rpc(ch, k).then(function (r) {
        var pc = res(r[0]); if (!pc) throw new Error('could not read the Safe factory on ' + c.name);
        var len = Number(w(pc, 1)), code = pc.slice(130, 130 + len * 2);
        naslov = napovej(init, salt, code);
        var sim = res(r[1]), e = napaka(r[1]);
        if (e || !sim) throw new Error('simulation failed \u2014 nothing was sent (' + (e || 'no result') + ')');
        var simA = '0x' + sim.slice(26, 66);
        if (!enako(simA, naslov)) throw new Error('the simulated address ' + kratko(simA) + ' does not match the computed one ' + kratko(naslov) + ' \u2014 nothing was sent');
        var pogodbe = p.ow.filter(function (o, i) { var cd = res(r[2 + i]); return cd && cd !== '0x'; });
        if (pogodbe.length && p.T > p.ow.length - pogodbe.length) throw new Error('owner ' + pogodbe.map(kratko).join(', ') + ' is a contract and its approval would be needed; Safe Manager cannot sign for it \u2014 nothing was sent');
        log(opis + ': simulation OK, new Safe will be ' + naslov + (pogodbe.length ? ' (owner ' + pogodbe.map(kratko).join(', ') + ' is a contract)' : '') + ' \u2014 confirm in your wallet', 'ok');
        return verigaZa(ch);
      }).then(function () {
        return poslji(ch, { from: st.acc, to: SF.factory, data: data, value: '0x0' });
      }).then(function (hash) {
        log(opis + ': sent ' + kratko(hash), 'ok', c.tx + hash);
        var preveri = function () { return rpc(ch, [{ jsonrpc: '2.0', id: 0, method: 'eth_getCode', params: [naslov, 'latest'] }]).then(function (r) { var k = res(r[0]); return !!k && k !== '0x'; }); };
        return cakajNa(ch, hash, preveri).then(function (rc) {
          var ok = rc && rc.status === '0x1', ustvarjen = null;
          if (ok) (rc.logs || []).forEach(function (l) { if (enako(l.address, SF.factory) && l.topics && l.topics[0] === SF.evCreate) ustvarjen = checksum('0x' + l.data.slice(26, 66)); });
          log(opis + (ok ? ': confirmed \u2014 ' + (ustvarjen || naslov) + (rc.zamenjana ? ' (found on chain by its result; your wallet may have replaced or sped up the transaction)' : '') : !rc ? NEPOTRJENO.replace('Press Load to check.', 'Check the address ' + naslov + ' with Load later.') : ': FAILED on chain'), ok ? 'ok' : !rc ? 'wait' : 'err', c.tx + hash);
          if (ok) {
            var a = ustvarjen || naslov; cr.last = { ow: p.ow, T: p.T, salt: salt };
            rez.appendChild(el('div', 'sm-ok', 'New Safe created on ' + c.name + ': ' + a));
            var ra = el('div', 'sm-acts'); ra.style.marginTop = '8px';
            ra.appendChild(gumb('Open', 'sm-btn-p', function () { odpri(a, ch); }));
            Object.keys(CH).forEach(function (k) { if (k !== ch) ra.appendChild(gumb('Create the same Safe on ' + CH[k].name + (k === 'tpls' ? '' : ' (mainnet, real ' + CH[k].sym + ')'), null, function () { ustvari({ ow: p.ow, T: p.T, salt: salt, ch: k }); })); });
            rez.appendChild(ra);
          }
        });
      }).catch(function (e) { log(opis + ': ' + (e && (e.message || e.code) || e), 'err'); })
        .then(function () { st.busy = false; });
    }
    prikazi();
    st.osveziCreate = prikazi;
  }

  /* ---------- 1.7.0: your own PulseChain RPC (local package only) ---------- */
  // When the page runs from the local package (127.0.0.1 / localhost), you can point it at your own PulseChain node,
  // e.g. PulseChain Lite RPC. It is tried first; if it does not answer, the public RPCs are used as before.
  // Only http(s)://127.0.0.1 or localhost with a port is accepted (the local server's CSP allows nothing else), and
  // the node must answer eth_chainId = 369. The website (HTTPS) cannot reach a local HTTP node, so it is hidden there.
  var LOKALNO = /^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname);
  var K_RPC = 'sm_rpc_pls';
  function mojRpc() { if (!LOKALNO) return ''; try { return localStorage.getItem(K_RPC) || ''; } catch (e) { return ''; } }
  function jeLokalniRpc(u) { return /^https?:\/\/(127\.0\.0\.1|localhost):\d{2,5}(\/[^\s]*)?$/.test(u || ''); }
  function risiRpc() {
    var box = $('sm-rpc'); if (!box || !LOKALNO) return;
    box.hidden = false; box.textContent = '';
    box.appendChild(el('div', 'sm-lbl', 'Your own PulseChain RPC (local version only)'));
    var r = el('div', 'sm-row');
    var inp = el('input', 'sm-in'); inp.placeholder = 'http://127.0.0.1:8545'; inp.spellcheck = false; inp.value = mojRpc();
    var st1 = el('div', 'sm-stat');
    function preveri(u) {
      st1.textContent = 'Checking ' + u + '\u2026'; st1.className = 'sm-stat';
      var ac = new AbortController(), t = setTimeout(function () { ac.abort(); }, 8000);
      return fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ac.signal,
        body: JSON.stringify([{ jsonrpc: '2.0', id: 0, method: 'eth_chainId', params: [] }, { jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }]) })
        .then(function (x) { clearTimeout(t); if (!x.ok) throw new Error('HTTP ' + x.status); return x.json(); })
        .then(function (j) {
          var po = {}; (Array.isArray(j) ? j : []).forEach(function (y) { po[y.id] = y.result; });
          if (String(po[0]).toLowerCase() !== '0x171') throw new Error('this node is not PulseChain (chain id ' + (po[0] ? parseInt(po[0], 16) : '?') + ', expected 369)');
          return parseInt(po[1], 16);
        });
    }
    var shrani = gumb('Use it', 'sm-btn-p', function () {
      var u = inp.value.trim().replace(/\/+$/, '');
      if (!jeLokalniRpc(u)) { st1.textContent = 'Enter a local address such as http://127.0.0.1:8545 (127.0.0.1 or localhost with a port).'; st1.className = 'sm-stat err'; return; }
      preveri(u).then(function (b) {
        try { localStorage.setItem(K_RPC, u); } catch (e) {}
        st1.textContent = 'Using your RPC first (PulseChain, block ' + b.toLocaleString('en-US') + '). If it stops answering, the public RPCs are used.'; st1.className = 'sm-stat ok';
        if (st.safe && st.ch === 'pls') nalozi();
      }, function (e) {
        var mreza = e.name === 'AbortError' || e instanceof TypeError;
        st1.textContent = 'Not used: ' + (e.name === 'AbortError' ? 'no answer in 8 s' : (e.message || e)) + '.' + (mreza ? ' Is the node running? It must also allow requests from ' + location.origin + ' (CORS).' : ''); st1.className = 'sm-stat err';
      });
    });
    var brisi = gumb('Stop using', null, function () { try { localStorage.removeItem(K_RPC); } catch (e) {} inp.value = ''; st1.textContent = 'Public RPCs only.'; st1.className = 'sm-stat'; if (st.safe && st.ch === 'pls') nalozi(); });
    r.appendChild(inp); r.appendChild(shrani); r.appendChild(brisi); box.appendChild(r); box.appendChild(st1);
    box.appendChild(el('div', 'sm-stat', 'For example PulseChain Lite RPC on this computer. It is tried first for PulseChain; Ethereum, the testnet and "Find" still use public services. Your wallet sends transactions through its own RPC \u2014 set your node there too if you want that path independent as well.'));
    var u0 = mojRpc();
    if (u0) preveri(u0).then(function (b) { st1.textContent = 'Using your RPC first (PulseChain, block ' + b.toLocaleString('en-US') + ').'; st1.className = 'sm-stat ok'; }, function (e) { st1.textContent = 'Saved RPC is not answering (' + (e.message || e) + ') \u2014 the public RPCs are used.'; st1.className = 'sm-stat err'; });
    else st1.textContent = 'Public RPCs only.';
  }

  /* ---------- start ---------- */
  function zacni() {
    [].slice.call(document.querySelectorAll('.sm-ch[data-ch]')).forEach(function (b) {
      b.addEventListener('click', function () {
        st.ch = b.getAttribute('data-ch'); st.verRocno = true;
        [].slice.call(document.querySelectorAll('.sm-ch[data-ch]')).forEach(function (x) { x.classList.toggle('on', x === b); });
        if (st.izberiCreateCh) st.izberiCreateCh(st.ch);
        if (jeNaslov($('sm-addr').value.trim())) nalozi();
      });
    });
    $('sm-load').addEventListener('click', nalozi);
    $('sm-addr').addEventListener('keydown', function (e) { if (e.key === 'Enter') nalozi(); });
    $('sm-connect').addEventListener('click', povezi);
    risiCreate();
    risiRpc();
    risiPend();
    $('sm-fgo').addEventListener('click', najdi);
    $('sm-fown').addEventListener('keydown', function (e) { if (e.key === 'Enter') najdi(); });
    $('sm-fown').addEventListener('input', function () { delete $('sm-fown').dataset.auto; });
    $('sm-fme').addEventListener('click', function () { if (st.acc) { $('sm-fown').value = st.acc; $('sm-fown').dataset.auto = '1'; najdi(); } else { fstat('Connect your wallet first (top right), or paste the owner address.', true); } });
    if (KOT_DATOTEKA) stat(NAVODILO_DAT, true);
    if (eth() && eth().on) {
      eth().on('accountsChanged', function (a) { st.acc = a && a[0] || null; osveziAcc(); if (dOk()) risi(); });
      eth().on('chainChanged', function (c) { st.walletCh = String(c).toLowerCase(); poDenarnici(); osveziAcc(); if (dOk()) risi(); });
    }
    beriHash();
    // 2.0.6: a link pasted into a tab where this page is already open only changes the part after "#" (no reload)
    window.addEventListener('hashchange', beriHash);
    if ($('sm-verify')) $('sm-verify').addEventListener('click', function () { preveriStran(0); });
    [].slice.call(document.querySelectorAll('a[href="#verify"]')).forEach(function (a) { a.addEventListener('click', function (e) { e.preventDefault(); pojdiVerify(); }); });
  }
  // 2.1.3: "Verify this page" - downloads the public record (sums.json) of the latest commit from GitHub and compares the
  // SHA-256 of every file of this page, as this browser receives it, with it. Server-side .htaccess cannot be downloaded.
  // A check that runs on the page can be faked together with the page: the independent record is GitHub itself.
  var GH_API = 'https://api.github.com/repos/stakescreener/stakescreener/commits/main', GH_RAW = 'https://raw.githubusercontent.com/stakescreener/stakescreener/';
  function hexBuf(b) { return Array.prototype.map.call(new Uint8Array(b), function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }
  function preveriStran(poskus) {
    var g = $('sm-verify'), out = $('sm-vres'); if (!g || !out) return;
    poskus = typeof poskus === 'number' ? poskus : 0; var znova = false;   // 2.1.6: retry before warning (GitHub can lag after an update)
    if (location.hostname !== 'safe.stakescreener.com') {
      out.className = 'sm-stat'; out.textContent = 'This is a local copy. Check it with python3 verify.py --github in the package folder: it compares the files with the record of the exact release commit.'; return;
    }
    if (!window.crypto || !crypto.subtle) { out.className = 'sm-stat err'; out.textContent = 'This browser cannot compute SHA-256 here.'; return; }
    g.disabled = true; out.className = 'sm-stat'; out.textContent = 'Downloading the published record from GitHub\u2026';
    var sha = null;
    fetch(GH_API, { cache: 'no-store', headers: { Accept: 'application/vnd.github.sha' } }).then(function (r) { if (!r.ok) throw new Error('API ' + r.status); return r.text(); })
      .then(function (t) { t = t.trim(); if (!/^[0-9a-f]{40}$/.test(t)) throw new Error('bad commit'); sha = t; return fetch(GH_RAW + t + '/sums.json', { cache: 'no-store' }); })
      .catch(function () { sha = null; return fetch(GH_RAW + 'main/sums.json', { cache: 'no-store' }); })
      .then(function (r) { if (!r.ok) throw new Error('GitHub HTTP ' + r.status); return r.json(); })
      .then(function (z) {
        var PRE = 'safe.stakescreener.com/', poti = Object.keys(z && z.files || {}).filter(function (k) { return k.indexOf(PRE) === 0 && !/\/\.htaccess$/.test(k); });
        if (!poti.length) throw new Error('the record lists no files of this page');
        var ok = [], slabo = [], nap = [], i = 0;
        function nasl() {
          if (i >= poti.length) return Promise.resolve();
          var k = poti[i++], pot = k.slice(PRE.length); out.textContent = 'Checking ' + i + ' of ' + poti.length + ': ' + pot;
          return fetch('/' + pot + '?verify=' + Date.now(), { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
            .then(function (b) { return crypto.subtle.digest('SHA-256', b); })
            .then(function (h) { (hexBuf(h) === z.files[k] ? ok : slabo).push(pot); }, function (e) { nap.push(pot + ' (' + (e.message || e) + ')'); })
            .then(nasl);
        }
        return nasl().then(function () {
          if (slabo.length && poskus < 2) {
            znova = true; out.className = 'sm-stat';
            out.textContent = slabo.length + ' file(s) differ from the record on GitHub (' + slabo.join(', ') + '). Right after an update the record can lag behind, so the check runs again in 30 s (' + (poskus + 1) + ' of 2)\u2026';
            setTimeout(function () { preveriStran(poskus + 1); }, 30000); return;
          }
          out.textContent = '';
          var c = z.commit || sha, kdaj = z.generated ? ', ' + z.generated : '';
          var glava = el('div', slabo.length ? 'sm-warn' : nap.length ? 'sm-warn' : 'sm-ok',
            slabo.length ? '\u2717 ' + slabo.length + ' file(s) do NOT match the published source: ' + slabo.join(', ') + '. Do not sign anything on this page; use the release package instead.' :
            nap.length ? '\u2713 ' + ok.length + ' of ' + poti.length + ' files match; ' + nap.length + ' could not be downloaded: ' + nap.join(', ') :
            '\u2713 All ' + ok.length + ' files of this page match the published source.');
          out.appendChild(glava);
          out.appendChild(el('div', 'sm-stat', 'Published record: ' + (c ? 'commit ' + String(c).slice(0, 12) : 'GitHub main') + kdaj + '. Right after an update the record can lag a few minutes; try again if one file differs. A check that runs on the page can be faked together with the page: the independent record is SHA256SUMS.txt on GitHub.'));
        });
      })
      .catch(function (e) { out.className = 'sm-stat err'; out.textContent = 'Could not check: ' + (e.message || e) + '. You can compare the files with SHA256SUMS.txt on GitHub yourself.'; })
      .then(function () { if (!znova) g.disabled = false; });
  }
  // 2.1.4: the footer "Verify" link scrolls to the "Verify this page" button and marks it (it does not start the check);
  // the Safe address after # stays in the page address. The footer Disclaimer link was removed (the card is right above).
  function pojdiVerify() {
    var c = $('verify'), g = $('sm-verify'); if (!c) return;
    try { c.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { c.scrollIntoView(); }
    if (g) { try { g.focus({ preventScroll: true }); } catch (e) { g.focus(); } }
  }
  function beriHash() {
    if ((location.hash || '') === '#verify') { pojdiVerify(); return; }
    if (/^#sign=/.test(location.hash || '')) { odpriZahtevo('SMTX1.' + location.hash.slice(6)); try { $('sm-pend').scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {} return; }
    var h = (location.hash || '').slice(1).split('&');
    if (jeNaslov(h[0])) {
      $('sm-addr').value = h[0]; st.verRocno = true;
      var hc = h.indexOf('eth') > 0 ? 'eth' : h.indexOf('tpls') > 0 ? 'tpls' : 'pls'; st.ch = hc; [].slice.call(document.querySelectorAll('.sm-ch[data-ch]')).forEach(function (x) { x.classList.toggle('on', x.getAttribute('data-ch') === hc); });
      if (st.izberiCreateCh) st.izberiCreateCh(hc);
      nalozi();
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', zacni); else zacni();
})();
