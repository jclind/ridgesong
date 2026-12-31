import { describe, expect, it } from 'vitest';
import { landmarkLines, checkReading, isReadingKind, lineMiss, READING_KINDS, readingById, readingFamily, readingMembers, readingQuestion, readingWords } from '../../src/engine/reading';
import { scoreFrom } from '../../src/engine/score';
import type { Score } from '../../src/engine/score';

function line(text: string): Score {
  const score = scoreFrom(('treble:C:' + text).split(':'));
  if (!score) throw new Error('Expected a score.');
  return score;
}

const score = line('4-4:C4q.D4q.E4h_D4w');
const chords = line('4-4:C4q.D4q.E4h_D4w:C-1.Dm-3_G7');
const a = line('free:C4q.D4q.E4q');
const b = line('free:C4q.E4q.F4q');
const c = line('free:C4q.D4q.G4q');

describe('questions rebuilt from their IDs', () => {
  it('uses the prompts, versions, order of parts and answers the learner sees', () => {
    const cases = [
      [readingQuestion({ kind: 'readNote', note: 'G4' }), 'v1:readNote:treble:G4', 'Which note is this?', 'G'],
      [readingQuestion({ kind: 'playNote', note: 'G4' }), 'v1:playNote:treble:G4', 'Play this note', [67]],
      [readingQuestion({ kind: 'playLine', score: chords }), 'v1:playLine:treble:C:4-4:C4q.D4q.E4h_D4w:C-1.Dm-3_G7', 'Play this line', [60, 62, 64, 62]],
      [readingQuestion({ kind: 'playInTime', bpm: 72, score: chords }), 'v1:playInTime:72:treble:C:4-4:C4q.D4q.E4h_D4w:C-1.Dm-3_G7', 'Play it in time', [60, 62, 64, 62]],
      [readingQuestion({ kind: 'markRhythm', score }), 'v1:markRhythm:treble:C:4-4:C4q.D4q.E4h_D4w', 'Tap the beats where a note starts', ['1', '2', '3', '5']],
      [readingQuestion({ kind: 'whichLine', scores: [a, b, c], plays: 1 }), 'v1:whichLine:treble:C:free:C4q.D4q.E4q:C4q.E4q.F4q:C4q.D4q.G4q:1', 'Which line do you hear?', 'B'],
    ] as const;
    expect(cases.map(([q]) => q.kind)).toEqual(READING_KINDS);
    expect(isReadingKind('hearNote')).toBe(false);
    for (const [question, id, prompt, answer] of cases) {
      expect(isReadingKind(question.kind)).toBe(true);
      expect(question).toMatchObject({ id, prompt, answer, key: 'C' });
      expect(readingById(id)).toEqual(question);
      expect(JSON.parse(JSON.stringify(question))).toEqual(question);
      expect(checkReading(question, answer)).toBe(true);
      expect(checkReading(question, 'wrong')).toBe(false);
      expect(checkReading(question, [])).toBe(false);
      expect(readingById(id + ':more')).toBeNull();
      expect(readingById(id.replace('v1:', 'v2:'))).toBeNull();
    }
  });

  it('rejects bad and noncanonical ID shapes without throwing', () => {
    for (const text of [
      '', 'v1', 'what', 'v1:hearNote:C:1', 'v1:readNote', 'v1:playNote:treble', 'v1:readNote:bass:G4',
      'v1:readNote:treble:B3', 'v1:playNote:treble:A5', 'v1:readNote:treble:F#4', 'v1:playNote:treble:Gb4',
      'v1:playLine:treble:C:free:', 'v1:playLine:treble:C:4-4:G4w:C-1', 'v1:playLine:treble:C:4-4:G4wt',
      'v1:playInTime:treble:C:4-4:C4w', 'v1:playInTime:72:treble:C:free:C4q', 'v1:markRhythm:treble:C:free:C4q',
      'v1:markRhythm:treble:C:4-4:C4e.D4e.E4hd', 'v1:markRhythm:treble:C:4-4:G4w:C',
      ...['39', '121', '72.5', '072', '4e1', 'NaN'].map((bpm) => `v1:playInTime:${bpm}:treble:C:4-4:C4w`),
      ...['C4q:D4q:1', 'C4q:D4q:F4q', 'C4q:D4q:D4q:0', 'C4q:C#4q:Db4q:1', 'C4q:D4q:F4h:1', 'C4q:D4q:F4q:3', 'C4q:D4q:F4q:01', 'C4q:D4q:F4q:A', 'C4q:D4q:rq:2'].map((parts) => 'v1:whichLine:treble:C:free:' + parts),
    ]) expect(readingById(text), text).toBeNull();
    for (const bpm of [40, 120]) expect(readingById(`v1:playInTime:${bpm}:treble:C:4-4:C4w`)).toBeTruthy();
  });

  it('checks hand-written specs too', () => {
    const empty = readingQuestion({ kind: 'playLine', score: { ...score, chords: [[], []] } });
    expect(readingById(empty.id)).toEqual(empty);
    expect(() => readingQuestion({ kind: 'playNote', note: 'C#4' })).toThrow();
    expect(() => readingQuestion({ kind: 'playLine', score: { ...a, bars: [[{ pitch: null, midi: 60, beats: 1 }]] } })).toThrow();
    expect(() => readingQuestion({ kind: 'markRhythm', score: chords })).toThrow();
    expect(() => readingQuestion({ kind: 'playInTime', score, bpm: 70.1 })).toThrow();
    expect(() => readingQuestion({ kind: 'whichLine', scores: [a, b, { ...c, key: 'F' }], plays: 2 })).toThrow();
    expect(() => readingQuestion({ kind: 'whichLine', scores: [score, chords, score], plays: 0 })).toThrow();
  });

  it('counts the exact keys in order, with repeats and without rests', () => {
    const played = readingQuestion({ kind: 'playLine', score: line('4-4:C4q.rq.C4q.D4q') });
    expect(played.answer).toEqual([60, 60, 62]);
    for (const given of [[72, 60, 62], [60, 62], [60, 62, 60], [60, 60, '62'], [60, 60, 62, 62]]) expect(checkReading(played, given)).toBe(false);
    const rhythm = readingQuestion({ kind: 'markRhythm', score: played.score });
    expect(checkReading(rhythm, ['4', '1', '3'])).toBe(true);
    expect(checkReading(rhythm, ['4', '4', '1'])).toBe(false);
    expect(checkReading(rhythm, [1, 3, 4])).toBe(false);
    expect(checkReading(readingQuestion({ kind: 'playNote', note: 'C4' }), [72])).toBe(false);
  });
});

describe('review', () => {
  it('reviews a single note by itself and leaves other families alone', () => {
    for (const kind of ['readNote', 'playNote'] as const) expect(readingFamily(readingQuestion({ kind, note: 'C4' }))).toBeNull();
    for (const family of ['line:step', 'time:skip:even:more', 'line:run:mixed', 'which:beats', 'rhythm:step', 'hear:1']) expect(readingMembers(family)).toBeNull();
    expect(readingFamily(readingQuestion({ kind: 'whichLine', scores: [a, b, c], plays: 1 }))).toBe('which:line');
    expect(readingFamily(readingQuestion({ kind: 'playInTime', score, bpm: 72 }))).toBe('time:step:mixed');
  });

  it('keeps lines of middle C and G alone in a family of their own, which comes back as another of them', () => {
    const hop = landmarkLines().map((score) => readingQuestion({ kind: 'playLine', score }));
    expect(hop).toHaveLength(6);
    for (const question of hop) expect(readingFamily(question)).toBe('line:landmarks');
    expect(readingMembers('line:landmarks')?.map(({ id }) => id)).toEqual(hop.map(({ id }) => id));
  });

  it('builds each family once, in range, with different questions that belong to it, and one bar where the notes are all alike', () => {
    const families = ['rhythm:beats', 'which:line'];
    for (const move of ['step', 'skip', 'leap']) {
      for (const kind of ['line', 'time']) for (const rhythm of ['even', 'mixed']) families.push([kind, move, rhythm].join(':'));
    }
    for (const family of families) {
      const members = readingMembers(family);
      if (!members) throw new Error(family);
      expect(readingMembers(family)).toBe(members);
      expect(new Set(members.map(({ id }) => id)).size).toBe(members.length);
      // Four notes by step have only a dozen lines that turn and aren't all one note.
      expect(members.length, family).toBeGreaterThanOrEqual(family.includes('step:even') ? 12 : 30);
      for (const question of members) {
        expect(readingFamily(question)).toBe(family);
        expect(question.key).toBe('C');
        if (family.endsWith(':even') && 'score' in question) expect(question.score.bars).toHaveLength(1);
        const lines = 'score' in question ? [question.score] : 'scores' in question ? question.scores : [];
        expect(lines.flatMap((line) => line.bars.flat()).every(({ midi, beats }) => midi !== null && midi >= 60 && midi <= 67 && [1, 2, 4].includes(beats))).toBe(true);
      }
    }
  });
});

describe('the answer sheet', () => {
  it('gives one fact for every line and space', () => {
    const facts = ['short line of its own', 'hangs under', 'on the bottom line', 'bottom space', 'clef curls', 'second space', 'middle line', 'third space', 'fourth line', 'top space', 'top line', 'on top of the staff'];
    'CDEFGABCDEFG'.split('').forEach((letter, i) => {
      const words = readingWords(readingQuestion({ kind: 'playNote', note: letter + (i < 7 ? '4' : '5') }));
      expect(words.right).toContain(facts[i]);
      expect(words.wrong.startsWith(`It's ${letter}. `)).toBe(true);
    });
    expect(readingWords(readingQuestion({ kind: 'readNote', note: 'G4' }))).toEqual({ right: 'The clef curls around G.', wrong: "It's G. The clef curls around its line." });
    expect(readingWords(readingQuestion({ kind: 'playNote', note: 'C4' }))).toEqual({ right: 'Middle C has a short line of its own, under the staff.', wrong: "It's C. Middle C has a short line of its own, under the staff." });
  });

  it('names the notes, beats or line', () => {
    expect(readingWords(readingQuestion({ kind: 'playLine', score }))).toEqual({ right: 'C, D, E, D.', wrong: 'It goes C, D, E, D.' });
    const beats = 'Bar 1: 1, 2, 3. Bar 2: 1.';
    expect(readingWords(readingQuestion({ kind: 'markRhythm', score }))).toEqual({ right: beats, wrong: beats });
    const which = "It's line B.";
    expect(readingWords(readingQuestion({ kind: 'whichLine', scores: [a, b, c], plays: 1 }))).toEqual({ right: which, wrong: which });
  });

  it('explains the first miss, including a missing note or the other octave', () => {
    const played = line('free:C4q.E4q.rq.E4q.F4q.E4q.G4q.C4q');
    expect(lineMiss(played, [62, 60])).toBe('It starts on C. You played D.');
    expect(lineMiss(played, [72])).toBe('It starts on C. You played the other C.');
    expect(lineMiss(played, [60, 64, 65])).toBe('It stays on E. You played F.');
    expect(lineMiss(played, [60, 64, 64, 67])).toBe('F is one step up from E. You played G.');
    expect(lineMiss(played, [60, 64, 64, 65, 64, 65])).toBe('G is a skip up from E. You played F.');
    expect(lineMiss(played, [60, 64, 64, 65, 64, 67])).toBe('C is a leap down from G.');
    expect(lineMiss(played, [60, null, 64])).toBe('E is a skip up from C.');
  });
});
