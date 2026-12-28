import { describe, expect, it } from 'vitest';
import { sectionFace, sectionTune, wholeTune } from '../../src/cards/section';
import { onceHeard, playTune, ridgeNotes } from '../../src/cards/tune';
import type { CardTune } from '../../src/cards/tune';
import type { NoteOptions, Sound } from '../../src/core/controller';
import { SECTION_1 } from '../../src/courses/theory';
import { createFakeClock } from '../../src/dev/clocks';

const STYLE = { over: 0.3, least: 0.9, tail: 0.4 };
const TUNE: CardTune = { notes: [[60, 1], [62, 0.5], [64, 2]], beat: 0.5 };

function play(tune: CardTune, latency = 0, lasts = 10_000, ahead?: number) {
  const clock = createFakeClock(0);
  const notes: { midi: number; options: NoteOptions }[] = [];
  const lit: [number, number][] = [];
  let ended = -1;
  const sound = { latency: () => latency, now: () => 5, ...(ahead === undefined ? {} : { ahead }), note: (midi: number, options: NoteOptions) => void notes.push({ midi, options }) } as unknown as Sound;
  playTune(tune, { ...STYLE, sound, later: (seconds, run) => void clock.after(seconds * 1000, run), stop: (i) => void lit.push([i, Math.round(clock.elapsed())]), end: () => (ended = Math.round(clock.elapsed())) });
  clock.advance(lasts);
  return { notes, lit, ended };
}

describe("a card's tune", () => {
  it('plays each note after the beats before it, lights each stop as it is heard, and is over after the last one', () => {
    const { notes, lit, ended } = play(TUNE);
    expect(notes.map(({ midi, options }) => [midi, options.when])).toEqual([[60, 0], [62, 0.5], [64, 0.75]]);
    expect(notes.map(({ options }) => options.length)).toEqual([0.9, 0.9, 1.3]);
    expect(lit).toEqual([[0, 0], [1, 500], [2, 750]]);
    expect(ended).toBe(2150);
  });

  it('is asked for ahead where the sound says so: every note counted from that one moment, and the lights and the end as much later', () => {
    const tune: CardTune = { ...TUNE, chords: [{ beat: 0, notes: [48] }] };
    const { notes, lit, ended } = play(tune, 0.2, 10_000, 0.1);
    expect(notes).toHaveLength(4);
    for (const { options } of notes) expect(options.from).toBeCloseTo(5.1, 10);
    expect(notes.map(({ options }) => options.when)).toEqual([0, 0.5, 0.75, 0]);
    expect(lit).toEqual([[0, 300], [1, 800], [2, 1050]]);
    expect(ended).toBe(2450);
    // With nothing ahead no note names a moment, so each counts from when it plays.
    for (const { options } of play(tune).notes) expect('from' in options).toBe(false);
    // An arrangement is counted from the same moment ahead.
    const arranged = [{ midi: 60, start: 0, length: 1, level: 0.3, stop: 0 }];
    const ahead = play({ ...TUNE, arranged }, 0, 10_000, 0.1);
    expect(ahead.notes[0]?.options.from).toBeCloseTo(5.1, 10);
    expect(ahead.lit).toEqual([[0, 100]]);
  });

  it('lights its stops late by as much as the speaker is', () => {
    expect(play(TUNE, 0.2).lit).toEqual([[0, 200], [1, 700], [2, 950]]);
  });

  it('has its chords under it, quieter, each rolled from the bottom and held to the next', () => {
    const slow: CardTune = { notes: [[60, 3], [62, 1], [64, 3]], beat: 0.5, chords: [{ beat: 0, notes: [48, 52] }, { beat: 3, notes: [53] }] };
    const { notes } = play(slow);
    const chords = notes.slice(3).map(({ midi, options }) => [midi, options.when, options.length]);
    expect(chords.map(([midi, when]) => [midi, when])).toEqual([[48, 0], [52, 0.02], [53, 1.5]]);
    // Each is held for its own time and six tenths of a second into the next.
    expect(chords.map(([, , length]) => Number(length).toFixed(2))).toEqual(['2.10', '2.10', '2.60']);
    for (const { options } of notes.slice(3)) expect(options.level ?? 0).toBeLessThan(0.1);
  });

  it('lets a quick chord ring into the next by no more than half its own time', () => {
    const { notes } = play({ ...TUNE, chords: [{ beat: 0, notes: [48, 52] }, { beat: 1.5, notes: [53] }] });
    expect(notes.slice(3).map(({ options }) => Number(options.length).toFixed(3))).toEqual(['1.125', '1.125', '1.500']);
    // A change every four tenths of a second: each chord is let go 0.08 s after the next one starts.
    const quick = play({ notes: [[64, 1], [62, 1], [60, 2]], beat: 0.4, chords: [{ beat: 0, notes: [48] }, { beat: 1, notes: [55] }, { beat: 2, notes: [48] }] });
    expect(quick.notes.slice(3).map(({ options }) => Number(options.length).toFixed(2))).toEqual(['0.60', '0.60', '1.20']);
  });

  it("leaves section 1's chords as long as they were", () => {
    const { notes } = play(wholeTune(SECTION_1));
    const chords = notes.filter(({ options }) => (options.level ?? 1) < 0.1);
    expect([...new Set(chords.map(({ options }) => Number(options.length).toFixed(2)))]).toEqual(['2.40', '1.80']);
  });
});

describe('a tune with a note that is no stop of its ridge', () => {
  const tune: CardTune = { ...TUNE, stops: [0, 2] };

  it('plays every note, and lights a stop only for the notes that are one, by its place on the ridge', () => {
    const { notes, lit } = play(tune);
    expect(notes.map(({ midi, options }) => [midi, options.when])).toEqual([[60, 0], [62, 0.5], [64, 0.75]]);
    expect(lit).toEqual([[0, 0], [1, 750]]);
  });

  it('draws its stops and no other note', () => {
    expect(ridgeNotes(tune)).toEqual([60, 64]);
    expect(ridgeNotes(TUNE)).toEqual([60, 62, 64]);
  });

  it('lights the same stops when it is arranged, where each note names the note of the tune it is', () => {
    const arranged = [{ midi: 60, start: 0, length: 1, level: 0.3, stop: 0 }, { midi: 62, start: 1, length: 1, level: 0.3, stop: 1 }, { midi: 64, start: 2, length: 1, level: 0.3, stop: 2 }];
    expect(play({ ...tune, arranged }).lit).toEqual([[0, 0], [1, 2000]]);
  });
});

describe('an arrangement', () => {
  it('plays its own notes at its own times, in place of the tune, all counted from one moment', () => {
    const arranged = [{ midi: 48, start: 0, length: 3, level: 0.1 }, { midi: 60, start: 0.13, length: 1, level: 0.3, stop: 0 }, { midi: 62, start: 1.41, length: 2.2, level: 0.18, stop: 1 }];
    const { notes, lit, ended } = play({ ...TUNE, chords: [{ beat: 0, notes: [48] }], arranged }, 0.2);
    expect(notes).toEqual(arranged.map(({ midi, start, length, level }) => ({ midi, options: { when: start, length, level, shape: 'ring', from: 5 } })));
    expect(lit).toEqual([[0, 330], [1, 1610]]);
    // A note with a fade of its own is held for all of its length.
    expect(play({ ...TUNE, arranged: [{ midi: 60, start: 0, length: 1, level: 0.2, release: 0.5 }] }, 0).notes[0]?.options.shape).toEqual({ release: 0.5, at: 1 });
    // Over once the last note has rung, however early it began.
    expect(ended).toBe(Math.round((0.2 + 1.41 + 2.2 + STYLE.tail) * 1000));
  });
});

describe("section 1's tune", () => {
  it('is the ridge of the section, in its own rhythm, with a chord for each bar and none past its end', () => {
    const { title, notes, chords, beat } = sectionTune(SECTION_1);
    expect(title).toBe('Amazing Grace');
    expect(notes.map(([midi]) => midi)).toEqual([67, 72, 76, 72, 76, 74, 72, 69, 67]);
    expect(notes.map(([, beats]) => beats)).toEqual([1, 2, 0.5, 0.5, 2, 1, 2, 1, 2]);
    expect(chords?.map(({ beat: on }) => on)).toEqual([1, 4, 7, 10]);
    expect(beat).toBe(0.6);
    expect(SECTION_1.card.names).toContain(title);
  });
});

describe('the tune of a section with fewer lessons than its tune has notes', () => {
  const section = SECTION_1;
  /** The same section with a stop on every note. */
  const { ridge: picked, ...every } = SECTION_1;

  it('plays all nine notes on its card and draws the eight that are stops', () => {
    const tune = sectionTune(section);
    expect(picked).toEqual([0, 1, 2, 4, 5, 6, 7, 8]);
    expect(tune.notes).toEqual(sectionTune(every).notes);
    expect(tune.notes).toHaveLength(9);
    expect(ridgeNotes(tune)).toEqual([67, 72, 76, 76, 74, 72, 69, 67]);
    expect(play(tune).lit.map(([stop]) => stop)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('lights the same eight when the mastered card plays its arrangement, the close on the last', () => {
    const lit = play(sectionFace(section, true), 0, 20_000).lit.map(([stop]) => stop);
    expect(lit).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 7]);
  });

  it('keeps every note where a question puts a word under each', () => {
    expect(wholeTune(section)).toEqual(sectionTune(every));
    expect(sectionTune(every).stops).toBeUndefined();
  });
});

describe('a tune asked for before sound has started', () => {
  const wait = (startsAt: number) => {
    const clock = createFakeClock(0);
    let began = -1;
    const sound = { wake: () => {}, get awake() { return clock.elapsed() >= startsAt; }, now: () => (clock.elapsed() >= startsAt ? 1 : 0) } as unknown as Sound;
    onceHeard({ sound, clock, later: (seconds, run) => void clock.after(seconds * 1000, run) }, () => (began = clock.elapsed()));
    clock.advance(5000);
    return began;
  };

  it('starts at once if it can be heard, waits if not, and goes on without it after a second and a half', () => {
    expect(wait(0)).toBe(0);
    expect(wait(400)).toBeGreaterThanOrEqual(400);
    expect(wait(400)).toBeLessThan(440);
    expect(wait(Infinity)).toBeGreaterThanOrEqual(1500);
    expect(wait(Infinity)).toBeLessThan(1540);
  });
});
