import { describe, expect, it } from 'vitest';
import { SECTION_1 } from '../../src/courses/theory';
import { buildTest, cardPool, skillOfQuestion } from '../../src/engine';
import type { Question, Skill } from '../../src/engine';
import { missedSkills, missesSaid, rowSaid, skillRows } from '../../src/mastery/skills';

const test = buildTest(SECTION_1, 'run', 20).map(({ question }) => question);
const answers = (count: number, wrong: readonly number[]) => test.slice(0, count).map(({ id }, place) => ({ questionId: id, correct: !wrong.includes(place) }));
const of = (skill: Skill, count: number): Question[] => cardPool(SECTION_1).filter((question) => skillOfQuestion(question) === skill).slice(0, count);
const missing = (questions: readonly Question[]) => skillRows(questions, questions.map(({ id }) => ({ questionId: id, correct: false })));

describe("a test's skills", () => {
  it('have every question in one place: right, missed, or never reached', () => {
    const rows = skillRows(test, answers(9, [3, 8]));
    const marks = rows.flatMap((row) => row.marks);
    expect(marks).toHaveLength(20);
    expect(marks.filter(({ mark }) => mark === 'right')).toHaveLength(7);
    expect(marks.filter(({ mark }) => mark === 'miss').map(({ place }) => place).sort((a, b) => a - b)).toEqual([3, 8]);
    expect(marks.filter(({ mark }) => mark === 'left')).toHaveLength(11);
    for (const row of rows) expect(row.marks.map(({ place }) => place)).toEqual(row.marks.map(({ place }) => place).sort((a, b) => a - b));
  });

  it('have no row for a skill the test asks nothing about', () => {
    expect(skillRows(of('find', 2), []).map(({ skill }) => skill)).toEqual(['find']);
  });

  it('are read aloud by their counts', () => {
    const [row] = skillRows(of('name', 3), of('name', 2).map(({ id }, i) => ({ questionId: id, correct: i === 0 })));
    expect(row && rowSaid(row)).toBe('1 right, 1 missed, 1 not reached');
  });

  it('say where the misses were', () => {
    expect(missesSaid(missing([]))).toBe('');
    expect(missesSaid(missing(of('build', 1)))).toBe('The miss was building a chord.');
    expect(missesSaid(missing(of('hearNote', 2)))).toBe('Both misses were hearing notes.');
    expect(missesSaid(missing([...of('name', 1), ...of('tune', 1)]))).toBe('One miss was naming a chord, one was on the tune.');
    expect(missedSkills(missing([...of('tune', 1), ...of('find', 1)]))).toBe('finding numbers and the tune');
  });
});
