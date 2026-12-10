import { describe, expect, it } from 'vitest';
import { blurStage, turnAt, turnPlan } from '../../src/mastery/blur';
import { CUE_TIMES as TIMES } from '../../src/sound/cues';

const plan = turnPlan(TIMES.reveal);
const moments = Array.from({ length: 2801 }, (_, ms) => ms / 1000);

describe("the reveal's turn", () => {
  it('starts with the build and ends face front on the hit', () => {
    expect(turnAt(plan, TIMES.reveal.build)).toEqual({ angle: 0, speed: 0 });
    expect(turnAt(plan, TIMES.reveal.hit)).toEqual({ angle: 1800, speed: 0 });
    expect(turnAt(plan, TIMES.reveal.hit - 0.001).angle).toBeGreaterThan(1797);
  });

  it('only ever turns forward, with no jump, and is still turning hard as it lands', () => {
    let before = 0;
    for (const t of moments) {
      const { angle } = turnAt(plan, t);
      expect(angle).toBeGreaterThanOrEqual(before);
      expect(angle - before, `at ${t}`).toBeLessThan(2);
      before = angle;
    }
    expect(turnAt(plan, plan.peak).speed).toBeCloseTo(1800, 0);
    expect(turnAt(plan, plan.hit - 0.0001).speed).toBeCloseTo(1440, 0);
  });
});

describe("the reveal's confetti", () => {
  it('is the same forty bits every time', () => {
    const stage = blurStage('<b>card</b>');
    expect(stage.match(/--fall:/g)).toHaveLength(40);
    expect(blurStage('<b>card</b>')).toBe(stage);
    // None is thrown further sideways than a narrow phone has room for.
    for (const [, px] of stage.matchAll(/--bx:(-?\d+)px/g)) expect(Math.abs(Number(px))).toBeLessThanOrEqual(24);
  });
});
