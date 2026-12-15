import { describe, expect, it } from 'vitest';
import type { LocalDate } from '../../src/core/day';
import { COURSES, THEORY } from '../../src/courses';
import { PLANNED } from '../../src/courses/theory/planned';
import { SECTION_1 } from '../../src/courses/theory/section1';
import { STAND_IN, withStandIn } from '../../src/courses/theory/stand-in';
import { LESSON_LENGTH, buildDailyReview, buildLesson, chordByNumber, courseProblems, isGuided, isListening, lessonPool, mayAsk, noteName, opensAt, pitchClass, scale, sectionPool, taughtIn } from '../../src/engine';
import { stopNotes } from '../../src/home/ridge';
import { askFor } from '../../src/lesson/asks';

const course = withStandIn(THEORY);
const DAY: LocalDate = '2026-12-08';
const numbered = STAND_IN.lessons.map((lesson, index) => ({ lesson, at: index + 1 }));

describe("section 2's stand-in", () => {
  it('is in no course the app ships', () => {
    for (const shipped of Object.values(COURSES)) expect(shipped.sections).not.toContain(STAND_IN);
  });

  it('takes the place of the first section nobody has written, and has nothing wrong with its data', () => {
    expect(course.sections).toEqual([SECTION_1, STAND_IN]);
    expect(course.planned).toEqual(PLANNED.slice(1));
    expect(STAND_IN.key).toBe(PLANNED[0]?.key);
    expect(courseProblems(course)).toEqual([]);
  });

  it('marks every ID it saves, so none can be taken for the real section later', () => {
    expect(STAND_IN.id).toMatch(/stand-in/);
    for (const lesson of STAND_IN.lessons) expect(lesson.id).toMatch(/^stand-in-/);
  });

  it('has a lesson for each stop of the ridge that was planned, the last a checkpoint', () => {
    expect(stopNotes(STAND_IN)).toEqual(PLANNED[0]?.shape);
    expect(STAND_IN.lessons).toHaveLength(8);
    expect(STAND_IN.lessons.map((lesson) => lesson.kind)).toEqual([...Array<string>(7).fill('lesson'), 'checkpoint']);
  });

  it('plays the first phrase of Nettleton as it is printed: two pickup notes and two bars of three', () => {
    expect(STAND_IN.tune.stops.map(({ position, beats }) => [position + 1, beats])).toEqual([[3, 0.5], [2, 0.5], [1, 1], [1, 1], [3, 0.5], [5, 0.5], [2, 1], [2, 1]]);
    // Each chord of the card is the plain chord the tune names there, in G.
    STAND_IN.card.chords.forEach(({ beat, notes }, i) => {
      const under = STAND_IN.tune.chords[i];
      expect(under?.beat).toBe(beat);
      const want = chordByNumber('G', under?.chord ?? '1').pitchClasses;
      expect([...new Set(notes.map((midi) => midi % 12))].sort()).toEqual([...want].sort());
    });
  });

  it('teaches only notes of G, and every chord as it is spelled there', () => {
    expect(scale('G').map(noteName)).toEqual(['G', 'A', 'B', 'C', 'D', 'E', 'F#']);
    const inG = new Set(scale('G').map(pitchClass));
    for (const { lesson } of numbered) {
      for (const part of lesson.teach?.parts ?? []) {
        if (lesson.id === 'stand-in-back') {
          expect(part.notes.map((midi) => midi % 12)).toEqual(chordByNumber('C', part.label as '1').pitchClasses);
        } else if (part.together) {
          expect(part.notes.map((midi) => midi % 12), `${lesson.id} ${part.label}`).toEqual(chordByNumber('G', part.label as '1').pitchClasses);
        } else for (const midi of part.notes) expect(inG.has(midi % 12), `${midi}`).toBe(true);
      }
    }
  });

  it.each(numbered)('lesson $at asks ten different questions, each taught by then and past its delay, on keys the keyboard has', ({ lesson, at }) => {
    expect(lessonPool(lesson).length).toBeGreaterThanOrEqual(LESSON_LENGTH);
    for (let run = 0; run < 40; run++) {
      const { items } = buildLesson(STAND_IN, lesson.id, [], DAY, `run-${run}`, [SECTION_1]);
      expect(new Set(items.map(({ question }) => question.id)).size).toBe(LESSON_LENGTH);
      for (const item of items) {
        expect(mayAsk(STAND_IN, at, item.question), item.question.id).toBe(true);
        const ask = askFor(item, { course });
        const keys = ask.form === 'keys' ? ask.steps.flatMap((step) => step.want) : ask.form === 'shown' ? ask.shown : ask.form === 'change' || ask.form === 'chart' || ask.form === 'home' ? [] : ask.target;
        for (const midi of keys) expect(midi >= 60 && midi <= 76, `${ask.text} ${midi}`).toBe(true);
      }
      if (lesson.teaches.length) expect(STAND_IN.ideasOf(items[0]?.question as never)?.some((idea) => lesson.teaches.includes(idea))).toBe(true);
    }
    for (const idea of lesson.reviews) expect(taughtIn(STAND_IN, idea)).toBeLessThan(at);
  });

  it('waits a lesson before it tests the ear alone, and lets a chord be compared with its answers in the lesson that teaches it', () => {
    const listening = sectionPool(STAND_IN).filter(isListening);
    expect(listening.filter(isGuided).length).toBeGreaterThan(0);
    for (const question of listening) {
      const taught = Math.max(...(STAND_IN.ideasOf(question) ?? []).map((idea) => taughtIn(STAND_IN, idea)));
      if (isGuided(question)) expect(opensAt(STAND_IN, question), question.id).toBe(taught);
      else expect(opensAt(STAND_IN, question), question.id).toBeGreaterThan(taught);
    }
  });

  it('has a checkpoint with the mix of section 1, and a daily review of ten', () => {
    for (let run = 0; run < 20; run++) {
      const asked = buildLesson(STAND_IN, 'stand-in-checkpoint', [], DAY, `run-${run}`).items.map(({ question }) => question);
      expect(asked.filter(isListening)).toHaveLength(3);
      expect(asked.filter((question) => question.kind === 'spellChord' || question.kind === 'followChange')).toHaveLength(5);
    }
    expect(buildDailyReview(STAND_IN, [], DAY, 'a', [SECTION_1]).items).toHaveLength(LESSON_LENGTH);
  });
});
