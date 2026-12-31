import { describe, expect, it } from 'vitest';
import { THEORY } from '../../src/courses';
import { PLANNED } from '../../src/courses/theory/planned';

describe('the sections still to come', () => {
  it('are on no screen until they are written', () => {
    expect(THEORY.planned).toEqual([]);
  });

  it('run from the one after the last that is written to the twelfth', () => {
    expect(PLANNED.map(({ id }) => Number(id))).toEqual(PLANNED.map((_, i) => THEORY.sections.length + i + 1));
    expect(THEORY.sections.length + PLANNED.length).toBe(12);
  });

  it('each have a key of their own, a word on what they teach, and a shape a piano can play', () => {
    expect(new Set(PLANNED.map(({ key }) => key)).size).toBe(PLANNED.length);
    for (const { teaches, shape } of PLANNED) {
      expect(teaches).not.toBe('');
      expect(shape.length).toBeGreaterThan(6);
      for (const note of shape) expect(Number.isInteger(note) && note >= 55 && note <= 84).toBe(true);
    }
  });

  it("never name a tune in what a screen shows", () => {
    for (const { key, teaches } of PLANNED) expect(`${key} ${teaches}`).not.toMatch(/grace|fount|nettleton|largo|silent|through|auld|chariot|vision|slane|ages|elise|moses|gentlemen/i);
  });
});
