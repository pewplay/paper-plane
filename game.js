// ================================================================
//  PAPER PLANE — PewPlay
//  @bg #f6f1e3
//  @accent #2f6fd6
//  @light
//  @files art.js
//  Un aeroplanino di carta vola su un quaderno a righe: tocca per
//  dargli una spinta e passa tra le matite. Stile "disegnato a mano".
// ================================================================
(function () {
  'use strict';
  const { clamp, sfx, store, lerp, rand } = PP;
  const A = PP.art;

  const GAME_ID = 'paper-plane';
  const VH = 600;

  let plane, obstacles, stars, dist, score, over, started, best, scrollX, doodles, ink;
  let geo = {};

  function prep() {
    plane = { y: VH * 0.45, vy: 0, a: 0 };
    obstacles = []; stars = []; dist = 0; score = 0; over = false; started = false; scrollX = 0;
    best = store.get('best', 0);
    let x = 520;
    for (let k = 0; k < 6; k++) { addObstacle(x); x += 230; }
    doodles = Array.from({ length: 10 }, (_, i) => ({ x: i * 160 + rand(0, 80), y: rand(60, VH - 60), kind: Math.floor(rand(0, 5)), r: rand(-0.3, 0.3) }));
  }
  function start() { prep(); store.set('played', store.get('played', 0) + 1); }
  function addObstacle(x) {
    const gap = clamp(190 - score * 2.2, 130, 190), mid = rand(110 + gap / 2, VH - 70 - gap / 2);
    const kind = Math.random() < 0.5 ? 'pencil' : 'ruler';
    obstacles.push({ x, top: mid - gap / 2, bot: mid + gap / 2, kind, col: ['#f2c43a', '#e8463c', '#3cbf63', '#2f7fe0'][Math.floor(rand(0, 4))], passed: false, wob: rand(0, 6) });
    if (Math.random() < 0.55) stars.push({ x: x + 115, y: mid + rand(-50, 50), got: false });
  }

  function flap() {
    if (over) return;
    started = true;
    plane.vy = -330;
    sfx.noise(0.08, 0.05, 3200); sfx.tone(500, 0.05, 'sine', 0.04, 700);
  }
  function crash() {
    if (auto) { plane.vy = -260; plane.y = clamp(plane.y, 40, VH - 60); return; }
    over = true;
    PP.shake = 6; sfx.tone(220, 0.3, 'triangle', 0.08, 90); sfx.noise(0.2, 0.08, 1500);
    const rec = score > best; if (rec) { best = score; store.set('best', score); }
    PP.game.overDelay = 700;
    PP.result({ title: 'Crumpled!', score, label: 'pencils passed', record: rec && score > 0, best, stats: [{ label: 'Stars', value: stars.filter(s => s.got).length }] });
  }

  function update(dt) {
    if (!plane) return;
    dt = Math.min(dt, 1 / 30);
    if (auto) { const o = obstacles.find(o => o.x + 40 > 140); if (o && plane.y > (o.top + o.bot) / 2 + 10 && plane.vy > -50) flap(); started = true; }
    if (!started) { plane.y = VH * 0.45 + Math.sin(PP.time * 3) * 10; return; }
    if (over) { plane.vy += 1100 * dt; plane.y = Math.min(VH - 20, plane.y + plane.vy * dt); plane.a = lerp(plane.a, 1.2, dt * 4); return; }
    const sp = 170 + Math.min(110, score * 3);
    scrollX += sp * dt; dist += sp * dt;
    plane.vy = Math.min(plane.vy + 900 * dt, 420);
    plane.y += plane.vy * dt;
    plane.a = lerp(plane.a, clamp(plane.vy / 600, -0.5, 0.8), dt * 8);
    for (const o of obstacles) o.x -= sp * dt;
    for (const s of stars) s.x -= sp * dt;
    for (const d of doodles) { d.x -= sp * dt * 0.5; if (d.x < -120) { d.x += 1600; d.y = rand(60, VH - 60); d.kind = Math.floor(rand(0, 5)); } }
    if (obstacles[0].x < -80) { obstacles.shift(); addObstacle(obstacles[obstacles.length - 1].x + 230); }
    stars = stars.filter(s => s.x > -40);
    const px = 140;
    for (const o of obstacles) {
      if (!o.passed && o.x + 30 < px) { o.passed = true; score++; sfx.tone(760, 0.06, 'triangle', 0.07); }
      if (px + 22 > o.x - 22 && px - 22 < o.x + 22 && (plane.y - 8 < o.top || plane.y + 8 > o.bot)) return crash();
    }
    for (const s of stars) if (!s.got && Math.hypot(s.x - px, s.y - plane.y) < 26) { s.got = true; score += 1; sfx.tone(1040, 0.08, 'sine', 0.07); PP.floatText('+1', gx(s.x), gy(s.y) - 10, '#e0a020', 16); }
    if (plane.y > VH - 26 || plane.y < 10) crash();
  }

  // ── DISEGNO "A MATITA" ──────────────────────────
  function layout() { const W = PP.W, H = PP.H, s = H / VH; geo = { W, H, s }; }
  const gx = x => x * geo.s * (PP.W / PP.H > 1.2 ? 1 : 1), gy = y => y * geo.s;
  // tratto un po' tremolante, come una linea a mano
  function sketchLine(ctx, x1, y1, x2, y2, seed) {
    const n = Math.max(2, Math.floor(Math.hypot(x2 - x1, y2 - y1) / 18));
    ctx.beginPath(); ctx.moveTo(x1, y1);
    for (let k = 1; k <= n; k++) { const t = k / n, j = Math.sin(seed * 13.7 + k * 2.1) * 0.9; ctx.lineTo(lerp(x1, x2, t) + j, lerp(y1, y2, t) - j); }
    ctx.stroke();
  }
  function pencil(ctx, x, y0, y1, col, up, seed) {
    const w = 38 * geo.s, X = gx(x), Y0 = gy(y0), Y1 = gy(y1);
    // corpo esagonale
    ctx.fillStyle = col; ctx.fillRect(X - w / 2, Y0, w, Y1 - Y0);
    ctx.fillStyle = 'rgba(255,255,255,.3)'; ctx.fillRect(X - w / 2 + w * 0.12, Y0, w * 0.18, Y1 - Y0);
    ctx.fillStyle = 'rgba(0,0,0,.12)'; ctx.fillRect(X + w * 0.18, Y0, w * 0.32, Y1 - Y0);
    // punta
    const tipY = up ? Y1 : Y0, dir = up ? 1 : -1, tl = w * 1.1;
    ctx.fillStyle = '#e9c99a'; ctx.beginPath(); ctx.moveTo(X - w / 2, tipY); ctx.lineTo(X + w / 2, tipY); ctx.lineTo(X, tipY + dir * tl); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#3a3a40'; ctx.beginPath(); ctx.moveTo(X - w * 0.16, tipY + dir * tl * 0.68); ctx.lineTo(X + w * 0.16, tipY + dir * tl * 0.68); ctx.lineTo(X, tipY + dir * tl); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#2a2a33'; ctx.lineWidth = 1.6;
    sketchLine(ctx, X - w / 2, Y0, X - w / 2, Y1, seed); sketchLine(ctx, X + w / 2, Y0, X + w / 2, Y1, seed + 1);
    sketchLine(ctx, X - w / 2, tipY, X, tipY + dir * tl, seed + 2); sketchLine(ctx, X + w / 2, tipY, X, tipY + dir * tl, seed + 3);
  }
  function ruler(ctx, x, y0, y1, seed) {
    const w = 40 * geo.s, X = gx(x), Y0 = gy(y0), Y1 = gy(y1);
    ctx.fillStyle = 'rgba(200,225,240,.85)'; ctx.fillRect(X - w / 2, Y0, w, Y1 - Y0);
    ctx.strokeStyle = '#2a2a33'; ctx.lineWidth = 1.2;
    for (let y = Y0 + 4, k = 0; y < Y1; y += 6 * geo.s, k++) { ctx.beginPath(); ctx.moveTo(X - w / 2, y); ctx.lineTo(X - w / 2 + (k % 5 ? w * 0.22 : w * 0.45), y); ctx.stroke(); }
    ctx.lineWidth = 1.6; sketchLine(ctx, X - w / 2, Y0, X - w / 2, Y1, seed); sketchLine(ctx, X + w / 2, Y0, X + w / 2, Y1, seed + 1);
  }
  function paperPlane(ctx, x, y, s, a) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.scale(s, s);
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#2a2a33'; ctx.lineWidth = 1.6; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(26, 0); ctx.lineTo(-22, -14); ctx.lineTo(-12, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#e6eef8'; ctx.beginPath(); ctx.moveTo(26, 0); ctx.lineTo(-12, 0); ctx.lineTo(-20, 10); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#2f6fd6'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-8, -6); ctx.lineTo(8, -2); ctx.stroke();
    ctx.restore();
  }
  function doodle(ctx, d) {
    const x = gx(d.x), y = gy(d.y), s = geo.s * 0.9;
    ctx.save(); ctx.translate(x, y); ctx.rotate(d.r); ctx.strokeStyle = 'rgba(47,111,214,.35)'; ctx.lineWidth = 1.5;
    if (d.kind === 0) { ctx.beginPath(); for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, r = (k % 2 ? 7 : 16) * s; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); ctx.stroke(); }
    if (d.kind === 1) { ctx.beginPath(); ctx.arc(0, 0, 14 * s, 0, 7); ctx.moveTo(-5 * s, -3 * s); ctx.arc(-5 * s, -3 * s, 1, 0, 7); ctx.moveTo(5 * s, -3 * s); ctx.arc(5 * s, -3 * s, 1, 0, 7); ctx.moveTo(-6 * s, 4 * s); ctx.quadraticCurveTo(0, 10 * s, 6 * s, 4 * s); ctx.stroke(); }
    if (d.kind === 2) { ctx.beginPath(); ctx.moveTo(-20 * s, 0); for (let k = 0; k < 4; k++) ctx.quadraticCurveTo(-15 * s + k * 10 * s, (k % 2 ? 8 : -8) * s, -10 * s + k * 10 * s, 0); ctx.stroke(); }
    if (d.kind === 3) { ctx.beginPath(); ctx.moveTo(0, -12 * s); ctx.bezierCurveTo(14 * s, -24 * s, 22 * s, 0, 0, 14 * s); ctx.bezierCurveTo(-22 * s, 0, -14 * s, -24 * s, 0, -12 * s); ctx.stroke(); }
    if (d.kind === 4) { ctx.beginPath(); ctx.arc(-10 * s, 2 * s, 9 * s, Math.PI, 0); ctx.arc(4 * s, -2 * s, 12 * s, Math.PI, 0); ctx.arc(18 * s, 2 * s, 8 * s, Math.PI, 0); ctx.lineTo(-19 * s, 2 * s); ctx.stroke(); }
    ctx.restore();
  }
  function draw(ctx, W, H) {
    if (!plane) prep();
    layout();
    // pagina di quaderno
    ctx.fillStyle = '#fbf7ea'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = A.pat(ctx, 'paper', { color: '#fbf7ea', scale: 0.8 }); ctx.fillRect(0, 0, W, H);
    const lh = 28 * geo.s, off = -(scrollX * geo.s * 0) % lh;
    ctx.strokeStyle = 'rgba(80,140,210,.28)'; ctx.lineWidth = 1;
    for (let y = 60 * geo.s + off; y < H; y += lh) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    const mx = (((80 - scrollX * 0.5) % 1600) + 1600) % 1600 * geo.s;
    ctx.strokeStyle = 'rgba(220,80,80,.45)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(mx, 0); ctx.lineTo(mx, H); ctx.stroke();
    // fori dell'anello
    for (let y = 40 * geo.s; y < H; y += 90 * geo.s) { ctx.fillStyle = '#e8e2d0'; ctx.beginPath(); ctx.arc(14, y, 6, 0, 7); ctx.fill(); ctx.strokeStyle = 'rgba(0,0,0,.15)'; ctx.stroke(); }
    for (const d of doodles) doodle(ctx, d);
    for (const o of obstacles) {
      if (gx(o.x) < -60 || gx(o.x) > W + 60) continue;
      if (o.kind === 'pencil') { pencil(ctx, o.x, -10, o.top - 42, o.col, true, o.wob); pencil(ctx, o.x, o.bot + 42, VH + 10, o.col, false, o.wob + 5); }
      else { ruler(ctx, o.x, -10, o.top, o.wob); ruler(ctx, o.x, o.bot, VH + 10, o.wob + 3); }
    }
    for (const s of stars) if (!s.got) { const x = gx(s.x), y = gy(s.y), r = 11 * geo.s; ctx.save(); ctx.translate(x, y); ctx.rotate(Math.sin(PP.time * 3 + s.x) * 0.2); ctx.fillStyle = '#ffd34a'; ctx.strokeStyle = '#2a2a33'; ctx.lineWidth = 1.5; ctx.beginPath(); for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? r * 0.45 : r; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore(); }
    // scia tratteggiata
    ctx.strokeStyle = 'rgba(47,111,214,.4)'; ctx.setLineDash([4, 6]); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(gx(140) - 26 * geo.s, gy(plane.y)); ctx.quadraticCurveTo(gx(100), gy(plane.y - plane.vy * 0.05), gx(40), gy(plane.y - plane.vy * 0.1)); ctx.stroke(); ctx.setLineDash([]);
    paperPlane(ctx, gx(140), gy(plane.y), geo.s * 1.15, plane.a);
    PP.drawFx();
    ctx.save(); ctx.font = `italic 800 ${30 * Math.min(1.2, geo.s)}px "Comic Sans MS", "Chalkboard SE", "Segoe Print", cursive`; ctx.fillStyle = '#2f6fd6'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(`${score}`, 34, 32); ctx.font = `italic 600 13px "Comic Sans MS", "Chalkboard SE", "Segoe Print", cursive`; ctx.fillStyle = 'rgba(47,111,214,.75)'; ctx.fillText(`best ${Math.max(best || 0, score)}`, 34, 56); ctx.restore();
    if (!started && PP.state === 'playing') { ctx.save(); ctx.font = `italic 700 20px "Comic Sans MS", "Chalkboard SE", cursive`; ctx.fillStyle = '#2f6fd6'; ctx.textAlign = 'center'; ctx.fillText('Tap to fly!', W / 2, H * 0.7); ctx.restore(); }
  }

  function pointerDown() { flap(); }
  function keyDown(code) { if (code === 'Space' || code === 'ArrowUp' || code === 'KeyW') flap(); }
  let auto = false;
  function demo(n) {
    start(); auto = true; started = true;
    for (let k = 0; k < [0, 500, 1300, 90][n]; k++) update(1 / 60);
    if (over) { prep(); auto = true; started = true; }
    PP.clearFx();
  }
  const _start = start;

  function icon(c, S) {
    c.fillStyle = '#fbf7ea'; c.fillRect(0, 0, S, S);
    c.strokeStyle = 'rgba(80,140,210,.35)'; c.lineWidth = S * 0.004; for (let y = S * 0.12; y < S; y += S * 0.08) { c.beginPath(); c.moveTo(0, y); c.lineTo(S, y); c.stroke(); }
    c.strokeStyle = 'rgba(220,80,80,.5)'; c.beginPath(); c.moveTo(S * 0.14, 0); c.lineTo(S * 0.14, S); c.stroke();
    geo.s = S / 600;
    pencil(c, 470, -10, 150, '#f2c43a', true, 1); pencil(c, 470, 430, 610, '#e8463c', false, 2);
    paperPlane(c, S * 0.42, S * 0.5, S / 120, -0.2);
  }

  PP.run({
    id: GAME_ID,
    title: 'Paper Plane',
    intro: 'A paper plane glides across your school notebook.\nTap to give it a lift and fly through the gaps between pencils and rulers.',
    stats: () => [{ label: 'Best', value: store.get('best', 0), hi: true }, { label: 'Flights', value: store.get('played', 0) }],
    playLabel: 'Fly',
    pauseText: () => `${score} pencils passed`,
    start() { auto = false; _start(); }, update, draw, pointerDown, keyDown, demo, icon,
  });
})();
