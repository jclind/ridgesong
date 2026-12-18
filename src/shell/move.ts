/**
 * The two moves between home and a lesson.
 *
 * Into a lesson, the button that was pressed sinks and is held there. Its ink draws back to
 * its edge, and that outline grows into the shape of the screen, its corners round all the
 * way, until the screen is paper. The lesson comes in on that a part at a time, from the top.
 *
 * Back home from the streak page, it builds: the notes round the keys start to turn, slowly,
 * and gather speed, the ring draws in, and the keys sink and shake. It lets go: the keys
 * spring up and are gone, home opens in a circle from where they were, and the notes are
 * thrown wide and hang there, barely turning. Then each in turn leans back and dives onto
 * the place home marks with `data-lands`.
 *
 * Both take `go`, which draws the next page in `el` at once, and the clock of the screen that
 * is leaving, which says when. What moves is in a box that takes no tap, the last thing in
 * `el`, over the page. It is put back there once the next page is drawn, and it goes when
 * the move is over or when the page under it does, whichever is first. The page that is
 * leaving takes no tap or key meanwhile: its parts are made inert, and they go with it.
 * Nothing here moves, scales, or clips the screen's own element, which would shift or cut
 * the parts fixed to the page.
 */
import type { Clock } from '../core/controller';
import { stillness } from './parts';

interface Point {
  readonly x: number;
  readonly y: number;
}
const middle = (box: DOMRect): Point => ({ x: box.left + box.width / 2, y: box.top + box.height / 2 });
const clamp = (t: number): number => Math.min(1, Math.max(0, t));
const smooth = (t: number): number => {
  const c = clamp(t);
  return c * c * (3 - 2 * c);
};
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** A box over the screen, and in it, that holds what moves and cuts it off at the screen's edge. */
function over(el: HTMLElement): HTMLElement | null {
  const page = el.getBoundingClientRect();
  const look = el.ownerDocument.defaultView?.getComputedStyle(el);
  if (!look) return null;
  const box = el.ownerDocument.createElement('div');
  box.className = 'moves93';
  box.style.cssText = `left:${page.left}px;top:${page.top}px;width:${page.width}px;height:${page.height}px;border-radius:${look.borderRadius}`;
  box.inert = true;
  box.setAttribute('aria-hidden', 'true');
  el.append(box);
  return box;
}
/** The parts of the page, without the box. */
const partsOf = (el: HTMLElement): Element[] => [...el.children].filter((part) => !part.classList.contains('moves93'));
/** The page that is leaving takes no more taps or keys. Its parts are what is held, so nothing is left held on the page after it. */
const hold = (el: HTMLElement): void => {
  for (const part of partsOf(el)) if (part instanceof HTMLElement) part.inert = true;
};

// ---- Into a lesson ----

// The press, in ms from the tap. The button is down by SINKS and held, sinking a little more,
// until LEAVES. Its ink parts over PARTS, the outline leaves at LEAVES and takes GROWS to fill the screen.
const SINKS = 240;
const LEAVES = 450;
const PARTS = [300, 440] as const;
const GROWS = 400;
/** How small the button is when it is down, and when its outline leaves it. */
const DOWN = 0.89;
const HELD = 0.87;
/** The outline's width, in px, and how far past the screen's edge it ends. */
const LINE = 2;
const PAST = 34;
/** How round the outline's corners are when it ends, in px: enough to keep each one off the screen. */
const ROUND = 110;
/** The paper clears off the lesson in this long. */
const CLEARS = 160;
/** Each part of the lesson takes this long to come in, starts this long after the part above it, and rises this far, in px. */
const COMES = 380;
const EACH = 55;
const RISE = 14;

/** The page's parts come in from the top down: each fades in as it rises to its place. */
function comeIn(el: HTMLElement): void {
  partsOf(el)
    .filter((part) => part.getClientRects().length > 0)
    .forEach((part, i) => part.animate([{ opacity: 0, translate: `0 ${RISE}px` }, {}], { duration: COMES, delay: i * EACH, easing: 'cubic-bezier(.2, .7, .2, 1)', fill: 'backwards' }));
}

/**
 * Plays the way into a lesson from `button`, and runs `go` once the screen is paper, which
 * `clock` times. Whatever is in `beside` fades as the outline leaves, so nothing is left
 * showing next to it. Returns false, having done nothing, when the person asked for less motion.
 */
export function pressInto(el: HTMLElement, clock: Pick<Clock, 'after'>, button: HTMLElement, go: () => void, beside: Iterable<Element> = []): boolean {
  const doc = el.ownerDocument;
  const look = doc.defaultView?.getComputedStyle(button);
  if (!look || stillness(doc)()) return false;
  const box = over(el);
  if (!box) return false;
  const page = el.getBoundingClientRect();
  const at = button.getBoundingClientRect();
  hold(el);

  // A twin of the button is what presses: ink, with paper inside it that opens from the middle
  // to both ends at the button's full height, so the word is never struck through.
  const twin = doc.createElement('div');
  twin.className = 'twin93';
  twin.style.cssText = `left:${at.left - page.left}px;top:${at.top - page.top}px;width:${at.width}px;height:${at.height}px;border-radius:${at.height / 2}px;color:${look.color};font-family:${look.fontFamily};font-size:${look.fontSize};font-weight:${look.fontWeight};letter-spacing:${look.letterSpacing}`;
  const paper = doc.createElement('i');
  const word = doc.createElement('span');
  word.textContent = button.textContent;
  twin.append(paper, word);
  box.append(twin);
  button.style.visibility = 'hidden';
  twin.animate([{ scale: 1, easing: 'cubic-bezier(.2, .8, .3, 1)' }, { scale: DOWN, offset: SINKS / LEAVES, easing: 'ease-in-out' }, { scale: HELD }], { duration: LEAVES, fill: 'forwards' });
  word.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 70, delay: PARTS[0] - 60, easing: 'ease-out', fill: 'forwards' });
  // An outlined button is paper inside already.
  if (!button.classList.contains('ghost')) paper.animate([{ scale: '.08 1', opacity: 0 }, { scale: '.2 1', opacity: 1, offset: 0.12 }, { scale: '1 1', opacity: 1 }], { duration: PARTS[1] - PARTS[0], delay: PARTS[0], easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'both' });
  for (const part of beside) part.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, delay: LEAVES - 60, easing: 'ease-out', fill: 'forwards' });

  // The outline at each step of its growth, from the button as it was held: off the press fast, then steady.
  const [wide, tall] = [at.width * HELD, at.height * HELD];
  const [cx, cy] = [at.left - page.left + at.width / 2, at.top - page.top + at.height / 2];
  const STEPS = 24;
  const frames = Array.from({ length: STEPS + 1 }, (_, n) => {
    const e = 1 - (1 - n / STEPS) ** 1.7;
    const [left, right] = [mix(cx - wide / 2, -PAST, e), mix(cx + wide / 2, page.width + PAST, e)];
    const [top, bottom] = [mix(cy - tall / 2, -PAST, e), mix(cy + tall / 2, page.height + PAST, e)];
    return { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px`, borderRadius: `${Math.min(mix(tall / 2, ROUND, e), (bottom - top) / 2)}px`, opacity: 1 };
  });
  const shape = doc.createElement('div');
  shape.className = 'grown93';
  shape.style.borderWidth = `${LINE}px`;
  box.append(shape);
  // It can't be seen until it leaves: its own opacity is 0, and each step sets it to 1.
  shape.animate(frames, { duration: GROWS, delay: LEAVES, fill: 'forwards' });
  clock.after(LEAVES + GROWS, () => {
    // The screen is paper now. The lesson is put under it and comes in as the paper clears.
    go();
    el.append(box);
    comeIn(el);
    box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: CLEARS, easing: 'ease-out', fill: 'forwards' }).onfinish = () => box.remove();
  });
  return true;
}

// ---- Back home ----

// Counted from the tap, in ms. The swirl builds until BURST, when the keys let go and home
// opens. The notes hang over home until LEAVE, and then each leaves APART after the one
// before it, leans back for BACK, and dives for DIVE.
const BURST = 1100;
const LEAVE = 1680;
const APART = 95;
const BACK = 120;
const DIVE = 380;
/** Turns a second: how slowly the swirl starts, how fast it is as it lets go, and how slowly it turns while the notes hang. */
const [SLOWEST, FASTEST, HANGS] = [0.16, 2.4, 0.22];
/** The swirl slows from its fastest to hanging speed with this time constant, in ms. */
const EASES = 150;
/** The ring the notes close to round the keys, the ring it draws in to, and the widest it is thrown, in px. */
const [RING, DRAWN, THROWN] = [112, 94, 112];
/** How flat and how tilted the ring is while it builds. */
const FLAT = 0.62;
const TILT = -0.2;
/** How far under the keys' middle the thrown ring hangs, in px, clear of home's top row. */
const DROPS = 30;
/** How long home takes to open, in ms, and the circle it opens from, in px. */
const OPENS = 600;
const HOLE = 34;
/** One step of a note's path, in ms. */
const STEP = 1000 / 60;

/** How long after home is drawn the last of `count` notes lands on it, in ms. */
export const landsAfter = (count: number): number => LEAVE - BURST + Math.max(0, count - 1) * APART + BACK + DIVE;

/** A copy of a drawing that looks the same wherever it is put: each part's colors and line are written on it, and it holds still. */
function drawn<Drawing extends Element>(source: Drawing): Drawing {
  const copy = source.cloneNode(true) as Drawing;
  const view = source.ownerDocument.defaultView;
  const to = [copy, ...copy.querySelectorAll('*')];
  [source, ...source.querySelectorAll('*')].forEach((part, i) => {
    const look = view?.getComputedStyle(part);
    const twin = to[i];
    if (!look || !(twin instanceof SVGElement || twin instanceof HTMLElement)) return;
    for (const name of ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin']) twin.style.setProperty(name, look.getPropertyValue(name));
    // Only the drawing as a whole is put straight. A part keeps its own turn, as a note's head does.
    for (const name of i === 0 ? ['animation', 'transition', 'transform', 'translate', 'rotate', 'scale'] : ['animation', 'transition']) twin.style.setProperty(name, 'none');
  });
  copy.removeAttribute('id');
  return copy;
}
/** Takes `part` out of sight, over whatever its own motion says. */
const hide = (part: Element): void => void part.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 1, fill: 'forwards' });
/** The times a path is worked out at, from one moment to another. */
const steps = (from: number, to: number): number[] => {
  const count = Math.max(1, Math.ceil((to - from) / STEP));
  return Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);
};

/**
 * Plays the way home from the streak page: `keys` is its icon and `notes` are the notes
 * round it. `go` is run as the keys let go, which `clock` times, and draws home. The notes
 * then fly to whatever home marked with `data-lands`, and fade where they hang if it marked
 * nothing. Returns false, having done nothing, when the person asked for less motion.
 */
export function notesHome(el: HTMLElement, clock: Pick<Clock, 'after'>, keys: Element, notes: readonly HTMLElement[], go: () => void): boolean {
  const doc = el.ownerDocument;
  const view = doc.defaultView;
  if (!view || !notes.length || stillness(doc)()) return false;
  const box = over(el);
  if (!box) return false;
  const page = el.getBoundingClientRect();
  const local = (rect: DOMRect): Point => ({ x: middle(rect).x - page.left, y: middle(rect).y - page.top });
  // The icon floats. It is placed where it rests, and starts from where its float has it, so the page is built the same whenever Continue is pressed.
  const floats = new DOMMatrix(view.getComputedStyle(keys).transform);
  const floated = keys.getBoundingClientRect();
  const keysAt = new DOMRect(floated.left - floats.e, floated.top - floats.f, floated.width, floated.height);
  const K = local(keysAt);
  hold(el);

  // The keys and the notes that move are copies in the box. The page keeps the rest, and fades under the build.
  const icon = doc.createElement('div');
  icon.className = 'keys93';
  icon.style.cssText = `left:${keysAt.left - page.left}px;top:${keysAt.top - page.top}px;width:${keysAt.width}px;height:${keysAt.height}px`;
  const face = drawn(keys);
  icon.append(face);
  box.append(icon);
  const flyers = notes.map((source) => {
    const art = source.querySelector('svg') ?? source;
    const at = local(art.getBoundingClientRect());
    const [w, h] = [source.offsetWidth, source.offsetHeight];
    const one = doc.createElement('div');
    one.className = 'flies93';
    one.style.width = `${w}px`;
    one.append(drawn(art));
    box.append(one);
    return { one, w, h, r: Math.hypot(at.x - K.x, at.y - K.y), angle: Math.atan2(at.y - K.y, at.x - K.x), lean: Number.parseFloat(view.getComputedStyle(art).rotate) || 0 };
  });
  type Flyer = (typeof flyers)[number];
  hide(keys);
  for (const source of notes) hide(source);
  for (const part of partsOf(el)) part.animate([{ opacity: 1 }, { opacity: 0 }], { duration: BURST - 380, delay: 300, easing: 'ease-in-out', fill: 'forwards' });

  // The keys sink as the swirl winds up, shake at the end of it, and spring up and away when it lets go.
  const sunk = 'translateY(9px) scale(1.035, .86)';
  const rests = `translate(${floats.e}px, ${floats.f}px)`;
  icon.animate([{ transform: rests }, { transform: rests, offset: 240 / BURST, easing: 'cubic-bezier(.5, 0, .85, .55)' }, { transform: sunk }], { duration: BURST, fill: 'forwards' });
  face.animate(['0', '1.7px', '-1.7px', '1.7px', '-1.7px', '1.4px', '-1.4px', '0'].map((x) => ({ translate: `${x} 0` })), { duration: 340, delay: BURST - 340 });
  icon.animate([{ transform: sunk, opacity: 1 }, { transform: 'translateY(-20px) scale(.97, 1.1)', opacity: 1, offset: 0.4 }, { transform: 'translateY(-26px) scale(.25)', opacity: 1, offset: 0.9 }, { transform: 'translateY(-26px) scale(.1)', opacity: 0 }], { duration: 300, delay: BURST, easing: 'cubic-bezier(.3, .35, .3, 1)', fill: 'forwards' });

  // In the swirl the notes spread out evenly round the ring, in the order they stood in.
  const turns = flyers.map((f) => f.angle).sort((a, b) => a - b);
  const gaps = turns.map((a, n) => (n === 0 ? a + Math.PI * 2 - (turns.at(-1) ?? a) : a - (turns[n - 1] ?? a)));
  const opens = turns[gaps.indexOf(Math.max(...gaps))] ?? 0;
  const ring = flyers.map((f) => ({ f, from: (f.angle - opens + Math.PI * 2) % (Math.PI * 2) })).sort((a, b) => a.from - b.from);
  const place = new Map(ring.map(({ f, from }, k) => [f, { k, spread: (k * Math.PI * 2) / flyers.length - from }]));

  /** How far round the swirl has turned by `T`, in radians. */
  const spun = (T: number): number => {
    const b = Math.min(T, BURST);
    let n = SLOWEST * b + ((FASTEST - SLOWEST) * b ** 2.5) / (2.5 * BURST ** 1.5);
    if (T > BURST) n += HANGS * (T - BURST) + (FASTEST - HANGS) * EASES * (1 - Math.exp(-(T - BURST) / EASES));
    return (n / 1000) * Math.PI * 2;
  };
  const turned = (f: Flyer, T: number): number => f.angle + spun(T) + smooth(T / 600) * (place.get(f)?.spread ?? 0);
  /** Past its end and back to it. */
  const past = (t: number): number => {
    const c = clamp(t) - 1;
    return 1 + c * c * (2.7 * c + 1.7);
  };
  /** As wide as the thrown ring can be and stay on the screen. */
  const wide = Math.min(THROWN, K.y + DROPS - 80, K.x - 30);
  /**
   * A note in the ring at `T`. The ring closes from where the notes stood to a tilted ring round
   * the keys and draws in. Let go, it is thrown wide, stands up, and drops a little.
   */
  const inRing = (f: Flyer, T: number): Point & { readonly depth: number } => {
    const gather = smooth(T / 520);
    const wind = clamp((T - 260) / (BURST - 260)) ** 2;
    const stand = smooth((T - BURST) / 300);
    const angle = turned(f, T);
    const flat = mix(mix(1, FLAT, gather), 1, stand);
    const tilt = mix(mix(0, TILT, gather), 0, stand);
    const R = T < BURST ? mix(mix(f.r, RING, gather), DRAWN, wind) : mix(DRAWN, wide, past((T - BURST) / 440));
    const [x, y] = [R * Math.cos(angle), R * flat * Math.sin(angle)];
    return { x: K.x + x * Math.cos(tilt) - y * Math.sin(tilt), y: K.y + DROPS * smooth((T - BURST) / 360) + x * Math.sin(tilt) + y * Math.cos(tilt), depth: Math.sin(angle) * (1 - flat) };
  };
  /** How a note leans in the ring: with the swirl while it builds, and nearly upright once it hangs. */
  const leans = (f: Flyer, T: number): number => f.lean * (1 - smooth(T / 400)) + mix(15, 5, smooth((T - BURST) / 300)) * Math.cos(turned(f, T));
  /** A note swells as it is thrown. */
  const thrown = (T: number): number => 1 + 0.22 * Math.sin(Math.PI * clamp((T - BURST) / 320));
  const put = (f: Flyer, at: Point, turn: number, size: number): string => `translate(${(at.x - f.w / 2).toFixed(2)}px, ${(at.y - f.h / 2).toFixed(2)}px) rotate(${turn.toFixed(2)}deg) scale(${size.toFixed(3)})`;
  /** A note in the ring, as one step of its path. Behind the keys it is drawn under them. */
  const hung = (f: Flyer, T: number): Keyframe => {
    const at = inRing(f, T);
    return { transform: put(f, at, leans(f, T), (1 + 0.18 * at.depth) * thrown(T)), zIndex: at.depth < -0.05 && T < BURST ? 1 : 3, opacity: 1 };
  };

  const builds = flyers.map((f) => f.one.animate(steps(0, BURST).map((T) => hung(f, T)), { duration: BURST, fill: 'forwards' }));

  /** A ring leaves the place a note lands on, and the place itself takes the knock. */
  const knock = (S: Point): void => {
    const ripple = doc.createElement('div');
    ripple.className = 'lands93';
    ripple.style.cssText = `left:${S.x}px;top:${S.y}px`;
    box.append(ripple);
    ripple.animate([{ scale: '1', opacity: 0.6 }, { scale: '3.2', opacity: 0 }], { duration: 380, easing: 'ease-out', fill: 'forwards' }).onfinish = () => ripple.remove();
    const mark = el.querySelector('[data-lands]');
    if (!(mark instanceof SVGElement || mark instanceof HTMLElement)) return;
    mark.style.transformBox = 'fill-box';
    mark.style.transformOrigin = 'center';
    const grows = 1 + 6 / Math.max(12, mark.getBoundingClientRect().width);
    mark.animate([{ transform: 'scale(1)' }, { transform: `scale(${grows})`, offset: 0.3 }, { transform: 'scale(1)' }], { duration: 220, easing: 'ease-out' });
  };

  clock.after(BURST, () => {
    go();
    el.append(box);
    // Home opens in a circle from where the keys were: a hole that grows in a sheet of paper, with an ink line on its edge that thins out as it goes.
    const far = Math.hypot(Math.max(K.x, page.width - K.x), Math.max(K.y, page.height - K.y)) + 4;
    const timing = { duration: OPENS, easing: 'cubic-bezier(.12, .7, .2, 1)', fill: 'forwards' } as const;
    const grows = [{ width: `${HOLE * 2}px`, height: `${HOLE * 2}px` }, { width: `${far * 2}px`, height: `${far * 2}px` }] as const;
    for (const name of ['hole93', 'edge93']) {
      const ring = doc.createElement('div');
      ring.className = name;
      ring.style.cssText = `left:${K.x}px;top:${K.y}px`;
      box.append(ring);
      ring.animate(name === 'edge93' ? [{ ...grows[0], opacity: 0.9 }, { ...grows[1], opacity: 0 }] : [...grows], timing).onfinish = () => ring.remove();
    }

    const mark = el.querySelector('[data-lands]');
    const S = mark ? local(mark.getBoundingClientRect()) : null;
    flyers.forEach((f, i) => {
      const leaves = LEAVE + (place.get(f)?.k ?? i) * APART;
      const from = inRing(f, leaves);
      const lean = leans(f, leaves);
      // With nowhere to land, a note fades where it hangs.
      const ends = leaves + (S ? BACK + DIVE : 260);
      const path = steps(BURST, ends).map((T): Keyframe => {
        if (T <= leaves) return hung(f, T);
        const u = T - leaves;
        if (!S) return { ...hung(f, T), opacity: 1 - clamp(u / 260) };
        // It leans back, away from the place, then dives onto it in an arc, faster and faster.
        const [dx, dy] = [S.x - from.x, S.y - from.y];
        const length = Math.hypot(dx, dy) || 1;
        const side = dx > 0 ? 1 : -1;
        const back = Math.sin((Math.PI / 2) * clamp(u / BACK)) * 10;
        const v = clamp((u - BACK) / DIVE);
        const e = v ** 2.1;
        const arc = -side * Math.min(54, length * 0.4) * 4 * e * (1 - e);
        const at = { x: from.x - (dx / length) * back * (1 - e) + dx * e + (-dy / length) * arc, y: from.y - (dy / length) * back * (1 - e) + dy * e + (dx / length) * arc };
        return { transform: put(f, at, lean * (1 - clamp(u / BACK)) - side * back * 1.6 * (1 - e) + side * 24 * e, mix(1, 0.4, clamp((v - 0.8) / 0.2))), zIndex: 3, opacity: 1 };
      });
      const flies = f.one.animate(path, { duration: ends - BURST, fill: 'forwards' });
      // It carries on from where the build left it, however late this was called.
      const began = builds[i]?.startTime;
      if (typeof began === 'number') flies.startTime = began + BURST;
      flies.onfinish = () => {
        f.one.remove();
        if (S) knock(S);
      };
    });
  });
  // The box goes once the last ring has left the place, by its own time: home's clock is not this move's to use.
  box.animate([], { duration: BURST + landsAfter(flyers.length) + 520 }).onfinish = () => box.remove();
  return true;
}
