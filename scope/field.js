// Scope & Strike play field: a dusk city scene with a crowd of word-headed
// cartoon figures, drawn on one <canvas>. Everything is drawn in code; no
// image files. Coordinates are CSS pixels inside the canvas.

const LANES = [
  { y: 0.43, scale: 0.68, speed: 20 }, // far
  { y: 0.67, scale: 0.84, speed: 28 }, // middle
  { y: 0.93, scale: 1.0, speed: 36 },  // near
];
const BODY_COLORS = ['#3fb8a9', '#ef7b6b', '#e7b94c', '#a98fe0', '#8fbf8a', '#6aa5e8', '#e88fb4'];
const ACCENT = '#5ccfee';
const BAD = '#ff6b6b';
const INK = '#1b1f24';
const HAN_FONT = '"Noto Sans SC", "PingFang SC", "Hiragino Sans GB", sans-serif';

const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];

export class Field {
  constructor(canvas, { reducedMotion = false, shockSpeed = 1.8, shockSeconds = 3, zoom = 1.6 } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.reduced = reducedMotion;
    this.shockSpeed = shockSpeed;
    this.shockSeconds = shockSeconds;
    this.zoom = zoom;
    this.figs = [];
    this.floats = [];
    this.dots = [];
    this.t = 0;
    this.levelSpeed = 1;
    this.shockUntil = -1;
    this.wobbleUntil = -1;
    this.paused = false;
    this.running = false;
    this.scope = { x: 0, y: 0, visible: true, r: 58 };
    this.resize();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
  }

  // --- sizing ---

  resize() {
    const r = this.canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const first = !this.w;
    this.w = r.width;
    this.h = r.height;
    this.dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    // near-lane character size scales a little with screen width
    this.font = Math.max(40, Math.min(56, this.w * 0.115));
    this.buildSkyline();
    if (first) { this.scope.x = this.w / 2; this.scope.y = this.h * 0.55; }
    this.clampScope();
    if (!this.running) this.draw();
  }

  buildSkyline() {
    const mk = (n, minH, maxH, minW, maxW) => {
      const out = [];
      let x = 0;
      const span = this.w * 2;
      while (x < span) {
        const w = rand(minW, maxW), h = rand(minH, maxH);
        const windows = [];
        for (let wy = 8; wy < h - 10; wy += 12) for (let wx = 6; wx < w - 6; wx += 10) if (Math.random() < 0.22) windows.push([wx, wy]);
        out.push({ x, w, h, windows });
        x += w + rand(2, 10);
      }
      return { blocks: out, span: x };
    };
    const horizon = this.h * 0.40;
    this.sky = {
      horizon,
      back: mk(30, horizon * 0.35, horizon * 0.75, 24, 54),
      front: mk(20, horizon * 0.2, horizon * 0.55, 34, 70),
      stars: Array.from({ length: 26 }, () => [Math.random() * this.w, Math.random() * horizon * 0.6, Math.random()]),
    };
  }

  clampScope() {
    this.scope.x = Math.max(0, Math.min(this.w, this.scope.x));
    this.scope.y = Math.max(0, Math.min(this.h, this.scope.y));
  }

  // --- figures ---

  geom(f) {
    const lane = LANES[f.lane];
    const font = this.font * lane.scale;
    const n = [...f.word.hanzi].length;
    const cardW = n * font + font * 0.55;
    const cardH = font * 1.32;
    const feetY = this.h * lane.y;
    const legH = font * 0.5;
    const bodyW = font * 1.05;
    const bodyH = font * 1.2;
    const hop = this.t < f.hopUntil && !this.reduced ? -Math.abs(Math.sin((f.hopUntil - this.t) * 18)) * font * 0.35 : 0;
    const bodyBottom = feetY - legH + hop;
    const bodyTop = bodyBottom - bodyH;
    const cardBottom = bodyTop + font * 0.18;
    const cardTop = cardBottom - cardH;
    return { font, n, cardW, cardH, feetY: feetY + hop, legH, bodyW, bodyH, bodyTop, bodyBottom, cardTop, cardBottom };
  }

  makeFig(word, { inside = false, lane = null } = {}) {
    const f = {
      word, lane: lane ?? this.quietLane(),
      dir: Math.random() < 0.5 ? -1 : 1,
      color: pick(BODY_COLORS),
      accessory: pick(['none', 'scarf', 'backpack', 'scarf', 'none']),
      accColor: pick(BODY_COLORS),
      state: 'walk', stateT: rand(2, 5), phase: Math.random() * 6,
      x: 0, hiddenUntil: -1, leaving: false, waving: false,
      flipStart: -1, nextWord: null, splat: null, hopUntil: -1, bubbleUntil: -1, stompUntil: -1, assist: false,
    };
    const g = this.geom(f);
    if (inside) f.x = rand(g.cardW / 2 + 4, this.w - g.cardW / 2 - 4);
    else f.x = f.dir === 1 ? -g.cardW / 2 - 4 : this.w + g.cardW / 2 + 4;
    return f;
  }

  quietLane() {
    const n = [0, 0, 0];
    for (const f of this.figs) if (!f.leaving && f.hiddenUntil < 0) n[f.lane]++;
    const min = Math.min(...n);
    return pick([0, 1, 2].filter(i => n[i] === min));
  }

  // Assign a new set of words. Existing figures flip their cards; missing
  // figures walk in from the edges; extras walk off.
  setWords(words) {
    const active = this.figs.filter(f => !f.leaving);
    const empty = !active.length;
    while (active.length < words.length) {
      const f = this.makeFig(words[active.length], { inside: empty });
      this.figs.push(f);
      active.push(f);
      f.fresh = true;
    }
    while (active.length > words.length) {
      const f = active.pop();
      this.leave(f, false);
    }
    // put the target on a figure that's on screen right now
    const onScreen = f => f.hiddenUntil < 0 && f.x > this.font && f.x < this.w - this.font;
    const order = [...active].sort((a, b) => Number(onScreen(b)) - Number(onScreen(a)) || Math.random() - 0.5);
    const target = words.find(w => w.isTarget);
    const others = words.filter(w => !w.isTarget);
    order.forEach((f, i) => {
      const w = i === 0 && target ? target : others[target ? i - 1 : i];
      f.assist = false;
      f.splat = null;
      if (f.fresh) { f.word = w; f.fresh = false; }
      else { f.nextWord = w; f.flipStart = this.t; }
    });
  }

  leave(f, waving) {
    f.leaving = true;
    f.waving = waving;
    f.assist = false;
    f.dir = f.x < this.w / 2 ? -1 : 1;
    f.state = 'walk';
    f.stateT = 99;
  }

  isTarget(f) { return !f.leaving && (f.nextWord ? f.nextWord.isTarget : f.word.isTarget); }

  targetFig() { return this.figs.find(f => this.isTarget(f)); }

  // --- events from the game ---

  hit(f) {
    f.splat = { color: ACCENT, t: this.t, x: rand(-0.2, 0.2), y: rand(-0.15, 0.15) };
    f.hopUntil = this.t + 0.4;
    setTimeout(() => this.leave(f, true), 250);
  }

  wrong(f) {
    f.splat = { color: BAD, t: this.t, x: rand(-0.2, 0.2), y: rand(-0.15, 0.15), cross: true };
    f.stompUntil = this.t + 0.5;
  }

  stray(x, y) {
    this.dots.push({ x, y, t: this.t });
  }

  shock() {
    this.shockUntil = this.t + this.shockSeconds;
    this.wobbleUntil = this.t + 0.4;
    for (const f of this.figs) {
      if (f.leaving) continue;
      f.bubbleUntil = this.t + 0.9;
      f.hopUntil = this.t + 0.5;
      if (Math.random() < 0.5) f.dir *= -1;
      f.state = 'walk';
      f.stateT = rand(1, 3);
    }
  }

  assistTarget() {
    const f = this.targetFig();
    if (f) f.assist = true;
  }

  floatText(x, y, text, color = ACCENT) {
    this.floats.push({ x, y, text, color, t: this.t });
  }

  setLevelSpeed(m) { this.levelSpeed = m; }

  // Returns the topmost figure under (x, y), or null.
  hitTest(x, y) {
    const sorted = this.drawOrder().reverse();
    for (const f of sorted) {
      if (f.leaving || f.hiddenUntil >= 0) continue;
      const g = this.geom(f);
      const inCard = Math.abs(x - f.x) <= g.cardW / 2 && y >= g.cardTop && y <= g.cardBottom;
      const inBody = Math.abs(x - f.x) <= g.bodyW / 2 + 2 && y >= g.bodyTop && y <= g.feetY;
      if (inCard || inBody) return f;
    }
    return null;
  }

  wordOf(f) { return f.nextWord || f.word; }

  // --- loop ---

  start() {
    if (this.running) return;
    this.running = true;
    let last = performance.now();
    const loop = now => {
      if (!this.running) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!this.paused) this.update(dt);
      this.draw();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  stop() { this.running = false; }

  speedMult() {
    const base = this.levelSpeed * (this.reduced ? 0.6 : 1);
    return this.t < this.shockUntil ? base * this.shockSpeed : base;
  }

  update(dt) {
    this.t += dt;
    const mult = this.speedMult();
    const shockTurn = this.t < this.shockUntil ? 2 : 1;
    for (const f of this.figs) {
      const g = this.geom(f);
      // card flip: swap the word at the midpoint
      if (f.flipStart >= 0 && this.t - f.flipStart >= 0.14 && f.nextWord) { f.word = f.nextWord; f.nextWord = null; }
      if (f.flipStart >= 0 && this.t - f.flipStart >= 0.28) f.flipStart = -1;

      if (f.hiddenUntil >= 0) {
        if (this.t >= f.hiddenUntil) {
          f.hiddenUntil = -1;
          f.lane = this.quietLane();
          f.dir = Math.random() < 0.5 ? -1 : 1;
          const g2 = this.geom(f);
          f.x = f.dir === 1 ? -g2.cardW / 2 : this.w + g2.cardW / 2;
          f.state = 'walk';
          f.stateT = rand(3, 6);
        }
        continue;
      }

      f.stateT -= dt;
      if (f.stateT <= 0 && !f.leaving) {
        const r = Math.random();
        if (r < 0.12 * shockTurn) { f.dir *= -1; f.state = 'walk'; f.stateT = rand(2, 4); }
        else if (r < 0.35 && this.t >= this.shockUntil) { f.state = 'idle'; f.stateT = rand(1, 2); }
        else { f.state = 'walk'; f.stateT = rand(2, 5); }
      }
      if (f.state === 'walk') {
        const speed = LANES[f.lane].speed * (f.leaving ? 2.2 : 1) * mult;
        f.x += f.dir * speed * dt;
        f.phase += dt * 9 * Math.min(2, mult);
      }
      // at the edge most figures turn back, so the crowd stays on screen;
      // a few walk off and come back later. The target almost always turns.
      const margin = g.cardW / 2;
      const atEdge = (f.dir === 1 && f.x > this.w - margin) || (f.dir === -1 && f.x < margin);
      if (!atEdge) f.edgeChecked = false;
      else if (!f.leaving && !f.edgeChecked) {
        f.edgeChecked = true;
        if (Math.random() < (this.isTarget(f) ? 0.9 : 0.7)) f.dir *= -1;
      }

      if (!f.leaving && this.t >= (f.bumpUntil || 0)) {
        for (const o of this.figs) {
          if (o === f || o.lane !== f.lane || o.leaving || o.hiddenUntil >= 0) continue;
          const gap = Math.abs(o.x - f.x);
          const need = (g.cardW + this.geom(o).cardW) / 2 + 6;
          if (gap < need && Math.sign(o.x - f.x) === f.dir) {
            f.dir *= -1;
            f.state = 'walk';
            f.bumpUntil = this.t + 0.8;
            break;
          }
        }
      }
      const out = f.x < -margin - 8 || f.x > this.w + margin + 8;
      if (out) {
        if (f.leaving) { f.dead = true; continue; }
        f.hiddenUntil = this.t + (this.isTarget(f) ? 0.4 : rand(0.4, 1.2));
      }
    }
    this.figs = this.figs.filter(f => !f.dead);
    this.floats = this.floats.filter(p => this.t - p.t < 0.9);
    this.dots = this.dots.filter(d => this.t - d.t < 1.5);
  }

  drawOrder() {
    return [...this.figs].sort((a, b) => a.lane - b.lane || a.x - b.x);
  }

  // --- drawing ---

  draw() {
    const { ctx } = this;
    if (!this.w) return;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawWorld(ctx);
    if (this.scope.visible) this.drawScope(ctx);
    this.drawFloats(ctx);
  }

  drawWorld(ctx) {
    const { w, h } = this;
    const hz = this.sky.horizon;
    // sky
    const sky = ctx.createLinearGradient(0, 0, 0, hz);
    sky.addColorStop(0, '#121a2e');
    sky.addColorStop(1, '#3b2a4d');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, hz + 1);
    for (const [x, y, a] of this.sky.stars) {
      ctx.fillStyle = `rgba(255,255,255,${0.25 + 0.35 * a})`;
      ctx.fillRect(x, y, 1.5, 1.5);
    }
    // skyline, two slow parallax layers
    const layer = (L, color, speed, winAlpha) => {
      const off = (this.t * speed) % L.span;
      for (const b of L.blocks) {
        for (const shift of [0, L.span]) {
          const x = b.x - off + shift - w * 0.25;
          if (x > w || x + b.w < 0) continue;
          ctx.fillStyle = color;
          ctx.fillRect(x, hz - b.h, b.w, b.h);
          ctx.fillStyle = `rgba(240,201,106,${winAlpha})`;
          for (const [wx, wy] of b.windows) ctx.fillRect(x + wx, hz - b.h + wy, 4, 5);
        }
      }
    };
    layer(this.sky.back, '#232b45', 1.5, 0.35);
    layer(this.sky.front, '#1a2035', 3, 0.55);
    // ground: plaza and street
    const ground = ctx.createLinearGradient(0, hz, 0, h);
    ground.addColorStop(0, '#20263a');
    ground.addColorStop(1, '#2b3346');
    ctx.fillStyle = ground;
    ctx.fillRect(0, hz, w, h - hz);
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    for (const L of LANES) ctx.fillRect(0, h * L.y + 2, w, 2);
    // stray-shot paint dots
    for (const d of this.dots) {
      ctx.fillStyle = `rgba(255,107,107,${1 - (this.t - d.t) / 1.5})`;
      ctx.beginPath(); ctx.arc(d.x, d.y, 4, 0, 7); ctx.fill();
    }
    for (const f of this.drawOrder()) if (f.hiddenUntil < 0) this.drawFig(ctx, f);
  }

  drawFig(ctx, f) {
    const g = this.geom(f);
    const { font } = g;
    const x = f.x;
    const walking = f.state === 'walk';
    const swing = walking ? Math.sin(f.phase) * font * 0.2 : 0;
    const stomp = this.t < f.stompUntil ? Math.sin(this.t * 40) * 2 : 0;

    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(x, g.feetY + 1, g.bodyW * 0.55, font * 0.09, 0, 0, 7); ctx.fill();
    // legs
    ctx.strokeStyle = '#11151f';
    ctx.lineWidth = Math.max(2, font * 0.09);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - g.bodyW * 0.2, g.bodyBottom - 2); ctx.lineTo(x - g.bodyW * 0.2 + swing, g.feetY + stomp);
    ctx.moveTo(x + g.bodyW * 0.2, g.bodyBottom - 2); ctx.lineTo(x + g.bodyW * 0.2 - swing, g.feetY - stomp);
    ctx.stroke();
    // backpack behind
    if (f.accessory === 'backpack') {
      ctx.fillStyle = shade(f.accColor, -0.25);
      roundRect(ctx, x - f.dir * g.bodyW * 0.55 - g.bodyW * 0.2, g.bodyTop + g.bodyH * 0.2, g.bodyW * 0.4, g.bodyH * 0.55, 5);
      ctx.fill();
    }
    // body
    ctx.fillStyle = f.color;
    roundRect(ctx, x - g.bodyW / 2, g.bodyTop, g.bodyW, g.bodyH, g.bodyW * 0.42);
    ctx.fill();
    if (f.accessory === 'scarf') {
      ctx.fillStyle = f.accColor;
      ctx.fillRect(x - g.bodyW / 2 + 2, g.bodyTop + g.bodyH * 0.12, g.bodyW - 4, font * 0.16);
    }
    // waving arm
    if (f.waving) {
      ctx.strokeStyle = shade(f.color, -0.2);
      ctx.lineWidth = Math.max(2, font * 0.1);
      const ax = x + g.bodyW * 0.45, ay = g.bodyTop + g.bodyH * 0.3;
      const ang = -1.2 + Math.sin(this.t * 14) * 0.5;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax + Math.cos(ang) * font * 0.55, ay + Math.sin(ang) * font * 0.55); ctx.stroke();
    }

    // word card (the head), with a flip animation when the word changes
    let sx = 1;
    if (f.flipStart >= 0) sx = Math.max(0.05, Math.abs(Math.cos(((this.t - f.flipStart) / 0.28) * Math.PI)));
    ctx.save();
    ctx.translate(x, g.cardTop + g.cardH / 2);
    ctx.scale(sx, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    roundRect(ctx, -g.cardW / 2 + 2, -g.cardH / 2 + 3, g.cardW, g.cardH, font * 0.22); ctx.fill();
    ctx.fillStyle = '#fbfaf7';
    roundRect(ctx, -g.cardW / 2, -g.cardH / 2, g.cardW, g.cardH, font * 0.22); ctx.fill();
    if (f.assist) {
      const pulse = 0.5 + 0.5 * Math.sin(this.t * 8);
      ctx.strokeStyle = `rgba(92,207,238,${0.5 + 0.5 * pulse})`;
      ctx.lineWidth = 3 + pulse * 2;
      roundRect(ctx, -g.cardW / 2 - 3, -g.cardH / 2 - 3, g.cardW + 6, g.cardH + 6, font * 0.26); ctx.stroke();
    }
    ctx.fillStyle = INK;
    ctx.font = `400 ${font}px ${HAN_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(f.word.hanzi, 0, font * 0.04);
    // paint splat
    if (f.splat) {
      const s = f.splat;
      const grow = Math.min(1, (this.t - s.t) / 0.12);
      ctx.fillStyle = s.color;
      ctx.globalAlpha = 0.85;
      const cx = s.x * g.cardW, cy = s.y * g.cardH, r = font * 0.32 * grow;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill();
      for (let i = 0; i < 6; i++) {
        const a = i * 1.05 + s.t;
        ctx.beginPath(); ctx.arc(cx + Math.cos(a) * r * 1.3, cy + Math.sin(a) * r * 1.1, r * 0.28, 0, 7); ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (s.cross) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(cx - r * 0.5, cy - r * 0.5); ctx.lineTo(cx + r * 0.5, cy + r * 0.5);
        ctx.moveTo(cx + r * 0.5, cy - r * 0.5); ctx.lineTo(cx - r * 0.5, cy + r * 0.5);
        ctx.stroke();
      }
    }
    ctx.restore();

    // "!" bubble when shocked
    if (this.t < f.bubbleUntil) {
      const by = g.cardTop - font * 0.45;
      ctx.fillStyle = '#f0b85a';
      ctx.beginPath(); ctx.arc(x + g.cardW * 0.35, by, font * 0.26, 0, 7); ctx.fill();
      ctx.fillStyle = INK;
      ctx.font = `700 ${font * 0.34}px ui-monospace, Menlo, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('!', x + g.cardW * 0.35, by + 1);
      if (!this.reduced) {
        ctx.strokeStyle = 'rgba(240,184,90,0.8)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (const s of [-1, 1]) {
          ctx.moveTo(x + s * (g.cardW / 2 + 4), g.cardTop + 4);
          ctx.lineTo(x + s * (g.cardW / 2 + 10), g.cardTop - 2);
        }
        ctx.stroke();
      }
    }
  }

  drawScope(ctx) {
    let { x, y, r } = this.scope;
    if (this.t < this.wobbleUntil && !this.reduced) {
      x += Math.sin(this.t * 60) * 4;
      y += Math.cos(this.t * 47) * 4;
    }
    // dim outside the scope
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath();
    ctx.rect(0, 0, this.w, this.h);
    ctx.arc(x, y, r, 0, Math.PI * 2, true);
    ctx.fill('evenodd');
    ctx.restore();
    // magnified view
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.clip();
    ctx.translate(x, y);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-x, -y);
    this.drawWorld(ctx);
    ctx.restore();
    // ring and crosshair
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.stroke();
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 1.5;
    const gap = 7;
    ctx.beginPath();
    ctx.moveTo(x - r + 6, y); ctx.lineTo(x - gap, y);
    ctx.moveTo(x + gap, y); ctx.lineTo(x + r - 6, y);
    ctx.moveTo(x, y - r + 6); ctx.lineTo(x, y - gap);
    ctx.moveTo(x, y + gap); ctx.lineTo(x, y + r - 6);
    ctx.stroke();
    ctx.fillStyle = ACCENT;
    ctx.beginPath(); ctx.arc(x, y, 1.8, 0, 7); ctx.fill();
  }

  drawFloats(ctx) {
    for (const p of this.floats) {
      const k = (this.t - p.t) / 0.9;
      ctx.globalAlpha = 1 - k;
      ctx.fillStyle = p.color;
      ctx.font = `600 22px "JetBrains Mono", ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.text, p.x, p.y - k * 36);
      ctx.globalAlpha = 1;
    }
  }
}

function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const ch = s => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * (1 + amt))));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}
