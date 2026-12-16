import { describe, expect, it } from 'vitest';
import { cardRidge } from '../../src/cards/ridge';

const NOTES = [60, 64, 67, 64];
const inked = (drawn: string) => drawn.match(/<circle[^>]*fill="var\(--ink\)"/g)?.length ?? 0;
const butter = (drawn: string) => Number(/<svg width="([\d.]+)"/.exec(drawn)?.[1] ?? 0);

describe("a tune's small ridge", () => {
  it('is all ink and butter for a tune the learner has', () => {
    const drawn = cardRidge(NOTES);
    expect([inked(drawn), butter(drawn)]).toEqual([4, 310]);
  });

  it('is inked as far as the lessons that are done, with butter to the last of them', () => {
    expect([inked(cardRidge(NOTES, { state: 0 })), butter(cardRidge(NOTES, { state: 0 }))]).toEqual([0, 0]);
    const half = cardRidge(NOTES, { state: 2 });
    expect(inked(half)).toBe(2);
    expect(butter(half)).toBe(Number(/data-i="1" cx="([\d.]+)"/.exec(half)?.[1]));
  });

  it('is a dashed line with no stops and no butter for a tune still to come', () => {
    const drawn = cardRidge(NOTES, { state: 'locked' });
    expect(drawn).toContain('stroke-dasharray');
    expect(drawn).not.toContain('<circle');
    expect(butter(drawn)).toBe(0);
  });

  it('stays inside its card at every size, and says its label or is hidden', () => {
    for (const [width, height, radius] of [[310, 118, 4], [50, 30, 0], [270, 52, 3]] as const) {
      const ys = [...cardRidge(NOTES, { width, height, radius: radius || 1 }).matchAll(/cy="([\d.]+)"/g)].map((match) => Number(match[1]));
      expect(Math.min(...ys)).toBeGreaterThan(0);
      expect(Math.max(...ys)).toBeLessThan(height);
    }
    expect(cardRidge(NOTES)).toContain('aria-hidden="true"');
    expect(cardRidge(NOTES, { label: 'A "ridge"' })).toContain('role="img" aria-label="A &quot;ridge&quot;"');
  });
});

describe('the ridge on a card whose tune has a note that is no stop', () => {
  it('has a stop for each lesson of the section, as home has, and no other', async () => {
    const { cardFace } = await import('../../src/cards/face');
    const { sectionFace } = await import('../../src/cards/section');
    const { SECTION_1 } = await import('../../src/courses/theory');
    const count = (markup: string) => markup.match(/class="st"/g)?.length;
    expect(SECTION_1.tune.stops).toHaveLength(9);
    expect(count(cardFace(sectionFace(SECTION_1, false)))).toBe(SECTION_1.lessons.length);
    expect(count(cardFace(sectionFace(SECTION_1, true)))).toBe(SECTION_1.lessons.length);
    // A section that picks no notes has a stop on each.
    const { ridge: picked, ...every } = SECTION_1;
    expect(picked).toHaveLength(8);
    expect(count(cardFace(sectionFace(every, false)))).toBe(9);
  });
});
