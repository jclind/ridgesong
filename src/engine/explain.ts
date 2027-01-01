/**
 * The words around a question: the line the answer sheet shows, and the small name on an
 * answer tile. `tests/engine/explain.test.ts` names each line.
 */
import { chordByNumber, diatonicChords } from './chords';
import type { ChordNumber } from './chords';
import { scale } from './keys';
import type { Key } from './keys';
import { noteName, pitchClass } from './pitch';
import type { FollowChangeQuestion, Question } from './questions';
import { nth } from './nth';

/** One line for a right answer and one for a wrong one. Both name the answer, and they are often the same line. */
export interface SheetWords {
  readonly right: string;
  readonly wrong: string;
}

const noteOf = (key: Key, degree: number): string => noteName(nth(scale(key), degree - 1));
const homeOf = (key: Key): string => noteOf(key, 1);
const same = (line: string): SheetWords => ({ right: line, wrong: line });

/** A chord or a note as it is in another key: the key, its pitch classes there, and the line for a learner who played it. */
export interface KeySlip {
  readonly key: Key;
  readonly answer: readonly number[];
  readonly line: string;
}

/**
 * For each chord or note a question has played on the keys, the same one in each of
 * `others`. Most of them are also some other chord or note of the question's own key, so
 * one says a learner read the wrong key only when that learner has just been in the other
 * key. The screen knows that, and this doesn't. Major keys only: in a minor key a chord's
 * number means another chord.
 */
export function keySlips(question: Question, others: readonly Key[]): readonly (readonly KeySlip[])[] {
  const major = (key: Key) => !key.endsWith('m');
  const elsewhere = (key: Key, extra: readonly Key[] = []) => (major(key) ? [...new Set([...others, ...extra])].filter((other) => other !== key && major(other)) : []);
  const note = (key: Key, degree: number, called: string): readonly KeySlip[] =>
    elsewhere(key).map((other) => ({ key: other, answer: [pitchClass(nth(scale(other), degree - 1))], line: `That's ${called} in ${other}. This one is in ${key}.` }));
  const chord = (key: Key, number: ChordNumber, extra: readonly Key[] = []): readonly KeySlip[] =>
    elsewhere(key, extra).map((other) => ({ key: other, answer: chordByNumber(other, number).pitchClasses, line: `That's the ${number} chord in ${other}. This one is in ${key}.` }));
  switch (question.kind) {
    case 'findHome':
      return [note(question.key, 1, 'home')];
    case 'findNote':
      return [note(question.key, question.degree, `the ${question.degree}`)];
    case 'spellChord':
      return [chord(question.key, question.chord)];
    case 'followChange':
      return question.steps.map((step) => chord(question.key, step));
    case 'transposeChord':
      return [chord(question.sourceKey, question.sourceChord, [question.targetKey]), chord(question.targetKey, question.targetChord, [question.sourceKey])];
    case 'nameNote':
    case 'hearNote':
    case 'nameChord':
    case 'tuneChord':
    case 'hearBass':
    case 'fillChange':
    case 'pickChange':
    case 'readChart':
    case 'moveChart':
    case 'findHomeChord':
    case 'feelChord':
      return [];
  }
}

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
    case 'fillChange':
    case 'tuneChord': {
      const chord = question.answer;
      const letters = chordLetters(question.key, chord);
      const heardIt = question.kind === 'fillChange' || (question.kind === 'nameChord' && question.presentation !== 'see');
      const pull = heardIt && !question.key.endsWith('m') ? PULL[chord] : undefined;
      return [pull ? { right: `${letters} ${pull}.`, wrong: `It's ${chord}. ${letters} ${pull}.` } : same(`${letters} is the ${chord} chord.`)];
    }
    case 'pickChange':
      return [same(heardWords(question.key, question.steps))];
    case 'readChart': {
      const line = `${question.names[question.bar] ?? ''} is the ${question.answer} chord in ${question.key}.`;
      return [{ right: line, wrong: `It's ${question.answer}. ${line}` }];
    }
    // The places hold the new names, and every bar's number shows under it. The line says what stayed the same.
    case 'moveChart':
      return [{ right: `Still ${question.steps.join(', ')}, now in ${question.targetKey}.`, wrong: `It's ${question.answer.join(', ')}. Still ${question.steps.join(', ')}.` }];
    // Which ending is home is the ear's own call, so the line is the same for either pick.
    case 'findHomeChord':
      return [same('Either can be home. The 1 is the brighter one, and the 6m the darker.')];
    // How it sounds is the ear's own call, and the chord isn't named, since the learner is about to meet it.
    case 'feelChord':
      return [same("You'll build that chord next.")];
    case 'hearBass':
      return [same(`The low note was ${noteOf(question.key, Number(question.answer))}, the ${question.answer}.`)];
    case 'spellChord': {
      const root = noteName(nth(chordByNumber(question.key, question.chord).pitches, 0));
      const rule = everyOther(question.key);
      // A chord that was begun is being met, so its line says where its number comes from.
      if (question.presentation === 'begun') {
        const named = `It starts on the ${parseInt(question.chord, 10)}, so it's the ${question.chord} chord.`;
        return [{ right: named, wrong: `${chordLetters(question.key, question.chord)}. ${named}` }];
      }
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

/**
 * What a change does from its first chord to its last, in the words the cards teach: the 1 is
 * home, the 4 leans away, the 5 pulls back, and a minor chord is dark.
 */
const CHANGES: Readonly<Record<string, string>> = {
  '5 1': 'The pull, then home.',
  '1 4 5': 'Home, away, then the pull back.',
  '1 5 4': 'Home, the pull, then away. It ends up in the air.',
  '4 5 1': 'Away, the pull back, then home.',
  '5 4 1': 'The pull, away, then home.',
  '1 4 5 1': 'Home, away, the pull back, then home.',
  '1 5 4 1': 'Home, the pull, away, then home.',
  '1 6m 4': 'Home, a darker turn, then away.',
  '6m 4 5': 'Dark, away, then the pull back.',
  '2m 5 1': 'Dark, the pull, then home.',
  '6m 2m 5': 'Two dark chords, then the pull back.',
};

/** What each chord of a major key does in a change that is heard, in the same words. */
const TURNS: Partial<Record<ChordNumber, string>> = { '1': 'home', '4': 'away', '5': 'the pull back', '6m': 'a darker turn' };

/**
 * The sheet's line for four chords named by ear: what the change does, chord by chord. The
 * places on the screen hold the numbers, so the line doesn't repeat them. A change with a
 * chord that has no word of its own is named by its numbers.
 */
function heardWords(key: Key, steps: readonly ChordNumber[]): string {
  const turns = steps.map((step) => TURNS[step]);
  const [first, ...rest] = turns;
  const last = rest.pop();
  if (key.endsWith('m') || first === undefined || last === undefined || rest.some((turn) => turn === undefined)) return `That's ${steps.join(', ')}.`;
  return `${first.charAt(0).toUpperCase()}${first.slice(1)}, ${[...rest, `then ${last}`].join(', ')}.`;
}

/** The sheet's line for a change with every chord right. A change with no line of its own is named by its numbers. */
export function changeWords(question: FollowChangeQuestion): string {
  const own = question.key.endsWith('m') ? undefined : CHANGES[question.steps.join(' ')];
  return own ?? `That's ${question.steps.join(', ')}.`;
}

/** The small line under an answer tile: a note's letter or a chord's name under its number, or a chord's number under its name. */
export function choiceName(question: Question, choice: string): string {
  if (question.kind === 'nameNote' || question.kind === 'hearNote' || question.kind === 'hearBass') return noteOf(question.key, Number(choice));
  if (question.kind === 'nameChord' || question.kind === 'tuneChord' || question.kind === 'fillChange' || question.kind === 'pickChange' || question.kind === 'readChart' || question.kind === 'findHomeChord') return chordName(question.key, choice as ChordNumber);
  if (question.kind === 'feelChord') return choice === 'finished' ? 'Finished' : 'Wants to move';
  // A moved chart's tiles are chord names in the new key, and each one's number goes under it.
  if (question.kind === 'moveChart') return diatonicChords(question.targetKey).find((chord) => chord.name === choice)?.number ?? '';
  return '';
}
