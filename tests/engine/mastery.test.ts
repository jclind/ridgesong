import { describe, expect, it } from 'vitest';
import { COURSES } from '../../src/courses';
import { SECTION_1 } from '../../src/courses/theory';
import { STAND_IN } from '../support/sample-section';
import { answerMode, buildPractice, buildTest, cardPool, isListening, sectionPool, sectionProblems, skillOfQuestion } from '../../src/engine';
import type { ArrangedNote, LessonItem, Question, SectionSpec, Skill } from '../../src/engine';
import { POLICY } from '../../src/progress';

const SECTIONS: readonly SectionSpec[] = [...Object.values(COURSES).flatMap((course) => course.sections).filter((section) => section.test !== false), STAND_IN];
const COUNT = POLICY.test.questions;
const BY_EAR = POLICY.test.byEar;
const seeds = Array.from({ length: 60 }, (_, index) => `run-${index}`);
const ids = (items: readonly LessonItem[]) => items.map(({ question }) => question.id);
const skills = (items: readonly LessonItem[]) => items.map(({ question }) => skillOfQuestion(question));

describe.each(SECTIONS.map((section) => [section.id, section] as const))('the mastery test of section %s', (_id, section) => {
  it('is twelve different questions, all from what the section teaches', () => {
    expect(COUNT).toBe(12);
    const taught = new Set([...sectionPool(section).map(({ id }) => id), ...cardPool(section).map(({ id }) => id)]);
    for (const seed of seeds) {
      const test = buildTest(section, seed, COUNT, BY_EAR);
      expect(test).toHaveLength(COUNT);
      expect(new Set(ids(test)).size, seed).toBe(COUNT);
      for (const { question } of test) expect(taught.has(question.id), question.id).toBe(true);
    }
  });

  it('asks every skill the section teaches, as evenly as its questions allow, and never reads the same twice', () => {
    const has = new Set(cardPool(section).map(skillOfQuestion));
    for (const seed of seeds) {
      const test = buildTest(section, seed, COUNT, BY_EAR);
      expect(new Set(skills(test))).toEqual(has);
      // Half are by ear, so the skills by ear and the tune share six, and the skills by sight share the other six evenly: two each of three, or three each of two.
      for (const skill of has) expect(skills(test).filter((one) => one === skill).length, skill).toBeGreaterThanOrEqual(1);
      const bySight = (['build', 'find', 'name'] as const).filter((skill) => has.has(skill));
      for (const skill of bySight) expect(skills(test).filter((one) => one === skill), skill).toHaveLength((COUNT - BY_EAR) / bySight.length);
      expect(test.filter(({ question }) => isListening(question)), seed).toHaveLength(BY_EAR);
      const onKeys = test.filter(({ question }) => answerMode(question) !== 'label').map(({ question }) => question.prompt);
      expect(new Set(onKeys).size).toBe(onKeys.length);
    }
  });

  it('ends on the tune when there are questions on it, and is drawn fresh for each try', () => {
    const tune = cardPool(section).filter((question) => skillOfQuestion(question) === 'tune').length;
    // One question about the tune ends it. Three of them once made half its by-ear side a matter of two chords.
    const last = Math.min(1, tune);
    for (const seed of seeds) {
      const all = skills(buildTest(section, seed, COUNT, BY_EAR));
      expect(all.slice(COUNT - last)).toEqual(Array.from({ length: last }, () => 'tune'));
      expect(all.slice(0, COUNT - last)).not.toContain('tune');
    }
    expect(ids(buildTest(section, 'a', COUNT, BY_EAR))).toEqual(ids(buildTest(section, 'a', COUNT, BY_EAR)));
    expect(new Set(seeds.map((seed) => ids(buildTest(section, seed, COUNT, BY_EAR)).join())).size).toBe(seeds.length);
  });

  it('gives every question answered on tiles its own answer among them', () => {
    for (const { question, choices } of buildTest(section, 'tiles', COUNT, BY_EAR)) {
      if (answerMode(question) !== 'label') continue;
      expect(choices).toContain(question.answer);
      expect(new Set(choices).size).toBe(choices?.length);
    }
  });

  it('gives a practice lesson of eight, the missed questions second and fourth, in the order missed, missed, other', () => {
    const asked = new Set<Skill>(cardPool(section).map(skillOfQuestion));
    for (const seed of seeds) {
      const test = buildTest(section, seed, COUNT, BY_EAR).map(({ question }) => question);
      for (const missed of [[test[0], test[1]], [test[4], test[11]], [test[7], test[9]]] as Question[][]) {
        const practice = buildPractice(section, `${seed}-p`, missed);
        const mine = new Set(missed.map(skillOfQuestion));
        expect(practice).toHaveLength(8);
        expect(new Set(ids(practice)).size, ids(practice).join()).toBe(8);
        // The first one missed comes second, after one like it. The other comes fourth.
        expect(ids(practice)[1]).toBe(missed[0]?.id);
        expect(ids(practice)[3]).toBe(missed[1]?.id);
        skills(practice).forEach((skill, place) => {
          if (place === 2 || place === 5) expect(mine.has(skill) && asked.size > mine.size, `${place}: ${skill}`).toBe(false);
          // Another skill stands in only when the missed ones have run out of questions.
          else if (!mine.has(skill)) expect(cardPool(section).filter((question) => mine.has(skillOfQuestion(question))).length, `${place}: ${skill}`).toBeLessThan(8);
        });
      }
    }
  });

  it('gives a practice lesson on a little of everything when nothing was missed', () => {
    const practice = buildPractice(section, 'none', []);
    expect(practice).toHaveLength(8);
    expect(new Set(ids(practice)).size).toBe(8);
    expect(new Set(skills(practice)).size).toBeGreaterThanOrEqual(5);
  });
});

describe('a practice lesson', () => {
  const pool = cardPool(SECTION_1);
  const of = (skill: Skill, count: number) => pool.filter((question) => skillOfQuestion(question) === skill).slice(0, count);

  it('gives two missed skills three questions each, taking turns', () => {
    for (const seed of seeds) {
      const [a, b] = [of('name', 1)[0], of('find', 1)[0]] as [Question, Question];
      const all = skills(buildPractice(SECTION_1, seed, [a, b]));
      const own = [0, 1, 3, 4, 6, 7].map((place) => all[place]);
      expect(own.filter((skill) => skill === 'name')).toHaveLength(3);
      expect(own.filter((skill) => skill === 'find')).toHaveLength(3);
      expect(all[0]).not.toBe(all[1]);
      expect(all[3]).not.toBe(all[4]);
      expect(all[6]).not.toBe(all[7]);
      expect(all[1]).toBe('name');
    }
  });

  it('gives one missed skill all six', () => {
    const all = skills(buildPractice(SECTION_1, 'one', of('find', 2)));
    expect([0, 1, 3, 4, 6, 7].map((place) => all[place])).toEqual(Array.from({ length: 6 }, () => 'find'));
    expect(all[2]).not.toBe('find');
    expect(all[5]).not.toBe('find');
  });
});

describe("a mastered card's arrangement", () => {
  const note: ArrangedNote = { midi: 60, start: 0, length: 1, level: 0.2 };
  const problems = (mastered: readonly ArrangedNote[]) => sectionProblems({ ...SECTION_1, card: { ...SECTION_1.card, mastered } }).join('\n');

  it('may be there or not', () => {
    expect(sectionProblems(SECTION_1)).toEqual([]);
    expect(problems([{ ...note, stop: 0 }, { ...note, start: 0.5, midi: 72 }])).toBe('');
  });

  it.each([
    ['no notes', [], /has no notes/],
    ['a note off the piano', [{ ...note, midi: 200 }], /can't be played.*at 0/],
    ['a note before the one ahead of it', [{ ...note, start: 1 }, note], /out of order, at 1/],
    ['a note with no length', [{ ...note, length: 0 }], /at 0/],
    ['a note too loud', [{ ...note, level: 2 }], /at 0/],
    ['a note with no fade', [{ ...note, release: 0 }], /at 0/],
    ['a stop the tune lacks', [{ ...note, stop: 40 }], /at 0/],
  ] as [string, readonly ArrangedNote[], RegExp][])('is refused with %s', (_name, mastered, problem) => {
    expect(problems(mastered)).toMatch(problem);
  });
});

describe('how much of a mastery test is by ear', () => {
  const byEar = (items: readonly LessonItem[]) => items.filter(({ question }) => isListening(question)).length;

  it('is as many as asked for, the tune counted, where the section has them', () => {
    for (const seed of seeds.slice(0, 20)) {
      for (const want of [3, 6, 9]) {
        expect(byEar(buildTest(SECTION_1, seed, 12, want)), `${seed} ${want}`).toBe(want);
        expect(byEar(buildTest(STAND_IN, seed, 12, want)), `${seed} ${want}`).toBe(want);
      }
      // The tune's one is by ear whatever is asked for.
      expect(byEar(buildTest(SECTION_1, seed, 12, 0)), seed).toBe(1);
    }
  });

  it('with none asked for, shares every skill alike, as a practice lesson does', () => {
    const all = skills(buildTest(SECTION_1, 'even', 11));
    for (const skill of ['build', 'hearChord', 'find', 'name', 'hearNote'] as const) expect(all.filter((one) => one === skill), skill).toHaveLength(2);
  });
});

describe('a practice lesson after three misses', () => {
  it('brings all three back, second, fourth, and seventh, each once, whatever skills they are and whichever skill has the turn', () => {
    for (const section of SECTIONS) {
      for (const seed of seeds.slice(0, 30)) {
        const test = buildTest(section, seed, COUNT, BY_EAR).map(({ question }) => question);
        for (const places of [[0, 1, 2], [2, 6, 11], [9, 10, 11], [0, 5, 10]]) {
          const missed = places.map((place) => test[place] as Question);
          const practice = ids(buildPractice(section, `${seed}-three`, missed));
          expect(practice).toHaveLength(8);
          expect(new Set(practice).size, practice.join()).toBe(8);
          for (const { id } of missed) expect(practice.filter((one) => one === id), `${seed} ${places.join()} ${id}`).toHaveLength(1);
          expect(missed.map(({ id }) => practice.indexOf(id)).sort((a, b) => a - b)).toEqual([1, 3, 6]);
        }
      }
    }
  });
});
