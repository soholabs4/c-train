// Full-screen confetti burst for celebration moments (perfect lineup,
// perfect season). Draws on a temporary canvas over the page and removes
// itself when done. Respects prefers-reduced-motion (fewer pieces).

const COLORS = ['#5ccfee', '#ffffff', '#ffd75e', '#f0b85a', '#ff6b6b', '#8fbf8a', '#a98fe0', '#e88fb4'];

export function confetti({ x = 0.5, y = 0.45, count = 120, colors = COLORS, spread = 1.2, power = 1 } = {}) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canvas = document.createElement('canvas');
  canvas.className = 'confetti-layer';
  Object.assign(canvas.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: 60 });
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const W = window.innerWidth, H = window.innerHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const n = Math.round(count * (reduced ? 0.35 : 1));
  const ox = x * W, oy = y * H;
  const parts = Array.from({ length: n }, () => {
    const a = -Math.PI / 2 + (Math.random() * 2 - 1) * spread;
    const sp = (300 + Math.random() * 500) * power;
    return {
      x: ox, y: oy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
      rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 14,
      w: 5 + Math.random() * 5, h: 8 + Math.random() * 6, flutter: Math.random() * 6.28,
      color: colors[Math.floor(Math.random() * colors.length)],
      life: 1.6 + Math.random() * 1.2,
    };
  });
  let t = 0, last = performance.now();
  const step = now => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now; t += dt;
    ctx.clearRect(0, 0, W, H);
    let alive = 0;
    for (const p of parts) {
      if (t > p.life) continue;
      alive++;
      p.vy += 700 * dt;
      p.vx *= 1 - 1.4 * dt;
      p.vy *= 1 - 1.8 * dt;
      p.x += (p.vx + Math.sin(t * 7 + p.flutter) * 40) * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      const k = t / p.life;
      ctx.globalAlpha = k > 0.75 ? (1 - k) / 0.25 : 1;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.scale(1, Math.abs(Math.cos(p.rot * 1.7)) * 0.8 + 0.2);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    if (alive) requestAnimationFrame(step);
    else canvas.remove();
  };
  requestAnimationFrame(step);
}
