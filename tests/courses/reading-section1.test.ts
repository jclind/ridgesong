/**
 * What section 1 of the reading course teaches, and what a learner can't work out without
 * reading. Its order, its pools, and its checkpoint are checked with every other section's in
 * `every-section.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/core/day';
import { READING } from '../../src/courses';
import { buildDailyReview, buildLesson, checkAnswer, createQuestion, isListening, lessonPool, mayAsk, questionById, scoreParts, sectionPool, seededRandom, staffPosition, writtenNotes } from '../../src/engine';
import type { GivenAnswer, LessonItem, Question, Random, ReviewAnswer, Score, SectionSpec } from '../../src/engine';
import { checkpointVerdict } from '../../src/progress';

const section = READING.sections[0] as SectionSpec;
const DAY = '2026-12-31';
const SEEDS = Array.from({ length: 60 }, (_, index) => `run-${index}`);
const built = (lesson: string, seed: string, answers: readonly ReviewAnswer[] = []): readonly LessonItem[] => buildLesson(section, lesson, answers, DAY, seed).items;
const checkpoint = section.lessons.at(-1)?.id ?? '';
const scoresOf = (question: Question): readonly Score[] => ('score' in question ? [question.score] : 'scores' in question ? question.scores : []);
const pool = sectionPool(section);
const ofKind = <Kind extends Question['kind']>(kind: Kind) => pool.filter((question): question is Extract<Question, { kind: Kind }> => question.kind === kind);
/** How often the commonest of a list of answers comes. */
const commonest = (answers: readonly unknown[]) => {
  const counts = new Map<string, number>();
  for (const answer of answers) counts.set(JSON.stringify(answer), (counts.get(JSON.stringify(answer)) ?? 0) + 1);
  return Math.max(...counts.values()) / answers.length;
};

describe('the first five notes', () => {
  it('goes from two landmarks to a line in time, with practice fifth and a checkpoint last', () => {
    expect(section.lessons.map(({ id }) => id)).toEqual(['two-landmarks', 'steps', 'long-and-short', 'skips', 'r1-practice', 'both', 'in-time', 'r1-checkpoint']);
    expect(section.lessons.map(({ teaches }) => teaches)).toEqual([['landmarks'], ['steps'], ['lengths'], ['skips', 'hear-a-line'], [], ['both'], ['in-time'], []]);
  });

  it('never leaves middle C to G, and never asks for a leap to be read or heard', () => {
    for (const question of pool) {
      for (const note of scoresOf(question).flatMap(writtenNotes)) expect(note.midi !== null && note.midi >= 60 && note.midi <= 67, question.id).toBe(true);
      for (const score of scoresOf(question)) {
        const places = writtenNotes(score).flatMap(({ pitch }) => (pitch ? [staffPosition(pitch)] : []));
        // The one leap is between the two landmarks, each of which is known by sight.
        if (question.kind === 'playLine' && places.every((place) => place === 0 || place === 4)) continue;
        for (const [i, place] of places.slice(1).entries()) expect(Math.abs(place - (places[i] ?? 0)), question.id).toBeLessThanOrEqual(2);
      }
    }
  });

  it('has lines from the first lesson on', () => {
    for (const lesson of section.lessons) expect(built(lesson.id, 'run').filter(({ question }) => question.kind === 'playLine').length, lesson.id).toBeGreaterThanOrEqual(2);
  });

  it('builds a question again from its ID alone, whatever drew it', () => {
    for (const question of pool) expect(questionById(question.id), question.id).toEqual(question);
  });

  it('ends its checkpoint on its own tune, two bars at a time, note for note', () => {
    for (const seed of SEEDS) {
      const last = built(checkpoint, seed).slice(-2).flatMap(({ question }) => scoresOf(question)).flatMap(writtenNotes);
      expect(last.map(({ pitch, beats }) => [pitch ? staffPosition(pitch) : null, beats])).toEqual(section.tune.stops.map(({ position, beats }) => [position, beats]));
    }
  });

  it('gives its tune away nowhere before that', () => {
    const notes = (score: Score) => scoreParts(score)[3] ?? '';
    const tune = section.lessons.at(-1)?.slots.slice(-2).flatMap(({ pool: specs }) => specs.map(createQuestion)).flatMap(scoresOf).map(notes);
    for (const lesson of section.lessons.slice(0, -1)) for (const question of lessonPool(lesson)) for (const score of scoresOf(question)) expect(tune, question.id).not.toContain(notes(score));
    expect(JSON.stringify(section.lessons.map(({ title, teach }) => [title, teach?.title, teach?.text]))).not.toContain('Mary');
  });

  it('has no two lines to play in one lesson\'s pools with the same notes and other lengths', () => {
    for (const lesson of section.lessons) for (const slot of lesson.slots) {
      const played = slot.pool.flatMap((spec) => (spec.kind === 'playLine' && spec.score.bars.length > 1 ? [writtenNotes(spec.score).map(({ midi }) => midi).join()] : []));
      expect(new Set(played).size / Math.max(1, played.length), lesson.id).toBeGreaterThan(played.length ? 0.9 : -1);
    }
  });

  it('draws a line nobody has seen while there is one, and asks no question twice in a sitting', () => {
    const seen: ReviewAnswer[] = [];
    for (let sitting = 0; sitting < 6; sitting++) {
      const items = built('both', `again-${sitting}`, seen);
      expect(new Set(items.map(({ question }) => question.id)).size).toBe(10);
      for (const { question, review } of items) {
        if (question.kind === 'playLine' && !review) expect(seen.some(({ questionId }) => questionId === question.id), question.id).toBe(false);
        seen.push({ questionId: question.id, correct: true, day: addDays(DAY, -1) });
      }
    }
  });

  it('brings a missed line back as another line of the same kind', () => {
    const missed = createQuestion({ kind: 'playLine', score: ofKind('playLine').find(({ id }) => id.includes('4-4') && !id.includes('_') && /h/.test(id) === false)?.score as Score });
    const back = built('skips', 'run', [{ questionId: missed.id, correct: false, day: addDays(DAY, -1) }]).filter(({ review }) => review);
    expect(back).toHaveLength(1);
    expect(back[0]?.question.kind).toBe('playLine');
    expect(back[0]?.question.id).not.toBe(missed.id);
  });

  it('gives its practice lesson lines nobody has seen, and one single note at most', () => {
    // Everything the lessons before it asked, answered right the day before, a miss in each.
    for (const seed of SEEDS.slice(0, 20)) {
      const log: ReviewAnswer[] = [];
      section.lessons.slice(0, 4).forEach((lesson, index) => built(lesson.id, `${seed}-${lesson.id}`, log).forEach(({ question }, place) => log.push({ questionId: question.id, correct: place !== 2, day: addDays(DAY, index - 4) })));
      const items = built('r1-practice', seed, log);
      for (const { question } of items) if (question.kind !== 'playNote' && question.kind !== 'readNote' && !question.id.includes(':free:')) expect(log.some(({ questionId }) => questionId === question.id), question.id).toBe(false);
      expect(items.filter(({ question }) => question.kind === 'playNote' || question.kind === 'readNote').length).toBeLessThanOrEqual(2);
    }
  });

  it('brings back every kind of question it asks, the first lesson\'s lines among them', () => {
    for (const [index, lesson] of section.lessons.slice(0, -2).entries()) for (const question of lessonPool(lesson)) {
      if (question.kind === 'playInTime') continue;
      const next = section.lessons.slice(index + 1).find((later) => later.slots.some((slot) => slot.yields) && later.reviews.some((idea) => section.ideasOf(question)?.includes(idea)));
      // Telling lines apart is practiced in lessons of its own, and no place for a review holds it.
      if (!next || question.kind === 'whichLine') continue;
      const back = built(next.id, 'run', [{ questionId: question.id, correct: false, day: addDays(DAY, -1) }]).filter(({ review }) => review);
      expect(back.length, `${question.id} in ${next.id}`).toBe(1);
    }
  });

  it('fills a review of the day with lines never played', () => {
    const lines = pool.filter(({ kind }) => kind === 'playLine').slice(0, 200).map(({ id }): ReviewAnswer => ({ questionId: id, correct: true, day: DAY }));
    for (const seed of SEEDS.slice(0, 10)) for (const { question, review } of buildDailyReview(section, lines, DAY, seed).items) if (!review && question.kind === 'playLine') expect(lines.some(({ questionId }) => questionId === question.id), question.id).toBe(false);
  });

  it('never reviews a line the learner has not been taught to read', () => {
    const everything = pool.map((question): ReviewAnswer => ({ questionId: question.id, correct: false, day: addDays(DAY, -1) }));
    for (const [index, lesson] of section.lessons.entries()) for (const seed of SEEDS.slice(0, 10)) for (const { question } of built(lesson.id, seed, everything)) expect(mayAsk(section, index + 1, question), `${lesson.id}: ${question.id}`).toBe(true);
  });

  it('has ten questions for a review each day once it is finished, with nothing about a chord', () => {
    for (const seed of SEEDS.slice(0, 10)) {
      const items = buildDailyReview(section, pool.slice(0, 40).map(({ id }) => ({ questionId: id, correct: true, day: addDays(DAY, -9) })), DAY, seed).items;
      expect(items).toHaveLength(10);
      expect(new Set(items.map(({ question }) => question.id)).size).toBe(10);
      for (const { question } of items) expect(['readNote', 'playNote', 'playLine', 'playInTime', 'markRhythm', 'whichLine']).toContain(question.kind);
    }
  });
});

describe('what a learner cannot do without reading', () => {
  const FIVE = [60, 62, 64, 65, 67];
  const oneOf = <Item>(list: readonly Item[], random: Random) => list[Math.floor(random() * list.length)] as Item;
  /** Ways to answer from everything on the screen but where the notes sit: how many there are, how many bars, and the keys. */
  const BLIND: Readonly<Record<string, (question: Question, random: Random) => GivenAnswer>> = {
    'any of the five keys': (question, random) => guess(question, random, (count) => Array.from({ length: count }, () => oneOf(FIVE, random))),
    'a walk by step from any key': (question, random) => guess(question, random, (count) => walk(count, random, [-1, 0, 1])),
    'a walk by step and skip': (question, random) => guess(question, random, (count) => walk(count, random, [-2, -1, 0, 1, 2])),
    'up and down from home': (question, random) => guess(question, random, (count) => Array.from({ length: count }, (_, i) => FIVE[[0, 1, 2, 1][i % 4] ?? 0] ?? 60)),
  };
  function walk(count: number, random: Random, moves: readonly number[]): number[] {
    let at = Math.floor(random() * 5);
    return Array.from({ length: count }, (_, i) => {
      if (i > 0) at = Math.min(4, Math.max(0, at + oneOf(moves, random)));
      return FIVE[at] ?? 60;
    });
  }
  function guess(question: Question, random: Random, keys: (count: number) => number[]): GivenAnswer {
    // Someone who counts the notes of a bar and never looks at them: one, two, and four can only go one way.
    if (question.kind === 'markRhythm') return question.score.bars.flatMap((bar, k) => oneOf([[[1]], [[1, 3]], [[1, 2, 3], [1, 3, 4], [1, 2, 4]], [[1, 2, 3, 4]]][bar.length - 1] ?? [[]], random).map((beat) => `${k * 4 + beat}`));
    if (Array.isArray(question.answer)) return keys(question.answer.length);
    return question.kind === 'readNote' ? oneOf(['C', 'D', 'E', 'F', 'G'], random) : oneOf(['A', 'B', 'C'], random);
  }

  it('passes the checkpoint fewer than once in two hundred tries, whichever way they guess', () => {
    for (const [name, answer] of Object.entries(BLIND)) {
      let passed = 0;
      for (let i = 0; i < 2000; i++) {
        const random = seededRandom(`blind:${name}:${i}`);
        const right = built(checkpoint, `blind-${i}`).filter(({ question }) => checkAnswer(question, answer(question, random))).length;
        if (checkpointVerdict({ asked: 10, right, earMissed: 0 }).passed) passed += 1;
      }
      expect(passed, name).toBeLessThan(10);
    }
  });

  it('gets a line of four notes or more right by guessing less than one time in twenty, and a line of two bars almost never', () => {
    const score = (questions: readonly Question[]) => Math.max(...Object.entries(BLIND).map(([name, answer]) => {
      const random = seededRandom(name);
      let right = 0;
      for (let i = 0; i < 4000; i++) {
        const question = oneOf(questions, random);
        if (checkAnswer(question, answer(question, random))) right += 1;
      }
      return right / 4000;
    }));
    const four = ofKind('playLine').filter((question) => question.answer.length === 4);
    const long = ofKind('playLine').filter((question) => question.score.bars.length === 2);
    expect(score(four)).toBeLessThan(0.05);
    expect(score(long)).toBeLessThan(0.01);
  });

  it('has a bar of three notes in every rhythm to mark, so counting the notes gets one in three at best', () => {
    const rhythms = ofKind('markRhythm');
    for (const { id, score } of rhythms) expect(score.bars.some((bar) => bar.length === 3), id).toBe(true);
    const random = seededRandom('counting');
    const right = Array.from({ length: 4000 }, () => oneOf(rhythms, random)).filter((question) => checkAnswer(question, guess(question, random, () => []))).length / 4000;
    expect(right).toBeLessThan(0.34);
  });

  it('starts a line of one bar on more than one rhythm', () => {
    for (const kind of ['playLine', 'playInTime'] as const) {
      const shapes = new Set(ofKind(kind).filter(({ score }) => score.bars.length === 1 && score.meter !== 'free').map(({ score }) => writtenNotes(score).map(({ beats }) => beats).join()));
      expect(shapes.size, kind).toBeGreaterThanOrEqual(3);
    }
  });

  it('has no one answer that is right often: not a line, not a rhythm, and not a letter of the three', () => {
    expect(commonest(ofKind('playLine').filter(({ score }) => score.bars.length === 2).map(({ answer }) => answer))).toBeLessThan(0.03);
    expect(commonest(ofKind('markRhythm').filter(({ score }) => score.bars.length === 1).map(({ answer }) => answer))).toBeLessThan(0.4);
    expect(commonest(ofKind('markRhythm').filter(({ score }) => score.bars.length === 2).map(({ answer }) => answer))).toBeLessThan(0.04);
    expect(commonest(ofKind('whichLine').map(({ answer }) => answer))).toBeLessThan(0.45);
  });

  it('cannot tell which of three lines plays by how it looks: the calmest and the widest are each right about as often as a guess', () => {
    const reach = (score: Score) => {
      const places = writtenNotes(score).flatMap(({ pitch }) => (pitch ? [staffPosition(pitch)] : []));
      return places.slice(1).reduce((sum, place, i) => sum + Math.abs(place - (places[i] ?? 0)), 0);
    };
    const heard = ofKind('whichLine');
    expect(heard.length).toBeGreaterThan(40);
    for (const best of [Math.min, Math.max]) {
      const right = heard.filter(({ scores, plays }) => {
        const all = scores.map(reach);
        return all.indexOf(best(...all)) === plays;
      }).length / heard.length;
      expect(right).toBeLessThan(0.45);
    }
  });

  it('counts the octave, which the theory course does not', () => {
    const [note] = ofKind('playNote');
    if (!note) throw new Error('no note to play');
    expect(checkAnswer(note, note.answer)).toBe(true);
    expect(checkAnswer(note, note.answer.map((midi) => midi + 12))).toBe(false);
    expect(checkAnswer(createQuestion({ kind: 'findNote', key: 'C', degree: 1 }), [72])).toBe(true);
  });

  it('asks nothing by ear in the checkpoint', () => {
    for (const seed of SEEDS) expect(built(checkpoint, seed).some(({ question }) => isListening(question))).toBe(false);
  });
});
