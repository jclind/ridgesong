/**
 * A week drawn as an octave of piano keys, Monday on C. A day played is a butter key, a
 * freeze a gray one with the freeze's mark on it, a missed day a white one. A day that can't be missed yet is dashed.
 * The first seven rects are the white keys, in order, for code that plays them.
 */
import { REST, REST_BOX } from './rest';
import type { Mark, Week } from './weeks';

export const KEY = { w: 50, h: 64, y: 1 } as const;
const LETTERS = 'MTWTFSS';
const BLACK_AFTER = [0, 1, 3, 4, 5];
const round = (n: number) => Math.round(n * 1000) / 1000;
/** How tall the freeze's mark stands on a key. */
const MARK = 16;
const FILL: Readonly<Record<Mark, string>> = { done: 'var(--butter)', freeze: '#B9B8AF', miss: '#FCFCF9', today: '#FCFCF9', blank: '#FCFCF9' };

export interface OctaveOptions {
  /** The days' letters on the keys. */
  readonly letters?: boolean;
  /** The day a dot sits under, 0 for Monday. It stays once the day is played, so this week always shows where you are. */
  readonly today?: number;
  /** Outlines today's key heavily while its lesson is still to play. */
  readonly open?: boolean;
}

/** The inside of a drawing 352 wide, and 66 tall or 84 with the dot. */
export function octave(week: Week, { letters = false, today, open = false }: OctaveOptions = {}): string {
  const { w, h, y } = KEY;
  const bw = w * 0.6;
  const bh = h * 0.6;
  let out = '';
  week.forEach((mark, i) => {
    out += `<rect x="${1 + i * w}" y="${y}" width="${w}" height="${h}" rx="5" fill="${FILL[mark]}" stroke="var(--ink)" stroke-width="1.5"${mark === 'blank' ? ' stroke-dasharray="3 3"' : ''}/>`;
  });
  // Today's outline goes over the white keys, so the next key can't cover half of it.
  const at = week.indexOf('today');
  if (open && at >= 0) {
    const q = 5;
    const [across, down] = [w - 2 * q, h - 2 * q];
    out += `<path d="M${1 + at * w + q} ${y}h${across}a${q} ${q} 0 0 1 ${q} ${q}v${down}a${q} ${q} 0 0 1 ${-q} ${q}h${-across}a${q} ${q} 0 0 1 ${-q} ${-q}v${-down}a${q} ${q} 0 0 1 ${q} ${-q}z" class="open39" fill="none" stroke="var(--ink)"/>`;
  }
  if (today !== undefined) out += `<circle cx="${1 + today * w + w / 2}" cy="${y + h + 9}" r="3.5" fill="var(--ink)"/>`;
  for (const i of BLACK_AFTER) out += `<rect x="${1 + (i + 1) * w - bw / 2}" y="${y}" width="${bw}" height="${bh}" rx="3" fill="var(--ink)"/>`;
  // A frozen day's key carries the freeze's mark. On a week with letters it takes the letter's place.
  // It is a group, moved and scaled, and no inner svg: a rule that sizes the drawing's svg would size that too.
  const [left, top, across, tall] = REST_BOX;
  const scale = MARK / tall;
  week.forEach((mark, i) => {
    const x = 1 + i * w + (w - across * scale) / 2 - left * scale;
    const at = y + h - 16 - MARK / 2 - top * scale;
    if (mark === 'freeze') out += `<g class="on80" transform="translate(${round(x)} ${round(at)}) scale(${round(scale)})">${REST}</g>`;
  });
  if (letters) [...LETTERS].forEach((letter, i) => (out += week[i] === 'freeze' ? '' : `<text x="${1 + i * w + w / 2}" y="${y + h - 10}" text-anchor="middle" font-size="13" font-weight="500" font-family="Onest" fill="var(--ink)">${letter}</text>`));
  return out;
}
