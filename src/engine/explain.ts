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

/** One line for a right answer and one for a wrong one. Both name the answer, and they are often the same line. */
export interface SheetWords {
  readonly right: string;
  readonly wrong: string;
}

const noteOf = (key: Key, degree: number): string => noteName(nth(scale(key), degree - 1));
const homeOf = (key: Key): string => noteOf(key, 1);
const same = (line: string): SheetWords => ({ right: line, wrong: line });

/** A chord's letters in stacking order, such as `G, B, D`. */
export function chordLetters(key: Key, chord: ChordNumber): string {
  return chordByNumber(key, chord).pitches.map(noteName).join(', ');
}

/** A chord's own name, such as `G` or `Am`. */
export function chordName(key: Key, chord: ChordNumber): string {
  return chordByNumber(key, chord).name;
}

function counted(key: Key, degree: number): string {
  return degree === 1 ? `${homeOf(key)} is home, the 1.` : `Count up from ${homeOf(key)}. ${noteOf(key, degree)} is ${degree}.`;
}

function heard(key: Key, degree: number): string {
  return degree === 1 ? `That was ${homeOf(key)}, home.` : `That was ${noteOf(key, degree)}, the ${degree}.`;
}

/** What a major key's three major chords do when heard after the key is set. No other chord has a line of its own. */
const PULL: Partial<Record<ChordNumber, string>> = { '1': 'sounds like home', '4': 'leans away from home', '5': 'pulls back toward home' };

/** Whose notes a chord is every other one of. A scale with a black key in it is named, because the white keys alone no longer give the chord. */
function everyOther(key: Key): string {
  const white = scale(key).every((pitch) => noteName(pitch).length === 1);
  return white ? 'Every other note' : `Every other note of the ${key.endsWith('m') ? `${key.slice(0, -1)} minor` : key} scale`;
}

/**
 * The sheet's lines for a question: one pair, or one pair for each chord it builds.
 */
export function sheetWords(question: Question): readonly SheetWords[] {
  switch (question.kind) {
    case 'findHome':
      return [same(counted(question.key, 1))];
    case 'findNote':
    case 'nameNote':
      return [same(counted(question.key, question.degree))];
    case 'hearNote':
      return [same(heard(question.key, question.degree))];
    case 'nameChord':
    case 'tuneChord': {
      const chord = question.answer;
      const letters = chordLetters(question.key, chord);
      const pull = question.kind === 'nameChord' && question.presentation === 'hear' && !question.key.endsWith('m') ? PULL[chord] : undefined;
      return [pull ? { right: `${letters} ${pull}.`, wrong: `It's ${chord}. ${letters} ${pull}.` } : same(`${letters} is the ${chord} chord.`)];
    }
    case 'spellChord': {
      const root = noteName(nth(chordByNumber(question.key, question.chord).pitches, 0));
      const rule = everyOther(question.key);
      return [{ right: `${rule}, starting on ${root}.`, wrong: `${chordLetters(question.key, question.chord)}. ${rule} from ${root}.` }];
    }
    case 'transposeChord': {
      const pair = (key: Key, chord: ChordNumber): SheetWords => same(`In ${key} the ${chord} chord is ${chordLetters(key, chord)}.`);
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
