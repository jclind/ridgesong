/**
 * Fireworks on a canvas. Where a spark is at any age follows from its speed, the air's
 * drag, and its weight, so any moment of a show can be drawn on its own.
 */
import { lerp, outCubic, seeded } from './draw';

interface Spark {
  readonly vx: number;
  readonly vy: number;
  readonly white: boolean;
  readonly width: number;
  /** Which of three lots it fades with. */
  readonly lot: number;
}
export interface Firework {
  /** When it bursts, in seconds, and where. */
  readonly at: number;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  /** How long the rocket climbs, and the x it starts from. */
  readonly rise: number;
  readonly from: number;
  /** How far its sparks fall, how long they last, and how long a tail each has. */
  readonly drop: number;
  readonly life: number;
  readonly trail: number;
  /** How much of its light lands on the ridge. */
  readonly light: number;
  readonly sparks: readonly Spark[];
}
export interface FireworkOptions {
  readonly rise?: number;
  readonly drop?: number;
  readonly life?: number;
  readonly light?: number;
  readonly from?: number;
  readonly trail?: number;
  readonly count?: number;
  readonly size?: number;
  /** Left out, it has rings of sparks inside the outer one. */
  readonly plain?: boolean;
}

const WHITE = '#FFFDF2';
/** The air's drag. */
const DRAG = 3.4;

export function firework(at: number, x: number, y: number, radius: number, seed: number, options: FireworkOptions = {}): Firework {
  const { rise = 0.5, drop = 62, life = 1.7, light = 1, from = x, trail = 0.16, count = Math.round(radius / 3.6), size = 8.6, plain = false } = options;
  const random = seeded(seed);
  const sparks: Spark[] = [];
  const ring = (many: number, far: number, white: boolean, width: number) => {
    for (let k = 0; k < many; k++) {
      const angle = ((k + random() * 0.6) / many) * Math.PI * 2;
      const speed = radius * DRAG * far * (0.93 + 0.12 * random());
      sparks.push({ vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, white, width, lot: k % 3 });
    }
  };
  ring(count, 1, false, size);
  if (!plain) {
    ring(Math.round(count * 0.6), 0.64, true, size * 0.72);
    ring(Math.round(count * 0.34), 0.32, false, size * 0.72);
  }
  return { at, x, y, radius, rise, from, drop, life, trail, light, sparks };
}

/** Sizes a canvas and returns what draws one moment on it. `ground` is the y the rockets leave from. */
export function sky(canvas: HTMLCanvasElement, width: number, height: number, butter: string): { wipe(): void; draw(show: readonly Firework[], t: number, ground: number): void } {
  const c = canvas.getContext('2d');
  // More than two dots a pixel is work nobody can see.
  const dots = Math.min(2, canvas.ownerDocument.defaultView?.devicePixelRatio || 1);
  canvas.width = width * dots;
  canvas.height = height * dots;
  if (!c) return { wipe: () => {}, draw: () => {} };
  const spot = (s: Firework, p: Spark, age: number): [number, number] => {
    const gone = (1 - Math.exp(-DRAG * age)) / DRAG;
    return [s.x + p.vx * gone, s.y + p.vy * gone + s.drop * (age - gone)];
  };
  function rocket(s: Firework, age: number, ground: number) {
    if (!c) return;
    // It slows as it climbs, its tail shortening behind it.
    const u = (age + s.rise) / s.rise;
    const [front, back] = [outCubic(u), outCubic(Math.max(0, u - 0.3))];
    const line = (a: number, b: number) => {
      c.beginPath();
      c.moveTo(lerp(s.from, s.x, a), lerp(ground, s.y, a));
      c.lineTo(lerp(s.from, s.x, b), lerp(ground, s.y, b));
      c.stroke();
    };
    c.strokeStyle = butter;
    c.globalAlpha = 0.35;
    c.lineWidth = 2;
    line(back, front);
    c.globalAlpha = 1;
    c.lineWidth = 3.4;
    line(lerp(back, front, 0.75), front);
  }
  function flash(s: Firework, age: number) {
    if (!c) return;
    const r = s.radius * 0.75;
    const glow = c.createRadialGradient(s.x, s.y, 0, s.x, s.y, r);
    glow.addColorStop(0, 'rgba(255,250,225,.95)');
    glow.addColorStop(0.35, 'rgba(250,231,160,.5)');
    glow.addColorStop(1, 'rgba(243,219,128,0)');
    c.globalAlpha = (1 - age / 0.22) ** 1.5;
    c.fillStyle = glow;
    c.beginPath();
    c.arc(s.x, s.y, r, 0, 7);
    c.fill();
  }
  return {
    wipe() {
      c.setTransform(dots, 0, 0, dots, 0, 0);
      c.globalAlpha = 1;
      c.clearRect(0, 0, width, height);
    },
    draw(show, t, ground) {
      c.lineCap = 'round';
      for (const s of show) {
        const age = t - s.at;
        if (age < -s.rise || age > s.life * 1.15) continue;
        if (age < 0) {
          rocket(s, age, ground);
          continue;
        }
        if (age < 0.22) flash(s, age);
        for (let lot = 0; lot < 3; lot++) {
          const k = age / (s.life * (0.78 + 0.18 * lot));
          if (k >= 1) continue;
          // Full, then a flicker, then out.
          const alpha = k < 0.5 ? 1 : ((1 - k) / 0.5) ** 0.8 * (k > 0.62 ? 0.72 + 0.28 * Math.sin(age * 34 + lot * 2.1) : 1);
          // Sparks that look alike are one stroke.
          for (const white of [false, true]) {
            const alike = s.sparks.filter((p) => p.lot === lot && p.white === white);
            if (!alike.length) continue;
            const wide = (alike[0]?.width ?? 0) * lerp(1, 0.6, k);
            c.strokeStyle = white ? WHITE : butter;
            // A long faint tail, a short bright one, and the spark.
            for (const [lag, seen, share] of [[s.trail, 0.3, 0.34], [s.trail * 0.5, 0.45, 0.6], [0, 1, 1]] as const) {
              c.globalAlpha = alpha * seen;
              c.lineWidth = Math.max(0.8, wide * share);
              c.beginPath();
              for (const p of alike) {
                const [x1, y1] = spot(s, p, age);
                c.moveTo(...spot(s, p, Math.max(0, age - lag)));
                if (lag === s.trail) c.lineTo(...spot(s, p, Math.max(0, age - lag / 2)));
                c.lineTo(x1, y1 + 0.01);
              }
              c.stroke();
            }
          }
        }
      }
      c.globalAlpha = 1;
    },
  };
}
