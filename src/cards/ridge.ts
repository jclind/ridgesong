/**
 * A tune as a small ridge, on a card, a songbook slot, or the course: one stop a note. A
 * tune the learner has is all ink and butter. One being earned is inked as far as its
 * section's lessons are done. One still locked is a dashed line with no stops.
 */
import { smooth, tenth } from '../home/ridge';
import type { Point } from '../home/ridge';
import { esc } from '../shell/parts';

export interface CardRidge {
  /** What a screen reader says. Left out, the drawing is decoration. */
  readonly label?: string;
  readonly width?: number;
  readonly height?: number;
  /** A stop's size. At 0 no stops are drawn. */
  readonly radius?: number;
  /** Room at each side of the first and last stop. */
  readonly pad?: number;
  /** Room over the highest stop and under the lowest. Left out, a little under it and the size of a stop over it. */
  readonly inset?: number;
  /** How thick the line is. */
  readonly weight?: number;
  /** `earned`, `locked`, or how many stops are done. */
  readonly state?: 'earned' | 'locked' | number;
  /** The word under each stop, a stop with none left empty, and the stop that is asked about, which is ringed. */
  readonly lyric?: { readonly words: readonly string[]; readonly asked: number; readonly show?: 'all' | 'asked' | 'none' };
}

/** The room the words take under the ridge, and how far down it they sit. */
const WORDS = { room: 28, at: 22 } as const;

export function cardRidge(notes: readonly number[], { label = '', width: w = 310, height: h = 118, radius = 4, pad = 8, inset, weight = 1.6, state = 'earned', lyric }: CardRidge = {}): string {
  const low = Math.min(...notes);
  const span = Math.max(...notes) - low || 1;
  const step = notes.length > 1 ? (w - 2 * pad) / (notes.length - 1) : 0;
  const [yLow, yHigh] = [h - (inset ?? 10), inset ?? 8 + radius];
  const points = notes.map((note, i): Point => [tenth(pad + i * step), tenth(yLow - ((note - low) / span) * (yLow - yHigh))]);
  const ends = (y = 0) => Math.min(h - 4, y + 14);
  const line = smooth([[-4, ends(points[0]?.[1])], ...points, [w + 4, ends(points.at(-1)?.[1])]]);
  const locked = state === 'locked';
  const done = state === 'earned' ? points.length : locked ? 0 : state;
  // The butter reaches the last stop that is done, or the far side once they all are.
  const full = state === 'earned' ? w : (points[Math.min(done, points.length) - 1]?.[0] ?? 0);
  const said = label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"';
  const butter = full > 0 ? `<svg width="${full}" height="${h}"><path d="${line} L${w + 4} ${h} L-4 ${h}Z" fill="var(--butter)"/></svg>` : '';
  const stops = radius > 0 && !locked
    ? points.map(([x, y], i) => `<circle class="st" data-i="${i}" cx="${x}" cy="${y}" r="${radius}" fill="var(--${i < done ? 'ink' : 'paper'})" stroke="var(--ink)" stroke-width="1.2"/>`).join('')
    : '';
  const asked = lyric && points[lyric.asked];
  const words = lyric && asked
    ? `<circle class="ask47" cx="${asked[0]}" cy="${asked[1]}" r="10" fill="none" stroke="var(--ink)" stroke-width="2"/>${points.map(([x], i) => {
      const word = lyric.words[i] ?? '';
      // The words at the two ends stay inside the drawing.
      const [at, anchor] = i === points.length - 1 ? [w, 'end'] : i === 0 && word.length > 2 ? [0, 'start'] : [x, 'middle'];
      return word && (i === lyric.asked ? lyric.show !== 'none' : (lyric.show ?? 'all') === 'all') ? `<text class="word47${i === lyric.asked ? ' ask' : ''}" x="${at}" y="${h + WORDS.at}" text-anchor="${anchor}">${esc(word)}</text>` : '';
    }).join('')}`
    : '';
  const tall = words && lyric?.show !== 'none' ? h + WORDS.room : h;
  return `<svg class="mini" viewBox="0 0 ${w} ${tall}" width="${w}" height="${tall}" ${said}>${butter}`
    + `<path d="${line}" fill="none" stroke="${locked ? '#A9A99F' : 'var(--ink)'}" stroke-width="${weight}"${locked ? ' stroke-dasharray="3 4"' : ''} stroke-linecap="round"/>`
    + `<line x1="0" x2="${w}" y1="${tenth(h - 0.6)}" y2="${tenth(h - 0.6)}" stroke="${locked ? '#C9C8BF' : 'var(--ink)'}" stroke-width="1.2"/>${stops}${words}</svg>`;
}
