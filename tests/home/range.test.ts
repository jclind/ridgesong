import { describe, expect, it } from 'vitest';
import { THEORY } from '../../src/courses/theory';
import { withStandIn } from '../../src/courses/theory/stand-in';
import type { NextUp } from '../../src/lesson/next';
import { SKIES, peaksOf, piecesOf, rangeDrawing, skyAt } from '../../src/home/range';
import { LEFT, RIGHT, curves, stopPoints, tenth } from '../../src/home/ridge';

const course = withStandIn(THEORY);
const at = (i: number): NextUp => {
  const section = course.sections[i];
  const lesson = section?.lessons[0];
  if (!section || !lesson) throw new Error(`no section ${i}`);
  return { section, done: new Set(), stop: 0, lesson, number: 1, waitingFor: null, partway: false, route: { name: 'lesson' } };
};
const peaks = peaksOf(course, at(1));
const pieces = piecesOf(peaks.map(({ notes }) => notes));
const drawings = rangeDrawing(peaks, false).split('<svg').slice(1);

describe('the range', () => {
  it('has every section of the course in order, those before the learner done and those after to come', () => {
    expect(peaks).toHaveLength(course.sections.length + course.planned.length);
    expect(peaks.map(({ kind }) => kind)).toEqual(['done', 'here', ...Array<string>(10).fill('ahead')]);
    expect(peaks.map(({ key }) => key)).toEqual([...course.sections, ...course.planned].map(({ key }) => key));
  });

  it('names a tune once its section is done and never before', () => {
    expect(peaks[0]?.title).toBe('Amazing Grace');
    const first = peaksOf(course, at(0));
    expect(JSON.stringify(first)).not.toContain(course.sections[0]?.tune.title);
    expect(first.slice(1).map(({ title }) => title)).toEqual([...course.sections.slice(1), ...course.planned].map(({ teaches }) => teaches));
    expect(JSON.stringify(first)).not.toContain(course.sections[1]?.tune.title);
  });

  it('is one line: each piece ends where the next begins, and none doubles back', () => {
    pieces.forEach(({ line, from, to }, i) => {
      const next = pieces[i + 1];
      if (next) expect(to).toBeCloseTo(next.from + 540, 5);
      expect(from).toBeLessThan(-2);
      expect(to).toBeGreaterThan(392);
      const xs = [...line.matchAll(/([MHC])([^MHC]*)/g)].flatMap(([, letter, rest]) => (rest?.match(/-?[\d.]+/g) ?? []).map(Number).filter((_, n) => letter === 'H' || n % 2 === 0));
      expect(xs.every((x, n) => n === 0 || x >= (xs[n - 1] ?? 0)), `section ${i + 1}: ${xs.join(' ')}`).toBe(true);
    });
  });

  it('draws each ridge as it stands at rest, stop for stop', () => {
    pieces.forEach(({ line }, i) => {
      const own = curves([LEFT, ...stopPoints(peaks[i]?.notes ?? []), RIGHT]).slice(1, -1);
      for (const [, ...to] of own) expect(line).toContain(`C${to.flat().map(tenth).join(' ')}`);
    });
  });

  it('inks and fills what is done, and gives what is to come an outline alone, with no stops and no notes to hear', () => {
    expect(drawings).toHaveLength(12);
    expect(drawings[0]?.match(/data-m=/g)).toHaveLength(8);
    expect(drawings[0]).toContain('var(--butter)');
    for (const drawing of drawings.slice(2)) {
      expect(drawing).toContain('stroke-dasharray="3 6"');
      expect(drawing).not.toMatch(/data-m|class="stop"|butter/);
    }
    // The learner's own stops are drawn by its ridge and not twice.
    expect(drawings[1]).not.toMatch(/class="stop"/);
  });

  it("lets the butter past the learner's own ridge only once that section is finished", () => {
    const climbed = (over: boolean) => /id="climbed">(.+?)<\/clipPath>/.exec(rangeDrawing(peaks, over))?.[1] ?? '';
    expect(climbed(false).match(/<path/g)).toHaveLength(1);
    expect(climbed(true).match(/<path/g)).toHaveLength(2);
  });
});

describe('the sky', () => {
  it('has a color for every section, each its own', () => {
    expect(new Set(SKIES).size).toBe(SKIES.length);
    expect(SKIES.length).toBeGreaterThanOrEqual(peaks.length);
  });

  it('goes from one color to the next as the range goes by, and has one past either end', () => {
    const rgb = (color: string) => (color.match(/\d+/g) ?? []).map(Number);
    expect(skyAt(0)).toBe('rgb(211 229 240)');
    expect(skyAt(1)).toBe('rgb(209 231 232)');
    for (let along = -0.3; along < 11.3; along += 0.05) {
      const [a, b] = [rgb(skyAt(along)), rgb(skyAt(along + 0.05))];
      expect(a).toHaveLength(3);
      a.forEach((value, i) => expect(Math.abs(value - (b[i] ?? 0))).toBeLessThan(3));
    }
  });
});
