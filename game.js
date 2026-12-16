/* Paper Plane — PewPlay original one-tap arcade, revised shell.
 * Core kept from the original game: a folded paper plane glides
 * across a doodled school notebook, tap for a lift, thread the gaps
 * between pencils and rulers, gold stars worth a bonus point, the
 * page scrolls faster and the gaps narrow as the score rises.
 * Everything (art, sound) is generated in code.
 * Revision: common pp-start/pp-panel shell, light/dark notebook,
 * three modes (Gentle wider/slower with a one-crumple sticky-note
 * shield / Classic original numbers / Turbo x1.5), fixed-step
 * physics, key-repeat guard so holding Space cannot machine-gun
 * lifts, portrait scale that keeps enough page ahead in view. */
(function () {
  'use strict';

  var GAME_ID = 'paper-plane';
  var TAU = Math.PI * 2;
  var VH = 600;      // logical page height (original)
  var PX = 140;      // plane x in logical units (original)

  /* Storage: keys prefixed with the game id. Old keys kept: the old
     best (best) is the Classic best; played/muted keep their formats
     (JSON-encoded, as the old kit wrote them). */
  var store = {
    get: function (k, d) {
      try {
        var v = localStorage.getItem(GAME_ID + ':' + k);
        if (v === null) return d;
        try { return JSON.parse(v); } catch (e) { return v; }
      } catch (e) { return d; }
    },
    set: function (k, v) {
      try { localStorage.setItem(GAME_ID + ':' + k, JSON.stringify(v)); } catch (e) { /* ignore */ }
    }
  };

  // Gentle: wider gaps, slower page, one shield save, more stars.
  // Classic: the original numbers. Turbo x1.5: faster, tighter,
  // score and a half again.
  var MODES = {
    gentle:  { label: 'Gentle',  gap0: 215, gapMin: 160, gapShrink: 2.0,
               speed0: 150, speedGain: 80,  speedPer: 2.5,
               star: 0.65, shield: true,  mult: 1 },
    classic: { label: 'Classic', gap0: 190, gapMin: 130, gapShrink: 2.2,
               speed0: 170, speedGain: 110, speedPer: 3,
               star: 0.55, shield: false, mult: 1 },
    turbo:   { label: 'Turbo',   gap0: 175, gapMin: 118, gapShrink: 2.4,
               speed0: 200, speedGain: 130, speedPer: 4,
               star: 0.55, shield: false, mult: 1.5 }
  };
  var BEST_KEY = { gentle: 'best:gentle', classic: 'best', turbo: 'best:turbo' };
  var mode = 'classic';
  if (MODES[store.get('mode', '')]) mode = store.get('mode', 'classic');
  function conf() { return MODES[mode]; }
  var bests = {
    gentle: +store.get(BEST_KEY.gentle, 0) || 0,
    classic: +store.get(BEST_KEY.classic, 0) || 0,
    turbo: +store.get(BEST_KEY.turbo, 0) || 0
  };

  /* DOM */
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var $ = function (id) { return document.getElementById(id); };
  var ui = {
    corner: $('corner'), btnPause: $('btn-pause'), btnSound: $('btn-sound'),
    hudMode: $('hud-mode'), hudModeName: $('hud-mode-name'), hudModeSub: $('hud-mode-sub'),
    scoreboard: $('scoreboard'), sbScore: $('sb-score'), sbStars: $('sb-stars'), sbRule: $('sb-rule'),
    sr: $('sr-status'), start: $('start'), record: $('record'),
    overlay: $('overlay'), ovTitle: $('ov-title'), ovName: $('ov-name'),
    ovText: $('ov-text'), ovPrimary: $('ov-primary'), ovSecondary: $('ov-secondary')
  };
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function isDark() { return document.documentElement.getAttribute('data-theme') === 'dark'; }
  function announce(msg) { if (ui.sr) ui.sr.textContent = msg; }
  var hudCache = '';
  function syncHud() {
    var key = state + '|' + mode + '|' + score() + '|' + starCount + '|' + shield + '|' + bests[mode];
    if (key === hudCache) return;
    hudCache = key;
    var inGame = state === 'playing' || state === 'paused' || state === 'over';
    ui.hudMode.classList.toggle('hidden', !inGame);
    ui.scoreboard.classList.toggle('hidden', !inGame);
    ui.btnPause.classList.toggle('hidden', !inGame);
    ui.btnSound.classList.toggle('hidden', !inGame);
    ui.hudModeName.textContent = conf().label + (mode === 'turbo' ? ' ×1.5' : '');
    ui.hudModeSub.textContent = 'Best ' + Math.max(bests[mode], score()) +
      (shield ? ' · shield ready ◎' : mode === 'gentle' ? ' · shield spent' : '');
    ui.sbScore.textContent = String(score());
    ui.sbStars.textContent = '★ ' + starCount;
    ui.sbRule.textContent = mode === 'turbo' ? 'score ×1.5' : 'gap + star = 1 pt';
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }

  /* Sound: tiny Web Audio synth (paper whoosh, star ding, crumple) */
  var Snd = {
    ac: null, muted: store.get('muted', false) === true,
    init: function () {
      if (!this.ac) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (AC) { try { this.ac = new AC(); } catch (e) { this.ac = null; } }
      }
      if (this.ac && this.ac.state === 'suspended') this.ac.resume();
    },
    setMuted: function (m) { this.muted = m; store.set('muted', m); },
    ok: function () { return this.ac && this.ac.state === 'running' && !this.muted; },
    tone: function (f0, f1, dur, type, vol, delay) {
      if (!this.ok()) return;
      var t = this.ac.currentTime + (delay || 0);
      var o = this.ac.createOscillator(), g = this.ac.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
      g.gain.setValueAtTime(vol || 0.08, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(this.ac.destination);
      o.start(t); o.stop(t + dur + 0.02);
    },
    noise: function (dur, vol, freq, delay) {
      if (!this.ok()) return;
      var t = this.ac.currentTime + (delay || 0);
      var n = Math.floor(this.ac.sampleRate * dur);
      var buf = this.ac.createBuffer(1, n, this.ac.sampleRate);
      var ch = buf.getChannelData(0);
      for (var i = 0; i < n; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / n);
      var src = this.ac.createBufferSource(); src.buffer = buf;
      var f = this.ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq || 800;
      var g = this.ac.createGain(); g.gain.value = vol || 0.06;
      src.connect(f); f.connect(g); g.connect(this.ac.destination);
      src.start(t);
    },
    flap: function () { this.noise(0.08, 0.05, 3200); this.tone(500, 700, 0.05, 'sine', 0.04); },
    pass: function () { this.tone(760, 760, 0.06, 'triangle', 0.07); },
    star: function () { this.tone(1040, 1560, 0.1, 'sine', 0.07); },
    milestone: function () { this.tone(660, 660, 0.09, 'triangle', 0.08); this.tone(880, 880, 0.12, 'triangle', 0.08, 0.09); },
    shield: function () { this.tone(520, 1040, 0.18, 'triangle', 0.1); this.noise(0.2, 0.06, 1200); },
    crash: function () { this.tone(220, 90, 0.3, 'triangle', 0.08); this.noise(0.25, 0.09, 1500); }
  };
  function syncSoundBtn() {
    ui.btnSound.setAttribute('aria-pressed', Snd.muted ? 'false' : 'true');
    ui.btnSound.setAttribute('aria-label', Snd.muted ? 'Sound off' : 'Sound on');
  }

  /* State */
  var state = 'menu'; // menu | playing | paused | over
  var plane = { y: VH * 0.45, vy: 0, a: 0 };
  var obstacles = [], stars = [], doodles = [], parts = [], floats = [];
  var points = 0, starCount = 0, started = false, scrollX = 0;
  var shield = false, invuln = 0, shake = 0, banner = null, lastMile = 0;
  var auto = false, time = 0;
  var geo = { W: 0, H: 0, s: 1, oy: 0 };
  var rnd = Math.random;

  function mulberry(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function rand(a, b) { return a + rnd() * (b - a); }

  function layout() {
    var W = canvas.clientWidth || window.innerWidth;
    var H = canvas.clientHeight || window.innerHeight;
    // keep at least ~560 logical units of page ahead in view, so a
    // portrait phone still sees the next pencils coming
    var s = Math.min(H / VH, W / 560);
    geo = { W: W, H: H, s: s, oy: (H - VH * s) / 2 };
  }
  function resize() {
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round((canvas.clientWidth || window.innerWidth) * dpr);
    canvas.height = Math.round((canvas.clientHeight || window.innerHeight) * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    layout();
  }
  window.addEventListener('resize', resize);
  function gx(x) { return x * geo.s; }
  function gy(y) { return geo.oy + y * geo.s; }

  function addObstacle(x) {
    var c = conf();
    var gap = clamp(c.gap0 - points * c.gapShrink, c.gapMin, c.gap0);
    var mid = rand(110 + gap / 2, VH - 70 - gap / 2);
    obstacles.push({
      x: x, top: mid - gap / 2, bot: mid + gap / 2,
      kind: rnd() < 0.5 ? 'pencil' : 'ruler',
      col: ['#f2c43a', '#e8463c', '#3cbf63', '#2f7fe0'][Math.floor(rand(0, 4))],
      passed: false, wob: rand(0, 6)
    });
    if (rnd() < c.star) stars.push({ x: x + 115, y: mid + rand(-50, 50), got: false });
  }
  function prep(seed) {
    rnd = mulberry(seed == null ? Math.floor(Math.random() * 1e9) : seed);
    plane = { y: VH * 0.45, vy: 0, a: 0 };
    obstacles = []; stars = []; parts = []; floats = [];
    points = 0; starCount = 0; started = false; scrollX = 0;
    shield = !!conf().shield; invuln = 0; shake = 0; banner = null; lastMile = 0;
    var x = 520;
    for (var k = 0; k < 6; k++) { addObstacle(x); x += 230; }
    doodles = [];
    for (var i = 0; i < 10; i++) {
      doodles.push({ x: i * 160 + rand(0, 80), y: rand(60, VH - 60),
                     kind: Math.floor(rand(0, 5)), r: rand(-0.3, 0.3) });
    }
  }
  function score() { return Math.floor(points * conf().mult); }

  function start(m, opts) {
    if (MODES[m]) { mode = m; store.set('mode', m); }
    Snd.init();
    auto = false;
    prep(opts && opts.seed);
    if (!opts || !opts.quiet) store.set('played', (+store.get('played', 0) || 0) + 1);
    state = 'playing';
    ui.start.classList.add('hidden');
    ui.overlay.classList.add('hidden');
    syncHud();
    announce(conf().label + ' flight started. Tap to fly.' +
             (shield ? ' Sticky-note shield ready.' : ''));
  }
  function toMenu() {
    state = 'menu'; auto = false;
    prep(1234567);
    ui.overlay.classList.add('hidden');
    syncHud();
    ui.start.classList.remove('hidden');
    refreshRecord();
  }
  function refreshRecord() {
    ui.record.textContent =
      'Best — Gentle ' + bests.gentle + ' · Classic ' + bests.classic +
      ' · Turbo ' + bests.turbo + ' · Flights ' + (+store.get('played', 0) || 0);
  }
  function showPanel(eyebrow, title, text, primary, onPrimary) {
    ui.ovTitle.textContent = eyebrow;
    ui.ovName.textContent = title;
    ui.ovText.textContent = text;
    ui.ovPrimary.textContent = primary;
    ui.ovPrimary.onclick = function () { Snd.init(); onPrimary(); };
    ui.ovSecondary.onclick = function () { toMenu(); };
    ui.overlay.classList.remove('hidden');
    ui.ovPrimary.focus();
  }
  function pause() {
    if (state !== 'playing') return;
    state = 'paused';
    showPanel('Paused', 'Paper Plane',
      score() + ' points · ' + starCount + ' stars' +
      (shield ? ' · shield ready' : '') + '.',
      'Resume', resume);
    announce('Paused at ' + score() + ' points.');
  }
  function resume() {
    if (state !== 'paused') return;
    state = 'playing';
    ui.overlay.classList.add('hidden');
    announce('Flying again.');
  }
  function burst(x, y, colors, n, spd) {
    if (reduced) n = Math.min(n, 12);
    for (var i = 0; i < n; i++) {
      var a = Math.random() * TAU, v = (0.25 + Math.random() * 0.75) * spd;
      parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60,
                   t: 0, life: 0.7 + Math.random() * 0.6,
                   r: 2 + Math.random() * 3, col: colors[i % colors.length] });
    }
  }
  function flap() {
    if (state !== 'playing') return;
    started = true;
    plane.vy = -330;
    Snd.flap();
  }
  function crash() {
    if (shield) {
      shield = false; invuln = 1.4;
      var o = null;
      for (var i = 0; i < obstacles.length; i++) {
        if (obstacles[i].x + 40 > PX) { o = obstacles[i]; break; }
      }
      plane.y = o ? (o.top + o.bot) / 2 : VH / 2;
      plane.vy = -200;
      burst(gx(PX), gy(plane.y), ['#ffd34a', '#ffffff', '#2f6fd6'], 30, 240);
      floats.push({ x: gx(PX), y: gy(plane.y) - 34 * geo.s, text: 'Shield saved you!', t: 0, col: '#2f6fd6' });
      Snd.shield();
      announce('The sticky-note shield saved you. Keep flying!');
      return;
    }
    state = 'over';
    if (!reduced) shake = 8;
    Snd.crash();
    burst(gx(PX), gy(plane.y), ['#ffffff', '#dfeaf8', '#ffd34a'], 36, 300);
    var sc = score(), rec = sc > bests[mode];
    if (rec) { bests[mode] = sc; store.set(BEST_KEY[mode], sc); }
    announce('Crumpled! Score ' + sc + (rec && sc > 0 ? ', a new best!' : '.'));
    setTimeout(function () {
      if (state !== 'over') return;
      showPanel(conf().label + (rec && sc > 0 ? ' · New best!' : ''),
        'Crumpled!',
        sc + ' points · best ' + bests[mode] + ' · ' + starCount + ' stars.',
        'Fly again', function () { start(mode); });
    }, reduced ? 250 : 800);
  }

  /* Input: every tap is one lift, applied in the same frame. Holding
     a key down must not repeat lifts (e.repeat guard). */
  canvas.addEventListener('pointerdown', function (e) {
    if (state !== 'playing') return;
    Snd.init();
    flap();
    e.preventDefault();
  });
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  window.addEventListener('keydown', function (e) {
    if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
      if (state === 'playing') {
        if (!e.repeat) { Snd.init(); flap(); }
        e.preventDefault();
      } else if (e.code !== 'Space') {
        e.preventDefault();
      }
    } else if (e.code === 'Escape' || e.code === 'KeyP') {
      if (e.code === 'Escape' && fsElement()) return; // Esc leaves fullscreen, no pause
      if (state === 'playing') pause();
      else if (state === 'paused') resume();
    } else if (e.code === 'KeyM') {
      Snd.setMuted(!Snd.muted); syncSoundBtn();
    }
  });
  window.addEventListener('blur', function () { if (state === 'playing') pause(); });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && state === 'playing') pause();
  });

  /* Simulation: fixed step 120/s, original Classic physics numbers. */
  function step(dt) {
    var i;
    for (i = parts.length - 1; i >= 0; i--) {
      var p = parts[i];
      p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 420 * dt;
      if (p.t >= p.life) parts.splice(i, 1);
    }
    for (i = floats.length - 1; i >= 0; i--) {
      floats[i].t += dt; floats[i].y -= 34 * dt;
      if (floats[i].t > 1.1) floats.splice(i, 1);
    }
    if (banner) { banner.t += dt; if (banner.t > 1.6) banner = null; }

    if (state === 'menu') {
      plane.y = VH * 0.45 + Math.sin(time * 3) * 10;
      plane.a = Math.sin(time * 3 + 0.6) * 0.08;
      return;
    }
    if (state === 'over') {
      plane.vy += 1100 * dt;
      plane.y = Math.min(VH - 20, plane.y + plane.vy * dt);
      plane.a = lerp(plane.a, 1.2, Math.min(1, dt * 4));
      return;
    }
    if (state !== 'playing') return;
    if (auto && !started) flap();
    if (!started) {
      plane.y = VH * 0.45 + Math.sin(time * 3) * 10;
      plane.a = Math.sin(time * 3 + 0.6) * 0.08;
      return;
    }
    if (auto) {
      var o = null;
      for (i = 0; i < obstacles.length; i++) {
        if (obstacles[i].x + 40 > PX) { o = obstacles[i]; break; }
      }
      if (o && plane.y > (o.top + o.bot) / 2 + 10 && plane.vy > -50) flap();
    }
    var c = conf();
    var sp = c.speed0 + Math.min(c.speedGain, points * c.speedPer);
    scrollX += sp * dt;
    plane.vy = Math.min(plane.vy + 900 * dt, 420);
    plane.y += plane.vy * dt;
    plane.a = lerp(plane.a, clamp(plane.vy / 600, -0.5, 0.8), Math.min(1, dt * 8));
    for (i = 0; i < obstacles.length; i++) obstacles[i].x -= sp * dt;
    for (i = 0; i < stars.length; i++) stars[i].x -= sp * dt;
    for (i = 0; i < doodles.length; i++) {
      var d = doodles[i];
      d.x -= sp * dt * 0.5;
      if (d.x < -120) { d.x += 1600; d.y = rand(60, VH - 60); d.kind = Math.floor(rand(0, 5)); }
    }
    if (obstacles.length && obstacles[0].x < -80) {
      obstacles.shift();
      addObstacle(obstacles[obstacles.length - 1].x + 230);
    }
    stars = stars.filter(function (s) { return s.x > -40; });
    if (invuln > 0) invuln -= dt;

    for (i = 0; i < obstacles.length; i++) {
      var ob = obstacles[i];
      if (!ob.passed && ob.x + 30 < PX) {
        ob.passed = true; points++;
        Snd.pass();
        var mile = Math.floor(points / 10);
        if (mile > lastMile) {
          lastMile = mile;
          banner = { text: (mile * 10) + ' points', t: 0 };
          Snd.milestone();
          announce((mile * 10) + ' points.');
        }
      }
      if (invuln <= 0 && PX + 22 > ob.x - 22 && PX - 22 < ob.x + 22 &&
          (plane.y - 8 < ob.top || plane.y + 8 > ob.bot)) { crash(); return; }
    }
    for (i = 0; i < stars.length; i++) {
      var s = stars[i];
      if (!s.got && Math.hypot(s.x - PX, s.y - plane.y) < 26) {
        s.got = true; starCount++; points += 1;
        Snd.star();
        floats.push({ x: gx(s.x), y: gy(s.y) - 12, text: '+1', t: 0, col: '#e0a020' });
      }
    }
    if (invuln <= 0 && (plane.y > VH - 26 || plane.y < 10)) crash();
  }

  /* Drawing: doodled notebook, light page by day, dark page at night */
  function palette() {
    return isDark() ? {
      page: '#232a3d', line: 'rgba(120,150,210,.30)', margin: 'rgba(224,110,110,.45)',
      hole: '#171d2c', holeEdge: 'rgba(255,255,255,.18)', ink: '#10131c',
      doodle: 'rgba(150,180,240,.40)', hud: '#7fb0f0', hudDim: 'rgba(150,180,240,.8)',
      trail: 'rgba(150,180,240,.45)', edge: 'rgba(150,180,240,.35)'
    } : {
      page: '#fbf7ea', line: 'rgba(80,140,210,.28)', margin: 'rgba(220,80,80,.45)',
      hole: '#e8e2d0', holeEdge: 'rgba(0,0,0,.15)', ink: '#2a2a33',
      doodle: 'rgba(47,111,214,.35)', hud: '#2f6fd6', hudDim: 'rgba(47,111,214,.75)',
      trail: 'rgba(47,111,214,.4)', edge: 'rgba(47,111,214,.3)'
    };
  }
  function sketchLine(x1, y1, x2, y2, seed) {
    var n = Math.max(2, Math.floor(Math.hypot(x2 - x1, y2 - y1) / 18));
    ctx.beginPath(); ctx.moveTo(x1, y1);
    for (var k = 1; k <= n; k++) {
      var t = k / n, j = Math.sin(seed * 13.7 + k * 2.1) * 0.9;
      ctx.lineTo(lerp(x1, x2, t) + j, lerp(y1, y2, t) - j);
    }
    ctx.stroke();
  }
  function pencil(x, y0, y1, col, up, seed, pal) {
    var w = 38 * geo.s, X = gx(x), Y0 = gy(y0), Y1 = gy(y1);
    ctx.fillStyle = col; ctx.fillRect(X - w / 2, Y0, w, Y1 - Y0);
    ctx.fillStyle = 'rgba(255,255,255,.3)'; ctx.fillRect(X - w / 2 + w * 0.12, Y0, w * 0.18, Y1 - Y0);
    ctx.fillStyle = 'rgba(0,0,0,.12)'; ctx.fillRect(X + w * 0.18, Y0, w * 0.32, Y1 - Y0);
    var tipY = up ? Y1 : Y0, dir = up ? 1 : -1, tl = w * 1.1;
    ctx.fillStyle = '#e9c99a';
    ctx.beginPath(); ctx.moveTo(X - w / 2, tipY); ctx.lineTo(X + w / 2, tipY);
    ctx.lineTo(X, tipY + dir * tl); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#3a3a40';
    ctx.beginPath(); ctx.moveTo(X - w * 0.16, tipY + dir * tl * 0.68);
    ctx.lineTo(X + w * 0.16, tipY + dir * tl * 0.68);
    ctx.lineTo(X, tipY + dir * tl); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = pal.ink; ctx.lineWidth = 1.6;
    sketchLine(X - w / 2, Y0, X - w / 2, Y1, seed);
    sketchLine(X + w / 2, Y0, X + w / 2, Y1, seed + 1);
    sketchLine(X - w / 2, tipY, X, tipY + dir * tl, seed + 2);
    sketchLine(X + w / 2, tipY, X, tipY + dir * tl, seed + 3);
  }
  function ruler(x, y0, y1, seed, pal) {
    var w = 40 * geo.s, X = gx(x), Y0 = gy(y0), Y1 = gy(y1);
    ctx.fillStyle = isDark() ? 'rgba(120,160,210,.55)' : 'rgba(200,225,240,.85)';
    ctx.fillRect(X - w / 2, Y0, w, Y1 - Y0);
    ctx.strokeStyle = pal.ink; ctx.lineWidth = 1.2;
    for (var y = Y0 + 4, k = 0; y < Y1; y += 6 * geo.s, k++) {
      ctx.beginPath(); ctx.moveTo(X - w / 2, y);
      ctx.lineTo(X - w / 2 + (k % 5 ? w * 0.22 : w * 0.45), y); ctx.stroke();
    }
    ctx.lineWidth = 1.6;
    sketchLine(X - w / 2, Y0, X - w / 2, Y1, seed);
    sketchLine(X + w / 2, Y0, X + w / 2, Y1, seed + 1);
  }
  function paperPlane(x, y, s, a, pal) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.scale(s, s);
    ctx.strokeStyle = pal.ink; ctx.lineWidth = 1.6; ctx.lineJoin = 'round';
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(26, 0); ctx.lineTo(-22, -14); ctx.lineTo(-12, 0);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#e6eef8';
    ctx.beginPath(); ctx.moveTo(26, 0); ctx.lineTo(-12, 0); ctx.lineTo(-20, 10);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#2f6fd6'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-8, -6); ctx.lineTo(8, -2); ctx.stroke();
    if (shield) { // sticky note riding on the wing
      ctx.save(); ctx.translate(-14, -13); ctx.rotate(-0.25);
      ctx.fillStyle = '#ffe27a'; ctx.strokeStyle = pal.ink; ctx.lineWidth = 1.1;
      ctx.fillRect(-6, -6, 12, 12); ctx.strokeRect(-6, -6, 12, 12);
      ctx.restore();
    }
    ctx.restore();
  }
  function doodle(d, pal) {
    var x = gx(d.x), y = gy(d.y), s = geo.s * 0.9, k;
    ctx.save(); ctx.translate(x, y); ctx.rotate(d.r);
    ctx.strokeStyle = pal.doodle; ctx.lineWidth = 1.5;
    if (d.kind === 0) {
      ctx.beginPath();
      for (k = 0; k < 10; k++) {
        var a = -Math.PI / 2 + k * Math.PI / 5, r = (k % 2 ? 7 : 16) * s;
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath(); ctx.stroke();
    } else if (d.kind === 1) {
      ctx.beginPath(); ctx.arc(0, 0, 14 * s, 0, TAU);
      ctx.moveTo(-5 * s, -3 * s); ctx.arc(-5 * s, -3 * s, 1, 0, TAU);
      ctx.moveTo(5 * s, -3 * s); ctx.arc(5 * s, -3 * s, 1, 0, TAU);
      ctx.moveTo(-6 * s, 4 * s); ctx.quadraticCurveTo(0, 10 * s, 6 * s, 4 * s);
      ctx.stroke();
    } else if (d.kind === 2) {
      ctx.beginPath(); ctx.moveTo(-20 * s, 0);
      for (k = 0; k < 4; k++) {
        ctx.quadraticCurveTo(-15 * s + k * 10 * s, (k % 2 ? 8 : -8) * s, -10 * s + k * 10 * s, 0);
      }
      ctx.stroke();
    } else if (d.kind === 3) {
      ctx.beginPath(); ctx.moveTo(0, -12 * s);
      ctx.bezierCurveTo(14 * s, -24 * s, 22 * s, 0, 0, 14 * s);
      ctx.bezierCurveTo(-22 * s, 0, -14 * s, -24 * s, 0, -12 * s);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(-10 * s, 2 * s, 9 * s, Math.PI, 0);
      ctx.arc(4 * s, -2 * s, 12 * s, Math.PI, 0);
      ctx.arc(18 * s, 2 * s, 8 * s, Math.PI, 0);
      ctx.lineTo(-19 * s, 2 * s); ctx.stroke();
    }
    ctx.restore();
  }
  function draw() {
    layout();
    var W = geo.W, H = geo.H, pal = palette(), i;
    ctx.save();
    if (shake > 0) {
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
      shake *= 0.88; if (shake < 0.3) shake = 0;
    }
    // notebook page
    ctx.fillStyle = pal.page; ctx.fillRect(-16, -16, W + 32, H + 32);
    var lh = 28 * geo.s;
    ctx.strokeStyle = pal.line; ctx.lineWidth = 1;
    var firstLine = geo.oy + 60 * geo.s;
    firstLine -= Math.ceil(firstLine / lh) * lh;
    for (var y = firstLine; y < H; y += lh) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
    var mx = (((80 - scrollX * 0.5) % 1600) + 1600) % 1600 * geo.s;
    ctx.strokeStyle = pal.margin; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(mx, 0); ctx.lineTo(mx, H); ctx.stroke();
    for (y = 40 * geo.s; y < H; y += 90 * geo.s) {
      ctx.fillStyle = pal.hole;
      ctx.beginPath(); ctx.arc(14, y, 6, 0, TAU); ctx.fill();
      ctx.strokeStyle = pal.holeEdge; ctx.lineWidth = 1; ctx.stroke();
    }
    // page edges (crash limits), clearest in portrait
    ctx.strokeStyle = pal.edge; ctx.lineWidth = 1.5; ctx.setLineDash([6, 6]);
    ctx.beginPath(); ctx.moveTo(0, gy(10)); ctx.lineTo(W, gy(10)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, gy(VH - 26)); ctx.lineTo(W, gy(VH - 26)); ctx.stroke();
    ctx.setLineDash([]);
    for (i = 0; i < doodles.length; i++) doodle(doodles[i], pal);
    for (i = 0; i < obstacles.length; i++) {
      var o = obstacles[i];
      if (gx(o.x) < -60 || gx(o.x) > W + 60) continue;
      if (o.kind === 'pencil') {
        pencil(o.x, -10, o.top - 42, o.col, true, o.wob, pal);
        pencil(o.x, o.bot + 42, VH + 10, o.col, false, o.wob + 5, pal);
      } else {
        ruler(o.x, -10, o.top, o.wob, pal);
        ruler(o.x, o.bot, VH + 10, o.wob + 3, pal);
      }
    }
    for (i = 0; i < stars.length; i++) {
      var s = stars[i];
      if (s.got) continue;
      var sx = gx(s.x), sy = gy(s.y), r = 11 * geo.s;
      ctx.save(); ctx.translate(sx, sy);
      ctx.rotate(reduced ? 0 : Math.sin(time * 3 + s.x) * 0.2);
      ctx.fillStyle = '#ffd34a'; ctx.strokeStyle = pal.ink; ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (var k = 0; k < 10; k++) {
        var a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? r * 0.45 : r;
        ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    // dashed ink trail
    ctx.strokeStyle = pal.trail; ctx.setLineDash([4, 6]); ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(gx(PX) - 26 * geo.s, gy(plane.y));
    ctx.quadraticCurveTo(gx(100), gy(plane.y - plane.vy * 0.05),
                         gx(40), gy(plane.y - plane.vy * 0.1));
    ctx.stroke(); ctx.setLineDash([]);
    if (shield || invuln > 0) {
      ctx.save();
      ctx.strokeStyle = invuln > 0 && Math.floor(time * 10) % 2
        ? 'rgba(47,111,214,.35)' : 'rgba(47,111,214,.8)';
      ctx.lineWidth = 2.5; ctx.setLineDash([7, 5]);
      ctx.beginPath(); ctx.arc(gx(PX), gy(plane.y), 34 * geo.s, 0, TAU); ctx.stroke();
      ctx.restore();
    }
    paperPlane(gx(PX), gy(plane.y), geo.s * 1.15, plane.a, pal);
    for (i = 0; i < parts.length; i++) {
      var p = parts[i];
      ctx.globalAlpha = Math.max(0, 1 - p.t / p.life);
      ctx.fillStyle = p.col;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (i = 0; i < floats.length; i++) {
      var fl = floats[i];
      ctx.globalAlpha = Math.max(0, 1 - fl.t / 1.1);
      ctx.font = '800 ' + Math.round(15 * geo.s + 4) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = fl.col;
      ctx.fillText(fl.text, fl.x, fl.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // Banner + first-tap hint on canvas; score/mode are DOM HUD.
    if (state === 'playing' || state === 'paused' || state === 'over') {
      if (banner) {
        var ba = banner.t < 0.2 ? banner.t / 0.2 : Math.max(0, 1 - (banner.t - 1.1) / 0.5);
        ctx.globalAlpha = clamp(ba, 0, 1);
        ctx.textAlign = 'center';
        ctx.font = 'italic 800 ' + Math.round(34 * geo.s + 10) + 'px system-ui, sans-serif';
        ctx.fillStyle = '#e0a020';
        ctx.fillText(banner.text, W / 2, H * 0.3);
        ctx.globalAlpha = 1;
      }
      if (state === 'playing' && !started && !auto) {
        ctx.textAlign = 'center';
        ctx.font = 'italic 700 20px system-ui, sans-serif';
        ctx.fillStyle = pal.hud;
        ctx.fillText('Tap anywhere to fly!', W / 2, gy(VH * 0.72));
      }
    }
    syncHud();
  }

  /* Main loop: fixed-step simulation, render each frame. */
  var last = 0, acc = 0;
  function frame(ts) {
    requestAnimationFrame(frame);
    if (!last) last = ts;
    var dt = Math.min(0.1, (ts - last) / 1000);
    last = ts;
    time += dt;
    if (state === 'playing' || state === 'over') {
      acc += dt;
      var h = 1 / 120, n = 0;
      while (acc >= h && n < 24) { step(h); acc -= h; n++; }
      if (n === 24) acc = 0;
    } else if (state === 'menu') {
      step(dt); // idle bob behind the menu (paused: truly frozen)
    }
    draw();
  }

  /* Buttons */
  function bindMode(id, m) {
    $(id).addEventListener('click', function (e) { start(m); e.currentTarget.blur(); });
  }
  bindMode('btn-gentle', 'gentle');
  bindMode('btn-classic', 'classic');
  bindMode('btn-turbo', 'turbo');
  ui.btnPause.addEventListener('click', function (e) {
    e.currentTarget.blur();
    if (state === 'playing') pause(); else if (state === 'paused') resume();
  });
  ui.btnSound.addEventListener('click', function (e) {
    Snd.init(); Snd.setMuted(!Snd.muted); syncSoundBtn();
    e.currentTarget.blur();
  });

  var btnFs = $('btn-fullscreen');
  /* Fullscreen: red button in-game, also in the menu. Hidden when the
     browser has no element fullscreen (iPhone Safari) or refuses. */
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  btnFs.addEventListener('click', function (e) {
    e.currentTarget.blur();
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
    } catch (err) { btnFs.classList.add('hidden'); }
  });
  btnFs.addEventListener('pointerdown', function (e) { e.stopPropagation(); });

  /* Screenshot/test hook: arrange(n) puts a flight on screen with the
     autopilot flying (as the original demo did), state() reads it. */
  function arrange(n) {
    var modes = ['gentle', 'classic', 'turbo'];
    var target = [6, 10, 8][n] || 0;
    for (var seed = 1; seed <= 60; seed++) {
      start(modes[n] || 'classic', { quiet: true, seed: seed * 7919 + n });
      auto = true;
      var guard = 0;
      while (points < target && state === 'playing' && guard++ < 30000) step(1 / 60);
      if (state === 'playing' && points >= target) break;
    }
    banner = null;
  }
  window.__paperPlane = {
    arrange: arrange,
    start: start,
    state: function () {
      return {
        state: state, mode: mode, points: points, score: score(),
        best: bests[mode], stars: starCount, shield: shield,
        started: started, planeY: plane.y, vy: plane.vy,
        obstacles: obstacles.length,
        played: +store.get('played', 0) || 0, muted: Snd.muted
      };
    }
  };

  resize();
  prep(1234567);
  refreshRecord();
  syncSoundBtn();
  requestAnimationFrame(frame);
})();
