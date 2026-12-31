import { describe, expect, it } from 'vitest';
import { markTake, timingWords } from '../../src/engine/timing';

const notes = (...keys: number[]) => keys.map((midi, i) => ({ midi, at: i * 500 }));

function delayed(...delays: number[]) {
  const want = delays.map((_, i) => ({ midi: 60 + i, at: i * 500 }));
  return markTake(want, want.map(({ midi, at }, i) => ({ midi, at: at + (delays[i] ?? 0) })));
}

describe('a take played with a beat', () => {
  it('keeps the longest sequence of right keys even with a large delay', () => {
    const want = notes(60, 62, 64, 65);
    const taps = notes(60, 61, 62, 65).map(({ midi, at }) => ({ midi, at: at + 1200 }));
    const take = markTake(want, taps);
    expect(take.notes.map((note) => note.tap)).toEqual([taps[0], taps[2], null, taps[3]]);
    expect(take.notes[2]).toEqual({ tap: null, right: false, late: null, adjusted: null });
    expect(take.extras).toEqual([taps[1]]);
    expect(take.steady).toBe(1200);
    expect(take.notes.map((note) => note.adjusted)).toEqual([0, 500, null, 0]);
  });

  it('breaks ties by the total distance in time and keeps repeated keys apart', () => {
    const taps = [{ midi: 60, at: -40 }, { midi: 60, at: 5 }, { midi: 60, at: 530 }];
    const take = markTake(notes(60, 60), taps);
    expect(take.notes.map((note) => note.tap)).toEqual(taps.slice(1));
    expect(take.extras).toEqual(taps.slice(0, 1));
    expect(take.steady).toBe(17.5);
    expect(markTake(notes(60, 60), taps.slice(2)).notes.map((note) => note.tap)).toEqual([null, taps[2]]);
  });

  it('puts a wrong key into a gap of one, with its timing, and leaves longer gaps alone', () => {
    const take = markTake(notes(60, 62, 64), notes(60, 63, 64));
    expect(take.notes[1]).toEqual({ right: false, tap: { midi: 63, at: 500 }, late: 0, adjusted: 0 });
    expect(take.extras).toEqual([]);
    expect(timingWords(take)).toBe('Steady all the way.');
    expect(markTake(notes(60, 62), notes(61, 63)).extras).toEqual(notes(61, 63));
    expect(markTake([], notes(60))).toEqual({ notes: [], extras: notes(60), steady: 0 });
    expect(timingWords(markTake(notes(60, 62), []))).toBe('');
  });

  it('gives a note no key that came nowhere near it', () => {
    // The first line of the lesson, a beat to 500 ms: a key on the first beat is the sixth beat's F by order alone.
    const want = [[64, 0], [67, 1], [72, 2], [69, 4], [69, 5], [67, 5.5], [65, 6], [67, 8], [65, 9], [62, 10], [60, 12]].map(([midi = 0, beat = 0]) => ({ midi, at: beat * 500 }));
    const taps = [{ midi: 65, at: 66 }, { midi: 74, at: 890 }, { midi: 67, at: 2533 }, { midi: 65, at: 2879 }, { midi: 69, at: 4050 }, { midi: 64, at: 4500 }];
    expect(markTake(want, taps).notes.map(({ right }) => right).lastIndexOf(true)).toBe(8);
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
    expect(timingWords(markTake(want, [{ midi: 60, at: 0 }, { midi: 64, at: 1000 }, { midi: 65, at: 1700 }]))).toBe('Note 4 came late.');
  });

  it('calls out a change of speed across at least five notes', () => {
    expect(timingWords(delayed(100, 40, -20, -80, -140))).toBe('You sped up.');
    expect(timingWords(delayed(-30, 35, 120, 170, 280))).toBe('You slowed down.');
    expect(timingWords(delayed(0, 5, 10, 15, 20))).toBe('Steady all the way.');
    expect(timingWords(delayed(0, 10, 25, 150))).toBe('Note 4 came late.');
  });
});
