/**
 * The mastered card's reveal, as a picture: the card rises into a beam of light, turns
 * faster and faster until it's a smear, and on the hit it stands face front, sharp and
 * foil. It never stands still while it's smeared. With less motion it stays put and fades
 * toward light instead.
 *
 * `frame` draws any moment of it, so the caller keeps the time.
 */
import { turnFoil } from '../cards/face';

/** How the card turns. Times are in seconds from the start, and speeds in degrees a second. It's fastest at `peak`, and still turning at `last` when it lands. */
export interface TurnPlan {
  readonly from: number;
  readonly peak: number;
  readonly hit: number;
  readonly top: number;
  readonly last: number;
  readonly turns: number;
}
/** The turn that lands on the reveal's sound: `build` and `hit` are the cue's own times. */
export const turnPlan = ({ build, hit }: { readonly build: number; readonly hit: number }): TurnPlan => ({ from: build, peak: hit - 0.42, hit, top: 1800, last: 1440, turns: 5 });

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const easeOut = (u: number) => 1 - (1 - u) ** 3;
const smooth = (u: number) => u * u * (3 - 2 * u);

/** Where the turn is at `t`, in degrees, and how fast it goes. It speeds up from rest to `peak`, eases to `last`, and reaches a whole turn on the hit. */
export function turnAt({ from, peak, hit, top, last, turns }: TurnPlan, t: number): { readonly angle: number; readonly speed: number } {
  const end = turns * 360;
  const [rise, fall] = [peak - from, hit - peak];
  const eased = (u: number) => u - (((top - last) / top) * u ** 3) / 3;
  const build = end - fall * top * eased(1);
  const power = (top * rise) / build;
  if (t <= from) return { angle: 0, speed: 0 };
  if (t < peak) return { angle: build * ((t - from) / rise) ** power, speed: top * ((t - from) / rise) ** (power - 1) };
  if (t >= hit) return { angle: end, speed: 0 };
  const u = (t - peak) / fall;
  return { angle: build + fall * top * eased(u), speed: top - (top - last) * u * u };
}

/** The small swing past face front after the hit, in degrees, `s` seconds after it. */
const SETTLE = { past: 8, at: 0.07, done: 0.45 } as const;
/** When the light after the hit has gone, in seconds after it. */
const OVER = 1.2;

/** The dust that rises in the beam. */
const MOTES = Array.from({ length: 16 }, (_, k) => ({ left: 30 + ((k * 37) % 41), delay: (k * 0.29) % 1.6, lasts: 1.4 + (k % 4) * 0.25 }));

/** Forty bits of foil thrown from around the card's edge, the same ones every time. */
function confetti(): string {
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: 40 }, (_, k) => {
    const a = (k / 40) * Math.PI * 2 + random() * 0.25;
    const [x, y] = [Math.cos(a), Math.sin(a)];
    const [throws, across] = [60 + random() * 110, random() * 34 - 10];
    const kind = k % 10 === 9 ? 'ink' : k % 5 === 2 ? 'paper' : (['dot', 'chip', 'strip'][k % 3] ?? 'dot');
    const vars = [
      ['bx', `${(x * across).toFixed(0)}px`],
      ['by', `${(y < 0 ? y * throws - 30 - random() * 40 : -(20 + random() * 50 + y * 40)).toFixed(0)}px`],
      ['fall', `${(130 + random() * 170).toFixed(0)}px`],
      ['dur', `${(2.2 + random()).toFixed(2)}s`],
      ['sx', `${(6 + random() * 12).toFixed(1)}px`],
      ['tilt', `${(10 + random() * 25).toFixed(0)}deg`],
      ['sw', `${(0.5 + random() * 0.45).toFixed(2)}s`],
      ['fl', `${(0.45 + random() * 0.7).toFixed(2)}s`],
      ['r', `${(random() * 180).toFixed(0)}deg`],
    ];
    return `<i class="${kind}51" style="left:${(50 + x * 48).toFixed(1)}%;top:${(50 + y * 46).toFixed(1)}%;${vars.map(([name, value]) => `--${name}:${value}`).join(';')}"><b><u></u></b></i>`;
  }).join('');
}

/** The stage the card is on, as markup: the light behind it, and what the hit throws. */
export function blurStage(card: string): string {
  return `<div class="stage48 rise50 blur51 over49"><i class="beam48" aria-hidden="true"></i><span class="motes48" aria-hidden="true">${MOTES.map(({ left }) => `<i style="left:${left}%"></i>`).join('')}</span><i class="glow48" aria-hidden="true"></i>${card}<i class="core50" aria-hidden="true"></i><i class="streak50" aria-hidden="true"></i><span class="confetti51" aria-hidden="true">${confetti()}</span><i class="flash48" aria-hidden="true"></i></div>`;
}

export interface Blur {
  /** Draws the moment `t`, in seconds from the start. True until the last of the light has gone. */
  frame(t: number): boolean;
  /** Stands the card face front and foil at once, with no light on it. */
  finish(): void;
}

/** `stage` is the element `blurStage` made. `still` is for a learner who asked for less motion. */
export function blur(stage: HTMLElement, plan: TurnPlan, still: boolean): Blur {
  const part = (selector: string): HTMLElement => {
    const found = stage.querySelector<HTMLElement>(selector);
    if (!found) throw new Error(`The reveal has no ${selector}`);
    return found;
  };
  const card = part('.songcard14');
  const [act, flip, face] = [part('.act34'), part('.flip'), part('.face')];
  const [beam, core, streak] = [part('.beam48'), part('.core50'), part('.streak50')];
  face.insertAdjacentHTML('beforeend', '<i class="wash50" aria-hidden="true"></i>');
  const wash = part('.wash50');
  const motes = still ? [] : [...stage.querySelectorAll<HTMLElement>('.motes48 i')].flatMap((el, k) => {
    const mote = MOTES[k];
    return mote ? [{ el, lasts: mote.lasts, at: -mote.delay / mote.lasts }] : [];
  });
  let last = 0;
  let smeared = 0;
  let spinning = !still;
  let landed = false;
  if (spinning) card.classList.add('spinning48');

  /** Hands the card back, level, without the flip's own transition turning it all the way around again. */
  function unturn() {
    spinning = false;
    flip.style.transition = 'none';
    flip.style.transform = '';
    card.classList.remove('spinning48', 'back48');
    void flip.offsetWidth;
    flip.style.transition = '';
  }
  function land() {
    landed = true;
    turnFoil(card);
    card.classList.remove('back48');
    face.style.filter = '';
    act.style.transform = '';
    streak.style.opacity = '0';
    if (!still) wash.style.opacity = '0';
  }
  function rise(dt: number, rate: number, grow: number, stretch: number, level: number) {
    for (const mote of motes) {
      mote.at += (dt * rate) / mote.lasts;
      const f = mote.at - Math.floor(mote.at);
      mote.el.style.opacity = mote.at < 0 ? '0' : (level * (f < 0.15 ? (0.95 * f) / 0.15 : (0.95 * (1 - f)) / 0.85)).toFixed(3);
      mote.el.style.transform = `translateY(${(-400 * f).toFixed(1)}px) scale(${grow.toFixed(3)}, ${(grow * stretch).toFixed(3)})`;
    }
  }

  function before(t: number, dt: number) {
    const { angle, speed } = turnAt(plan, t);
    const heat = t >= plan.peak ? 1 : speed / plan.top;
    const arrives = clamp(t / 0.6);
    beam.style.opacity = (arrives * (0.55 + 0.45 * heat)).toFixed(3);
    core.style.opacity = (arrives * heat ** 2).toFixed(3);
    if (still) {
      wash.style.opacity = (0.6 * smooth(clamp(t - (plan.hit - 1)))).toFixed(3);
      return;
    }
    // The card turns foil on its last quarter turn, inside the smear.
    if (angle >= plan.turns * 360 - 90) turnFoil(card);
    const way = angle % 360;
    card.classList.toggle('back48', way > 90 && way < 270);
    flip.style.transform = `rotateY(${angle.toFixed(2)}deg)`;
    const up = easeOut(clamp(t / 0.45));
    const down = smooth(clamp((t - plan.peak) / (plan.hit - plan.peak)));
    const lift = `translateY(${(-(12 * up + 8 * heat) * (1 - down)).toFixed(2)}px) scale(${(1 + (0.03 * up + 0.03 * heat) * (1 - down) + 0.035 * down).toFixed(4)})`;
    act.style.transform = lift;
    streak.style.transform = lift;
    rise(dt, 1 + 2.4 * heat ** 1.5, 1 + 0.4 * heat, 1 + 1.6 * heat ** 2, 1);
    // The smear follows the speed: none under two and a half turns a second, all of it at four.
    const glow = clamp((speed / 360 - 2.5) / 1.5);
    const px = Math.round(14 * glow) / 2;
    if (px !== smeared) {
      smeared = px;
      face.style.filter = px ? `blur(${px}px)` : '';
    }
    wash.style.opacity = (0.8 * glow ** 1.3).toFixed(3);
    streak.style.opacity = (glow ** 1.5).toFixed(3);
  }

  function after(s: number, dt: number) {
    if (!landed) land();
    if (spinning) {
      if (s < SETTLE.done) flip.style.transform = `rotateY(${(SETTLE.past * (s / SETTLE.at) * Math.exp(1 - s / SETTLE.at)).toFixed(2)}deg)`;
      else unturn();
    }
    beam.style.opacity = (1 - easeOut(clamp(s / OVER))).toFixed(3);
    core.style.opacity = (1 - easeOut(clamp(s / 0.5))).toFixed(3);
    const level = 1 - clamp(s / 0.35);
    rise(dt, 1 + 2.4 * level, 1, 1, level);
    if (still) wash.style.opacity = (0.6 * (1 - clamp(s / 0.6))).toFixed(3);
  }

  function finish() {
    land();
    if (spinning) unturn();
    for (const part of [beam, core, wash]) part.style.opacity = '0';
    for (const { el } of motes) el.style.opacity = '0';
  }

  return {
    frame(t) {
      // The dust moves by the time since the last frame, so it speeds up without a jump. A long gap counts as a short one.
      const dt = last ? Math.min(0.05, Math.max(0, t - last)) : 0;
      last = t;
      if (t < plan.hit) before(t, dt);
      else if (t - plan.hit < OVER) after(t - plan.hit, dt);
      else {
        finish();
        return false;
      }
      return true;
    },
    finish,
  };
}
