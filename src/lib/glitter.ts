import type { Stroke } from './model';

export type GlitterParticle = { x: number; y: number; radius: number; light: boolean };
// Generated from ordinary stroke points, never persisted as particle objects or textures.
// A fixed seed keeps reloads, exports and translated strokes visually consistent.
export function glitterParticles(stroke: Stroke, limit = 4096): GlitterParticle[] {
  const particles: GlitterParticle[] = [];
  let seed = 1729;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  let totalLength = 0;
  for (let i = 1; i < stroke.points.length; i++) totalLength += Math.hypot(stroke.points[i][0] - stroke.points[i - 1][0], stroke.points[i][1] - stroke.points[i - 1][1]);
  const spacing = Math.max(1, stroke.size * .24, totalLength / Math.max(1, limit - 1));
  let remaining = 0;
  for (let i = 0; i < stroke.points.length && particles.length < limit; i++) {
    const a = stroke.points[Math.max(0, i - 1)], b = stroke.points[i];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (i && !length) continue;
    while (remaining <= length && particles.length < limit) {
      const t = length ? remaining / length : 0;
      const pressure = stroke.pressure ? .3 + Math.max(0, Math.min(1, a[2] + (b[2] - a[2]) * t)) * .7 : 1;
      const angle = random() * Math.PI * 2, distance = Math.sqrt(random()) * stroke.size * pressure * .45;
      particles.push({ x: a[0] + (b[0] - a[0]) * t + Math.cos(angle) * distance,
        y: a[1] + (b[1] - a[1]) * t + Math.sin(angle) * distance,
        radius: Math.max(.3, Math.min(1.2, stroke.size * .085)) * (.5 + random() * .5), light: random() > .7 });
      remaining += spacing;
    }
    remaining -= length;
  }
  return particles;
}

export function drawGlitter(ctx: CanvasRenderingContext2D, particles: GlitterParticle[], color: string, phase?: number) {
  ctx.save();
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    if (phase !== undefined && (i + phase) % 5 !== 0) continue;
    ctx.fillStyle = phase !== undefined || p.light ? '#ffffff' : color;
    const r = p.radius * (phase === undefined ? 1 : 1.7);
    ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2);
    if (phase !== undefined || i % 17 === 0) {
      ctx.fillRect(p.x - r * 2, p.y - .3, r * 4, .6);
      ctx.fillRect(p.x - .3, p.y - r * 2, .6, r * 4);
    }
  }
  ctx.restore();
}
