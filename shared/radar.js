// 4-axis radar chart used on results screens. Axis order: top, right,
// bottom, left. values: { [axisName]: 0–100 }.

export function radar(values, names = Object.keys(values)) {
  const cx = 180, cy = 150, R = 100;
  const spots = [
    { a: -90, lx: cx, ly: cy - R - 14, anchor: 'middle' },
    { a: 0, lx: cx + R + 12, ly: cy + 5, anchor: 'start' },
    { a: 90, lx: cx, ly: cy + R + 24, anchor: 'middle' },
    { a: 180, lx: cx - R - 12, ly: cy + 5, anchor: 'end' },
  ];
  const axes = names.map((k, i) => ({ k, ...spots[i] }));
  const pt = (a, r) => [cx + r * Math.cos(a * Math.PI / 180), cy + r * Math.sin(a * Math.PI / 180)];
  const ring = f => axes.map(x => pt(x.a, R * f).join(',')).join(' ');
  const data = axes.map(x => pt(x.a, R * Math.max(0.02, (values[x.k] || 0) / 100)));
  return `<svg class="radar" viewBox="0 0 360 290" role="img" aria-label="Score radar">
    ${[0.25, 0.5, 0.75, 1].map(f => `<polygon points="${ring(f)}" fill="none" stroke="var(--line)" stroke-width="1"/>`).join('')}
    ${axes.map(x => { const [ex, ey] = pt(x.a, R); return `<line x1="${cx}" y1="${cy}" x2="${ex}" y2="${ey}" stroke="var(--line)"/>`; }).join('')}
    <polygon points="${data.map(p => p.join(',')).join(' ')}" fill="var(--accent-dim)" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>
    ${data.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4" fill="var(--accent)"/>`).join('')}
    ${axes.map(x => `<text x="${x.lx}" y="${x.ly}" text-anchor="${x.anchor}">${x.k}</text>`).join('')}
  </svg>`;
}
