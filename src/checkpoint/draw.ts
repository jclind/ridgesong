/** What the checkpoint's two endings draw with: easings, a point along a ridge, home's flag, and a picture redrawn in place. */
import type { Point } from '../home/ridge';

export const clamp = (v: number, a = 0, b = 1): number => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
export const outCubic = (k: number): number => 1 - (1 - clamp(k)) ** 3;
export const inOut = (k: number): number => {
  const x = clamp(k);
  return x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2;
};
/** A number to a tenth, as markup. */
export const tenths = (n: number): number => Math.round(n * 10) / 10;

/**
 * A point on the line `smooth` draws through `[ends[0], ...stops, ends[1]]`. `s` counts
 * stops: 0 is the first and 1.5 is halfway from the second to the third.
 */
export function along(stops: readonly Point[], ends: readonly [Point, Point], s: number): Point {
  const all = [ends[0], ...stops, ends[1]];
  const i = Math.max(0, Math.min(stops.length - 2, Math.floor(s)));
  const k = s - i;
  const at = (n: number): Point => all[i + n] ?? [0, 0];
  const [a, b, c, d] = [at(0), at(1), at(2), at(3)];
  const part = (n: 0 | 1) => (1 - k) ** 3 * b[n] + 3 * (1 - k) ** 2 * k * (b[n] + (c[n] - a[n]) / 6) + 3 * (1 - k) * k * k * (c[n] - (d[n] - b[n]) / 6) + k ** 3 * c[n];
  return [part(0), part(1)];
}

/** Home's flag, standing on a point. `pole` is the color of its pole. */
export const flagAt = ([x, y]: Point, size = 1, pole = 'var(--ink)'): string =>
  `<g transform="translate(${tenths(x)} ${tenths(y)}) scale(${size})"><path d="M0 0V-34" stroke="${pole}" stroke-width="1.5"/><path d="M0 -34q10 -3 20 2q-2 6 0 12q-10 -5 -20 -2" fill="var(--butter)" stroke="var(--ink)" stroke-width="1.5" stroke-linejoin="round"/><circle r="8" fill="var(--butter)" stroke="var(--ink)" stroke-width="2"/></g>`;

/**
 * Redraws an SVG group from markup, keeping the nodes it has and setting only what
 * changed, so a picture can be drawn on every frame without being rebuilt.
 */
export function painter(group: SVGGElement): (markup: string) => void {
  const fresh = group.cloneNode(false) as SVGGElement;
  return (markup) => {
    fresh.innerHTML = markup;
    match(group, fresh);
  };
}
function match(el: Element, to: Element): void {
  const next = [...to.children];
  next.forEach((node, i) => {
    const old = el.children[i];
    if (!old) return el.append(node);
    if (old.nodeName !== node.nodeName) return old.replaceWith(node);
    for (const { name } of [...old.attributes]) if (!node.hasAttribute(name)) old.removeAttribute(name);
    for (const { name, value } of node.attributes) if (old.getAttribute(name) !== value) old.setAttribute(name, value);
    match(old, node);
  });
  while (el.children.length > next.length) el.lastElementChild?.remove();
}

/** A run of made-up numbers from 0 to 1 that comes out the same for the same seed. */
export function seeded(seed: number): () => number {
  let n = seed;
  return () => (n = (n * 16807) % 2147483647) / 2147483647;
}
