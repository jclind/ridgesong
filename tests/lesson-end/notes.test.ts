import { describe, expect, it } from 'vitest';
import { NOTES, NOTE_COUNT } from '../../src/lesson-end/notes';

const values = (name: string) => [...NOTES.matchAll(new RegExp(`--${name}:(-?[\\d.]+)`, 'g'))].map((match) => Number(match[1]));

describe("the notes round the streak's icon", () => {
  it('are seven, each one drawing, hidden from a screen reader', () => {
    expect(NOTE_COUNT).toBe(7);
    expect(NOTES.match(/<span class="n"/g)).toHaveLength(7);
    expect(NOTES.match(/<svg class="n93"/g)).toHaveLength(7);
    expect(NOTES.startsWith('<span class="notes93" aria-hidden="true">')).toBe(true);
  });

  it('are crossed by the shine from left to right: the order follows where each rests', () => {
    const [across, order] = [values('x1'), values('k')];
    expect([...order].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    const byOrder = order.map((_, k) => across[order.indexOf(k)] ?? NaN);
    expect(byOrder).toEqual([...across].sort((a, b) => a - b));
  });

  it('rest outside the icon, which is 150 px wide and 144 px tall, and no higher on a short screen', () => {
    const [x, y, xs, ys] = [values('x1'), values('y1'), values('xs'), values('ys')];
    for (let i = 0; i < NOTE_COUNT; i += 1) {
      expect(Math.abs(x[i] ?? 0) > 75 || Math.abs(y[i] ?? 0) > 72, `note ${i}`).toBe(true);
      expect(Math.abs(xs[i] ?? 0) > 75 || Math.abs(ys[i] ?? 0) > 72, `note ${i}, on a short screen`).toBe(true);
    }
    expect(Math.min(...ys)).toBeGreaterThan(Math.min(...y));
  });
});
