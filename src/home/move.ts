/**
 * The move from a finished section to the next: both ridges on one ground line, side by
 * side, with low ground between them, each drawn exactly as it stands at rest. The drawing
 * slides along under the screen while the butter runs on from the last stop of the one to
 * the first of the other. Nothing in it grows, shrinks, or bends. Pure markup and numbers.
 */
import { LEFT, RIDGE, RIGHT, butterUnder, curves, inked, landUnder, stopPoints, stops, strands, tenth } from './ridge';
import type { Curve, Point, RidgeState } from './ridge';

/** How far the next section's ridge stands from the finished one's, in the drawing's units. */
export const APART = 540;
const WIDE = APART + RIDGE.width;
/** The low ground between two ridges, and how far each one's foot takes to level out on it. */
export const LOW = RIDGE.base - 12;
const FOOT = 42;
/** A line that would take longer than this to reach the low ground isn't steep enough to run straight down to it. */
const STEEP = 60;
/** How much low ground is drawn past the two ends, for a screen too short to be filled from side to side, and for a finger that pulls past them. */
export const SPARE = 200;
/** This far past the screen's side a ridge's line leaves the shape it has at rest and heads for the low ground. */
export const PAST = 2;

/** When each part of the move runs, in ms. The butter sets off first, and arrives just after the land has come to rest. */
export const MOVE = { pour: 3400, lead: 250, slide: 3000 } as const;

const between = (a: Point, b: Point, k: number): Point => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];

/** A piece of a line cut in two where it crosses `x`. */
export function cut([p, q, r, s]: Curve, x: number): readonly [Curve, Curve] {
  const at = (k: number): readonly [Curve, Curve] => {
    const [a, b, c] = [between(p, q, k), between(q, r, k), between(r, s, k)];
    const [d, e] = [between(a, b, k), between(b, c, k)];
    const on = between(d, e, k);
    return [[p, a, d, on], [on, e, c, s]];
  };
  let [low, high] = [0, 1];
  for (let i = 0; i < 24; i++) {
    const k = (low + high) / 2;
    if (at(k)[0][3][0] < x) low = k;
    else high = k;
  }
  return at(low);
}

/** Where a line through both points meets the low ground. */
const meets = ([x, y]: Point, [tx, ty]: Point): Point => [x + ((LOW - y) * (tx - x)) / (ty - y), LOW];

/** How a ridge's line comes down to the low ground: from `on`, where it leaves the shape it has at rest, to where it runs level. `inner` is the line's last handle on the ridge's side, and `out` is which way the low ground lies. */
export function foot(on: Point, inner: Point, out: 1 | -1): Curve {
  const meet = meets(inner, on);
  const reach = out * (meet[0] - on[0]);
  if (reach > 0 && reach < STEEP) {
    const level: Point = [meet[0] + out * FOOT, LOW];
    return [on, between(on, meet, 2 / 3), between(level, meet, 2 / 3), level];
  }
  // Near enough level already, or still rising: it goes on the way it was heading, and eases down.
  const slope = (on[1] - inner[1]) / (on[0] - inner[0]);
  const ahead = out * (STEEP / 3);
  return [on, [on[0] + ahead, on[1] + ahead * slope], [on[0] + ahead * 1.5, LOW], [on[0] + ahead * 3.3, LOW]];
}

export const pen = (points: readonly Point[]) => points.flat().map(tenth).join(' ');
/** A piece of a line, walked the other way. */
export const turned = ([p, q, r, s]: Curve): Curve => [s, r, q, p];
export const draw = (pieces: readonly Curve[]) => pieces.map(([, ...to]) => ` C${pen(to)}`).join('');

/** Both ridges' line, as one: up the first from low ground, down its far side, along the low ground, up the second, and down again. Where a ridge can be seen at rest, its line is the one it has there. */
function landLine(a: readonly Point[], b: readonly Point[]): string {
  const pieces = [0, APART].flatMap((x0, i) => {
    const own = curves([LEFT, ...(i === 0 ? a : b), RIGHT].map(([x, y]): Point => [x + x0, y]));
    const [on, off] = [own[0], own.at(-1)];
    if (!on || !off) throw new Error('a ridge has no stop');
    const [, start] = cut(on, x0 - PAST);
    const [end] = cut(off, x0 + RIDGE.width + PAST);
    const up = foot(start[0], start[1], -1);
    return [`H${tenth(up[3][0])}${draw([turned(up), start, ...own.slice(1, -1), end, foot(end[3], end[2], 1)])}`];
  });
  return `M${-SPARE} ${LOW} ${pieces.join(' ')} H${WIDE + SPARE}`;
}

/** Both ridges, in one drawing. */
export function moveDrawing(from: RidgeState, next: RidgeState): string {
  const [a, b] = [stopPoints(from.notes), stopPoints(next.notes)];
  const line = landLine(a, b);
  const [left, right] = [-SPARE, WIDE + SPARE];
  return `<svg viewBox="0 0 ${WIDE} ${RIDGE.height}" aria-hidden="true">${landUnder(line, right, left)}${butterUnder(line, right, from.fill, left)}${inked(line, right, left)}`
    + `<g class="from-ridge">${strands(a, from.lit)}${stops(a, from)}</g>`
    + `<g class="next-ridge" transform="translate(${APART} 0)">${strands(b, next.lit)}${stops(b, next)}</g></svg>`;
}

const part = (ms: number, from: number, length: number) => Math.min(1, Math.max(0, (ms - from) / length));

/** The move `ms` in: how much of the way the drawing has slid, the CSS transform that puts it there, and how far the butter reaches. Both start and stop gently and neither ever turns back. */
export function moveAt(ms: number, from: RidgeState, next: RidgeState): { readonly slid: number; readonly transform: string; readonly butter: number } {
  const [k, b] = [part(ms, MOVE.lead, MOVE.slide), part(ms, 0, MOVE.pour)];
  const slid = k * k * k * (k * (k * 6 - 15) + 10);
  const poured = b * b * (3 - 2 * b);
  return { slid, transform: `translateX(${((-100 * APART * slid) / WIDE).toFixed(4)}%)`, butter: from.fill + (APART + next.fill - from.fill) * poured };
}

/** How wide the drawing is beside the screen it slides under, in percent. */
export const MOVE_WIDTH = (100 * WIDE) / RIDGE.width;
