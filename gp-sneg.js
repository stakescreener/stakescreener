/*
 * gp-sneg.js - StakeScreener seasonal decoration (modification, not part of HEX Stake Analyzer).
 * - Falling "snowflakes" made of the token logos already shipped in img/tokens/ (PLS, HEX, PLSX, INC, eHEX),
 *   mixed with plain white snowflakes drawn in code.
 * - A small Santa hat (own SVG drawing) on the header logo.
 * Active only from 15 Dec to 6 Jan (visitor's local date). URL ?snow=1 forces it on, ?snow=0 off.
 * Visitors can switch the snow off; the choice is kept in localStorage (key "stakescreener_snow").
 * Respects prefers-reduced-motion (no falling logos, hat only). Pauses while the tab is hidden.
 * Draws on a fixed canvas with pointer-events:none, so it never blocks clicks. Does not touch app.js.
 * Rollback: remove the <link> to gp-sneg.css and the <script> for gp-sneg.js in index.html.
 */
(function () {
  'use strict';
  var KEY = 'stakescreener_snow';
  var m = /[?&]snow=([01])/.exec(location.search);
  var force = m ? m[1] : null;
  if (force === '0') return;
  var d = new Date(), mon = d.getMonth(), day = d.getDate();
  var season = (mon === 11 && day >= 15) || (mon === 0 && day <= 6);
  if (!force && !season) return;

  function load() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function save(v) { try { localStorage.setItem(KEY, v); } catch (e) {} }
  var reduce = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

  var HAT = '<svg viewBox="0 0 64 56" aria-hidden="true">' +
    '<path d="M8 42 C10 22 24 6 40 6 C50 6 56 12 56 22 C50 16 44 18 42 26 C41 32 42 38 42 42 Z" fill="#d42a3a"/>' +
    '<path d="M24 12 C30 8 36 6 40 6 C50 6 56 12 56 22 C52 17 47 16 44 19 C40 12 32 10 24 12 Z" fill="#a51d2b"/>' +
    '<rect x="3" y="38" width="44" height="13" rx="6.5" fill="#f3f1f6"/>' +
    '<rect x="3" y="45" width="44" height="6" rx="3" fill="#d9d5e0"/>' +
    '<circle cx="56" cy="24" r="7" fill="#f3f1f6"/><circle cx="58" cy="26" r="3.5" fill="#d9d5e0"/>' +
    '</svg>';

  function addHat() {
    var b = document.querySelector('.gp-brand');
    if (!b || b.querySelector('.gp-kapa')) return;
    var s = document.createElement('span');
    s.className = 'gp-kapa';
    s.innerHTML = HAT;
    b.insertBefore(s, b.firstChild);
    b.classList.add('gp-s-kapo');
  }

  var LOGOS = ['pls.png', 'phex.png', 'plsx.png', 'inc.png', 'ehex.png'];
  var imgs = [], cv, cx, flakes = [], W = 0, H = 0, dpr = 1, raf = 0, last = 0, on = false;

  // White six-armed snowflake drawn once on a small canvas (no extra files).
  function crystal(v) {
    var c = document.createElement('canvas'), n = 64; c.width = c.height = n;
    var g = c.getContext('2d'), h = n / 2;
    g.translate(h, h); g.strokeStyle = '#eef3ff'; g.lineCap = 'round';
    g.shadowColor = 'rgba(160,190,255,.9)'; g.shadowBlur = 4;
    for (var a = 0; a < 6; a++) {
      g.save(); g.rotate(a * Math.PI / 3);
      g.lineWidth = 3.2; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -26); g.stroke();
      g.lineWidth = 2.4; g.beginPath();
      if (v === 0) { g.moveTo(0, -12); g.lineTo(-7, -19); g.moveTo(0, -12); g.lineTo(7, -19); g.moveTo(0, -19); g.lineTo(-5, -24); g.moveTo(0, -19); g.lineTo(5, -24); }
      else { g.moveTo(0, -15); g.lineTo(-9, -20); g.moveTo(0, -15); g.lineTo(9, -20); }
      g.stroke(); g.restore();
    }
    g.fillStyle = '#eef3ff'; g.beginPath(); g.arc(0, 0, 3.5, 0, 6.283); g.fill();
    return c;
  }

  function rnd(a, b) { return a + Math.random() * (b - a); }
  function count() { var n = Math.round(W * H / 60000); return Math.max(8, Math.min(W < 700 ? 14 : 30, n)); }
  function flake(top) {
    return {
      x: rnd(0, W), y: top ? rnd(-H, 0) : rnd(0, H),
      s: rnd(16, W < 700 ? 24 : 32), v: rnd(18, 46), a: rnd(0.45, 0.85),
      ph: rnd(0, 6.283), sw: rnd(10, 34), sf: rnd(0.4, 1.1),
      r: rnd(0, 6.283), vr: rnd(-0.8, 0.8), i: (Math.random() * imgs.length) | 0
    };
  }
  function size() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var n = count();
    while (flakes.length < n) flakes.push(flake(false));
    if (flakes.length > n) flakes.length = n;
  }
  function frame(t) {
    raf = 0;
    if (!on) return;
    var dt = last ? Math.min((t - last) / 1000, 0.05) : 0.016;
    last = t;
    cx.clearRect(0, 0, W, H);
    for (var k = 0; k < flakes.length; k++) {
      var f = flakes[k];
      f.y += f.v * dt; f.ph += f.sf * dt; f.r += f.vr * dt;
      if (f.y - f.s > H) { flakes[k] = flake(true); flakes[k].y = -flakes[k].s; continue; }
      var im = imgs[f.i];
      if (im.tagName === 'IMG' && (!im.complete || !im.naturalWidth)) continue;
      cx.save();
      cx.globalAlpha = f.a;
      cx.translate(f.x + Math.sin(f.ph) * f.sw, f.y);
      cx.rotate(f.r);
      cx.drawImage(im, -f.s / 2, -f.s / 2, f.s, f.s);
      cx.restore();
    }
    raf = requestAnimationFrame(frame);
  }
  function start() {
    if (on || reduce) return;
    on = true; cv.style.display = 'block'; last = 0;
    if (!raf) raf = requestAnimationFrame(frame);
  }
  function stop() {
    on = false; if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (cv) { cx.clearRect(0, 0, W, H); cv.style.display = 'none'; }
  }

  function setup() {
    addHat();
    if (reduce) return;
    for (var k = 0; k < LOGOS.length; k++) { var im = new Image(); im.src = './img/tokens/' + LOGOS[k]; imgs.push(im); }
    imgs.push(crystal(0), crystal(1), crystal(0), crystal(1));
    cv = document.createElement('canvas');
    cv.className = 'gp-sneg'; cv.setAttribute('aria-hidden', 'true');
    document.body.appendChild(cv);
    cx = cv.getContext('2d');
    size();
    var btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'gp-sneg-gumb';
    function label() { btn.textContent = on ? 'Snow off' : 'Snow on'; btn.title = on ? 'Stop the falling logos' : 'Show the falling logos'; }
    btn.addEventListener('click', function () { if (on) { stop(); save('off'); } else { save('on'); start(); } label(); });
    document.body.appendChild(btn);
    if (load() !== 'off' || force === '1') start();
    label();
    var t = 0;
    window.addEventListener('resize', function () { clearTimeout(t); t = setTimeout(size, 150); });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { if (raf) { cancelAnimationFrame(raf); raf = 0; } }
      else if (on && !raf) { last = 0; raf = requestAnimationFrame(frame); }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup); else setup();
})();
