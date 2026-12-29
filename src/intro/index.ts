/**
 * The startup screen: what a learner sees between tapping the app's icon and the page it
 * opens on. A line of ground opens on the paper, the mark and the name come up from behind
 * it, and they go down again as the line widens into the page's own ground. Home's mountain
 * then comes up from it, or the first visit's ridge.
 *
 * It lies over the page from before anything is drawn, so the page is ready behind it. A tap
 * or a key ends it. For a learner who asked for less motion the mark and the name are there,
 * still, and the page fades in. The entry loads this only for the app, and for a preview or a
 * check build whose address asks.
 */
import type { Clock, Sound } from '../core/controller';
import { RIDGE } from '../home/ridge';
import { MARK, stillness } from '../shell/parts';
import './intro.css';

export interface IntroOptions {
  readonly doc: Document;
  readonly clock: Clock;
  /** Left out where nothing can sound before a tap, which is every browser. */
  readonly sound?: Sound;
}

export interface Intro {
  /** The page is drawn. The startup screen plays from here. */
  ready(): void;
}

// Every time is in seconds, from the start of its own part.
/** The mark and the name come up. The wood tap falls as the ground line is open. */
const COMES = 0.82;
const TAP = 0.2;
/** They stand still. */
const HOLDS = 0.28;
/** They go down as the line goes to the page's ground. */
const GOES = 0.36;
/** The page's mountain comes up. The stylesheet's `intro-rise` is as long. */
const RISES = 0.75;
/** With less motion: how long the mark and the name are there, and how long the page takes to fade in. */
const STILL = 0.5;
const FADES = 0.24;
/** The page fades in this fast after a tap. */
const SKIPS = 0.12;
/** How long the name's typeface and the app's player are waited for. Without the one the name is in the phone's own type, and without the other there is no tap. */
const WAITS = 0.4;
/** How far apart the player is asked after, while it starts. */
const ASKS = 0.03;

/** Points along the mark's line. */
const POINTS = 90;
/** The mark's drawing, in the box home's header gives it. */
const BOX = { x: -62, y: 66, width: 650, height: 414, stroke: 47 } as const;
/** How far the ground reaches past the mark and the name, and how far under them it is, in px. */
const REACH = 10;
const UNDER = 6;
/** How thick the page's own ground line is, on the first visit. Home draws its ground's middle on the line. */
const LINE = 1.5;
/** How far the mark and the name fall behind the ground as they go, in px. */
const FALLS = 74;

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const mix = (a: number, b: number, p: number) => a + (b - a) * p;
/** How far `t` is through the stretch from `from` to `to`, 0 to 1. */
const part = (t: number, from: number, to: number) => clamp((t - from) / (to - from));
const inOut = (p: number) => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2);
const out = (p: number) => 1 - (1 - p) ** 3;

export function startIntro({ doc, clock, sound }: IntroOptions): Intro {
  const still = stillness(doc);
  const frame = doc.createElement('div');
  frame.className = 'intro';
  // The page behind it is what a screen reader reads.
  frame.setAttribute('aria-hidden', 'true');
  frame.innerHTML = `<div class="lockup"><i></i><span>Ridgesong</span></div><svg><path d="${MARK}" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/></svg><b></b>`;
  const room = frame.querySelector('i') as HTMLElement;
  const name = frame.querySelector('span') as HTMLElement;
  const mark = frame.querySelector('path') as SVGPathElement;
  const ground = frame.querySelector('b') as HTMLElement;
  const line = Array.from({ length: POINTS + 1 }, (_, i) => mark.getPointAtLength((mark.getTotalLength() * i) / POINTS));
  doc.body.append(frame);
  // The app's player takes a moment to start, so it starts now.
  sound?.wake();

  let skipped = false;
  /** True once the ground is on its way to the page's. What is left is shorter than a fade would be, so nothing ends it. */
  let going = false;
  let skip = () => {};
  const tapped = new Promise<void>((done) => (skip = done));
  const end = () => {
    if (skipped || going) return;
    skipped = true;
    sound?.hush();
    skip();
  };
  /** A key, heard before the page hears it. It never reaches a page that can't be seen. */
  const key = (event: KeyboardEvent) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    end();
  };
  frame.addEventListener('click', end);
  doc.addEventListener('keydown', key, true);

  let shown = () => {};
  const page = new Promise<void>((done) => (shown = done));

  const after = (seconds: number) => new Promise<void>((done) => void clock.after(seconds * 1000, done));
  const frameDrawn = () => new Promise<void>((done) => void clock.frame(() => done()));
  /** Waits that long, or until a tap. */
  const wait = (seconds: number) => Promise.race([after(seconds), tapped]);
  /** Draws `step` at each frame for that long, or until a tap. */
  const run = async (seconds: number, step: (t: number) => void) => {
    const began = clock.elapsed();
    for (let t = 0; t < seconds && !skipped; ) {
      t = Math.min(seconds, (clock.elapsed() - began) / 1000);
      step(t);
      await frameDrawn();
    }
  };
  const fade = async (seconds: number) => {
    frame.style.transitionDuration = `${seconds}s`;
    frame.classList.add('leaving');
    await after(seconds);
  };

  /** Where the mark and the name stand, in the frame's own pixels, and the ground under them. */
  const measure = () => {
    const from = frame.getBoundingClientRect();
    const at = room.getBoundingClientRect();
    const range = doc.createRange();
    range.selectNodeContents(name);
    const word = range.getBoundingClientRect();
    const size = at.width / BOX.width;
    const x = at.left - from.left - BOX.x * size;
    const y = at.top - from.top - BOX.y * size;
    const points = line.map((point) => [point.x * size + x, point.y * size + y] as const);
    const left = (points[0]?.[0] ?? 0) - REACH;
    const low = word.bottom - from.top + UNDER;
    return {
      points,
      width: BOX.stroke * size,
      ground: { left, width: word.right - from.left + REACH - left, y: low },
      /** Down this far, all of it is behind the ground. */
      deep: low - Math.min(word.top - from.top, ...points.map(([, top]) => top)) + UNDER,
    };
  };
  type Stand = ReturnType<typeof measure>;
  const ink = ({ points, width }: Stand, down: number) => {
    mark.setAttribute('d', `M${points.map(([x, y]) => `${x.toFixed(2)} ${(y + down).toFixed(2)}`).join('L')}`);
    mark.setAttribute('stroke-width', width.toFixed(2));
  };
  const write = (down: number) => (name.style.transform = `translateY(${down}px)`);
  /** Lays the ground. Nothing shows under it. */
  const lay = (left: number, width: number, y: number) => {
    ground.style.transform = `translate(${left}px, ${y}px)`;
    ground.style.width = `${width}px`;
    frame.style.setProperty('--ground', `${y}px`);
  };

  /** Where the page's own ground line is, in the frame's pixels, or null on a page that has none. */
  const pageGround = (): number | null => {
    const top = frame.getBoundingClientRect().top;
    const hill = doc.querySelector('.hill61');
    if (hill) return hill.getBoundingClientRect().bottom - top - LINE;
    const land = doc.querySelector('.land69 > .ridge')?.getBoundingClientRect();
    return land ? land.top - top + (land.height * RIDGE.base) / RIDGE.height - LINE / 2 : null;
  };

  /** The page's mountain comes up from the ground the startup screen left there. */
  const rise = async () => {
    const screen = doc.querySelector<HTMLElement>('#app > .screen');
    const hill = doc.querySelector<HTMLElement>('.hill61 .rise');
    screen?.classList.add('intro-rise');
    await after(RISES + 0.05);
    // The first page's ridge has a rise of its own, which must not play after this one.
    if (hill) hill.style.animation = 'none';
    screen?.classList.remove('intro-rise');
  };

  const play = async (): Promise<void> => {
    await page;
    // An app opened and left at once draws no frame until it is back.
    await frameDrawn();
    const type = doc.fonts.load(`400 40px Onest`, 'Ridgesong').then(() => {}, () => {});
    await Promise.race([type, wait(WAITS)]);
    const late = clock.elapsed() + WAITS * 1000;
    while (sound && !sound.awake && !skipped && clock.elapsed() < late) await wait(ASKS);
    if (skipped) return fade(SKIPS);

    const stand = measure();
    const quiet = still();
    if (sound?.awake) {
      const ahead = sound.ahead ?? 0;
      sound.cues.slot(ahead + (quiet ? 0 : TAP));
      // The picture waits for the ear.
      await wait(ahead + sound.latency());
    }
    frame.classList.add('begun');
    if (quiet) {
      ink(stand, 0);
      await wait(STILL);
      return fade(skipped ? SKIPS : FADES);
    }

    const { ground: from, deep } = stand;
    await run(COMES, (t) => {
      const open = out(part(t, 0, 0.2));
      lay(from.left + (from.width * (1 - open)) / 2, from.width * open, from.y);
      ink(stand, deep * (1 - out(part(t, 0.16, 0.66))));
      write(deep * (1 - out(part(t, 0.28, COMES))));
    });
    await wait(HOLDS);
    const to = pageGround();
    if (skipped || to === null) return fade(skipped ? SKIPS : FADES);

    going = true;
    const wide = frame.clientWidth;
    await run(GOES, (t) => {
      const p = inOut(t / GOES);
      const y = mix(from.y, to, p);
      lay(mix(from.left, 0, p), mix(from.width, wide, p), y);
      const down = y - from.y + FALLS * part(t, 0, 0.24) ** 2;
      ink(stand, down);
      write(down);
    });
    void rise();
  };
  // Whatever goes wrong in it, the page is never left covered.
  void play()
    .catch((error: unknown) => console.error('ridgesong: the startup screen threw', error))
    .finally(() => {
      frame.remove();
      doc.removeEventListener('keydown', key, true);
    });

  return { ready: () => shown() };
}
