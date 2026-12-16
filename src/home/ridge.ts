/**
 * The ridge: a section's tune drawn as a hill, one stop a lesson, each as high as its note.
 * The section says which notes of the tune are stops.
 * A stop that's done is inked, butter fills the hill as far as the flag, and the flag is on
 * the next stop. Pure markup, in a drawing 390 wide.
 */
import { pitchClass, ridgeOf, scale, scalePitch } from '../engine';
import type { SectionSpec } from '../engine';

export type Point = readonly [x: number, y: number];

/** The drawing's size, and where its ground and its highest stop are. */
export const RIDGE = { width: 390, height: 356, base: 348, rise: 284, low: 50, x0: 38, x1: 352 } as const;
/** Where the ridge's line starts and ends, past the drawing's two sides. */
export const LEFT: Point = [-10, RIDGE.base - 20];
export const RIGHT: Point = [400, RIDGE.base - 20];
/** A lit stop takes a tap this far from its middle, so a fingertip can find it. */
const REACH = 18;

/** A coordinate to a tenth of a pixel, which keeps the markup short. */
export const tenth = (n: number) => Math.round(n * 10) / 10;

/** Every note of a section's tune, in order, with home near the C above middle C. */
export function tuneNotes(section: Pick<SectionSpec, 'key'> & { readonly tune: Pick<SectionSpec['tune'], 'stops'> }): readonly number[] {
  const home = scale(section.key)[0];
  const octave = home && pitchClass(home) > 5 ? 4 : 5;
  return section.tune.stops.map((stop) => scalePitch(section.key, stop.position, octave).midi);
}

/** The note of each stop of the ridge, in order. A tune can have notes that are no stop. */
export function stopNotes(section: SectionSpec): readonly number[] {
  const notes = tuneNotes(section);
  return ridgeOf(section).map((at) => notes[at] ?? 0);
}

/** Where each stop stands. */
export function stopPoints(notes: readonly number[]): readonly Point[] {
  const { base, rise, low, x0, x1 } = RIDGE;
  const lowest = Math.min(...notes);
  const span = Math.max(...notes) - lowest || 1;
  const step = notes.length > 1 ? (x1 - x0) / (notes.length - 1) : 0;
  const [yLow, yHigh] = [base - low, base - rise];
  return notes.map((note, i) => [tenth(x0 + i * step), tenth(yLow - ((note - lowest) / span) * (yLow - yHigh))]);
}

/** One piece of a line: where it starts, the two points that pull it, and where it ends. */
export type Curve = readonly [Point, Point, Point, Point];

/** A smooth line through the points, a piece from each to the next. */
export function curves(points: readonly Point[]): readonly Curve[] {
  const at = (i: number): Point => points[Math.min(points.length - 1, Math.max(0, i))] ?? [0, 0];
  return points.slice(1).map((_, i): Curve => {
    const [a, b, c, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const near: Point = [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6];
    const far: Point = [c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6];
    return [b, near, far, c];
  });
}

/** A smooth line through the points, as markup. */
export function smooth(points: readonly Point[]): string {
  return `M${points[0]?.join(' ')}${curves(points).map(([, ...to]) => ` C${to.flat().map(tenth).join(' ')}`).join('')}`;
}

/** How far the butter reaches when the flag is on stop `stop`, or with every stop done when it is `null`. */
export function fillTo(points: readonly Point[], stop: number | null): number {
  return stop === null ? RIGHT[0] : (points[stop]?.[0] ?? 0);
}

export interface RidgeState {
  readonly notes: readonly number[];
  /** The stops that are done, counting from 0. */
  readonly lit: ReadonlySet<number>;
  /** The stop with the flag, or `null` for none. */
  readonly flag: number | null;
  /** How far the butter reaches. */
  readonly fill: number;
}

/** A ridge's line through its stops, from past the drawing's one side to past the other. */
export const ridgeLine = (stops: readonly Point[]) => smooth([LEFT, ...stops, RIGHT]);

/** The land under a line, which the sky stops at. The line runs from one x to the other. */
export const landUnder = (line: string, to: number, from = LEFT[0]) => `<path d="${line} L${to} ${RIDGE.base} L${from} ${RIDGE.base}Z" fill="var(--paper)"/>`;

/** The butter under a line, as far as `fill`. `to` is where the line ends. What it has of itself left of the drawing is always full. */
export function butterUnder(line: string, to: number, fill: number, from = LEFT[0]): string {
  const { base } = RIDGE;
  return `<defs><clipPath id="butter"><rect class="sweep" width="${fill}" height="${base}"/><rect x="${from}" width="${0.5 - from}" height="${base}"/></clipPath></defs>`
    + `<path d="${line} L${to} ${base} L${from} ${base}Z" fill="var(--butter)" clip-path="url(#butter)"/>`;
}
/** The ink of a ridge's line, and of the ground under it. */
export const inked = (line: string, to: number, from = 0) => `<path class="land" d="${line}" fill="none" stroke="var(--ink)" stroke-width="2" stroke-linecap="round"/>`
  + `<line x1="${from}" x2="${to}" y1="${RIDGE.base}" y2="${RIDGE.base}" stroke="var(--ink)" stroke-width="1.2"/>`;

/** The strings the stops hang by. */
export function strands(points: readonly Point[], lit: ReadonlySet<number>): string {
  return points.map(([x, y], i) => `<line class="strand" data-i="${i}" x1="${x}" y1="${y}" x2="${x}" y2="${RIDGE.base}" stroke="var(--ink)" stroke-width="1.2"${lit.has(i) ? '' : ' stroke-dasharray="2 4" opacity=".55"'}/>`).join('');
}

export function ridge(state: RidgeState): string {
  const points = stopPoints(state.notes);
  const line = ridgeLine(points);
  return landUnder(line, RIGHT[0]) + butterUnder(line, RIGHT[0], state.fill) + strands(points, state.lit) + inked(line, RIDGE.width) + stops(points, state);
}

/** The stops themselves, and the flag. */
export function stops(points: readonly Point[], { notes, lit, flag }: Pick<RidgeState, 'notes' | 'lit' | 'flag'>): string {
  let out = '';
  points.forEach(([x, y], i) => {
    const done = lit.has(i);
    if (i === flag) {
      out += `<g class="here"><path d="M${x} ${y} V${tenth(y - 34)}" stroke="var(--ink)" stroke-width="1.5"/><path d="M${x} ${tenth(y - 34)} q 10 -3 20 2 q -2 6 0 12 q -10 -5 -20 -2" fill="var(--butter)" stroke="var(--ink)" stroke-width="1.5" stroke-linejoin="round"/><circle cx="${x}" cy="${y}" r="8" fill="var(--butter)" stroke="var(--ink)" stroke-width="2"/></g>`;
    } else {
      const reach = done ? `<circle class="reach" cx="${x}" cy="${y}" r="${REACH}" fill="transparent"/>` : '';
      out += `<g class="stop" data-i="${i}"${done ? ` data-m="${notes[i]}"` : ''}>${reach}<circle class="dot" cx="${x}" cy="${y}" r="5.5" fill="${done ? 'var(--ink)' : 'var(--paper)'}" stroke="var(--ink)" stroke-width="1.5"/></g>`;
    }
  });
  return out;
}
