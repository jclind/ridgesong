/**
 * The lesson keyboard: ten white keys from middle C up to E, drawn as SVG text. It holds
 * the hit zones that guess which key a finger meant, and wires the press feedback.
 */
import type { Clock, Haptics } from '../core/controller';

const WHITE = [60, 62, 64, 65, 67, 69, 71, 72, 74, 76] as const;
/** The lowest and highest notes the keyboard has. */
export const LOW = 60;
export const HIGH = 76;
const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const;
const SPOKEN = ['C', 'C sharp', 'D', 'E flat', 'E', 'F', 'F sharp', 'G', 'A flat', 'A', 'B flat', 'B'] as const;

/** A key's letter, as the keys and the answer sheet show it. */
export const letter = (midi: number): string => NAMES[((midi % 12) + 12) % 12] as string;
/** Letters of several keys, such as `G, B, D`. */
export const letters = (midis: readonly number[], between = ', '): string => midis.map(letter).join(between);

/**
 * How far a black key's zone reaches past the key on each side, as a share of a white
 * key's width: at the top of the keyboard, and at the black key's bottom edge. A finger
 * that lands high and close to a black key was going for it.
 */
export const HIT = { top: 0.16, bottom: 0.06 } as const;

export interface KeyboardOptions {
  readonly w?: number;
  readonly h?: number;
  /** Keys drawn pressed. */
  readonly on?: readonly number[];
  /** Keys the learner played that were wrong. */
  readonly miss?: readonly number[];
  /** Keys marked with a dot: a chord shown, or the keys still to find. */
  readonly dots?: readonly number[];
  readonly gap?: number;
  readonly r?: number;
  /** Whether a pressed white key shows its letter. */
  readonly labels?: boolean;
  /** Whether each key can take keyboard focus and be pressed with Enter or Space. */
  readonly focus?: boolean;
  readonly label?: string;
}

const f = (n: number) => Math.round(n * 10) / 10;

/** The keyboard as SVG text. The numbers are the designs' own. */
export function keyboard({ w = 342, h = 160, on = [], miss = [], dots = [], gap = 4, r = 6, labels = true, focus = false, label = '' }: KeyboardOptions): string {
  const a11y = (m: number) => (focus ? ` tabindex="0" role="button" aria-pressed="${on.includes(m)}" aria-label="${SPOKEN[m % 12]}"` : '');
  const n = WHITE.length;
  const kw = (w - gap * (n - 1)) / n;
  const bw = kw * 0.62;
  const bh = h * 0.6;
  const hasBlack = (m: number, i: number) => i !== n - 1 && m !== 64 && m !== 71;
  let s = `<svg class="kb" viewBox="0 0 ${w} ${h}" role="group" aria-label="${label || `Piano keys, ${on.length} pressed`}">`;
  WHITE.forEach((m, i) => {
    const x = f(i * (kw + gap));
    const isOn = on.includes(m);
    s += `<g class="wk${isOn ? ' on' : ''}${miss.includes(m) ? ' miss' : ''}" data-m="${m}"${a11y(m)}><rect x="${x}" y="0" width="${f(kw)}" height="${h}" rx="${r}"/>`;
    if (isOn && labels) s += `<text x="${f(x + kw / 2)}" y="${h - 22}">${letter(m)}</text>`;
    if (dots.includes(m)) s += `<circle class="dot" cx="${f(x + kw / 2)}" cy="${f(h * 0.75)}" r="7"/>`;
    s += '</g>';
  });
  WHITE.forEach((m, i) => {
    if (!hasBlack(m, i)) return;
    const x = f((i + 1) * (kw + gap) - gap / 2 - bw / 2);
    s += `<g class="bk${on.includes(m + 1) ? ' on' : ''}${miss.includes(m + 1) ? ' miss' : ''}" data-m="${m + 1}"${a11y(m + 1)}><rect x="${x}" y="0" width="${f(bw)}" height="${f(bh)}" rx="${Math.min(r, 4)}"/>${dots.includes(m + 1) ? `<circle class="dot" cx="${f(x + bw / 2)}" cy="${f(bh - 14)}" r="6"/>` : ''}</g>`;
  });
  // The hit zones, drawn last so they take every tap, in the gaps too. Below the band
  // where the black keys sit, only white keys answer.
  const edge = (i: number) => (i <= 0 ? 0 : i >= n ? w : f(i * (kw + gap) - gap / 2));
  const gt = kw * HIT.top;
  const gb = kw * HIT.bottom;
  s += '<g class="hzs" aria-hidden="true">';
  WHITE.forEach((m, i) => {
    s += `<path class="hz" data-m="${m}" fill="transparent" d="M${edge(i)} 0H${edge(i + 1)}V${h}H${edge(i)}Z"/>`;
  });
  WHITE.forEach((m, i) => {
    if (!hasBlack(m, i)) return;
    const x = (i + 1) * (kw + gap) - gap / 2 - bw / 2;
    s += `<path class="hz hzb" data-m="${m + 1}" fill="transparent" d="M${f(Math.max(0, x - gt))} 0H${f(Math.min(w, x + bw + gt))}L${f(x + bw + gb)} ${f(bh)}H${f(x - gb)}Z"/>`;
  });
  return `${s}</g></svg>`;
}

/**
 * Notes of a chord placed on the keyboard, low to high, from its pitch classes in stacking
 * order. The root sits in the octave from middle C. A chord that would run off the top
 * turns over, its upper notes dropping under the root.
 */
export function onKeyboard(pitchClasses: readonly number[]): readonly number[] {
  const placed: number[] = [];
  for (const pc of pitchClasses) {
    let midi = LOW + (((pc % 12) + 12) % 12);
    const below = placed[placed.length - 1];
    if (below !== undefined) while (midi <= below) midi += 12;
    placed.push(midi);
  }
  return placed.map((midi) => (midi > HIGH ? midi - 12 : midi)).sort((a, b) => a - b);
}

/** A note folded into the keyboard's range, keeping its letter. */
export const inRange = (midi: number): number => {
  let m = midi;
  while (m < LOW) m += 12;
  while (m > HIGH) m -= 12;
  return m;
};

const HIT_FLASH = 420;

/**
 * Press feedback for every keyboard inside `el`. A key shows the press while the finger is
 * down. A key that was just hit also flashes once after the screen redraws, so a second
 * hit on a lit key can be seen. Each key going down plays the `key` haptic.
 */
export function mountKeyFeel(el: HTMLElement, clock: Clock, haptics: Haptics, signal: AbortSignal): void {
  const zone = (target: EventTarget | null): Element | null => (target instanceof Element ? target.closest('.kb [data-m]') : null);
  const keyFor = (z: Element): Element | null => z.closest('svg')?.querySelector(`g[data-m="${z.getAttribute('data-m')}"]`) ?? null;
  let down: Element | null = null;
  const lift = () => {
    down?.classList.remove('press');
    down = null;
  };
  el.addEventListener('pointerdown', (event) => {
    lift();
    const z = zone(event.target);
    if (!z) return;
    down = keyFor(z);
    down?.classList.add('press');
    haptics.play('key');
  }, { capture: true, signal });
  for (const type of ['pointerup', 'pointercancel'] as const) el.addEventListener(type, lift, { capture: true, signal });
  el.addEventListener('click', (event) => {
    const z = zone(event.target);
    if (!z) return;
    const m = z.getAttribute('data-m');
    const id = z.closest('[id]')?.id;
    // After the click's own handlers, which usually redraw the keyboard.
    clock.frame(() => {
      const scope = (id && el.querySelector(`#${id}`)) || el;
      const g = scope.querySelector(`.kb g[data-m="${m}"]`);
      if (!g) return;
      g.classList.remove('hit');
      void g.getBoundingClientRect();
      g.classList.add('hit');
      clock.after(HIT_FLASH, () => g.classList.remove('hit'));
    });
  }, { capture: true, signal });
}
