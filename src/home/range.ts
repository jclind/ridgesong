/**
 * The range: every section's ridge on one ground line, in the order of the course, with low
 * ground between them. A section that's done is inked and full of butter, and one to come is
 * a dashed outline. The learner's own is drawn by `ridge.ts`, and the range draws only the
 * low ground at its two sides. Each section has its own color of sky. Pure markup and numbers.
 */
import type { CourseSpec } from '../engine/course';
import type { NextUp } from '../lesson/next';
import { APART, LOW, PAST, SPARE, cut, draw, foot, turned } from './move';
import { LEFT, RIDGE, RIGHT, curves, stopNotes, stopPoints, stops, strands, tenth } from './ridge';
import type { Curve } from './ridge';

export interface Peak {
  readonly kind: 'done' | 'here' | 'ahead';
  /** Its section's key, in words. */
  readonly key: string;
  /** What the header calls it: a written section's name, or a planned one's key. */
  readonly name: string;
  readonly notes: readonly number[];
  /** What its card says. A tune that isn't earned yet goes unnamed. */
  readonly title: string;
}

/** Every section of the course as home shows it to a learner who is at `up`. */
export function peaksOf(course: CourseSpec, up: NextUp): readonly Peak[] {
  const here = course.sections.indexOf(up.section);
  return [
    ...course.sections.map((section, i): Peak => ({
      kind: i < here ? 'done' : i === here ? 'here' : 'ahead',
      key: section.key,
      name: section.title,
      notes: stopNotes(section),
      title: i < here ? section.tune.title : section.teaches,
    })),
    ...course.planned.map(({ key, teaches, shape }): Peak => ({ kind: 'ahead', key, name: `Key of ${key}`, notes: shape, title: teaches })),
  ];
}

/** How far one ridge stands from the next, in screens. */
export const STRIDE = APART / RIDGE.width;

interface Piece {
  /** The line from low ground to low ground, with the ridge's own left side at x 0. */
  readonly line: string;
  readonly from: number;
  readonly to: number;
}

/** Every ridge's line, each from the middle of the low ground before it to the middle of the low ground after. */
export function piecesOf(shapes: readonly (readonly number[])[]): readonly Piece[] {
  const parts = shapes.map((notes) => {
    const line = curves([LEFT, ...stopPoints(notes), RIGHT]);
    const [, start] = cut(line[0] as Curve, -PAST);
    const [end] = cut(line.at(-1) as Curve, RIDGE.width + PAST);
    return { middle: line.slice(1, -1), start, end, up: foot(start[0], start[1], -1), down: foot(end[3], end[2], 1) };
  });
  return parts.map(({ middle, start, end, up, down }, i) => {
    const [before, after] = [parts[i - 1], parts[i + 1]];
    const from = tenth(before ? (before.down[3][0] - APART + up[3][0]) / 2 : -SPARE);
    // The same middle the next one starts from.
    const to = tenth(after ? tenth((down[3][0] - APART + after.up[3][0]) / 2) + APART : RIDGE.width + SPARE);
    return { line: `M${from} ${LOW} H${tenth(up[3][0])}${draw([turned(up), start, ...middle, end, down])} H${to}`, from, to };
  });
}

/** The range's drawings, one a section, for the learner's own ridge to stand among. `over` says the learner's own section is finished. */
export function rangeDrawing(peaks: readonly Peak[], over: boolean): string {
  const { base, width, height } = RIDGE;
  return piecesOf(peaks.map(({ notes }) => notes)).map(({ line, from, to }, i) => {
    const { kind, notes } = peaks[i] as Peak;
    const under = `${line} V${base} H${from}Z`;
    // The learner's own ridge covers its middle, so only what's at its sides is drawn. Its butter starts at its left side, and gets to its right one at the end.
    const own = kind === 'here';
    const before = `M${from} 0H1V${height}H${from}Z`;
    const after = `M${width - 1} 0H${to}V${height}H${width - 1}Z`;
    const defs = own ? `<defs><clipPath id="sides"><path d="${before}${after}"/></clipPath><clipPath id="climbed"><path d="${before}"/>${over ? `<path class="last69" d="${after}"/>` : ''}</clipPath></defs>` : '';
    const clip = (id: string) => (own ? ` clip-path="url(#${id})"` : '');
    const ink = kind === 'ahead' ? 'stroke="#A3A299" stroke-dasharray="3 6"' : 'stroke="var(--ink)"';
    const points = stopPoints(notes);
    const all = new Set(points.keys());
    return `<svg class="peak69" viewBox="${from} 0 ${tenth(to - from)} ${height}" style="left:${(100 * (from + i * APART)) / width}%;width:${(100 * (to - from)) / width}%" aria-hidden="true">${defs}`
      + `<path d="${under}" fill="var(--paper)"${clip('sides')}/>${kind === 'ahead' ? '' : `<path d="${under}" fill="var(--butter)"${clip('climbed')}/>`}<path class="line69" d="${line}" fill="none" ${ink} stroke-width="2" stroke-linecap="round"${clip('sides')}/>`
      + (kind === 'done' ? strands(points, all) + stops(points, { notes, lit: all, flag: null }) : '')
      + `<line x1="${from}" x2="${to}" y1="${base}" y2="${base}" stroke="var(--ink)" stroke-width="1.2"/></svg>`;
  }).join('');
}

/** A color of sky for each section: one way around the color wheel, in order, so each is next to its neighbors. All are as light and as soft as each other, and none is the butter's yellow. */
export const SKIES = ['#D3E5F0', '#D1E7E8', '#D4E7DE', '#DBE6D6', '#E2E4D2', '#EEDFD2', '#F1DDD7', '#F1DCDE', '#EEDCE6', '#E8DDED', '#E1E0F1', '#D9E2F2'] as const;

const channels = (i: number) => [1, 3, 5].map((at) => parseInt((SKIES[((i % SKIES.length) + SKIES.length) % SKIES.length] ?? '').slice(at, at + 2), 16));

/** The sky over a place in the range, where 0 is the first section and 1.5 is halfway from the second to the third. */
export function skyAt(along: number): string {
  const at = Math.floor(along);
  const [a, b] = [channels(at), channels(at + 1)];
  return `rgb(${a.map((value, i) => Math.round(value + ((b[i] ?? value) - value) * (along - at))).join(' ')})`;
}
