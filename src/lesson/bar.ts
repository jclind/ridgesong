/**
 * The lesson's progress bar, along the top of every question: a striped butter bar that
 * opens a tenth full. Each right answer pushes it on, a little less each time, and the last
 * one fills it. A push swells the bar, races its stripes, and throws bits off the front end.
 * The push that fills it runs a shine along it. A miss does nothing to it at all.
 *
 * A checkpoint's bar has a flag at its end, which the right answers of a pass reach. Each of
 * them is the same push, because each is the same step up the hill the bar may turn into.
 * Right answers past the flag don't move it, and reaching it runs no shine.
 *
 * A mastery test's bar moves on every answer but the one that ends it. A right one pushes,
 * and a miss slides it on with none of that. At its end a ring for each miss the test allows
 * fills in as it's used.
 *
 * The numbers were tuned by eye. Nothing here is drawn by CSS animation: the bar is moved a
 * frame at a time on `ctx.clock`, and it is one element for the whole lesson, so a push runs
 * on while the screen under it is drawn again.
 */
import type { Clock } from '../core/controller';
import { stillness } from '../shell/parts';

/** Seconds a push takes, and how long the bar then takes to settle. */
const MOVE = 0.62;
const SETTLE = 1.05;
/** Seconds the slide of a test's miss takes. */
const SLIDE = 0.45;

/**
 * Where the bar stands after each right answer, from none to all of them: a tenth to start,
 * then each push a little smaller than the one before. The last push is under two fifths of
 * the first, and it fills the bar.
 */
export function barSteps(total: number): readonly number[] {
  const steps = [0.1];
  const first = (1.8 / total) * (6.5 / 9);
  const last = first * (2.5 / 6.5);
  for (let k = 1; k <= total; k++) {
    const push = total > 1 ? first - ((first - last) * (k - 1)) / (total - 1) : 0.9;
    steps.push(k === total ? 1 : Math.min(1, (steps[k - 1] ?? 0) + push));
  }
  return steps;
}

/** Where a checkpoint's bar stands after each right answer, up to the flag. */
export const goalSteps = (goal: number): readonly number[] => Array.from({ length: goal + 1 }, (_, count) => 0.1 + (0.9 * count) / goal);

/** The flag at the end of a checkpoint's bar. */
const FLAG = '<svg class="goal58c" width="20" height="20" aria-hidden="true"><g transform="translate(10 10) scale(.8)"><path d="M0 0V-34" stroke="var(--ink)" stroke-width="1.9"/><path d="M0 -34q10 -3 20 2q-2 6 0 12q-10 -5 -20 -2" fill="var(--butter)" stroke="var(--ink)" stroke-width="1.9" stroke-linejoin="round"/><circle r="7" fill="var(--butter)" stroke="var(--ink)" stroke-width="1.9"/></g></svg>';

/** One of the bits a push throws off the bar's front end. */
interface Bit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  turn: number;
  readonly spin: number;
  readonly size: number;
  readonly ink: boolean;
  readonly life: number;
  age: number;
}

export interface LessonBar {
  /** The row along the top of the screen: the close button, then the bar. One element for the whole lesson. */
  readonly el: HTMLElement;
  /** Moves the bar to where `rights` right answers put it, with everything that goes with a push. */
  push(rights: number): void;
  /** Moves the bar there with none of that. */
  slide(rights: number): void;
  /** Fills in the rings of the misses used. */
  missed(count: number): void;
  /** What a screen reader says the bar shows. */
  label(text: string): void;
}

export interface LessonBarOptions {
  readonly doc: Document;
  readonly clock: Clock;
  /** The close button, as markup. */
  readonly close: string;
  readonly total: number;
  /** The right answers the sitting already holds. The bar opens there, still. */
  readonly rights: number;
  /** A checkpoint's: how many right answers reach the flag at the end of the bar. */
  readonly goal?: number;
  /** A test's: how many misses it allows. Its `rights` count every answer. */
  readonly spare?: number;
}

const ease = (p: number) => 1 - (1 - p) ** 3;

export function lessonBar({ doc, clock, close, total, rights, goal, spare = 0 }: LessonBarOptions): LessonBar {
  const steps = goal === undefined ? barSteps(total) : goalSteps(goal);
  const at = (count: number) => steps[count] ?? 1;
  const still = stillness(doc);
  const seconds = () => clock.elapsed() / 1000;

  const el = doc.createElement('div');
  el.className = goal === undefined ? 'ltop' : 'ltop toflag58c';
  el.innerHTML = `${close}<div class="fill60" role="img"><div class="track60"><i class="foil60"></i></div><span class="debris60" aria-hidden="true"></span>${goal === undefined ? '' : FLAG}</div>${spare ? `<span class="spare47" role="img">${'<i></i>'.repeat(spare)}</span>` : ''}`;
  const must = (selector: string): HTMLElement => {
    const found = el.querySelector<HTMLElement>(selector);
    if (!found) throw new Error(`The lesson's bar has no ${selector}`);
    return found;
  };
  const box = must('.fill60');
  const track = must('.track60');
  const foil = must('.foil60');
  const debris = must('.debris60');

  const bar = { from: at(rights), to: at(rights), since: -Infinity, full: false, loud: true };
  let waiting = false;
  let lastT: number | null = null;
  let lastF = bar.to;
  let stripeX = 0;
  let bits: Bit[] = [];
  let owed = 0;
  let thrown = 0;
  // The bits repeat from lesson to lesson, so two runs of a lesson draw the same.
  let seed = 3;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  const shown = (t: number) => {
    const p = Math.min(1, Math.max(0, (t - bar.since) / (bar.loud ? MOVE : SLIDE)));
    return p >= 1 || still() ? bar.to : bar.from + (bar.to - bar.from) * ease(p);
  };
  /** How swollen the bar is, 1 at the top of a push: up in a fifth of a second, then a bounce that dies away. */
  const swell = (t: number) => {
    const u = t - bar.since;
    if (still() || !bar.loud || u < 0 || u > SETTLE) return 0;
    const peak = bar.full ? 1.5 : 1;
    if (u < 0.2) return peak * Math.sin(((u / 0.2) * Math.PI) / 2);
    return peak * Math.exp(-5 * (u - 0.2)) * Math.cos(9 * (u - 0.2));
  };

  function frame() {
    waiting = false;
    const t = seconds();
    const dt = lastT === null ? 0 : Math.min(0.05, t - lastT);
    lastT = t;
    const wide = box.clientWidth;
    const f = shown(t);
    const e = swell(t);
    const speed = dt > 0 ? ((f - lastF) * wide) / dt : 0;
    const step = bar.to - bar.from;
    const share = step > 0 ? (f - lastF) / step : 0;
    lastF = f;
    if (!still()) stripeX += (Math.abs(speed) * 4 + 700 * Math.max(0, e)) * dt;
    track.style.top = track.style.bottom = e ? `${(-5 * e).toFixed(2)}px` : '';
    const shine = bar.full && bar.loud && !still() ? Math.min(1.2, Math.max(-0.2, (t - bar.since - 0.3) / 0.6)) : -1;
    foil.setAttribute('style', `width:${(f * 100).toFixed(3)}%;background-position:${stripeX.toFixed(2)}px 0;--s:${shine.toFixed(3)}`);
    if (share > 0 && bar.loud && !still()) scatter(f * wide, speed, share, e);
    drift(dt);
    if (t - bar.since < SETTLE || bits.length) wake();
    else lastT = null;
  }
  function wake() {
    if (waiting) return;
    waiting = true;
    clock.frame(frame);
  }

  /** Throws bits off the two corners of the bar's front end, as many as the bar has moved. */
  function scatter(x: number, speed: number, share: number, e: number) {
    const high = box.clientHeight;
    owed += share * (bar.full ? 30 : 24);
    for (; owed >= 1; owed--) {
      const up = thrown++ % 2 === 0;
      const ink = random() < 0.14;
      const size = ink ? 2 + 1.5 * random() : 3 + 3.5 * random();
      bits.push({
        x: x - 2 - 3 * random(),
        y: up ? 1 - 5 * e : high - 1 + 5 * e,
        vx: -(120 + 130 * random()) + speed * 0.2,
        vy: (up ? -1 : 1) * (55 + 70 * random()),
        turn: random() * 360,
        spin: (random() - 0.5) * 900,
        size,
        ink,
        life: 0.45 + 0.3 * random(),
        age: 0,
      });
    }
  }
  /** Moves the bits on by `dt` seconds and draws them. Each fades with its age, and is gone 32 px above or below the bar. */
  function drift(dt: number) {
    const high = box.clientHeight;
    const wide = box.clientWidth;
    const drag = Math.exp(-2.6 * dt);
    for (const bit of bits) {
      bit.age += dt;
      bit.vy += 60 * dt;
      bit.vx *= drag;
      bit.vy *= drag;
      bit.x += bit.vx * dt;
      bit.y += bit.vy * dt;
      bit.turn += bit.spin * dt;
    }
    bits = bits.filter((bit) => bit.age < bit.life && bit.x < wide + 6 && bit.x > -2);
    while (debris.children.length < bits.length) debris.append(doc.createElement('i'));
    while (debris.children.length > bits.length) debris.lastChild?.remove();
    bits.forEach((bit, index) => {
      const i = debris.children[index];
      if (!i) return;
      i.className = bit.ink ? 'ink' : '';
      const off = bit.y < 0 ? -bit.y : Math.max(0, bit.y - high);
      const seen = Math.min(1, 3 * (1 - bit.age / bit.life)) * Math.max(0, 1 - off / 32) * Math.min(1, Math.max(0, bit.x / 12));
      i.setAttribute('style', `width:${bit.size.toFixed(1)}px;height:${bit.size.toFixed(1)}px;transform:translate(${(bit.x - bit.size / 2).toFixed(1)}px,${(bit.y - bit.size / 2).toFixed(1)}px) rotate(${bit.turn.toFixed(0)}deg);opacity:${seen.toFixed(2)}`);
    });
  }

  foil.style.width = `${(bar.to * 100).toFixed(3)}%`;

  function move(count: number, loud: boolean) {
    const to = at(count);
    if (to === bar.to) return;
    const t = seconds();
    bar.from = shown(t);
    bar.to = to;
    bar.since = t;
    bar.loud = loud;
    bar.full = goal === undefined && count >= total;
    owed = 0;
    wake();
  }
  function missed(count: number) {
    const rings = el.querySelector('.spare47');
    const left = Math.max(0, spare - count);
    rings?.setAttribute('aria-label', left === 1 ? '1 miss left' : `${left || 'No'} misses left`);
    [...(rings?.children ?? [])].forEach((ring, index) => ring.classList.toggle('used', index < count));
  }
  missed(0);

  return {
    el,
    push: (count) => move(count, true),
    slide: (count) => move(count, false),
    missed,
    label: (text) => box.setAttribute('aria-label', text),
  };
}
