import { describe, expect, it } from 'vitest';
import { markTake, timingWords } from '../../src/engine/timing';

const BEAT = 500;
const notes = (...keys: number[]) => keys.map((midi, i) => ({ midi, at: i * 500 }));

function delayed(...delays: number[]) {
  const want = delays.map((_, i) => ({ midi: 60 + i, at: i * 500 }));
  return markTake(want, want.map(({ midi, at }, i) => ({ midi, at: at + (delays[i] ?? 0) })), BEAT);
}

describe('a take played with a beat', () => {
  it('keeps every right key of a learner who is a long way behind', () => {
    const want = notes(60, 62, 64, 65);
    const taps = notes(60, 61, 64, 65).map(({ midi, at }) => ({ midi, at: at + 1200 }));
    const take = markTake(want, taps, BEAT);
    expect(take.notes.map((note) => note.tap)).toEqual(taps);
    expect(take.notes.map((note) => note.right)).toEqual([true, false, true, true]);
    expect(take.steady).toBe(1200);
    const gap = markTake(want, taps.filter((_, i) => i !== 1), BEAT);
    expect(gap.notes[1]).toEqual({ tap: null, right: false, late: null, adjusted: null });
    expect(gap.notes.map((note) => note.adjusted)).toEqual([0, null, 0, 0]);
  });

  it('gives a wrong key to the note whose moment it came at, and not to a later note it would be right for', () => {
    // C, then E where the D is, then F where the E is.
    const take = markTake(notes(60, 62, 64), notes(60, 64, 65), BEAT);
    expect(take.notes.map(({ tap, right }) => [tap?.midi, right])).toEqual([[60, true], [64, false], [65, false]]);
    expect(take.extras).toEqual([]);
  });

  it('counts a key put right at once, and the slip before it as one more', () => {
    const slip = { midi: 63, at: 480 };
    const take = markTake(notes(60, 62, 64), [{ midi: 60, at: 0 }, slip, { midi: 62, at: 690 }, { midi: 64, at: 1000 }], BEAT);
    expect(take.notes.every(({ right }) => right)).toBe(true);
    expect(take.extras).toEqual([slip]);
  });

  it('breaks ties by the total distance in time and keeps repeated keys apart', () => {
    const taps = [{ midi: 60, at: -40 }, { midi: 60, at: 5 }, { midi: 60, at: 530 }];
    const take = markTake(notes(60, 60), taps, BEAT);
    expect(take.notes.map((note) => note.tap)).toEqual(taps.slice(1));
    expect(take.extras).toEqual(taps.slice(0, 1));
    expect(take.steady).toBe(17.5);
    expect(markTake(notes(60, 60), taps.slice(2), BEAT).notes.map((note) => note.tap)).toEqual([null, taps[2]]);
  });

  it('puts a lone wrong key into a gap of one, however late, and says nothing of a line with no keys', () => {
    const take = markTake(notes(60, 62, 64), notes(60, 63, 64), BEAT);
    expect(take.notes[1]).toEqual({ right: false, tap: { midi: 63, at: 500 }, late: 0, adjusted: 0 });
    expect(take.extras).toEqual([]);
    expect(timingWords(take)).toBe('Steady all the way.');
    expect(markTake(notes(60, 62, 64), [{ midi: 60, at: 0 }, { midi: 63, at: 900 }, { midi: 64, at: 1100 }], BEAT).notes[1]?.tap?.midi).toBe(63);
    expect(markTake([], notes(60), BEAT)).toEqual({ notes: [], extras: notes(60), steady: 0 });
    expect(timingWords(markTake(notes(60, 62), [], BEAT))).toBe('');
  });

  it('gives a note no key that came nowhere near it', () => {
    // The first line of the lesson, a beat to 500 ms: a key on the first beat is the sixth beat's F by order alone.
    const want = [[64, 0], [67, 1], [72, 2], [69, 4], [69, 5], [67, 5.5], [65, 6], [67, 8], [65, 9], [62, 10], [60, 12]].map(([midi = 0, beat = 0]) => ({ midi, at: beat * 500 }));
    const taps = [{ midi: 65, at: 66 }, { midi: 74, at: 890 }, { midi: 67, at: 2533 }, { midi: 65, at: 2879 }, { midi: 69, at: 4050 }, { midi: 64, at: 4500 }];
    const take = markTake(want, taps, 500);
    expect(take.notes.flatMap(({ right }, i) => (right ? [i] : []))).toEqual([5, 6]);
    expect(take.notes.map(({ tap }) => tap?.midi ?? null)).toEqual([65, null, 74, null, null, 67, 65, 69, 64, null, null]);
    expect(take.extras).toEqual([]);
  });

  it('still counts a line played right a bar late, and a key in a longer gap only at a note\'s own moment', () => {
    const want = notes(60, 62, 64, 65);
    const late = want.map(({ midi, at }) => ({ midi, at: at + 2000 }));
    expect(markTake(want, late, 500).notes.every(({ right }) => right)).toBe(true);
    // Every key in order is right however late it was, and with one missing a key two bars late is not that note's.
    const slow = want.map(({ midi, at }) => ({ midi, at: at + 5000 }));
    expect(markTake(want, slow, 500).notes.every(({ right }) => right)).toBe(true);
    expect(markTake(want, slow.slice(1), 500).notes.some(({ right }) => right)).toBe(false);
    const take = markTake(want, [{ midi: 60, at: 0 }, { midi: 67, at: 1050 }, { midi: 65, at: 1500 }], 500);
    expect(take.notes.map(({ tap }) => tap?.midi ?? null)).toEqual([60, null, 67, 65]);
    const between = markTake(want, [{ midi: 60, at: 0 }, { midi: 67, at: 750 + 1 }, { midi: 65, at: 1500 }], 500);
    expect(between.notes.map(({ tap }) => tap?.midi ?? null)).toEqual([60, null, 67, 65]);
    expect(markTake(want, [{ midi: 60, at: 0 }, { midi: 67, at: 200 }, { midi: 65, at: 1500 }], 500).extras).toEqual([{ midi: 67, at: 200 }]);
  });

  it('takes out a steady delay, and only comments after three taps', () => {
    expect(timingWords(delayed(-240, 300))).toBe('');
    expect(timingWords(delayed(210, 300, 390))).toBe('Steady all the way.');
    expect(timingWords(delayed(-200, -200, -291))).toBe('You came in early on note 3.');
    expect(timingWords(delayed(5, 0, 1, 0, 200))).toBe('Note 5 came late.');
    expect(timingWords(delayed(0, 1, 2, 3, 200))).toBe('Note 5 came late.');
    const want = notes(60, 62, 64, 65);
    expect(timingWords(markTake(want, [{ midi: 60, at: 0 }, { midi: 64, at: 1000 }, { midi: 65, at: 1700 }], BEAT))).toBe('Note 4 came late.');
  });

  it('names the note where the beat was lost', () => {
    // A long first note cut short: it was on the beat, and what came after was early.
    expect(timingWords(delayed(0, -350, -350))).toBe('You came in early on note 2.');
    expect(timingWords(delayed(0, -500, -500))).toBe('You came in early on note 2.');
    // One that was late by itself, at the start and in the middle.
    expect(timingWords(delayed(200, 0, 0, 0))).toBe('Note 1 came late.');
    expect(timingWords(delayed(0, 0, 200, 0, 0))).toBe('Note 3 came late.');
    expect(timingWords(delayed(0, 0, 300, 300, 300))).toBe('Note 3 came late.');
  });

  it('calls out a change of speed across at least five notes', () => {
    expect(timingWords(delayed(100, 40, -20, -80, -140))).toBe('You sped up.');
    expect(timingWords(delayed(-30, 35, 120, 170, 280))).toBe('You slowed down.');
    expect(timingWords(delayed(0, 5, 10, 15, 20))).toBe('Steady all the way.');
    expect(timingWords(delayed(0, 10, 25, 150))).toBe('Note 4 came late.');
  });
});
