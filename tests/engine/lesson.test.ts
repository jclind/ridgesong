import { describe, expect, it } from 'vitest';
import type { LocalDate } from '../../src/core/day';
import { LESSON_LENGTH, buildDailyReview, buildLesson, choicesFor, lessonNumber, lessonPool, mayAsk, opensAt, questionById, reviewKey, sectionPool, seededRandom, shuffled, pick, taughtIn } from '../../src/engine';
import type { IdeaId, Question, QuestionSpec, ReviewAnswer, SectionSpec, SlotSpec } from '../../src/engine';

const DAY: LocalDate = '2026-12-07';
const find = (...degrees: (1 | 2 | 3 | 4 | 5 | 6 | 7)[]): readonly QuestionSpec[] => degrees.map((degree) => ({ kind: 'findNote', key: 'C', degree }));
const hear = (...degrees: (1 | 2 | 3 | 4 | 5 | 6 | 7)[]): readonly QuestionSpec[] => degrees.map((degree) => ({ kind: 'hearNote', key: 'C', degree }));
const ask = (pool: readonly QuestionSpec[], yields = false): SlotSpec => (yields ? { pool, yields } : { pool });
const ideasOf = (question: Question): readonly IdeaId[] | null => (question.kind === 'findNote' || question.kind === 'hearNote' ? [question.degree <= 4 ? 'low' : 'high'] : null);
const miss = (questionId: string): ReviewAnswer => ({ questionId, correct: false, day: '2026-12-06' });

/** A small made-up section: two lessons, the first with only four questions to its name. */
const tiny: SectionSpec = {
  id: 'tiny', title: 'Tiny', key: 'C', teaches: 'A little', tune: { id: 'tune', title: 'Tune', stops: [], chords: [] }, card: { words: '', beat: 0.5, chords: [], names: ['Amazing Grace', 'Another'] },
  ideas: [{ id: 'low', listeningDelay: 1 }, { id: 'high', listeningDelay: 1 }],
  chords: [], before: [], after: [], testOnly: [], ideasOf,
  lessons: [
    { id: 'low', title: 'Low', kind: 'lesson', teaches: ['low'], reviews: [], slots: Array.from({ length: 10 }, () => ask(find(1, 2, 3, 4))) },
    {
      id: 'high', title: 'High', kind: 'lesson', teaches: ['high'], reviews: ['low'],
      slots: [ask(find(5)), ask(find(5)), ask(find(5)), ask(find(6, 7)), ask(hear(1, 2, 3, 4)), ask(hear(1, 2, 3, 4)), ask(find(1, 2), true), ask(find(3, 4), true), ask(hear(1, 2, 3, 4)), ask(hear(1, 2, 3, 4))],
    },
  ],
};

describe('a seeded source of picks', () => {
  it('gives the same numbers for the same seed and different ones for another', () => {
    const [a, b, c] = [seededRandom('run-1'), seededRandom('run-1'), seededRandom('run-2')];
    const first = Array.from({ length: 20 }, a);
    expect(Array.from({ length: 20 }, b)).toEqual(first);
    expect(Array.from({ length: 20 }, c)).not.toEqual(first);
    for (const value of first) expect(value >= 0 && value < 1).toBe(true);
  });

  it('spreads its picks across a list', () => {
    const random = seededRandom('spread');
    const picks = Array.from({ length: 4000 }, () => pick([0, 1, 2, 3], random));
    for (const value of [0, 1, 2, 3]) expect(picks.filter((got) => got === value).length).toBeGreaterThan(850);
    expect(() => pick([], random)).toThrow();
  });

  it('shuffles a copy and keeps every item', () => {
    const items = [1, 2, 3, 4, 5, 6, 7, 8];
    const out = shuffled(items, seededRandom('x'));
    expect(items).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect([...out].sort()).toEqual(items);
    expect(new Set(Array.from({ length: 30 }, (_, index) => shuffled(items, seededRandom(`s${index}`)).join(''))).size).toBeGreaterThan(20);
  });
});

describe('where a lesson sits and what it may ask', () => {
  it('numbers lessons from 1 and refuses a lesson the section does not have', () => {
    expect(lessonNumber(tiny, 'low')).toBe(1);
    expect(lessonNumber(tiny, 'high')).toBe(2);
    expect(() => lessonNumber(tiny, 'nowhere')).toThrow();
    expect(() => buildLesson(tiny, 'nowhere', [], DAY, 'a')).toThrow();
  });

  it('opens a question when its idea is taught, and a listening question one delay later', () => {
    const q = (id: string) => questionById(id) as Question;
    expect(taughtIn(tiny, 'high')).toBe(2);
    expect(opensAt(tiny, q('v1:findNote:C:2'))).toBe(1);
    expect(opensAt(tiny, q('v1:hearNote:C:2'))).toBe(2);
    expect(opensAt(tiny, q('v1:findNote:C:6'))).toBe(2);
    expect(opensAt(tiny, q('v1:hearNote:C:6'))).toBe(3);
    expect(mayAsk(tiny, 1, q('v1:hearNote:C:2'))).toBe(false);
    expect(mayAsk(tiny, 2, q('v1:hearNote:C:2'))).toBe(true);
    expect(opensAt(tiny, q('v1:spellChord:C:1'))).toBe(Infinity);
  });

  it('counts each different question in a lesson and a section once', () => {
    expect(lessonPool(tiny.lessons[0] as SectionSpec['lessons'][number])).toHaveLength(4);
    expect(lessonPool(tiny.lessons[1] as SectionSpec['lessons'][number])).toHaveLength(11);
    expect(sectionPool(tiny)).toHaveLength(11);
  });
});

describe('a lesson whose pool is smaller than ten', () => {
  it('still has ten questions, repeats evenly, and never asks the same one twice in a row', () => {
    for (let index = 0; index < 100; index++) {
      const asked = buildLesson(tiny, 'low', [], DAY, `seed-${index}`).items.map((item) => item.question.id);
      expect(asked).toHaveLength(LESSON_LENGTH);
      expect(new Set(asked).size).toBe(4);
      const counts = [...new Set(asked)].map((id) => asked.filter((other) => other === id).length).sort();
      expect(counts).toEqual([2, 2, 3, 3]);
      asked.forEach((id, place) => expect(id, `seed-${index} place ${place}`).not.toBe(asked[place + 1]));
      // The four come round once before any comes round again.
      expect(new Set(asked.slice(0, 4)).size).toBe(4);
    }
  });
});

describe('a lesson with more places than questions in one pool', () => {
  it('draws from the rest of the lesson before it repeats anything', () => {
    for (let index = 0; index < 100; index++) {
      const asked = buildLesson(tiny, 'high', [], DAY, `seed-${index}`).items.map((item) => item.question.id);
      // Three places share a pool of one question. The second and third draw from the lesson's other pools.
      expect(asked[0]).toBe('v1:findNote:C:5');
      expect(asked.filter((id) => id === 'v1:findNote:C:5')).toHaveLength(1);
      expect(new Set(asked).size).toBe(LESSON_LENGTH);
    }
  });
});

describe('due reviews in a lesson', () => {
  const reviewIds = (history: readonly ReviewAnswer[]) => buildLesson(tiny, 'high', history, DAY, 'a').items.filter((item) => item.review).map((item) => item.question.id);

  it('take the places marked as yielding, and only as many as there are such places', () => {
    const history = [miss('v1:findNote:C:1'), miss('v1:findNote:C:2'), miss('v1:findNote:C:3'), miss('v1:findNote:C:4')];
    const built = buildLesson(tiny, 'high', history, DAY, 'a');
    expect(built.items.map((item) => item.review)).toEqual([false, false, false, false, false, false, true, true, false, false]);
    expect(reviewIds(history)).toEqual(['v1:findNote:C:1', 'v1:findNote:C:2']);
  });

  it('are not asked a second time by another place', () => {
    const history = [miss('v1:findNote:C:1'), miss('v1:hearNote:C:2')];
    for (let index = 0; index < 50; index++) {
      const { items } = buildLesson(tiny, 'high', history, DAY, `s${index}`);
      const asked = items.map((item) => item.question.id);
      expect(asked.filter((id) => id === 'v1:findNote:C:1')).toHaveLength(1);
      // A note heard is one thing to review in any key, and this made-up section takes any key. Another place may ask the same note in another key, as it may a chord.
      const heard = items.filter((item) => item.review && reviewKey(item.question.id) === 'hearNote:2');
      expect(heard).toHaveLength(1);
      expect(asked.filter((id) => id === heard[0]?.question.id)).toHaveLength(1);
    }
  });

  it('leave out an idea the lesson may not review', () => {
    // 'high' is this lesson's own new idea. It is not in the list of what the lesson may review.
    expect(reviewIds([miss('v1:findNote:C:6')])).toEqual([]);
  });

  it('are never taken by a checkpoint, even one that marks a place as yielding', () => {
    const checkpoint: SectionSpec = { ...tiny, lessons: [tiny.lessons[0] as SectionSpec['lessons'][number], { ...(tiny.lessons[1] as SectionSpec['lessons'][number]), kind: 'checkpoint' }] };
    const history = [miss('v1:findNote:C:1'), miss('v1:findNote:C:2')];
    expect(buildLesson(checkpoint, 'high', history, DAY, 'a').items.filter((item) => item.review)).toHaveLength(0);
    expect(buildLesson(tiny, 'high', history, DAY, 'a').items.filter((item) => item.review)).toHaveLength(2);
  });

  it('come only from days before today', () => {
    expect(reviewIds([{ questionId: 'v1:findNote:C:1', correct: false, day: DAY }])).toEqual([]);
  });
});

describe('answer tiles', () => {
  it('are four scale numbers in order, the right one among them, for a note question', () => {
    const question = questionById('v1:hearNote:C:6') as Question;
    for (let index = 0; index < 50; index++) {
      const choices = choicesFor(tiny, 2, question, seededRandom(`c${index}`)) as readonly string[];
      expect(choices).toHaveLength(4);
      expect(choices).toContain('6');
      expect([...choices].sort()).toEqual(choices);
    }
    expect(choicesFor(tiny, 2, questionById('v1:findNote:C:6') as Question, seededRandom('x'))).toBeUndefined();
  });
});

describe('a daily review in a section with fewer than ten questions', () => {
  it('still has ten', () => {
    const small: SectionSpec = { ...tiny, lessons: tiny.lessons.slice(0, 1) };
    expect(buildDailyReview(small, [], DAY, 'a').items).toHaveLength(LESSON_LENGTH);
  });
});
