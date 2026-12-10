/**
 * The celebration for a checkpoint passed. Night falls behind the section's ridge, its
 * stops light one by one and each sends up a firework, and three big ones open over
 * it. Then the page shrinks around the ridge until it is the section's card.
 *
 * The ridge is drawn where it will stay: it never moves until the page shrinks, and then
 * it shrinks at one scale to the size and place of the ridge on the card underneath. Every
 * moment is drawn from a time in seconds.
 */
import type { CueTimes } from '../core/controller';
import { smooth } from '../home/ridge';
import type { Point } from '../home/ridge';
import { clamp, flagAt, inOut, lerp, outCubic, seeded } from './draw';
import { firework, sky } from './sparks';

/** The moment a learner who asked for less motion sees: the big fireworks, open. */
export const lanternsStill = (times: CueTimes['lanterns']): number => times.land + 0.42;
/** How long night takes to fall, in seconds. */
const DARK = 0.95;
/** How high the small fireworks open, from the top of the sky to the ridge. */
const SMALL = [0.62, 0.36, 0.66, 0.3, 0.58, 0.28, 0.64, 0.38, 0.58];
/** How tall the card's ridge is drawn, and how far its last point is from its side. */
const TALL = 117.4;

export interface Lanterns {
  /** Draws the show at a moment, in seconds. */
  frame(t: number): void;
  /** Takes it off the page, leaving the card. */
  remove(): void;
}

/**
 * Puts the show over a page that already holds the section's card, the card's front ridge
 * drawn at the place and size the show is to end on.
 */
export function lanterns(el: HTMLElement, times: CueTimes['lanterns'], card: HTMLElement, cardRidge: SVGSVGElement): Lanterns {
  const doc = el.ownerDocument;
  const stage = doc.createElement('div');
  stage.className = 'stage58c';
  stage.setAttribute('aria-hidden', 'true');
  el.append(stage);
  const [W, H] = [stage.clientWidth, stage.clientHeight];
  // The card's own ridge at one scale, as wide as the screen but for its margins.
  const S = (W - 62) / 286;
  const base = H - 104;
  const origin: Point = [28 - 12 * S, base - TALL * S];
  const place = (x: number, y: number): Point => [x * S + origin[0], y * S + origin[1]];
  const points = [...cardRidge.querySelectorAll('.st')].map((stop) => place(Number(stop.getAttribute('cx')), Number(stop.getAttribute('cy'))));
  // Where the card's own line starts and stops, past its first and last stop.
  const drawn = [...(cardRidge.querySelector(':scope > path')?.getAttribute('d') ?? '').matchAll(/-?[\d.]+/g)].map(Number);
  const ends: [Point, Point] = [place(drawn[0] ?? -4, drawn[1] ?? 114), place(drawn.at(-2) ?? 314, drawn.at(-1) ?? 114)];
  const ridgeTop = Math.min(...points.map(([, y]) => y));
  const [top, floor] = [164, ridgeTop - 24];
  const X = (x: number) => (x / 390) * W;
  const Y = (k: number) => lerp(top, floor, k);
  const R = (r: number) => r * Math.min(W / 390, (floor - top) / 400);

  const { stops, bursts, land: L, shrink: M, end: E } = times;
  const burst = (i: number) => bursts[i] ?? 0;
  const show = [
    ...points.map(([x], i) => firework(burst(i), clamp(x, X(66), W - X(66)), Y(SMALL[i % SMALL.length] ?? 0.5), R(56), 7 + i * 13, { rise: 0.34, light: 0.4, life: 1.2, drop: 46, from: x, count: 16, size: 7, plain: true, trail: 0.11 })),
    firework(burst(points.length), X(195), Y(0.38), R(138), 11, { rise: 0.45, drop: 70, life: 2 }),
    firework(burst(points.length + 1), X(84), Y(0.58), R(80), 5, { light: 0.7 }),
    firework(burst(points.length + 2), X(306), Y(0.56), R(84), 23, { light: 0.7 }),
  ];

  // Past the card's own ends the hill runs on to the screen's edges. Those two tails fade as the page shrinks.
  const [[ax, ay], [bx, by]] = ends;
  const line = smooth([ends[0], ...points, ends[1]]);
  const tails = [`M-30 ${ay + 8}L${ax} ${ay}`, `M${bx} ${by}L${W + 30} ${by + 8}`];
  const whole = `${tails[0]} ${line.replace('M', 'L')} L${W + 30} ${by + 8} V${H + 20} H-30Z`;
  const area = `${line} L${bx} ${base} L${ax} ${base}Z`;
  const random = seeded(29);
  const stars = Array.from({ length: 30 }, () => `<circle cx="${(random() * W).toFixed(0)}" cy="${(20 + random() * (ridgeTop - 60)).toFixed(0)}" r="${(0.7 + random() * 0.7).toFixed(1)}" fill="#FCFCF9" opacity="${(0.25 + random() * 0.4).toFixed(2)}"/>`).join('');
  const lights = show.map((s, i) => `<radialGradient id="lg58c${i}" gradientUnits="userSpaceOnUse" cx="${s.x.toFixed(0)}" cy="${(ridgeTop - 30).toFixed(0)}" r="${Math.max(150, s.radius * 2.4).toFixed(0)}"><stop offset="0" stop-color="#FFF0B8"/><stop offset="1" stop-color="#F3DB80" stop-opacity="0"/></radialGradient>`).join('');
  stage.innerHTML = `<div class="page58c"><div class="cam58c" style="width:${W}px;height:${H}px"><div class="dusk58c"></div><svg class="stars58c" width="${W}" height="${H}">${stars}</svg><canvas class="sparks58c"></canvas>
    <svg class="ridge58c" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>${lights}<clipPath id="hill58c"><path d="${whole}"/></clipPath><radialGradient id="halo58c"><stop offset="0" stop-color="#FFF6D0"/><stop offset=".35" stop-color="#F3DB80" stop-opacity=".55"/><stop offset="1" stop-color="#F3DB80" stop-opacity="0"/></radialGradient></defs>
      <g class="soil58c"><path d="${whole}" fill="var(--butter)"/><path class="dim58c" d="${whole}" fill="var(--ink)"/></g><g><path d="${area}" fill="var(--butter)"/><path class="dim58c" d="${area}" fill="var(--ink)"/></g>
      ${show.map((_, i) => `<rect class="glow58c" x="-20" y="0" width="${W + 40}" height="${H + 20}" fill="url(#lg58c${i})" clip-path="url(#hill58c)" opacity="0"/>`).join('')}
      <g class="strands58c">${points.map(([x, y]) => `<line x1="${x}" x2="${x}" y1="${y}" y2="${H}" stroke="var(--ink)" stroke-width="1.2"/>`).join('')}</g>
      <g class="tails58c">${tails.map((d) => `<path d="${d}" fill="none" stroke="var(--ink)" stroke-width="2.2"/>`).join('')}</g><path class="line58c" d="${line}" fill="none" stroke="var(--ink)" stroke-width="2.2" stroke-linecap="round"/>
      <path class="base58c" d="M${origin[0]} ${base}H${origin[0] + 310 * S}" stroke="var(--ink)" stroke-width="1.4" opacity="0"/>
      ${show.map((_, i) => `<path class="rim58c" d="${line}" fill="none" stroke="url(#lg58c${i})" stroke-width="3" opacity="0"/>`).join('')}
      <g class="halos58c">${points.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="30" fill="url(#halo58c)" opacity="0"/>`).join('')}</g>
      ${points.map(([x, y]) => `<circle class="st58c" cx="${x}" cy="${y}" r="5.4" fill="var(--paper)" stroke="var(--ink)" stroke-width="1.5"/>`).join('')}<g class="flag58c">${flagAt([0, 0], 1.15, 'var(--pole)')}</g></svg></div>
    <p class="shout58b">You made it!</p></div>`;

  const must = <Found extends Element>(selector: string): Found => {
    const found = stage.querySelector<Found>(selector);
    if (!found) throw new Error(`The celebration has no ${selector}`);
    return found;
  };
  const all = (selector: string) => [...stage.querySelectorAll<SVGElement>(selector)];
  const box = must<HTMLElement>('.page58c');
  const cam = must<HTMLElement>('.cam58c');
  const dusk = must<HTMLElement>('.dusk58c');
  const starry = must<SVGElement>('.stars58c');
  const ridge = must<SVGElement>('.ridge58c');
  const flag = must<SVGElement>('.flag58c');
  const shout = must<HTMLElement>('.shout58b');
  const [soil, strands, tail, ground] = [must<SVGElement>('.soil58c'), must<SVGElement>('.strands58c'), must<SVGElement>('.tails58c'), must<SVGElement>('.base58c')];
  const [dims, glows, rims, dots, halos] = [all('.dim58c'), all('.glow58c'), all('.rim58c'), all('.st58c'), all('.halos58c circle')];
  const butter = doc.defaultView?.getComputedStyle(doc.documentElement).getPropertyValue('--butter').trim() || '#f3db80';
  const { wipe, draw } = sky(must<HTMLCanvasElement>('.sparks58c'), W, H, butter);
  flag.setAttribute('transform', `translate(${(points.at(-1)?.[0] ?? 0).toFixed(1)} ${(points.at(-1)?.[1] ?? 0).toFixed(1)})`);

  // Where it all ends up: the card's frame, and its ridge.
  const [from, to, small] = [stage.getBoundingClientRect(), card.getBoundingClientRect(), cardRidge.getBoundingClientRect()];
  const frameAt = { x: to.left - from.left, y: to.top - from.top, w: to.width, h: to.height };
  // A short card squeezes its drawing, which then sits in the middle of its box.
  const squeeze = Math.min(small.width / 310, small.height / 118);
  const k1 = squeeze / S;
  const [ox, oy] = [small.left + (small.width - 310 * squeeze) / 2 - from.left - origin[0] * k1, small.top + (small.height - 118 * squeeze) / 2 - from.top - origin[1] * k1];

  /** Sets a style only when it changed, so a frame touches as little as it can. */
  const seen = new Map<Element, Record<string, string>>();
  const set = (node: HTMLElement | SVGElement, name: string, value: string) => {
    const was = seen.get(node) ?? {};
    if (was[name] === value) return;
    seen.set(node, { ...was, [name]: value });
    node.style.setProperty(name, value);
  };
  const fill = (node: Element, value: string) => {
    if (node.getAttribute('fill') !== value) node.setAttribute('fill', value);
  };

  function frame(t: number) {
    const m = inOut((t - M) / (E - M));
    const day = 1 - clamp((m - 0.05) / 0.85);
    // Night comes down from the top, and the ridge dims after it.
    const n = clamp(t / DARK);
    const fall = n * n * (3 - 2 * n);
    set(dusk, 'transform', `translateY(${(-100 + 100 * fall * day).toFixed(2)}%)`);
    set(starry, 'opacity', (clamp((t - DARK * 0.7) / 0.6) * (1 - clamp(m * 4))).toFixed(3));
    for (const dim of dims) set(dim, 'opacity', (0.52 * clamp((fall - 0.55) / 0.45) * day).toFixed(3));
    set(ridge, 'opacity', clamp(t / 0.4).toFixed(3));
    show.forEach((s, i) => {
      const age = t - s.at;
      const light = age < 0 ? 0 : s.light * Math.exp(-2.6 * age) * Math.min(1, age / 0.04);
      const value = light < 0.004 ? '0' : Math.min(1, light).toFixed(3);
      for (const node of [glows[i], rims[i]]) if (node) set(node, 'opacity', value);
    });
    dots.forEach((dot, i) => {
      const age = t - (stops[i] ?? 0);
      fill(dot, age < 0 ? 'var(--paper)' : m < 0.5 ? '#FFF6D0' : 'var(--ink)');
      const halo = halos[i];
      if (halo) set(halo, 'opacity', (age < 0 ? 0 : (0.75 + 0.25 * Math.exp(-5 * age)) * clamp(age / 0.08) * (1 - clamp(m * 2))).toFixed(3));
    });
    set(flag, 'opacity', (clamp(t / 0.4) * (1 - clamp(m / 0.3))).toFixed(3));
    // The flag's pole is ink by day and paper by night.
    set(flag, '--pole', `color-mix(in srgb, #FCFCF9 ${Math.round(clamp((fall - 0.3) / 0.4) * 100)}%, #2A2A27)`);
    // The words rise into the light of the first big burst, and go before the page shrinks.
    const x = t - L;
    set(shout, 'opacity', (x < 0 ? 0 : outCubic(x / 0.3) * (1 - clamp((t - M + 0.3) / 0.3))).toFixed(3));
    set(shout, 'transform', `scale(${lerp(0.94, 1, outCubic(x / 0.35)).toFixed(4)})`);
    if (m === 0) set(box, 'background-color', fall >= 1 ? 'var(--ink)' : '');
    else {
      const k = k1 ** m;
      const [px, py] = [W / 2, base];
      const [sx, sy] = [lerp(px, px * k1 + ox, m), lerp(py, py * k1 + oy, m)];
      const [left, up] = [frameAt.x * m, frameAt.y * m];
      const style = { left: `${left}px`, top: `${up}px`, width: `${lerp(W, frameAt.w, m)}px`, height: `${lerp(H, frameAt.h, m)}px`, 'border-radius': `${24 * m}px`, '--edge': clamp((m - 0.1) / 0.5).toFixed(3), 'background-color': `color-mix(in srgb, #FCFCF9 ${(m * 100).toFixed(0)}%, var(--paper))` };
      for (const [name, value] of Object.entries(style)) set(box, name, value);
      set(cam, 'transform', `translate(${-left}px, ${-up}px)`);
      set(ridge, 'transform', `translate(${sx - px * k}px, ${sy - py * k}px) scale(${k})`);
      const off = (1 - clamp(m / 0.25)).toFixed(3);
      for (const node of [soil, tail, strands]) set(node, 'opacity', off);
      set(ground, 'opacity', clamp((m - 0.4) / 0.4).toFixed(3));
    }
    wipe();
    if (t < M) draw(show, t, ridgeTop + 30);
  }
  return { frame, remove: () => stage.remove() };
}
