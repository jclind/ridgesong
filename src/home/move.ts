/**
 * The move from a finished section to the next: both ridges on one ground line, side by
 * side, each drawn exactly as it stands at rest. The drawing slides along under the screen.
 * Nothing in it grows, shrinks, or bends. Pure, apart from the sliding.
 */
import { LEFT, RIDGE, RIGHT, ridge, smooth, stopPoints, tenth } from './ridge';
import type { Point, RidgeState } from './ridge';

/** How far the next section's ridge stands from the finished one's, in the drawing's units. */
export const APART = 540;
const WIDE = APART + RIDGE.width;
/** The longest a foot runs on past its ridge's line. */
const REST = 60;

/** The foot of a ridge: the line runs on from `end`, away from `stop`, and lies down on the ground. */
function foot(stop: Point, end: Point): string {
  const [x, y] = end;
  const out = Math.sign(x - stop[0]);
  const slope = (y - stop[1]) / Math.abs(x - stop[0]);
  // It keeps its slope as far as the ground, then turns as far again.
  const run = Math.min(REST / 2, (RIDGE.base - y) / Math.max(0.1, slope));
  return `Q${tenth(x + out * run)} ${RIDGE.base} ${tenth(x + out * run * 2)} ${RIDGE.base}`;
}

/** Both ridges, in one drawing. */
export function moveDrawing(from: RidgeState, next: RidgeState): string {
  const { base, height } = RIDGE;
  const [a, b] = [stopPoints(from.notes), stopPoints(next.notes)];
  const [first, last] = [b[0] ?? LEFT, a.at(-1) ?? RIGHT];
  const down = foot(last, RIGHT);
  const up = foot(first, LEFT);
  const ink = 'fill="none" stroke="var(--ink)" stroke-width="2" stroke-linecap="round"';
  // Past the screen's side, the finished ridge's line and butter run on to the ground.
  const hill = `${smooth([LEFT, ...a, RIGHT])} ${down}`;
  const tail = `<svg x="${RIDGE.width}" width="${APART - RIDGE.width}" height="${height}" viewBox="${RIDGE.width} 0 ${APART - RIDGE.width} ${height}"><path d="${hill} H${LEFT[0]}Z" fill="var(--butter)"/><path d="${hill}" ${ink}/></svg>`;
  return `<svg viewBox="0 0 ${WIDE} ${height}" aria-hidden="true">${tail}`
    + `<g class="from-ridge">${ridge({ ...from, edge: 'butter-from' })}</g>`
    + `<line x1="${RIDGE.width}" x2="${APART}" y1="${base}" y2="${base}" stroke="var(--ink)" stroke-width="1.2"/>`
    + `<g class="next-ridge" transform="translate(${APART} 0)"><path d="M${LEFT.join(' ')} ${up}" ${ink}/>${ridge({ ...next, edge: 'butter-next' })}</g></svg>`;
}

/** Where the drawing is, `k` of the way there, as a CSS transform on it. It starts and stops gently. */
export function moveAt(k: number): string {
  const eased = k * k * k * (k * (k * 6 - 15) + 10);
  return `translateX(${((-100 * APART * eased) / WIDE).toFixed(4)}%)`;
}

/** How wide the drawing is beside the screen it slides under, in percent. */
export const MOVE_WIDTH = (100 * WIDE) / RIDGE.width;
