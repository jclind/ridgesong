/**
 * The notes that come out from behind the streak's icon as it jumps, and stay round it:
 * each drifts a little on its own time, and a shine crosses them now and then. When the
 * page goes home, they go with it.
 */
const head = (cx: number, cy: number, open = false): string => `<ellipse class="hd${open ? ' o' : ''}" cx="${cx}" cy="${cy}" rx="5.6" ry="4.2" transform="rotate(-22 ${cx} ${cy})"/>`;
/** A quarter note, a half note, an eighth, and a pair of eighths: each one's view box and its lines. */
const SHAPES = {
  q: ['0 0 20 30', `${head(7.5, 23.5)}<path d="M12.7 21.7V3.5"/>`],
  h: ['0 0 20 30', `${head(7.5, 23.5, true)}<path d="M12.7 21.7V3.5"/>`],
  e: ['0 0 24 30', `${head(7.5, 23.5)}<path d="M12.7 21.7V3.5c.9 4.8 7.4 5.4 5.9 11.6"/>`],
  p: ['0 0 34 30', `${head(7.5, 24.5)}${head(23.5, 21.5)}<path d="M12.7 22.7V7.4M28.7 19.7V4.4"/><path class="bm" d="M11.8 5.6L29.6 2.2V6.8L11.8 10.2Z"/>`],
} as const;
type Kind = keyof typeof SHAPES;
/** Each note is drawn twice: once wide in paper, so it stands clear of whatever is under it, and once in ink over that. */
const note = (kind: Kind): string => `<svg class="n93" viewBox="${SHAPES[kind][0]}" aria-hidden="true"><g class="bk">${SHAPES[kind][1]}</g>${SHAPES[kind][1]}</svg>`;

interface Around {
  readonly kind: Kind;
  /** Where it comes to rest, in px from the icon's middle, and where on a short screen. */
  readonly at: readonly [x: number, y: number];
  readonly short: readonly [x: number, y: number];
  readonly width: number;
  /** Its lean, in degrees. */
  readonly lean: number;
  /** How far it drifts, in px, and how long one drift takes, in seconds. */
  readonly drift: readonly [x: number, y: number];
  readonly takes: number;
}
const AROUND: readonly Around[] = [
  { kind: 'e', at: [-112, -50], short: [-116, -40], width: 22, lean: -10, drift: [3, -5], takes: 3.4 },
  { kind: 'q', at: [-70, -104], short: [-92, -84], width: 17, lean: 9, drift: [-3, -4], takes: 2.9 },
  { kind: 'p', at: [4, -120], short: [-30, -94], width: 30, lean: -4, drift: [2, -5], takes: 3.9 },
  { kind: 'h', at: [68, -98], short: [44, -92], width: 17, lean: -8, drift: [3, -4], takes: 3.1 },
  { kind: 'e', at: [118, -44], short: [108, -62], width: 20, lean: 12, drift: [-3, -5], takes: 3.6 },
  { kind: 'q', at: [122, 30], short: [124, 14], width: 16, lean: -9, drift: [-2, -4], takes: 4.2 },
  { kind: 'p', at: [-128, 14], short: [-126, 26], width: 27, lean: 7, drift: [3, -4], takes: 3.2 },
];
/** How many notes there are. */
export const NOTE_COUNT = AROUND.length;
/** A note's place in the row from left to right, which is the order the shine crosses them in. */
const across = (i: number): number => [...AROUND.keys()].sort((a, b) => (AROUND[a]?.at[0] ?? 0) - (AROUND[b]?.at[0] ?? 0)).indexOf(i);

/** The notes, as markup for inside the icon's box. */
export const NOTES = `<span class="notes93" aria-hidden="true">${AROUND.map(({ kind, at, short, width, lean, drift, takes }, i) =>
  `<span class="n" style="--i:${i};--k:${across(i)};--x1:${at[0]}px;--y1:${at[1]}px;--xs:${short[0]}px;--ys:${short[1]}px;--w:${width}px;--r:${lean}deg;--dx:${drift[0]}px;--dy:${drift[1]}px;--dr:${i % 2 ? 5 : -5}deg;--t:${takes}s">${note(kind)}</span>`).join('')}</span>`;
