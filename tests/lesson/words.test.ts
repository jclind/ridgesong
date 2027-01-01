/**
 * A lesson that teaches in its questions: a new chord heard before it is met, the same chord
 * begun, and the lesson's own words around them. The 5 chord's lesson is the one that does.
 */
import { describe, expect, it } from 'vitest';
import { THEORY } from '../../src/courses';
import { SECTION_1 } from '../../src/courses/theory';
import { buildLesson, buildTest, checkAnswer, createQuestion, questionById, reviewKey, sectionProblems } from '../../src/engine';
import type { LessonSpec, ReviewAnswer } from '../../src/engine';
import { askFor } from '../../src/lesson/asks';
import { openSitting } from '../../src/lesson/sitting';

const five = SECTION_1.lessons.find(({ id }) => id === 'five-chord') as LessonSpec;
const ask = (id: string, review = false) => {
  const question = questionById(id);
  if (!question) throw new Error(`no question ${id}`);
  return askFor({ question, review, ...(question.kind === 'feelChord' ? { choices: question.feelings } : {}) }, { section: SECTION_1, course: THEORY, lesson: five });
};

describe('a new chord heard after the 1', () => {
  const question = createQuestion({ kind: 'feelChord', key: 'C', chord: '5' });

  it('sounds where the learner is about to build it, and its number is not shown', () => {
    expect(question.chords).toEqual([[60, 64, 67], [67, 71, 74]]);
    expect(ask(question.id)).toMatchObject({ form: 'feel', shown: ['1', null], choices: [{ value: 'finished', name: 'Finished' }, { value: 'moving', name: 'Wants to move' }] });
    const words = ask(question.id);
    expect(`${words.text} ${words.form === 'feel' ? words.right : ''}`).not.toMatch(/5|G/);
  });

  it('has no wrong answer among its tiles', () => {
    expect(['finished', 'moving', 'sad', '5'].map((given) => checkAnswer(question, given))).toEqual([true, true, false, false]);
  });

  it('is never the 1 itself, and is in a major key', () => {
    expect(() => createQuestion({ kind: 'feelChord', key: 'C', chord: '1' })).toThrow();
    expect(() => createQuestion({ kind: 'feelChord', key: 'Am', chord: '4m' as never })).toThrow();
    for (const id of ['v1:feelChord:C:1', 'v1:feelChord:C', 'v1:feelChord:C:5:x', 'v1:feelChord:C:9']) expect(questionById(id), id).toBeNull();
  });
});

describe('a chord that is begun', () => {
  it('has its root down and asks for the same three keys', () => {
    expect(ask('v1:spellChord:C:5:begun')).toMatchObject({ form: 'keys', steps: [{ want: [67, 71, 74], given: [67] }] });
    // A chord that turns over on the keyboard still starts from its root.
    const turned = askFor({ question: createQuestion({ kind: 'spellChord', key: 'C', chord: '6m', presentation: 'begun' }), review: false });
    expect(turned).toMatchObject({ steps: [{ given: [69] }] });
    const plain = ask('v1:spellChord:C:5');
    expect(plain.form === 'keys' && plain.steps[0]?.given).toBeUndefined();
    expect(checkAnswer(createQuestion({ kind: 'spellChord', key: 'C', chord: '5', presentation: 'begun' }), [67, 71, 74])).toBe(true);
  });

  it('is apart from the chord built alone, so the help in one counts for nothing in the other', () => {
    expect(reviewKey('v1:spellChord:C:5:begun')).not.toBe(reviewKey('v1:spellChord:C:5'));
    expect(questionById('v1:spellChord:C:5:other')).toBeNull();
  });

  it('can be in no checkpoint, which the course check says', () => {
    const lessons = SECTION_1.lessons.map((lesson) => (lesson.kind === 'checkpoint' ? { ...lesson, slots: lesson.slots.map((slot, at) => (at === 1 ? { pool: [{ kind: 'spellChord', key: 'C', chord: '5', presentation: 'begun' } as const] } : slot)) } : lesson));
    expect(sectionProblems({ ...SECTION_1, lessons }).join()).toMatch(/is a checkpoint and asks v1:spellChord:C:5:begun, which only teaches/);
  });
});

describe('the steps that only teach', () => {
  const steps = /^v1:(feelChord|spellChord:.*:begun)/;
  it('never come back as a review, and are in no checkpoint and no mastery test', () => {
    const missed: ReviewAnswer[] = ['v1:feelChord:C:5', 'v1:spellChord:C:5:begun'].map((questionId) => ({ questionId, correct: false, day: '2026-12-30' }));
    for (let run = 0; run < 30; run += 1) {
      for (const lesson of SECTION_1.lessons.filter(({ id }) => id !== 'five-chord')) expect(buildLesson(SECTION_1, lesson.id, missed, '2026-12-31', `run-${run}`).items.filter(({ question }) => steps.test(question.id)), lesson.id).toEqual([]);
      expect(buildTest(SECTION_1, `run-${run}`, 12, 6).filter(({ question }) => steps.test(question.id))).toEqual([]);
    }
  });
});

describe("a lesson's own words", () => {
  it('go around its own questions and not around one brought back from an earlier lesson', () => {
    expect(ask('v1:followChange:C:5:1')).toMatchObject({ text: 'Play the 5, then the 1', again: 'Build 5, then 1', lands: true, done: 'Hear it land? The 5 pulls to the 1.' });
    expect(ask('v1:followChange:C:5:1', true)).toMatchObject({ text: 'Build 5, then 1', done: 'The pull, then home.' });
    expect(ask('v1:followChange:C:5:1', true)).not.toHaveProperty('lands');
  });

  it('fit one line of the sheet on a phone 390 px wide, and one line over the keys', () => {
    for (const { hint, right } of five.words?.values() ?? []) for (const line of [hint, right]) expect((line ?? '').length, line).toBeLessThanOrEqual(44);
  });

  it('give way to the plain prompt when a miss comes back, since "that chord" is long gone by then', () => {
    const sitting = openSitting([ask('v1:spellChord:C:5:begun'), ask('v1:spellChord:C:5')], { again: true });
    expect(sitting.entry().ask.text).toBe('Build that chord');
    sitting.answer(false);
    sitting.next();
    sitting.answer(true);
    expect(sitting.next()).toBe('review');
    expect(sitting.waiting().map(({ text }) => text)).toEqual(['Finish the 5 chord']);
    expect(sitting.entry().ask).toMatchObject({ text: 'Finish the 5 chord', hint: 'Skip a key each time, as you did for the 1.' });
  });
});
