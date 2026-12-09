/** A tune as a small ridge on its card: one stop a note, all of them inked and the hill full of butter. */
import { smooth, tenth } from '../home/ridge';
import type { Point } from '../home/ridge';
import { esc } from '../shell/parts';

const W = 310;
const H = 118;
const R = 4;
const PAD = 8;

export function cardRidge(notes: readonly number[], label: string): string {
  const low = Math.min(...notes);
  const span = Math.max(...notes) - low || 1;
  const step = notes.length > 1 ? (W - 2 * PAD) / (notes.length - 1) : 0;
  const [yLow, yHigh] = [H - 10, 8 + R];
  const points = notes.map((note, i): Point => [tenth(PAD + i * step), tenth(yLow - ((note - low) / span) * (yLow - yHigh))]);
  const ends = (y = 0) => Math.min(H - 4, y + 14);
  const line = smooth([[-4, ends(points[0]?.[1])], ...points, [W + 4, ends(points.at(-1)?.[1])]]);
  const stops = points.map(([x, y], i) => `<circle class="st" data-i="${i}" cx="${x}" cy="${y}" r="${R}" fill="var(--ink)" stroke="var(--ink)" stroke-width="1.2"/>`).join('');
  return `<svg class="mini" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(label)}">`
    + `<path d="${line} L${W + 4} ${H} L-4 ${H}Z" fill="var(--butter)"/><path d="${line}" fill="none" stroke="var(--ink)" stroke-width="1.6" stroke-linecap="round"/>`
    + `<line x1="0" x2="${W}" y1="${H - 0.6}" y2="${H - 0.6}" stroke="var(--ink)" stroke-width="1.2"/>${stops}</svg>`;
}
