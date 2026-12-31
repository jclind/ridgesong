/**
 * A look ahead in the reading course: four bars with chord names over them, a rest, and
 * eighth notes, played with the beat while the chords sound underneath. No section teaches
 * them yet, so these are a sample to try and nothing about them is saved. The lines were
 * written for this.
 */
import { createQuestion, questionById } from '../engine';
import { askFor } from '../lesson/asks';
import type { Ask } from '../lesson/asks';
import { PICKED_LOOK } from '../lesson/asks';
import type { SampleLesson } from '../lesson';
import { scoreFrom } from '../engine/score';

const line = (bpm: number, notes: string, chords: string): Ask => {
  const score = scoreFrom(['treble', 'C', '4-4', notes, chords]);
  if (!score) throw new Error(`Not a line: ${notes}`);
  // A sample has no ID, so nothing about it is saved.
  return { ...askFor({ question: createQuestion({ kind: 'playInTime', score, bpm }), review: false }), id: null };
};

export const IN_TIME: SampleLesson = {
  asks: [
    line(66, 'E4q.G4q.C5h_A4q.A4e.G4e.F4h_G4q.F4q.D4q.rq_C4w', 'C_F_G_C'),
    line(72, 'G4q.E4q.E4q.rq_A4q.C5q.A4h_F4e.G4e.A4q.F4q.rq_D4q.E4q.D4h', 'C_Am_F_G'),
  ],
  look: PICKED_LOOK, again: true, report: false,
};

/** One question of each kind section 1 asks, the longest of its kind, each a sample of its own, for the check that every one of them fits every phone. */
const KINDS: Readonly<Record<string, string>> = {
  'read-note': 'v1:readNote:treble:C4',
  'play-note': 'v1:playNote:treble:C4',
  'play-line': 'v1:playLine:treble:C:4-4:E4q.D4q.C4q.D4q_E4q.E4q.E4q.E4q',
  'mark-rhythm': 'v1:markRhythm:treble:C:4-4:E4q.D4q.C4q.D4q_E4q.D4q.C4h',
  'which-line': 'v1:whichLine:treble:C:4-4:C4q.D4q.F4q.D4q:C4q.D4q.F4q.E4q:C4q.E4q.F4q.D4q:1',
  'play-in-time': 'v1:playInTime:66:treble:C:4-4:E4q.D4q.C4q.D4q_E4q.E4q.E4q.E4q',
};
export const SAMPLE_KINDS: readonly string[] = Object.keys(KINDS);
export function readingSamples(name: string): SampleLesson | null {
  if (name === 'in-time') return IN_TIME;
  const id = Object.hasOwn(KINDS, name) ? KINDS[name] : undefined;
  const question = id === undefined ? null : questionById(id);
  if (!question) return null;
  const choices = question.kind === 'readNote' ? ['C', 'D', 'E', 'F', 'G'] : question.kind === 'whichLine' ? ['A', 'B', 'C'] : undefined;
  return { asks: [{ ...askFor({ question, review: false, ...(choices ? { choices } : {}) }), id: null }], look: PICKED_LOOK, again: false, report: true };
}
