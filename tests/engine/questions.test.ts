import { describe, expect, it } from 'vitest';
import { isQuestionId } from '../../src/core/question-id';
import {
  ALL_KEYS, DEGREES, QUESTION_KINDS, TUNES, VOICINGS, answerMode, askableStops, cadence, checkAnswer, checkStep, chordUnder, createQuestion,
  diatonicChord, diatonicChords, identifyChord, isGuided, isListening, noteName, pitchClass, questionById, scale, skillOf, skillOfQuestion,
  spoken, stopBeats,
} from '../../src/engine';
import type { ChordNumber, Question, QuestionSpec } from '../../src/engine';
import { nth } from '../../src/engine/nth';

const CHANGES: readonly (readonly ChordNumber[])[] = [['1', '4', '5'], ['1', '6m', '4'], ['6m', '2m', '5', '1'], ['5', '1']];
/** Changes to hear, by where each chord stands in its key, so they hold in minor keys too. */
const HOMES = [[['1', '4', '5'], '1'], [['6m', '5', '4'], '6m'], [['6m', '4', '5'], '1']] as const satisfies readonly (readonly [readonly ChordNumber[], ChordNumber])[];
const HEARD_PLACES = [[0, 3, 4, 0], [0, 4, 5, 3], [0, 3, 0]] as const;

/** Every question the engine can make in the major keys, and a wide sample in the minor ones. */
function questions(): Question[] {
  return ALL_KEYS.flatMap((key): Question[] => {
    const HEARD = HEARD_PLACES.map((places) => places.map((place) => nth(diatonicChords(key), place).number));
    return [
    createQuestion({ kind: 'findHome', key }),
    ...diatonicChords(key).map((chord) => createQuestion({ kind: 'spellChord', key, chord: chord.number })),
    ...[...diatonicChords(key), ...diatonicChords(key, 4)].flatMap((chord) => (['hear', 'see'] as const).map((presentation) => createQuestion({ kind: 'nameChord', key, chord: chord.number, presentation }))),
    // A chord of three notes can also be heard in a spacing of its own, compared with its answers, or asked for its low note.
    ...diatonicChords(key).flatMap((chord): Question[] => [
      ...VOICINGS.map((voicing) => createQuestion({ kind: 'nameChord', key, chord: chord.number, presentation: 'hear', voicing })),
      createQuestion({ kind: 'nameChord', key, chord: chord.number, presentation: 'compare' }),
      createQuestion({ kind: 'hearBass', key, chord: chord.number }),
    ]),
    ...DEGREES.map((degree) => createQuestion({ kind: 'transposeChord', sourceKey: 'C', targetKey: key, degree })),
    ...DEGREES.flatMap((degree) => (['findNote', 'nameNote', 'hearNote'] as const).map((kind) => createQuestion({ kind, key, degree }))),
    ...(key.endsWith('m') ? [] : CHANGES.map((steps) => createQuestion({ kind: 'followChange', key, steps }))),
    // A change is heard too: with one chord left out, or with all four to name.
    ...HEARD.flatMap((steps) => steps.map((_, missing) => createQuestion({ kind: 'fillChange', key, steps, missing }))),
    ...HEARD.filter((steps) => steps.length === 4).map((steps) => createQuestion({ kind: 'pickChange', key, steps })),
    // A chart of four bars is read, a bar at a time, or moved from C to another major key.
    ...HEARD.filter((steps) => steps.length === 4).flatMap((steps) => steps.map((_, bar) => createQuestion({ kind: 'readChart', key, steps, bar }))),
    ...(key === 'C' || key.endsWith('m') ? [] : HEARD.filter((steps) => steps.length === 4).map((steps) => createQuestion({ kind: 'moveChart', sourceKey: 'C', targetKey: key, steps }))),
    ...(key.endsWith('m') ? [] : askableStops(TUNES['amazing-grace']).map((stop) => createQuestion({ kind: 'tuneChord', key, tune: 'amazing-grace', stop }))),
    ...(key.endsWith('m') ? [] : askableStops(TUNES['hot-cross-buns']).map((stop) => createQuestion({ kind: 'tuneChord', key, tune: 'hot-cross-buns', stop }))),
    // A phrase of three chords, at home on the 1 or on the 6m.
    ...(key.endsWith('m') ? [] : HOMES.map(([steps, home]) => createQuestion({ kind: 'findHomeChord', key, steps, home }))),
    // A new chord is heard after the 1, and first built with its root down.
    ...diatonicChords(key).map((chord) => createQuestion({ kind: 'spellChord', key, chord: chord.number, presentation: 'begun' })),
    ...(key.endsWith('m') ? [] : diatonicChords(key).filter((chord) => chord.number !== '1').map((chord) => createQuestion({ kind: 'feelChord', key, chord: chord.number }))),
    ];
  });
}

/** A right answer, made from the question's own answer the way a learner would give it. */
function rightAnswer(question: Question): string | string[] | number[] | number[][] {
  switch (answerMode(question)) {
    case 'label': return question.answer as string;
    case 'labels': return [...(question.answer as readonly string[])];
    case 'steps': return (question.answer as readonly (readonly number[])[]).map((chord) => chord.map((pc) => pc + 60).reverse());
    case 'tap': return (question.answer as readonly number[]).map((pc) => pc + 48).reverse();
  }
}

describe('every question', () => {
  const pool = questions();

  it('covers all sixteen kinds', () => {
    expect(new Set(pool.map((question) => question.kind))).toEqual(new Set(QUESTION_KINDS));
    expect(QUESTION_KINDS).toHaveLength(16);
  });

  it('has an ID of its own that the core layout accepts and that builds the same question again', () => {
    expect(new Set(pool.map((question) => question.id)).size).toBe(pool.length);
    for (const question of pool) {
      expect(isQuestionId(question.id)).toBe(true);
      // A heard chord in a spacing of its own is the one version 2 question.
      expect(question.id.startsWith(`v${question.kind === 'nameChord' && question.voicing ? 2 : 1}:${question.kind}:`)).toBe(true);
      expect(question.prompt.length).toBeGreaterThan(0);
      expect(questionById(question.id)).toEqual(question);
      expect(JSON.parse(JSON.stringify(question))).toEqual(question);
    }
  });

  it('accepts its own answer and belongs to a skill', () => {
    for (const question of pool) {
      expect(checkAnswer(question, rightAnswer(question))).toBe(true);
      expect(skillOf(question.id)).toBe(skillOfQuestion(question));
    }
  });

  it('gives a cadence wherever the ear is asked, apart from the tune, which sets its own key', () => {
    for (const question of pool) {
      if (question.kind === 'hearNote' || question.kind === 'findHome' || question.kind === 'nameChord' || question.kind === 'hearBass') expect(question.cadence).toEqual(cadence(question.key));
      if (question.kind === 'nameChord') {
        expect(identifyChord(question.notes, question.key)).toBe(question.answer);
        // Version 1's chord sits where the cadence does. A spaced or compared one has its root at the bottom, from the C below middle C up.
        const rooted = question.voicing !== undefined || question.presentation === 'compare';
        expect(question.notes.every((midi) => midi >= 48 && midi <= (rooted ? 84 : 71))).toBe(true);
        if (rooted) expect(pitchClass(nth(question.notes, 0))).toBe(diatonicChords(question.key).find((chord) => chord.number === question.chord)?.pitchClasses[0]);
      }
      if (question.kind === 'hearBass') {
        // The low note is the chord's own root, and its number is the answer.
        expect(identifyChord(question.notes, question.key)).toBe(question.chord);
        expect(question.bass).toBe(Math.min(...question.notes));
        expect(pitchClass(question.bass)).toBe(pitchClass(nth(scale(question.key), Number(question.answer) - 1)));
        expect(question.answer).toBe(`${parseInt(question.chord, 10)}`);
      }
    }
  });
});

describe('the four kinds from the draft', () => {
  it('checks chords by pitch class in any octave and rejects extra taps', () => {
    const chord = createQuestion({ kind: 'spellChord', key: 'Eb', chord: '1' });
    expect(checkAnswer(chord, [51, 55, 58])).toBe(true);
    expect(checkAnswer(chord, [58, 63, 67])).toBe(true);
    expect(checkAnswer(chord, [79, 58, 63])).toBe(true);
    expect(checkAnswer(chord, [51, 55, 59])).toBe(false);
    expect(checkAnswer(chord, [51, 55, 58, 63])).toBe(false);
    expect(checkAnswer(chord, [51, 55, 63])).toBe(false);
    expect(checkAnswer(chord, [51, 55])).toBe(false);
    expect(checkAnswer(chord, '1')).toBe(false);
    expect(checkAnswer(chord, [51, 55, 58.5])).toBe(false);
    expect(checkAnswer(chord, [51, 55, NaN])).toBe(false);
    expect(checkAnswer(chord, [-9, 55, 58])).toBe(false);
    expect(checkAnswer(chord, [51, 55, 130])).toBe(false);
  });

  it('answers naming questions with their exact chord number', () => {
    const question = createQuestion({ kind: 'nameChord', key: 'Db', chord: '5-7', presentation: 'hear' });
    expect(checkAnswer(question, '5-7')).toBe(true);
    expect(checkAnswer(question, '5')).toBe(false);
    expect(checkAnswer(question, 'Ab7')).toBe(false);
    expect(checkAnswer(question, question.notes)).toBe(false);
  });

  it.each(ALL_KEYS)('finds home in %s in any octave with one tap', (key) => {
    const question = createQuestion({ kind: 'findHome', key });
    const pc = pitchClass(nth(scale(key), 0));
    expect(checkAnswer(question, [pc + 36])).toBe(true);
    expect(checkAnswer(question, [pc + 72])).toBe(true);
    expect(checkAnswer(question, [((pc + 1) % 12) + 48])).toBe(false);
    expect(checkAnswer(question, [pc + 48, pc + 60])).toBe(false);
  });

  it.each(ALL_KEYS)('transposes every degree from %s into every supported key', (sourceKey) => {
    for (const targetKey of ALL_KEYS) for (const degree of DEGREES) {
      const question = createQuestion({ kind: 'transposeChord', sourceKey, targetKey, degree });
      expect(questionById(question.id)).toEqual(question);
      expect(identifyChord(question.sourceNotes, sourceKey)).toBe(diatonicChord(sourceKey, degree).number);
      expect(question.answer).toEqual(diatonicChord(targetKey, degree).pitchClasses);
      expect(checkAnswer(question, question.answer.map((pc) => pc + 60).reverse())).toBe(true);
    }
  });

  it('rejects seventh spelling questions and invalid presentation values', () => {
    expect(() => createQuestion({ kind: 'spellChord', key: 'C', chord: '5-7' })).toThrow();
    expect(() => createQuestion({ kind: 'nameChord', key: 'C', chord: '1', presentation: 'other' } as unknown as QuestionSpec)).toThrow();
  });
});

describe('find a note', () => {
  it('asks for a scale number and takes that note in any octave, one tap only', () => {
    const question = createQuestion({ kind: 'findNote', key: 'C', degree: 6 });
    expect(question.id).toBe('v1:findNote:C:6');
    expect(question.prompt).toBe('Tap the 6');
    expect(checkAnswer(question, [69])).toBe(true);
    expect(checkAnswer(question, [57])).toBe(true);
    expect(checkAnswer(question, [67])).toBe(false);
    expect(checkAnswer(question, [69, 81])).toBe(false);
    expect(checkAnswer(question, '6')).toBe(false);
  });

  it('gives seven different questions in one key, so a lesson on the scale has more than one to ask', () => {
    const ids = DEGREES.map((degree) => createQuestion({ kind: 'findNote', key: 'G', degree }).id);
    expect(new Set(ids).size).toBe(7);
    expect(createQuestion({ kind: 'findNote', key: 'G', degree: 7 }).answer).toEqual([6]);
  });
});

describe('name a note and hear a note', () => {
  it('names the note by its letter and takes the scale number as a label', () => {
    const question = createQuestion({ kind: 'nameNote', key: 'C', degree: 3 });
    expect(question).toMatchObject({ id: 'v1:nameNote:C:3', note: 'E', midi: 64, answer: '3', prompt: 'E is which number?' });
    expect(checkAnswer(question, '3')).toBe(true);
    expect(checkAnswer(question, '4')).toBe(false);
    expect(checkAnswer(question, [64])).toBe(false);
    expect(createQuestion({ kind: 'nameNote', key: 'G', degree: 7 }).note).toBe('F#');
    expect(createQuestion({ kind: 'nameNote', key: 'F', degree: 4 }).note).toBe('Bb');
  });

  it('plays a note of the scale after the cadence and takes its number', () => {
    const question = createQuestion({ kind: 'hearNote', key: 'C', degree: 5 });
    expect(question).toMatchObject({ id: 'v1:hearNote:C:5', midi: 67, answer: '5' });
    expect(question.cadence).toEqual(cadence('C'));
    expect(checkAnswer(question, '5')).toBe(true);
    expect(checkAnswer(question, '3')).toBe(false);
    for (const key of ALL_KEYS) for (const degree of DEGREES) {
      const note = createQuestion({ kind: 'hearNote', key, degree });
      expect(pitchClass(note.midi)).toBe(pitchClass(nth(scale(key), degree - 1)));
    }
  });

  it('keeps hearing and naming apart, since review tracks them apart', () => {
    expect(createQuestion({ kind: 'hearNote', key: 'C', degree: 3 }).id).not.toBe(createQuestion({ kind: 'nameNote', key: 'C', degree: 3 }).id);
  });

  it.each([0, 8, 1.5, NaN])('rejects scale degree %s', (degree) => {
    for (const kind of ['findNote', 'nameNote', 'hearNote'] as const) expect(() => createQuestion({ kind, key: 'C', degree } as unknown as QuestionSpec)).toThrow();
  });
});

describe('follow a change', () => {
  const question = createQuestion({ kind: 'followChange', key: 'C', steps: ['1', '4', '5'] });

  it('asks for each chord in turn and checks the order', () => {
    expect(question.id).toBe('v1:followChange:C:1:4:5');
    expect(question.prompt).toBe('Build 1, then 4, then 5');
    expect(question.answer).toEqual([[0, 4, 7], [5, 9, 0], [7, 11, 2]]);
    expect(checkAnswer(question, [[60, 64, 67], [65, 69, 72], [67, 71, 74]])).toBe(true);
    expect(checkAnswer(question, [[64, 67, 72], [60, 65, 69], [62, 67, 71]])).toBe(true);
    expect(checkAnswer(question, [[60, 64, 67], [67, 71, 74], [65, 69, 72]])).toBe(false);
    expect(checkAnswer(question, [[60, 64, 67], [65, 69, 72]])).toBe(false);
    expect(checkAnswer(question, [60, 64, 67])).toBe(false);
    expect(checkAnswer(question, '1')).toBe(false);
  });

  it('checks one chord at a time with the same tap rules as building a chord', () => {
    expect(checkStep(question, 0, [60, 64, 67])).toBe(true);
    expect(checkStep(question, 1, [60, 64, 67])).toBe(false);
    expect(checkStep(question, 1, [65, 69, 72, 77])).toBe(false);
    expect(checkStep(question, 2, [55, 59, 62])).toBe(true);
    expect(checkStep(question, 3, [55, 59, 62])).toBe(false);
  });

  it('holds two to four triads and tells two orders apart', () => {
    expect(() => createQuestion({ kind: 'followChange', key: 'C', steps: ['1'] })).toThrow();
    expect(() => createQuestion({ kind: 'followChange', key: 'C', steps: ['1', '4', '5', '1', '4'] })).toThrow();
    expect(() => createQuestion({ kind: 'followChange', key: 'C', steps: ['1', '5-7'] })).toThrow();
    expect(createQuestion({ kind: 'followChange', key: 'C', steps: ['1', '5', '4'] }).id).not.toBe(question.id);
  });
});

describe('the tune questions', () => {
  const tune = TUNES['amazing-grace'];

  it('has the first phrase of the tune as nine notes over twelve beats', () => {
    expect(tune.stops).toHaveLength(9);
    expect(stopBeats(tune)).toEqual([0, 1, 3, 3.5, 4, 6, 7, 9, 10]);
    expect(tune.stops.reduce((sum, item) => sum + item.beats, 0)).toBe(12);
    expect(tune.stops.map((item) => item.syllable).join(' ').replace(/\s+/g, ' ')).toBe('A -ma -zing grace how sweet the sound');
  });

  it('puts the home chord under "grace" and "sound" and the 4 under "sweet"', () => {
    const under = (word: string) => chordUnder(tune, tune.stops.findIndex((item) => item.syllable === word));
    expect(under('A')).toBeNull();
    expect([under('-ma'), under('grace'), under('how'), under('sweet'), under('the'), under('sound')]).toEqual(['1', '1', '1', '4', '4', '1']);
  });

  it('asks only about a word with a chord under it', () => {
    expect(askableStops(tune)).toEqual([1, 2, 4, 5, 6, 7, 8]);
    expect(() => createQuestion({ kind: 'tuneChord', key: 'C', tune: 'amazing-grace', stop: 0 })).toThrow();
    expect(() => createQuestion({ kind: 'tuneChord', key: 'C', tune: 'amazing-grace', stop: 3 })).toThrow();
    expect(() => createQuestion({ kind: 'tuneChord', key: 'C', tune: 'amazing-grace', stop: 9 })).toThrow();
    expect(() => createQuestion({ kind: 'tuneChord', key: 'C', tune: 'other' } as unknown as QuestionSpec)).toThrow();
  });

  it('says a part of a word in the prompt without the hyphen that joins it', () => {
    expect(createQuestion({ kind: 'tuneChord', key: 'C', tune: 'amazing-grace', stop: 2 })).toMatchObject({ syllable: 'zing', prompt: 'Which chord is under "zing"?' });
    expect(spoken('-ny')).toBe('ny');
    expect(spoken('pen')).toBe('pen');
  });

  it('names the word in the prompt and takes the chord as a label', () => {
    const question = createQuestion({ kind: 'tuneChord', key: 'C', tune: 'amazing-grace', stop: 6 });
    expect(question).toMatchObject({ id: 'v1:tuneChord:C:amazing-grace:6', syllable: 'sweet', answer: '4', prompt: 'Which chord is under "sweet"?' });
    expect(checkAnswer(question, '4')).toBe(true);
    expect(checkAnswer(question, '1')).toBe(false);
  });
});

describe('question IDs', () => {
  it('are stable and tell kind, chord, presentation, and target apart', () => {
    expect(createQuestion({ kind: 'spellChord', key: 'Bb', chord: '2m' }).id).toBe('v1:spellChord:Bb:2m');
    expect(createQuestion({ kind: 'nameChord', key: 'C', chord: '5-7', presentation: 'hear' }).id).toBe('v1:nameChord:C:5-7:hear');
    expect(createQuestion({ kind: 'nameChord', key: 'C', chord: '5-7', presentation: 'see' }).id).toBe('v1:nameChord:C:5-7:see');
    expect(createQuestion({ kind: 'transposeChord', sourceKey: 'C', targetKey: 'G', degree: 2 }).id).toBe('v1:transposeChord:C:G:2');
    expect(createQuestion({ kind: 'findHome', key: 'F#m' }).id).toBe('v1:findHome:F#m');
  });

  it.each([
    '', 'not an id', 'v2:findHome:C', 'v1:unknown:C', 'v1:findHome:B', 'v1:findHome:C:extra', 'v1:spellChord:C:2', 'v1:spellChord:C:1-maj7',
    'v1:nameChord:C:1:other', 'v1:nameChord:C:1:hear:extra', 'v1:transposeChord:C:B:1', 'v1:transposeChord:C:D:8', 'v1:transposeChord:C:D:01',
    'v1:findNote:C:0', 'v1:findNote:C:8', 'v1:findNote:C:01', 'v1:hearNote:C', 'v1:nameNote:C:3:extra', 'v1:followChange:C:1', 'v1:followChange:C:1:9',
    'v1:tuneChord:C:amazing-grace:0', 'v1:tuneChord:C:other-tune:4', 'v1:tuneChord:C:amazing-grace:04',
  ])('gives null, and never throws, for an ID it cannot rebuild: %j', (id) => {
    expect(questionById(id)).toBeNull();
    if (isQuestionId(id)) expect(skillOf(id)).toBeNull();
  });
});

describe('skills', () => {
  const skill = (spec: QuestionSpec) => skillOfQuestion(createQuestion(spec));

  it('sorts the nine kinds into the six skills the learner sees', () => {
    expect(skill({ kind: 'findHome', key: 'C' })).toBe('find');
    expect(skill({ kind: 'findNote', key: 'C', degree: 2 })).toBe('find');
    expect(skill({ kind: 'nameNote', key: 'C', degree: 2 })).toBe('find');
    expect(skill({ kind: 'hearNote', key: 'C', degree: 2 })).toBe('hearNote');
    expect(skill({ kind: 'nameChord', key: 'C', chord: '4', presentation: 'see' })).toBe('name');
    expect(skill({ kind: 'nameChord', key: 'C', chord: '4', presentation: 'hear' })).toBe('hearChord');
    expect(skill({ kind: 'spellChord', key: 'C', chord: '4' })).toBe('build');
    expect(skill({ kind: 'followChange', key: 'C', steps: ['1', '4'] })).toBe('build');
    expect(skill({ kind: 'transposeChord', sourceKey: 'C', targetKey: 'G', degree: 1 })).toBe('build');
    expect(skill({ kind: 'tuneChord', key: 'C', tune: 'amazing-grace', stop: 4 })).toBe('tune');
  });

  it('says which questions are answered by ear alone', () => {
    const listening = questions().filter(isListening).map((question) => question.kind);
    expect(new Set(listening)).toEqual(new Set(['hearNote', 'nameChord', 'tuneChord', 'hearBass', 'fillChange', 'pickChange', 'findHomeChord', 'feelChord']));
    expect(isListening(createQuestion({ kind: 'nameChord', key: 'C', chord: '4', presentation: 'see' }))).toBe(false);
    // A chord compared with its answers is by ear and guided. So is a phrase tried with each ending.
    const compared = createQuestion({ kind: 'nameChord', key: 'C', chord: '4', presentation: 'compare' });
    expect([compared.id, isListening(compared), isGuided(compared), skillOf(compared.id)]).toEqual(['v1:nameChord:C:4:compare', true, true, 'hearChord']);
    expect(questions().filter(isGuided).every((question) => (question.kind === 'nameChord' && question.presentation === 'compare') || question.kind === 'findHomeChord' || question.kind === 'feelChord' || (question.kind === 'spellChord' && question.presentation === 'begun'))).toBe(true);
    expect(skillOf('v1:hearBass:C:4')).toBe('hearNote');
  });
});

it('keeps the spelling facts the draft checked', () => {
  expect(noteName(nth(scale('Ab'), 3))).toBe('Db');
  expect(noteName(nth(scale('Db'), 6))).toBe('C');
  expect(scale('Eb').map(noteName).indexOf('Ab') + 1).toBe(4);
});
