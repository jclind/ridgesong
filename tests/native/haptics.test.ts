import { describe, expect, it } from 'vitest';
import { PATTERNS, partsFor } from '../../src/native/haptics';

/** Every name a screen asks for, with the timing it passes. */
const ASKED = {
  key: {},
  opening: { at: 0.32 },
  tap: {},
  select: {},
  checkRight: {},
  checkWrong: {},
  guide: {},
  nudge: {},
  chord: {},
  fixed: {},
  noteLands: {},
  statCards: { at: [0.5, 0.9, 1.3] },
  homeRun: { from: 0.4, to: 1.1 },
  chipLit: { at: 0.48 },
  streak: { B: 0.55, D: 1.2, L: 1.95, week: 2.4, today: 3.05 },
} as const;

describe('the haptic patterns', () => {
  it('play something for every name they have', () => {
    for (const [name, timing] of Object.entries(ASKED)) expect(partsFor(name, timing).length, name).toBeGreaterThan(0);
  });

  it('stay inside what Core Haptics takes: strength and sharpness 0 to 1, curves forward in time', () => {
    for (const [name, timing] of Object.entries(ASKED)) {
      for (const part of partsFor(name, timing)) {
        for (const event of part.events) {
          expect(event.i, name).toBeGreaterThanOrEqual(0);
          expect(event.i, name).toBeLessThanOrEqual(1);
          expect(event.s, name).toBeGreaterThanOrEqual(0);
          expect(event.s, name).toBeLessThanOrEqual(1);
        }
        for (const curve of [part.curve ?? [], part.sharp ?? []]) for (let k = 1; k < curve.length; k++) expect(curve[k]?.[0], name).toBeGreaterThanOrEqual(curve[k - 1]?.[0] ?? 0);
      }
    }
  });

  it('play nothing for a name they do not have', () => {
    expect(partsFor('lanterns', {})).toEqual([]);
    expect(Object.keys(PATTERNS)).not.toContain('lanterns');
  });

  it('drop an event whose time is not a number, rather than send it', () => {
    expect(partsFor('statCards', { at: [Number.NaN] })).toEqual([]);
  });
});
