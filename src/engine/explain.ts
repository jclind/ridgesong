/**
 * The words around a question: the line the answer sheet shows, and the small name on an
 * answer tile. Working text, like the prompts. The course's own words replace them.
 */
import { chordByNumber } from './chords';
import type { ChordNumber } from './chords';
import { scale } from './keys';
import type { Key } from './keys';
import { noteName } from './pitch';
import type { Question } from './questions';
import { nth } from './nth';

/** One line for a right answer and one for a wrong one. The wrong one names the answer. */
export interface SheetWords {
  readonly right: string;
  readonly wrong: string;
}

const noteOf = (key: Key, degree: number): string => noteName(nth(scale(key), degree - 1));
const homeOf = (key: Key): string => noteOf(key, 1);

/** A chord's letters in stacking order, such as `G, B, D`. */
export function chordLetters(key: Key, chord: ChordNumber): string {
  return chordByNumber(key, chord).pitches.map(noteName).join(', ');
}

/** A chord's own name, such as `G` or `Am`. */
export function chordName(key: Key, chord: ChordNumber): string {
  return chordByNumber(key, chord).name;
}

function counted(key: Key, degree: number): string {
  return degree === 1 ? `${homeOf(key)} is home, the 1.` : `Count up from ${homeOf(key)}: ${noteOf(key, degree)} is ${degree}.`;
}

/**
 * The sheet's lines for a question: one pair, or one pair for each chord it builds.
 */
export function sheetWords(question: Question): readonly SheetWords[] {
  switch (question.kind) {
    case 'findHome':
      return [{ right: counted(question.key, 1), wrong: `It's ${homeOf(question.key)}. ${counted(question.key, 1)}` }];
    case 'findNote':
      return [{ right: counted(question.key, question.degree), wrong: `It's ${noteOf(question.key, question.degree)}. ${counted(question.key, question.degree)}` }];
    case 'nameNote':
    case 'hearNote':
      return [{ right: counted(question.key, question.degree), wrong: `It's ${question.degree}. ${counted(question.key, question.degree)}` }];
    case 'nameChord':
    case 'tuneChord': {
      const chord = question.answer;
      const line = `${chordLetters(question.key, chord)} is the ${chord} chord, ${chordName(question.key, chord)}.`;
      return [{ right: line, wrong: `It's ${chord}. ${line}` }];
    }
    case 'spellChord': {
      const root = noteName(nth(chordByNumber(question.key, question.chord).pitches, 0));
      return [{ right: `Every other key, starting on ${root}.`, wrong: `It's ${chordLetters(question.key, question.chord)}: every other key from ${root}.` }];
    }
    case 'transposeChord': {
      const pair = (key: Key, chord: ChordNumber): SheetWords => {
        const letters = chordLetters(key, chord);
        return { right: `In ${key} the ${chord} chord is ${letters}.`, wrong: `It's ${letters}: the ${chord} chord of ${key}.` };
      };
      return [pair(question.sourceKey, question.sourceChord), pair(question.targetKey, question.targetChord)];
    }
    case 'followChange':
      return question.steps.map((step) => ({ right: `${chordLetters(question.key, step)} is the ${step} chord.`, wrong: `It's ${chordLetters(question.key, step)}.` }));
  }
}

/** The small name under an answer tile's number: a note's letter, or a chord's name. */
export function choiceName(question: Question, choice: string): string {
  if (question.kind === 'nameNote' || question.kind === 'hearNote') return noteOf(question.key, Number(choice));
  if (question.kind === 'nameChord' || question.kind === 'tuneChord') return chordName(question.key, choice as ChordNumber);
  return '';
}
