/**
 * The moves between home, a lesson, and the pages after it.
 *
 * Into a lesson, the button that was pressed sinks, and the lesson is drawn under home as it
 * reaches the bottom. Its ink parts from the middle onto the lesson, and that window, with a
 * thin rim of ink, grows into the shape of the screen, its corners round all the way, cutting
 * home away as it goes. The lesson's parts outside the button firm up from the top down.
 *
 * Back home from the streak page, it builds: the notes round the keys start to turn, slowly,
 * and gather speed, the ring draws in, and the keys sink and shake. It lets go: the keys
 * spring up and are gone, home opens in a circle from where they were, and the notes are
 * thrown wide and hang there, barely turning. Then each in turn leans back and dives onto
 * the place home marks with `data-lands`.
 *
 * From the stats page into the streak page, the notes round the score wind round it, faster
 * and tighter, and the score shrinks away inside them. The streak page is drawn under them,
 * the swirl's middle moves up to where its keys rest, and the keys grow out of it as the notes
 * go in behind them, to burst out again when the streak page's third key lands.
 *
 * Each takes `go`, which draws the next page in `el` at once, and the clock of the screen that
 * is leaving, which says when. What moves is in a box that takes no tap, the last thing in
 * `el`, over the page. It is put back there once the next page is drawn, and it goes when
 * the move is over or when the page under it does, whichever is first. The page that is
 * leaving takes no tap or key meanwhile: its parts are made inert, and they go with it. On
 * the way into a lesson they go into the box, in a copy of the screen's element, and it is
 * the copy that is cut away. Nothing here moves, scales, or clips the screen's own element,
 * which would shift or cut the parts fixed to the page.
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

/** One step of a path, in ms. */
const STEP = 1000 / 60;
/** The times a path is worked out at, from one moment to another. */
const steps = (from: number, to: number): number[] => {
  const count = Math.max(1, Math.ceil((to - from) / STEP));
  return Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);
};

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

// The press, in ms from the tap. The button is down by SINKS, and the lesson is drawn under
// home then. Its ink parts from the middle over PARTS, and the window that leaves grows to
// the screen over GROWS.
const SINKS = 80;
const PARTS = [80, 170] as const;
const GROWS = [130, 400] as const;
/** How small the button is when it is down. */
const DOWN = 0.95;
/** The rim's width, in px, on a button of ink and on an outlined one, and how far past the screen's edge the window ends. */
const LINE = 2;
const THIN = 1.5;
const PAST = 40;
/** How round the window's corners are when it ends, in px: enough to keep each one off the screen. */
const ROUND = 120;
/** The lesson's parts outside the button firm up from FIRMS on: each takes COMES to come from FAINT, and starts EACH after the part above it. None of them moves: a part that slid into place after the window had passed it read as the page's layout jumping. */
const FIRMS = 150;
const COMES = 260;
const EACH = 30;
const FAINT = 0.2;

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}
const px = (v: number): string => v.toFixed(2);
const around = (r: Rect, k: number): Rect => ({ x: r.x + (r.w * (1 - k)) / 2, y: r.y + (r.h * (1 - k)) / 2, w: r.w * k, h: r.h * k });
const inset = (r: Rect, d: number): Rect => ({ x: r.x + d, y: r.y + d, w: r.w - 2 * d, h: r.h - 2 * d });
const meets = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** A rounded rect as path commands, always the same commands, so one shape eases into the next. */
const rounded = ({ x, y, w, h }: Rect, radius: number): string => {
  const [W, H] = [Math.max(w, 0), Math.max(h, 0)];
  const r = Math.max(0, Math.min(radius, W / 2, H / 2));
  return `M${px(x + r)} ${px(y)}H${px(x + W - r)}A${px(r)} ${px(r)} 0 0 1 ${px(x + W)} ${px(y + r)}V${px(y + H - r)}A${px(r)} ${px(r)} 0 0 1 ${px(x + W - r)} ${px(y + H)}H${px(x + r)}A${px(r)} ${px(r)} 0 0 1 ${px(x)} ${px(y + H - r)}V${px(y + r)}A${px(r)} ${px(r)} 0 0 1 ${px(x + r)} ${px(y)}Z`;
};
/** A sheet with a hole in it, as a clip. */
const cut = (sheet: string, hole: string): string => `path(evenodd, "${sheet}${hole}")`;

/**
 * Moves the page's parts into a copy of the screen's element, the first thing in `box`, where
 * they stay in sight once the next page is drawn. The copy lies where the screen's element
 * does. A part that was fixed to the page, or stuck to its top, is put back where it was, and
 * a part's own motion goes on from the moment it had reached.
 */
function keep(el: HTMLElement, box: HTMLElement): HTMLElement {
  const [page, at] = [el.getBoundingClientRect(), box.getBoundingClientRect()];
  const parts = partsOf(el);
  const was = parts.map((part) => part.getBoundingClientRect());
  const scrolled = el.scrollTop;
  const moving = el.getAnimations({ subtree: true }).flatMap((motion) => (motion instanceof CSSAnimation && motion.effect instanceof KeyframeEffect ? [{ of: motion.effect.target, part: motion.effect.pseudoElement, name: motion.animationName, time: motion.currentTime }] : []));
  const copy = el.cloneNode(false) as HTMLElement;
  copy.removeAttribute('id');
  copy.classList.add('left93');
  // A transform holds the parts that were fixed to the page inside the copy.
  Object.assign(copy.style, { position: 'absolute', margin: '0', left: `${px(page.left - at.left)}px`, top: `${px(page.top - at.top)}px`, width: `${px(page.width)}px`, height: `${px(page.height)}px`, transform: 'translate(0px, 0px)' });
  copy.append(...parts);
  box.prepend(copy);
  copy.scrollTop = scrolled;
  parts.forEach((part, i) => {
    const before = was[i];
    if (!before || !(part instanceof HTMLElement || part instanceof SVGElement) || part.getClientRects().length === 0) return;
    const now = part.getBoundingClientRect();
    const [dx, dy] = [before.left - now.left, before.top - now.top];
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) part.style.translate = `${px(dx)}px ${px(dy)}px`;
  });
  // A part that is moved starts its stylesheet's motion again. One that was under way goes back to its moment, and one that was over is over.
  for (const motion of copy.getAnimations({ subtree: true })) {
    if (!(motion instanceof CSSAnimation) || !(motion.effect instanceof KeyframeEffect)) continue;
    const { target, pseudoElement } = motion.effect;
    const before = moving.find((one) => one.of === target && one.part === pseudoElement && one.name === motion.animationName);
    if (before) motion.currentTime = before.time;
    else if (Number.isFinite(motion.effect.getComputedTiming().endTime)) motion.finish();
  }
  return copy;
}

/**
 * Plays the way into a lesson from `button`. The button presses in, and `go` is run as it
 * reaches the bottom, which `clock` times: the lesson is drawn under home, whose parts are
 * kept over it in the box. The button's ink then parts from the middle onto the lesson, and
 * that window grows to the screen with a thin rim of ink, cutting home away as it goes. The
 * lesson's parts outside the button firm up from the top down. Whatever is in `beside` fades
 * as the window leaves, so nothing is left showing next to it. Returns false, having done
 * nothing, when the person asked for less motion.
 */
export function pressInto(el: HTMLElement, clock: Pick<Clock, 'after'>, button: HTMLElement, go: () => void, beside: Iterable<Element> = []): boolean {
  const doc = el.ownerDocument;
  const view = doc.defaultView;
  const look = view?.getComputedStyle(button);
  if (!view || !look || stillness(doc)()) return false;
  const box = over(el);
  if (!box) return false;
  // The box is cut to the part of the screen in view. A page scrolled down at the tap is at its top once the lesson is drawn, and the box has to cover the lesson there too.
  const page = el.getBoundingClientRect();
  const top = Math.max(page.top, 0);
  const [wide, tall] = [page.width, Math.max(1, Math.min(page.bottom, view.innerHeight) - top)];
  box.style.top = `${top}px`;
  box.style.height = `${tall}px`;
  /** A rect on the page, in the box's terms. */
  const local = (rect: DOMRect): Rect => ({ x: rect.left - page.left, y: rect.top - top, w: rect.width, h: rect.height });
  const b = local(button.getBoundingClientRect());
  const ghost = button.classList.contains('ghost');
  hold(el);

  // The ink is a sheet over the screen, cut to a ring: the button's edge outside, the opening inside. The button's word is a twin over it.
  const ink = doc.createElement('div');
  ink.className = 'ink93';
  const twin = doc.createElement('div');
  twin.className = 'twin93';
  twin.style.cssText = `left:${px(b.x)}px;top:${px(b.y)}px;width:${px(b.w)}px;height:${px(b.h)}px;color:${look.color};font-family:${look.fontFamily};font-size:${look.fontSize};font-weight:${look.fontWeight};letter-spacing:${look.letterSpacing}`;
  const word = doc.createElement('span');
  word.textContent = button.textContent;
  twin.append(word);
  box.append(ink, twin);
  button.style.visibility = 'hidden';

  const END = GROWS[1];
  const line = ghost ? THIN : LINE;
  const down = around(b, DOWN);
  const screen: Rect = { x: -PAST, y: -PAST, w: wide + 2 * PAST, h: tall + 2 * PAST };
  /** The window's edge at `T`: the button as it is pressed, then growing past the screen's edges, off the press fast and then steady. */
  const hole = (T: number): { readonly r: Rect; readonly radius: number } => {
    const from = around(b, mix(1, DOWN, 1 - (1 - clamp(T / SINKS)) ** 3));
    const g = 1 - (1 - clamp((T - GROWS[0]) / (GROWS[1] - GROWS[0]))) ** 2.6;
    return { r: { x: mix(from.x, screen.x, g), y: mix(from.y, screen.y, g), w: mix(from.w, screen.w, g), h: mix(from.h, screen.h, g) }, radius: mix(from.h / 2, ROUND, g) };
  };
  /** How far the ink has parted at `T`, from the middle to both ends at the button's full height. An outlined button is open from the start. */
  const parted = (T: number): number => {
    if (ghost) return 1;
    const c = clamp((T - PARTS[0]) / (PARTS[1] - PARTS[0]));
    return c < 0.5 ? 4 * c * c * c : 1 - (-2 * c + 2) ** 3 / 2;
  };
  /** The ink's ring at `T`, as a clip. */
  const ring = (T: number): string => {
    const { r, radius } = hole(T);
    const inner = inset(r, line);
    // The ink left at each end is as wide as the pressed button's, however far the window has grown. It is shut until the ink starts to part, so no line shows through the word while the button is still going down.
    const side = parted(T) <= 0 ? inner.w / 2 : ((1 - parted(T)) * (down.w - 2 * line)) / 2;
    const open = { x: inner.x + side, y: inner.y, w: inner.w - 2 * side, h: inner.h };
    return cut(rounded(r, radius), rounded(open, Math.min(radius - line, open.w / 2)));
  };
  // The ink's ring and the cut in home are drawn by one loop, a frame at a time, so the two share every frame. Two animations of their own can show a frame apart.
  let home: HTMLElement | null = null;
  let from = 0;
  let run = box.animate([], { duration: SINKS, fill: 'forwards' });
  const sheet = `M0 0H${px(page.width)}V${px(page.height)}H0Z`;
  // The copy of home lies where the screen's element did, which is above the box when the page was scrolled.
  const lies = page.top - top;
  const draw = (): void => {
    const T = from + Math.min(Number(run.currentTime ?? 0), END - from);
    ink.style.clipPath = ring(T);
    if (!home) return;
    const { r, radius } = hole(T);
    home.style.clipPath = cut(sheet, rounded({ ...r, y: r.y - lies }, radius));
  };
  const loop = (): void => {
    if (!box.isConnected) return;
    draw();
    view.requestAnimationFrame(loop);
  };
  loop();
  twin.animate([{ scale: 1 }, { scale: DOWN }], { duration: SINKS, easing: 'cubic-bezier(.2, .8, .3, 1)', fill: 'forwards' });
  word.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 70, delay: SINKS - 30, easing: 'ease-out', fill: 'forwards' });
  for (const part of beside) part.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, delay: GROWS[0], fill: 'forwards' });

  clock.after(SINKS, () => {
    home = keep(el, box);
    go();
    el.append(box);
    // The window grows from here, by its own time: the lesson's clock is not this move's to use. The box goes once the window has left the screen.
    run.cancel();
    from = SINKS;
    run = box.animate([], { duration: END - SINKS + 20, fill: 'forwards' });
    run.onfinish = () => box.remove();
    draw();
    // What shows through the button holds still. The rest firms up from the top down.
    partsOf(el)
      .filter((part) => part.getClientRects().length > 0 && !meets(local(part.getBoundingClientRect()), down))
      .forEach((part, i) => part.animate([{ opacity: FAINT }, {}], { duration: COMES, delay: FIRMS - SINKS + i * EACH, easing: 'cubic-bezier(.2, .7, .2, 1)', fill: 'backwards' }));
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

// ---- From the stats page into the streak page ----

// The swirl, in ms from the tap. The streak page is drawn at DRAWN. The swirl runs until
// SWIRL, turning TURNS times, faster as it goes, and the keys start to grow out of its middle
// at KEYS_GROW. All of it is over before the streak page's build presses its first key.
const SWIRL_DRAWN = 200;
const SWIRL = 600;
const TURNS = 1.15;
const KEYS_GROW = 330;
/** How long after the streak page is drawn its keys have grown and the move is over, in ms. The streak page's build presses its first key 550 ms after it is drawn, so this has to come first. */
export const KEYS_GROWN = SWIRL + 80 - SWIRL_DRAWN;

/**
 * Plays the way from the stats page into the streak page: `score` is the score, and `notes`
 * rest round it. `go` draws the streak page, whose keys this move brings in, so they don't
 * rise in on their own. Returns false, having done nothing, when the person asked for less
 * motion.
 */
export function notesToKeys(el: HTMLElement, clock: Pick<Clock, 'after'>, score: HTMLElement, notes: readonly HTMLElement[], go: () => void): boolean {
  const doc = el.ownerDocument;
  const view = doc.defaultView;
  if (!view || stillness(doc)()) return false;
  const box = over(el);
  if (!box) return false;
  const page = el.getBoundingClientRect();
  const local = (rect: DOMRect): Point => ({ x: middle(rect).x - page.left, y: middle(rect).y - page.top });
  hold(el);
  /**
   * A copy of `part` in the box, where it stands, `w` by `h`. A note is placed by its middle at
   * its own size: its box on the page is larger than the note, since the note is turned and
   * drifts, and the copy is turned by `lean` again in the box.
   */
  const placed = (part: Element, w: number, h: number, lean = 0): HTMLElement => {
    const at = local(part.getBoundingClientRect());
    const holder = doc.createElement('div');
    holder.className = 'held95';
    holder.style.cssText = `left:${at.x - w / 2}px;top:${at.y - h / 2}px;width:${w}px;height:${h}px;rotate:${lean}deg`;
    holder.append(drawn(part));
    box.append(holder);
    return holder;
  };
  const face = placed(score, score.offsetWidth, score.offsetHeight);
  const flock = notes.map((note) => {
    const art = note.querySelector('svg') ?? note;
    return placed(art, note.offsetWidth, note.offsetHeight, Number.parseFloat(view.getComputedStyle(art).rotate) || 0);
  });
  hide(score);
  for (const note of notes) hide(note);
  for (const part of partsOf(el)) part.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: 'ease-in', fill: 'forwards' });
  const mid = local(face.getBoundingClientRect());
  const starts = flock.map((one) => local(one.getBoundingClientRect()));
  // The number shrinks away where it is.
  face.animate([{ transform: 'none', opacity: 1 }, { transform: 'scale(.55)', opacity: 0 }], { duration: 300, easing: 'cubic-bezier(.5, 0, .75, .3)', fill: 'forwards' });

  /** Where note `i` is at `T` ms, round a middle that moves from the score's to `to` once the streak page is drawn. */
  const at = (i: number, T: number, to: Point): Keyframe => {
    const from = starts[i] ?? mid;
    const u = clamp(T / SWIRL);
    const spin = smooth(u) * 0.35 + u * u * 0.65;
    const angle = Math.atan2(from.y - mid.y, from.x - mid.x) + TURNS * 2 * Math.PI * spin;
    // It tightens from the start, faster than it turns, so it closes round the number as the number goes.
    const radius = Math.hypot(from.x - mid.x, from.y - mid.y) * (1 - 0.9 * mix(u, spin, 0.5));
    const along = smooth((T - SWIRL_DRAWN) / (SWIRL - SWIRL_DRAWN));
    const x = mix(mid.x, to.x, along) + radius * Math.cos(angle);
    const y = mix(mid.y, to.y, along) + radius * Math.sin(angle);
    const size = mix(1, 0.3, clamp((u - 0.5) / 0.5));
    return { transform: `translate(${(x - from.x).toFixed(2)}px, ${(y - from.y).toFixed(2)}px) scale(${size.toFixed(3)})`, opacity: 1 - clamp((u - 0.7) / 0.25) };
  };
  const swirls = flock.map((one, i) => one.animate(steps(0, SWIRL_DRAWN).map((T) => at(i, T, mid)), { duration: SWIRL_DRAWN, fill: 'forwards' }));

  clock.after(SWIRL_DRAWN, () => {
    go();
    el.append(box);
    // The box goes once the keys have grown, timed from here, so a late clock can't bring it back after it went.
    box.animate([], { duration: KEYS_GROWN }).onfinish = () => box.remove();
    const wrap = el.querySelector<HTMLElement>('.bigwrap');
    const keys = el.querySelector<SVGElement>('.bigkeys');
    if (!wrap || !keys) {
      box.remove();
      return;
    }
    // The keys don't rise in on their own: the notes bring them.
    wrap.style.animation = 'none';
    const to = local(keys.getBoundingClientRect());
    flock.forEach((one, i) => {
      const rest = one.animate(steps(SWIRL_DRAWN, SWIRL).map((T) => at(i, T, to)), { duration: SWIRL - SWIRL_DRAWN, fill: 'forwards' });
      // It carries on from where the first part left it, however late this was called.
      const began = swirls[i]?.startTime;
      if (typeof began === 'number') rest.startTime = began + SWIRL_DRAWN;
    });
    const lasts = KEYS_GROWN;
    wrap.animate([{ opacity: 0 }, { opacity: 0, offset: (KEYS_GROW - SWIRL_DRAWN) / lasts }, { opacity: 1, offset: (KEYS_GROW + 90 - SWIRL_DRAWN) / lasts }, { opacity: 1 }], { duration: lasts });
    const grows = { transformOrigin: '50% 50%' };
    keys.animate(
      [
        { ...grows, transform: 'scale(.15)', easing: 'cubic-bezier(.2, .7, .3, 1)' },
        { ...grows, transform: 'scale(1.07)', offset: 0.72, easing: 'cubic-bezier(.4, 0, .4, 1)' },
        { ...grows, transform: 'scale(1)' },
      ],
      { duration: SWIRL + 80 - KEYS_GROW, delay: KEYS_GROW - SWIRL_DRAWN, fill: 'backwards' },
    );
  });
  return true;
}
