/**
 * The stats page: what the lesson earned in XP, added up as a short ledger. The rows come in
 * one at a time, and each row's amount lifts off and flies into the score, which swells as it
 * hits and lets out slowly until the next. On the last hit it swells more and stays a little
 * bigger, and the streak page's seven notes burst out of it and stay round it. XP has a color
 * of its own, `--xp`.
 *
 * The numbers come from `runXp` in the progress rules. The cue rings C, G, and the C above on
 * the hits, with the G left out when there are only two, so the last hit always rings on the
 * high C.
 */
import type { Haptics, Sound } from '../core/controller';
import type { XpPart } from '../progress/xp';
import { esc, stillness } from '../shell/parts';
import type { Page } from './index';
import { NOTES } from './notes';

export interface TallyRow {
  readonly label: string;
  readonly part: XpPart;
}

export interface TallyContext {
  readonly sound: Sound;
  readonly haptics: Haptics;
  readonly live: { say(text: string): void };
  readonly signal: AbortSignal;
}

/** What Continue does with the score and its notes. `lift` holds the score, and `notes` rest round it. Returns true when it plays a way out of its own. */
export type TallyLeave = (lift: HTMLElement, notes: readonly HTMLElement[]) => boolean;

// The arrival, in seconds. The first row rises at RISE. Each row's amount leaves it WAITS
// after it rises and hits the score HIT later, or LAST_HIT for the last row, which takes its
// time. The next row rises AFTER_HIT after the hit before it, so each note of the cue belongs
// to one hit. Continue comes AFTER after the last hit.
const RISE = 0.15;
const WAITS = 0.18;
const HIT = 0.36;
const LAST_HIT = 0.44;
const AFTER_HIT = 0.24;
const AFTER = 0.9;
/** How long the number takes to roll to a new sum, in ms: quick, so it has changed by the time its note is heard. */
const ROLL = 170;

// The pump, as scale. A hit swells the score to PEAK, a little more for each hit, in ATTACK
// ms, and it lets out over DEFLATE ms, so it is still a little full when the next one hits.
// The last hit swells to LAST_PEAK and settles at LOCK, where it stays.
const PEAK = 1.075;
const PEAK_MORE = 0.015;
const ATTACK = 80;
const DEFLATE = 950;
const LAST_PEAK = 1.17;
const LOCK = 1.07;

/**
 * Where the seven notes rest round the score, in px from the number's middle, and where on a
 * short screen. The ones over the number sit a little high, since the number stays bigger
 * after the last hit.
 */
const PLACES: readonly (readonly [x: number, y: number, xs: number, ys: number])[] = [
  [-118, -34, -120, -28],
  [-74, -72, -96, -62],
  [4, -84, -34, -78],
  [72, -69, 48, -72],
  [124, -30, 112, -40],
  [128, 20, 128, 12],
  [-134, 10, -130, 18],
];

/** Rolls the number in `box` to `value`: the old one goes up and out as the new one comes up from under it. */
function roll(page: Page, box: HTMLElement, value: string, still: boolean): void {
  const doc = box.ownerDocument;
  const old = box.lastElementChild;
  const next = doc.createElement('b');
  next.textContent = value;
  box.append(next);
  if (!(old instanceof HTMLElement)) return;
  if (still) return void old.remove();
  const timing = { duration: ROLL, easing: 'cubic-bezier(.3, 1.25, .55, 1)' } as const;
  old.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(-70%)', opacity: 0 }], { ...timing, fill: 'forwards' });
  next.animate([{ transform: 'translateY(70%)', opacity: 0 }, { transform: 'none', opacity: 1 }], timing);
  page.at(ROLL / 1000 + 0.02, () => old.remove());
}

/** The scale the score is at this moment, mid-pump or not. */
const scaleNow = (part: HTMLElement): number => {
  const value = Number.parseFloat(part.ownerDocument.defaultView?.getComputedStyle(part).scale ?? '');
  return Number.isFinite(value) ? value : 1;
};

/** Swells the score from where it is. `last` settles it at LOCK and keeps it there. */
function pump(part: HTMLElement, peak: number, last: boolean): void {
  const from = scaleNow(part);
  for (const running of part.getAnimations()) running.cancel();
  if (last) {
    // It keeps its size as its own style, so a copy of it on the way out is the same size.
    part.style.scale = String(LOCK);
    part.animate(
      [
        { scale: from, easing: 'cubic-bezier(.2, .7, .3, 1)' },
        { scale: LAST_PEAK, offset: 0.2, easing: 'cubic-bezier(.45, 0, .55, 1)' },
        { scale: LOCK - 0.018, offset: 0.62, easing: 'cubic-bezier(.4, 0, .4, 1)' },
        { scale: LOCK },
      ],
      { duration: 680 },
    );
    return;
  }
  const total = ATTACK + DEFLATE;
  part.animate(
    [
      { scale: from, easing: 'cubic-bezier(.2, .7, .3, 1)' },
      { scale: peak, offset: ATTACK / total, easing: 'cubic-bezier(.2, .55, .35, 1)' },
      { scale: 1 },
    ],
    { duration: total, fill: 'forwards' },
  );
}

/** When each row rises and when its amount hits the score, in seconds from the page's arrival. */
export function tallyTimes(count: number): { rises: number[]; hits: number[]; go: number } {
  const rises: number[] = [];
  const hits: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const rise = i === 0 ? RISE : (hits[i - 1] ?? 0) + AFTER_HIT;
    rises.push(rise);
    hits.push(rise + WAITS + (i === count - 1 ? LAST_HIT : HIT));
  }
  return { rises, hits, go: (hits.at(-1) ?? 0) + AFTER };
}

/** The cue's three notes, C, G, and the C above, at the hits. With two rows the G is left out, and with one only the high C rings. */
export function cueTimes(hits: readonly number[]): [number, number, number] {
  const last = hits.at(-1) ?? 0;
  if (hits.length > 2) return [hits[0] ?? 0, hits[1] ?? 0, last];
  if (hits.length === 2) return [hits[0] ?? 0, Number.NaN, last];
  return [Number.NaN, Number.NaN, last];
}

/** Draws the stats page and plays it. `title` is what was played, and `leave` takes the score and its notes on. */
export function tallyPage(page: Page, ctx: TallyContext, title: string, rows: readonly TallyRow[], next: () => void, leave: TallyLeave): void {
  const { plays, late } = page;
  const xp = rows.reduce((sum, row) => sum + row.part.xp, 0);
  const { rises, hits, go } = tallyTimes(rows.length);
  const lines = rows.map((row, i) => `<li class="row95 flow" style="--d:${((rises[i] ?? 0) + late).toFixed(3)}s"><span>${esc(row.label)}</span><b>+${row.part.xp} XP</b></li>`).join('');
  const score = `<div class="score95"><span class="sr">${xp} XP</span><span class="num95" aria-hidden="true"><b>${plays ? 0 : xp}</b></span><span class="unit95" aria-hidden="true">XP</span></div>`;
  const inside = `<h1 class="prompt first flow title95" style="--d:0s">${esc(title)}</h1>
    <div class="badge95"><i class="halo95" aria-hidden="true"></i><div class="lift95">${score}</div><span class="notes93" aria-hidden="true"></span></div>
    <ul class="rows95">${lines}</ul>`;
  const el = page.show(inside, `tally95${plays ? '' : ' locked95'}`, go, next, (shown) => {
    const lift = shown.querySelector<HTMLElement>('.lift95');
    return lift !== null && leave(lift, [...shown.querySelectorAll<HTMLElement>('.badge95 .notes93 .n')]);
  });
  const doc = el.ownerDocument;
  const still = stillness(doc);
  // The number's box is as wide as the total from the start, with each sum set against the XP beside it, so the XP never moves.
  const box = el.querySelector<HTMLElement>('.num95');
  const measure = () => {
    if (!box?.isConnected) return;
    const probe = doc.createElement('b');
    probe.textContent = String(xp);
    probe.style.cssText = 'position:absolute;visibility:hidden';
    box.append(probe);
    box.style.width = `${probe.getBoundingClientRect().width.toFixed(1)}px`;
    probe.remove();
  };
  measure();
  // Measured before the page's font has loaded, the box would be the fallback font's width. It is measured again once the font is in.
  void doc.fonts.ready.then(() => {
    if (!ctx.signal.aborted) measure();
  });
  const swells = el.querySelector<HTMLElement>('.score95');
  if (!plays) swells?.style.setProperty('scale', String(LOCK));
  // The streak page's seven notes, in their places round the score. They wait inside it until the last hit.
  const set = doc.createElement('div');
  set.innerHTML = NOTES;
  const notes = [...set.querySelectorAll<HTMLElement>('.n')];
  const holder = el.querySelector('.badge95 .notes93');
  notes.forEach((note, i) => {
    const place = PLACES[i];
    if (!place || !holder) return;
    for (const [name, value] of [['--x1', place[0]], ['--y1', place[1]], ['--xs', place[2]], ['--ys', place[3]]] as const) note.style.setProperty(name, `${value}px`);
    if (!plays) note.classList.add('on');
    holder.append(note);
  });
  const badge = el.querySelector<HTMLElement>('.badge95');
  // Hidden, it holds where it is.
  const hold = () => badge?.classList.toggle('held', doc.hidden);
  doc.addEventListener('visibilitychange', hold, { signal: ctx.signal });
  if (!plays) {
    badge?.classList.add('drifts', 'floats');
    return;
  }
  ctx.live.say(`${title}. ${xp} XP.`);
  ctx.sound.cues.stats(cueTimes(hits));
  // Each hit is felt as it is heard.
  ctx.haptics.play('statCards', { at: hits });
  const halo = el.querySelector<HTMLElement>('.halo95');
  const items = [...el.querySelectorAll<HTMLElement>('.row95')];
  let shown = 0;
  rows.forEach((row, i) => {
    const item = items[i];
    const hit = (hits[i] ?? 0) + late;
    const final = i === rows.length - 1;
    const flight = final ? LAST_HIT : HIT;
    // The amount lifts off its row as a copy, rises a little, and speeds up into the score. The row's own dims while it's away.
    page.at(hit - flight, () => {
      const amount = item?.querySelector('b');
      if (!amount || !box || still()) return;
      const ghost = amount.cloneNode(true) as HTMLElement;
      ghost.className = 'ghost95';
      amount.append(ghost);
      // Its own color, read off the page: a keyframe isn't sure to take a variable everywhere.
      const ink = doc.defaultView?.getComputedStyle(amount).color ?? 'currentColor';
      amount.animate([{ color: 'transparent' }, { color: 'transparent', offset: 0.5 }, { color: ink }], { duration: (flight + 0.25) * 1000, easing: 'ease-in' });
      const from = amount.getBoundingClientRect();
      const to = box.getBoundingClientRect();
      const [dx, dy] = [to.left + to.width / 2 - (from.left + from.width / 2), to.top + to.height / 2 - (from.top + from.height / 2)];
      ghost.animate(
        [
          { transform: 'none', opacity: 1 },
          { transform: 'translateY(-8px) scale(1.1)', opacity: 1, offset: 0.22, easing: 'cubic-bezier(.55, 0, .85, .4)' },
          { transform: `translate(${(dx * 0.9).toFixed(1)}px, ${(dy * 0.9).toFixed(1)}px) scale(1.6)`, opacity: 1, offset: 0.9 },
          { transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(1.7)`, opacity: 0 },
        ],
        { duration: flight * 1000, fill: 'forwards' },
      );
      page.at(flight + 0.02, () => ghost.remove());
    });
    page.at(hit, () => {
      shown += row.part.xp;
      if (box) roll(page, box, String(shown), still());
      if (still()) {
        if (final) {
          for (const note of notes) note.classList.add('on');
          swells?.style.setProperty('scale', String(LOCK));
        }
        return;
      }
      if (swells) pump(swells, PEAK + PEAK_MORE * i, final);
      if (!final) return;
      // The last hit: a soft ring of the XP color leaves the score, and the notes burst out of it to their places.
      halo?.animate([{ transform: 'scale(.55)', opacity: 0.5 }, { transform: 'scale(1.9)', opacity: 0 }], { duration: 720, easing: 'cubic-bezier(.15, .7, .3, 1)' });
      const short = doc.defaultView?.matchMedia('(max-height: 600px)').matches === true;
      notes.forEach((note, k) => {
        const place = PLACES[k];
        if (!place) return;
        const [px, py] = short ? [place[2], place[3]] : [place[0], place[1]];
        const past = 0.16;
        note.classList.add('on');
        note.animate(
          [
            { transform: `translate(${-px}px, ${-py}px) scale(.25)`, opacity: 0, easing: 'cubic-bezier(.12, .75, .3, 1)' },
            { opacity: 1, offset: 0.18 },
            { transform: `translate(${(px * past).toFixed(1)}px, ${(py * past).toFixed(1)}px) scale(1.12)`, offset: 0.55, easing: 'cubic-bezier(.4, 0, .3, 1)' },
            { transform: 'none', opacity: 1 },
          ],
          { duration: 760, delay: k * 16, fill: 'backwards' },
        );
      });
      page.at(0.9, () => badge?.classList.add('drifts'));
    });
  });
  // Once Continue is there, the score and its notes float together, as the streak page's icon does.
  page.at(go + late + 0.3, () => badge?.classList.add('floats'));
}
