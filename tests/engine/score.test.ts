import { describe, expect, it } from 'vitest';
import { parseQuestionId, questionId } from '../../src/core/question-id';
import { MAJOR_KEYS } from '../../src/engine/keys';
import { writeLine } from '../../src/engine/lines';
import { nth } from '../../src/engine/nth';
import { seededRandom } from '../../src/engine/random';
import { LENGTHS, noteText, parseWritten, scoreFrom, scoreParts, staffPosition, writtenNotes } from '../../src/engine/score';

describe('a written line', () => {
  it('counts lines and spaces from middle C, whatever the key or accidental', () => {
    expect(['B3', 'C4', 'D4', 'F#4', 'G4', 'Gb4', 'C5'].map((text) => staffPosition(parseWritten(text)))).toEqual([-1, 0, 1, 3, 4, 4, 7]);
    expect(noteText(parseWritten('F#4'))).toBe('F#');
    expect(noteText(parseWritten('Bb4'))).toBe('Bb');
    expect(() => parseWritten('G#9')).toThrow();
  });

  it('carries rests, every length and chord changes, with a running place and time', () => {
    const parts = ['treble', 'G', '4-4', 'F#4qd.re.F4h_Bb4hd.rq_C5w', 'D7-1.G-3_x_Bbm'];
    const score = scoreFrom(parts);
    if (!score) throw new Error('Could not read a line.');
    expect(scoreParts(score)).toEqual(parts);
    expect(score.chords).toEqual([[{ beat: 1, name: 'D7' }, { beat: 3, name: 'G' }], [], [{ beat: 1, name: 'Bbm' }]]);
    expect(writtenNotes(score).map(({ midi, beats, bar, beat, start, place }) => [midi, beats, bar, beat, start, place])).toEqual([
      [66, 1.5, 0, 1, 0, 0], [null, 0.5, 0, 2.5, 1.5, 1], [65, 2, 0, 3, 2, 2],
      [70, 3, 1, 1, 4, 3], [null, 1, 1, 4, 7, 4], [72, 4, 2, 1, 8, 5],
    ]);
    expect(scoreFrom(['treble', 'C', '3-4', 'C4hd', 'F#m-2'])).toBeTruthy();
    expect(scoreFrom(['treble', 'C', 'free', 'B#3q.Cb4q'])?.bars.flat().map(({ midi }) => midi)).toEqual([60, 59]);
  });

  it('round trips 500 seeds through actual ID parts', () => {
    for (let i = 0; i < 500; i++) {
      const score = writeLine({
        key: nth(MAJOR_KEYS, i % MAJOR_KEYS.length), meter: i % 2 ? '4-4' : '3-4', low: 'C4', high: 'G5',
        bars: 2, lengths: ['e', 'q', 'qd', 'h', 'hd', 'w'], moves: [0, 1, 2, 3],
      }, seededRandom(String(i)));
      const parts = scoreParts(score);
      expect(parseQuestionId(questionId('playLine', ...parts))?.parts).toEqual(parts);
      expect(scoreFrom(parts)).toEqual(score);
    }
  });

  it('rejects ties, bad pitches, lengths and bars, and any second spelling of the same changes', () => {
    expect(LENGTHS).toEqual({ w: 4, hd: 3, h: 2, qd: 1.5, q: 1, e: 0.5 });
    for (const text of [
      '', 'treble:C:4-4', 'bass:C:4-4:G4w', 'treble:Am:4-4:G4w', 'treble:C:6-8:G4w', 'treble:C:free:C4q_C4q',
      'treble:C:3-4:C4w', 'treble:C:4-4:C4w_D4h', 'treble:C:free:rq', 'treble:C:4-4:rw_rw',
      ...['', 'Cq', 'c4w', 'C44w', 'H4w', 'C4wt', 'C4w.', 'C4w_', 'C##4w', 'A9w', 'D4x', 'C4h..D4h', 'C4w.rq'].map((notes) => 'treble:C:4-4:' + notes),
      ...['x', 'x_C', 'C-1', 'G-01.D-3', 'C-0', 'C-5', 'A.C', 'C-3.G-2', 'F-2.G-2', 'Dm7', 'F##', 'G-1.A-2.', 'C:x'].map((changes) => 'treble:C:4-4:C4w:' + changes),
    ]) expect(scoreFrom(text.split(':')), text).toBeNull();
  });
});
