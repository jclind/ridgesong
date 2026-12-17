/**
 * The end of a checkpoint that wasn't passed. The bar over the last question swings down
 * and becomes a hill, its front end the slope and its flag the flag at the top. A dot
 * walks up it, a step and a note for each right answer, and stops where the learner got
 * to. A sign there says which lesson to go back to. Then the button comes, for another try.
 *
 * Every moment is drawn from a time in seconds, so it can be skipped to, or drawn still.
 */
import type { Ctx } from '../core/controller';
import { smooth } from '../home/ridge';
import type { Point } from '../home/ridge';
import type { TryEnded } from '../lesson/next';
import { ICONS, esc, pill, stillness } from '../shell/parts';
import { along, clamp, flagAt, inOut, lerp, outCubic, painter, tenths as f } from './draw';

export interface ClimbOptions {
  /** Right answers, from 0 to one short of a pass. */
  readonly got: number;
  /** Right answers a pass takes, which is how many steps the hill has. */
  readonly goal: number;
  /** True when the try was lost by ear: too many missed by ear, with enough right still in reach. */
  readonly byEar?: boolean;
  /** The sign's words, or `null` for no sign. */
  readonly topic: string | null;
  /** What the lesson left behind, when the learner came straight from it. Then the page plays. */
  readonly note: TryEnded | null;
  onAgain(): void;
  onLeave(): void;
}

/** A tap this soon after the page opens is the tail of the one that opened it, in seconds. */
const GUARD = 0.15;
/** The bar's height, and how far in from each end its flat part starts. */
const BAR = 22;
const CAP = 11;
/** How high each step is, as a share of the hill. It gets steeper. */
const HEIGHTS = [0, 0.05, 0.12, 0.2, 0.3, 0.42, 0.57, 0.75, 1];

/** Near the top, what's left. Lower down, how far up they are. A try lost by ear says so, since the count alone would not. */
export function climbHeading(got: number, goal: number, byEar = false): string {
  if (byEar) return 'Two missed by ear';
  if (got === 0) return "Let's go again";
  return goal - got <= 3 ? `${goal - got} more to the top` : `You climbed ${got} step${got === 1 ? '' : 's'}`;
}

/** Words on two lines as near the same length as they come, or on one when there is no space in them. */
export function twoLines(words: string): readonly string[] {
  const cuts = [...words].flatMap((letter, i) => (letter === ' ' ? [i] : []));
  if (!cuts.length) return [words];
  const cut = cuts.reduce((best, i) => (Math.abs(i - words.length / 2) < Math.abs(best - words.length / 2) ? i : best));
  return [words.slice(0, cut), words.slice(cut + 1)];
}

/**
 * When everything on the page happens, in seconds. Five beats, with a rest after the bar
 * lands and another after the dot stops, so each one is seen before the next.
 */
export function climbTimes(got: number) {
  // The question clears before its bar moves. With nothing to walk, the move is shorter.
  const hold = 0.15;
  const land = hold + (got ? 1 : 0.85);
  // Quick steps at the foot, and slower the nearer the top. `at` is the start, then each step reached.
  const at = [land + (got ? 0.35 : 0)];
  for (let k = 0; k < got; k++) at.push((at[k] ?? 0) + 0.14 + 0.2 * (k / 6) ** 2);
  const steps = at.slice(1);
  // The rest outlasts the longest step, so a dot that has stopped is seen to have stopped.
  const result = (at[got] ?? 0) + 0.4;
  const sign = result + (got ? 0.2 : 0.15);
  const go = sign + (got ? 0.5 : 0.4);
  return { hold, land, at, steps, notes: steps.map((t) => t - 0.03), result, sign, go, end: go + 0.25 };
}
/** How long the dot takes over a step, in seconds. The rest of a slow step it waits. */
const HOP = 0.2;

export function climbPage(el: HTMLElement, ctx: Ctx, { got, goal, byEar = false, topic, note, onAgain, onLeave }: ClimbOptions): void {
  const { clock, sound, haptics, live, signal } = ctx;
  const doc = el.ownerDocument;
  const view = doc.defaultView;
  const heading = climbHeading(got, goal, byEar);
  const times = climbTimes(got);
  const where = `${got ? `You are ${got} of ${goal} steps up` : 'You are at the foot'}, with the flag at the top.`;
  const plays = note !== null && !stillness(doc)();

  el.classList.add('climb58b', 'climb58c');
  el.innerHTML = `<svg class="hill58b" role="img" aria-label="${esc(where)}${topic === null ? '' : ` Work on ${esc(topic)}.`}"><g class="land58c"></g><g class="sign58b"></g><g class="you58c"><circle r="11" fill="var(--ink)"/><circle r="4" fill="var(--butter)"/></g></svg>
    <div class="top58b"><button type="button" class="round" id="home" aria-label="Home">${ICONS.close}</button></div>
    <h1 class="prompt first">${heading}</h1><span class="grow58b"></span><div class="go12"></div>`;
  const must = <Found extends Element>(selector: string): Found => {
    const found = el.querySelector<Found>(selector);
    if (!found) throw new Error(`The climb has no ${selector}`);
    return found;
  };
  const svg = must<SVGSVGElement>('.hill58b');
  const paint = painter(must<SVGGElement>('.land58c'));
  const board = must<SVGGElement>('.sign58b');
  const you = must<SVGGElement>('.you58c');
  const head = must<HTMLElement>('h1');
  const go = must<HTMLElement>('.go12');
  go.append(pill(doc, { label: 'Try again', wide: true, id: 'go' }));

  // The old question, on top, on its way out. Its bar is already the hill.
  const old = plays ? note.question : null;
  if (old) {
    old.classList.add('old58c', 'to-tip');
    old.inert = true;
    old.setAttribute('aria-hidden', 'true');
    el.append(old);
  }

  /** The hill for the page's size, as a function that draws one moment of it. */
  function laidOut(): (t: number) => void {
    const W = el.clientWidth;
    const H = el.clientHeight;
    // The drawing runs on under the home indicator, past the bottom of the screen's own room.
    const foot = Math.max(H, svg.getBoundingClientRect().height) + 20;
    const low = H - 222;
    // On a short phone the top stays low enough for a sign to fit between it and the heading.
    const high = Math.min(284, Math.max(224, H * 0.35));
    // The foot, then a step for each right answer it takes.
    const stops = HEIGHTS.map((y, k): Point => [((28 + 38 * k) / 390) * W, lerp(low, high, y)]);
    const ends: [Point, Point] = [[-14, low + 16], [W + 30, high + 44]];
    const stop = (k: number): Point => stops[k] ?? [0, 0];

    // The sign: a post on the slope just past the dot, and its board, high enough to clear the hill.
    if (topic !== null) {
      const post = along(stops, ends, got + (got > 5 ? 0.35 : 0.45));
      const placed = (words: readonly string[]) => {
        const [wide, tall] = [Math.max(132, Math.max(...words.map((line) => line.length)) * 10.4 + 36), 42 + 22 * words.length];
        const left = clamp(post[0] - wide + 16, 16, Math.min(W - 16 - wide, got > 5 ? stop(goal)[0] - 18 - wide : W));
        let roof = post[1] - 46;
        for (let s = got; s <= goal; s += 0.1) {
          const [x, y] = along(stops, ends, s);
          if (x < left + wide + 8) roof = Math.min(roof, y - 18);
        }
        return { words, wide, tall, left, top: roof - tall };
      };
      // A wide board over a steep part of the hill is pushed up into the heading, or reaches the flag. On two lines it's narrower, and sits lower. Near the top of a short phone its post is shorter too.
      const under = head.offsetTop + head.offsetHeight + 8;
      const one = placed([topic]);
      const { words, wide, tall, left, top: wants } = one.top < under || one.left + one.wide > stop(goal)[0] - 18 ? placed(twoLines(topic)) : one;
      const top = Math.max(wants, under);
      const middle = f(left + wide / 2);
      board.innerHTML = `<path d="M${f(post[0])} ${f(post[1])}V${f(top + 4)}" stroke="var(--ink)" stroke-width="2.5" stroke-linecap="round"/><rect x="${f(left)}" y="${f(top)}" width="${f(wide)}" height="${tall}" rx="12" fill="#FCFCF9" stroke="var(--ink)" stroke-width="1.5"/><text class="lead58c" x="${middle}" y="${f(top + 25)}" text-anchor="middle">Work on</text>${words.map((line, i) => `<text x="${middle}" y="${f(top + 47 + 22 * i)}" text-anchor="middle">${esc(line)}</text>`).join('')}`;
    }

    const bar = note?.bar;
    /** A point along the bar's top edge where each step starts out. */
    const onBar = (k: number, inset = 0): Point => (bar ? [bar.x + bar.width * (0.1 + (0.9 * k) / goal) - inset, bar.y] : stop(k));
    /** `e` is 0 for the bar as it stood and 1 for the hill. `under` is how far its underside has dropped. */
    function hill(e: number, under: number, s: number): string {
      const inked = Math.floor(s + 0.02);
      const there = e >= 1 || !bar;
      const mix = (a: Point, b: Point): Point => [lerp(a[0], b[0], e), lerp(a[1], b[1], e)];
      const points = there ? stops : stops.map((to, k) => mix(onBar(k, k === goal ? CAP : 0), to));
      const [a, b] = there ? ends : [mix([bar.x + CAP, bar.y], ends[0]), mix([bar.x + bar.width - CAP + 0.1, bar.y], ends[1])];
      const r = CAP * (1 - e);
      const [left, right] = [a[0] - r, b[0] + r];
      const line = smooth([a, ...points, b]);
      // Its underside keeps the bar's height while it bends, then drops away to the ground.
      const sole = ([x, y]: Point): Point => [f(x), f(there ? foot : lerp(y + BAR, foot, under))];
      const [bl, br] = [sole(a), sole(b)];
      const area = there
        ? `${line} L${br.join(' ')} L${bl.join(' ')}Z`
        : `${line} Q${f(right)} ${f(b[1])} ${f(right)} ${f(b[1] + r)} V${f(br[1] - r)} Q${f(right)} ${br[1]} ${br.join(' ')} ${smooth([b, ...[...points].reverse(), a].map(sole)).replace('M', 'L')} Q${f(left)} ${bl[1]} ${f(left)} ${f(bl[1] - r)} V${f(a[1] + r)} Q${f(left)} ${f(a[1])} ${f(a[0])} ${f(a[1])}Z`;
      // The bar's butter runs back down to the foot as it bends, and climbs again with the dot.
      const spot = along(stops, ends, s);
      const edge = there ? spot : mix(onBar(got), spot);
      const z = lerp(1, 2.6, e);
      const strand = clamp((e - 0.45) / 0.5).toFixed(2);
      const flag = there ? stop(goal) : mix([bar.x + bar.width - CAP, bar.y + CAP], stop(goal));
      return `<defs><pattern id="foil58c" width="${f(12 * z)}" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(25)"><rect width="${f(12 * z)}" height="10" fill="var(--butter)"/><rect x="${f(6 * z)}" width="${f(6 * z)}" height="10" fill="#fff" opacity="${(0.42 * lerp(1, 0.62, e)).toFixed(2)}"/></pattern><clipPath id="cut58c"><rect x="-60" y="-60" width="${f(edge[0] + 60)}" height="${f(foot + 180)}"/></clipPath><clipPath id="body58c"><path d="${area}"/></clipPath></defs>`
        + `<path d="${area}" fill="color-mix(in srgb, #F9EFC6 ${Math.round(e * 100)}%, #FCFCF9)"/><path d="${area}" fill="url(#foil58c)" clip-path="url(#cut58c)"/>`
        + `<line x1="${f(edge[0])}" x2="${f(edge[0])}" y1="0" y2="${f(foot)}" stroke="var(--ink)" stroke-width="1.5" clip-path="url(#body58c)"/>`
        + `<g opacity="${strand}" clip-path="url(#body58c)">${points.map(([x, y], i) => (i && i !== goal && i !== s ? `<line x1="${f(x)}" x2="${f(x)}" y1="${f(y)}" y2="${f(foot)}" stroke="var(--ink)" stroke-width="1.2"${i <= inked ? '' : ' stroke-dasharray="2 4" opacity=".55"'}/>` : '<line/>')).join('')}</g>`
        + `<path class="outline58c" d="${area}" fill="none" stroke="var(--ink)" stroke-width="${f(lerp(1.5, 2, e))}"/>`
        + `<g opacity="${strand}">${points.map(([x, y], i) => (i && i < goal ? `<circle cx="${f(x)}" cy="${f(y)}" r="5.5" fill="${i <= inked ? 'var(--ink)' : 'var(--paper)'}" stroke="var(--ink)" stroke-width="1.5"/>` : '<circle/>')).join('')}</g>`
        + flagAt(flag, Number(lerp(0.8, 1.7, e).toFixed(3)));
    }

    return (t) => {
      // Where they are on the walk, in steps. Each step lands on its note.
      let s = 0;
      for (const [k, reached] of times.steps.entries()) {
        const hop = Math.min(HOP, reached - (times.at[k] ?? 0));
        const part = clamp((t - reached + hop) / hop);
        if (part > 0) s = k + part * part * (3 - 2 * part);
      }
      const bend = clamp((t - times.hold) / (times.land - times.hold));
      paint(hill(bar ? inOut(bend) : 1, inOut((bend - 0.1) / 0.9), s));
      const [x, y] = along(stops, ends, Math.min(goal - 0.001, s));
      you.setAttribute('transform', `translate(${f(x)} ${f(y)})`);
      you.style.opacity = String(bar ? clamp((t - times.land) / 0.2) : 1);
      // The sign's wood tap is as it nears the top of its rise.
      const up = outCubic((t - times.sign + 0.06) / 0.28);
      board.style.opacity = String(clamp((t - times.sign + 0.06) / 0.12));
      board.style.transform = `translateY(${f((1 - up) * 22)}px)`;
      head.style.opacity = String(clamp((t - times.result) / 0.25));
      go.style.opacity = String(clamp((t - times.go) / 0.25));
      go.inert = t < times.go;
    };
  }

  const END = 99;
  let frame = laidOut();
  let playing = plays;
  let swallow = false;
  let told = note === null;
  /** The result out loud, when it's on the screen and not before. */
  const tell = () => {
    if (told) return;
    told = true;
    live.say(`${heading}.${topic === null ? '' : ` Work on ${topic}.`}`);
  };
  const settle = () => {
    playing = false;
    tell();
    old?.remove();
    frame(END);
  };

  if (note) {
    const late = sound.latency();
    const t0 = clock.elapsed() / 1000;
    // With less motion the hill is already standing, so the notes don't wait for it.
    const lead = plays ? 0 : (times.at[0] ?? 0);
    const early = (list: readonly number[]) => list.map((time) => time - lead);
    sound.cues.climb(early(times.notes), times.sign - lead);
    haptics.play('climb', { steps: early(times.steps), sign: times.sign - lead });
    if (plays) {
      const step = () => {
        if (!playing) return;
        // The bar bends at once. The steps wait for their notes to reach the ear.
        const t = clock.elapsed() / 1000 - t0;
        const heard = t < times.land ? t : Math.max(times.land, t - late);
        if (t >= times.land) old?.remove();
        if (heard >= times.result) tell();
        if (heard >= times.end) return settle();
        frame(heard);
        clock.frame(step);
      };
      frame(0);
      clock.frame(step);
      // A tap, Enter, or Space goes straight to the end of it.
      const skip = () => {
        const t = clock.elapsed() / 1000 - t0;
        if (!playing || t < GUARD || t >= times.go) return false;
        sound.hush();
        haptics.stop();
        settle();
        return true;
      };
      el.addEventListener('pointerdown', () => (swallow = skip()), { capture: true, signal });
      el.addEventListener('keydown', (event) => {
        if (event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return;
        if (event.target instanceof Element && event.target.closest('#home')) return;
        if (skip()) event.preventDefault();
      }, { capture: true, signal });
    } else settle();
  } else settle();

  el.addEventListener('click', (event) => {
    const button = event.target instanceof Element ? event.target.closest('button') : null;
    // The rest of a tap that skipped the walk presses nothing but the way out.
    if (button?.id === 'home') onLeave();
    else if (button?.id === 'go' && !swallow) onAgain();
    swallow = false;
  }, { signal });
  // Turned on its side, or a window made wider.
  view?.addEventListener('resize', () => {
    frame = laidOut();
    if (!playing) frame(END);
  }, { signal });
}
