import { describe, expect, it } from 'vitest';
import { THEORY } from '../../src/courses';
import { SECTION_3, SECTION_4 } from '../../src/courses/theory';
import { TUNES, buildDailyReview, buildLesson, buildTest, createQuestion, isGuided, isListening, sectionPool, sectionsBefore, stopBeats } from '../../src/engine';
import type { LessonItem, Question } from '../../src/engine';
import { askFor } from '../../src/lesson/asks';
import { POLICY } from '../../src/progress';

const SEEDS = Array.from({ length: 40 }, (_, index) => `run-${index}`);
const EARLIER = sectionsBefore(THEORY, SECTION_4);
const built = (lesson: string, seed: string): readonly LessonItem[] => buildLesson(SECTION_4, lesson, [], '2026-12-23', seed, EARLIER).items;
const kinds = (items: readonly LessonItem[]) => items.map(({ question }) => question.kind);
/** Every key a question is in: one, or the two a chord or a chart moves between. */
const keysOf = (question: Question): readonly string[] => (question.kind === 'transposeChord' || question.kind === 'moveChart' ? [question.sourceKey, question.targetKey] : [question.key]);

describe('section 4 as data', () => {
  it('is in the theory course after section 3, with its lessons in order', () => {
    expect(THEORY.sections[3]).toBe(SECTION_4);
    expect(SECTION_4).toMatchObject({ id: 'key-of-d', key: 'D', title: 'The key of D' });
    expect(SECTION_4.lessons.map((lesson) => lesson.id)).toEqual(['hear-d', 'spell-d', 'charts-in-d', 'loops-in-d', 's4-practice', 'three-keys', 'tunes-in-d', 's4-checkpoint']);
    expect(SECTION_4.lessons.map((lesson) => lesson.review === true)).toEqual([false, false, false, false, true, false, false, false]);
    expect(SECTION_4.lessons.at(-1)?.kind).toBe('checkpoint');
    // The same four chords as section 3, so a question either section asks has the same tiles.
    expect(SECTION_4.chords.map(({ chord }) => chord)).toEqual(SECTION_3.chords.map(({ chord }) => chord));
  });

  it('asks ten different questions in every lesson, whatever the run', () => {
    for (const lesson of SECTION_4.lessons) {
      for (const seed of SEEDS) {
        const ids = built(lesson.id, seed).map(({ question }) => question.id);
        expect(new Set(ids).size, `${lesson.id} ${seed}`).toBe(10);
      }
    }
  });

  it('hears D before it spells it: the first lesson is all by ear, with nothing heard beside its answers, on four tiles', () => {
    for (const seed of SEEDS) {
      const items = built('hear-d', seed);
      for (const { question } of items) {
        expect(isListening(question), question.id).toBe(true);
        expect(keysOf(question), question.id).toEqual(['D']);
      }
      // The ear has named these four chords for two sections, so none is compared with its answers first.
      expect(items.some(({ question }) => isGuided(question))).toBe(false);
      expect(kinds(items).slice(0, 8)).toEqual(['nameChord', 'hearBass', 'nameChord', 'fillChange', 'nameChord', 'hearBass', 'fillChange', 'nameChord']);
      for (const { question, choices } of items) if (question.kind === 'nameChord') expect(choices, question.id).toEqual(['1', '4', '5', '6m']);
    }
  });

  it('always asks for one of D\'s two black keys and always builds the 6m and the 5, which have them, in the lesson that spells D', () => {
    for (const seed of SEEDS) {
      const items = built('spell-d', seed);
      expect(items[0]?.question, seed).toMatchObject({ key: 'D' });
      expect([3, 7], seed).toContain(items[0]?.question.kind === 'findNote' || items[0]?.question.kind === 'nameNote' ? items[0].question.degree : 0);
      expect(items[3]?.question, seed).toMatchObject({ kind: 'spellChord', key: 'D', chord: '6m' });
      expect(items[5]?.question, seed).toMatchObject({ kind: 'spellChord', key: 'D', chord: '5' });
    }
  });

  it('shows the 6m in D turned over, F# under B and D, because the keyboard ends at E, and its lesson teaches it that way', () => {
    const shown = (chord: '1' | '4' | '5' | '6m') => {
      const ask = askFor({ question: createQuestion({ kind: 'nameChord', key: 'D', chord, presentation: 'see' }), choices: ['1', '4', '5', '6m'], review: false });
      return ask.form === 'shown' ? ask.shown : [];
    };
    expect([shown('1'), shown('4'), shown('5')]).toEqual([[62, 66, 69], [67, 71, 74], [69, 73, 76]]);
    expect(shown('6m')).toEqual([66, 71, 74]);
    const teach = SECTION_4.lessons.find(({ id }) => id === 'spell-d')?.teach;
    expect(teach?.parts.at(-1)).toMatchObject({ label: '6m', notes: [66, 71, 74] });
    expect(teach?.text).toMatch(/F# goes under the B, and it is still Bm/);
    // The lesson before it plays the three chords that fit the keys from their roots, and leaves the 6m to its questions.
    expect(SECTION_4.lessons[0]?.teach?.parts.map(({ label }) => label)).toEqual(['1', '4', '5']);
  });

  it('is answered in D until the lesson on three keys, which asks in all three', () => {
    // A chord or a chart can come from C or G before then. What the learner builds or names is in D.
    for (const lesson of SECTION_4.lessons.slice(0, 5)) for (const question of lesson.slots.flatMap((slot) => slot.pool.map(createQuestion))) expect(keysOf(question).at(-1), `${lesson.id} ${question.id}`).toBe('D');
    for (const lesson of ['hear-d', 'spell-d']) for (const question of SECTION_4.lessons.find(({ id }) => id === lesson)?.slots.flatMap((slot) => slot.pool.map(createQuestion)) ?? []) expect(keysOf(question), `${lesson} ${question.id}`).toEqual(['D']);
    const seen = new Set<string>();
    for (const seed of SEEDS) {
      const items = built('three-keys', seed);
      // A chord to name by sight in a key that has to be read, then one built in D, then one built in D and moved out of it.
      expect(items[0]?.question).toMatchObject({ kind: 'nameChord', presentation: 'see' });
      expect(items[4]?.question).toMatchObject({ kind: 'nameChord', presentation: 'see' });
      expect(items[1]?.question).toMatchObject({ kind: 'spellChord', key: 'D' });
      expect(items[2]?.question).toMatchObject({ kind: 'transposeChord', sourceKey: 'D' });
      for (const { question } of items) for (const key of keysOf(question)) seen.add(key);
    }
    expect([...seen].sort()).toEqual(['C', 'D', 'G']);
  });

  it('names two chords of a loop before all four in D, holds two loops named whole, and builds a change on the keys', () => {
    for (const seed of SEEDS) {
      const items = built('loops-in-d', seed);
      expect(kinds(items).slice(0, 8)).toEqual(['pickChange', 'pickChange', 'pickChange', 'hearBass', 'pickChange', 'fillChange', 'readChart', 'followChange']);
      expect(items.slice(0, 5).flatMap(({ question }) => (question.kind === 'pickChange' ? [question.given?.length ?? 0] : []))).toEqual([2, 2, 0, 0]);
      for (const { question } of items.slice(0, 7)) expect(keysOf(question), question.id).toEqual(['D']);
    }
  });

  it('asks about two tunes the learner has, moved to D: a word of each over the chords it is known by, then four words that may be over a second set', () => {
    const answers = Array.from({ length: 10 }, () => new Set<string>());
    for (const seed of SEEDS) {
      const items = built('tunes-in-d', seed);
      const tunes = items.flatMap(({ question }) => (question.kind === 'tuneChord' ? [question] : []));
      expect(kinds(items).slice(0, 8)).toEqual(['tuneChord', 'tuneChord', 'tuneChord', 'spellChord', 'tuneChord', 'fillChange', 'tuneChord', 'tuneChord']);
      expect(tunes.map(({ tune, key }) => `${tune} ${key}`)).toEqual(['auld-lang-syne D', 'loch-lomond D', 'auld-lang-syne D', 'loch-lomond D', 'auld-lang-syne D', 'loch-lomond D']);
      expect(tunes.slice(0, 2).some(({ second }) => second)).toBe(false);
      expect(new Set(tunes.map(({ id }) => id)).size).toBe(6);
      // The lesson names no loop whole of its own, so a sitting with three due ones is not four.
      expect(items.slice(0, 8).some(({ question }) => question.kind === 'pickChange')).toBe(false);
      items.forEach(({ question }, place) => { if (question.kind === 'tuneChord') answers[place]?.add(question.answer); });
    }
    // No place holds a fixed chord, and every place has all four tiles.
    expect(answers.filter((seen) => seen.size > 0).map((seen) => [...seen].sort().join())).toEqual(Array(6).fill('1,4,5,6m'));
    const slots = SECTION_4.lessons.find(({ id }) => id === 'tunes-in-d')?.slots ?? [];
    // Over the chords a tune is known by, a word that is said twice has a different chord each time.
    for (const place of [0, 1]) {
      const byWord = new Map<string, Set<string>>();
      for (const question of slots[place]?.pool.map(createQuestion) ?? []) if (question.kind === 'tuneChord') byWord.set(question.syllable, (byWord.get(question.syllable) ?? new Set()).add(question.answer));
      expect([...byWord.values()].some((chords) => chords.size === 2), `place ${place + 1}`).toBe(true);
    }
    // In the places that may be over the second set, every word has one chord under it in one set and another in the other, and is a beat long or more.
    for (const place of [2, 4, 6, 7]) {
      const byWord = new Map<number, Set<string>>();
      const pool = slots[place]?.pool.map(createQuestion) ?? [];
      for (const question of pool) {
        if (question.kind !== 'tuneChord') continue;
        byWord.set(question.stop, (byWord.get(question.stop) ?? new Set()).add(`${question.second ? 'second' : 'own'} ${question.answer}`));
        expect(TUNES[question.tune].stops[question.stop]?.beats, question.id).toBeGreaterThanOrEqual(1);
      }
      expect(byWord.size).toBeGreaterThanOrEqual(4);
      for (const [stop, seen] of byWord) {
        expect([...seen].map((one) => one.split(' ')[0]).sort(), `place ${place + 1}, stop ${stop}`).toEqual(['own', 'second']);
        expect(new Set([...seen].map((one) => one.split(' ')[1])).size, `place ${place + 1}, stop ${stop}`).toBe(2);
      }
    }
  });

  it('asks about its own tune only in its mastery test, and only words that have one chord under them in its own set and another in its second', () => {
    expect(SECTION_4.testOnly.every((spec) => spec.kind === 'tuneChord' && spec.tune === SECTION_4.tune.id && spec.key === 'D')).toBe(true);
    expect(SECTION_4.lessons.flatMap((lesson) => lesson.slots.flatMap((slot) => slot.pool)).some((spec) => spec.kind === 'tuneChord' && spec.tune === SECTION_4.tune.id)).toBe(false);
    const byWord = new Map<string, Set<string>>();
    for (const question of SECTION_4.testOnly.map(createQuestion)) if (question.kind === 'tuneChord') byWord.set(question.syllable, (byWord.get(question.syllable) ?? new Set()).add(question.answer));
    // So no word of the test's last question can be answered from the word alone.
    expect([...byWord].map(([word, chords]) => `${word} ${[...chords].sort().join('/')}`)).toEqual(['of 1/4', 'ev 1/6m', 'ery 1/6m', 'tune 1/6m', 'my 1/6m', 'heart 4/6m']);
    const last = Array.from({ length: 400 }, (_, index) => buildTest(SECTION_4, `tune-${index}`, POLICY.test.questions, POLICY.test.byEar).at(-1));
    for (const item of last) expect(item?.choices).toEqual(['1', '4', '6m']);
    const sets = last.filter((item) => item?.question.kind === 'tuneChord' && item.question.second).length / last.length;
    expect(sets).toBeGreaterThan(0.3);
    expect(sets).toBeLessThan(0.7);
    const heart = new Set(last.flatMap((item) => (item?.question.kind === 'tuneChord' && item.question.syllable === 'heart' ? [item.question.answer] : [])));
    expect([...heart].sort()).toEqual(['4', '6m']);
  });

  it('every tune question has its tune to play, on notes a piano has', () => {
    const specs = [...SECTION_4.lessons.flatMap((lesson) => lesson.slots.flatMap((slot) => slot.pool)), ...SECTION_4.testOnly].filter((spec) => spec.kind === 'tuneChord');
    expect(specs.length).toBeGreaterThan(20);
    for (const spec of specs) {
      const ask = askFor({ question: createQuestion(spec), choices: ['1', '4', '5', '6m'], review: false }, { section: SECTION_4, course: THEORY });
      expect(ask.form).toBe('tune');
      if (ask.form === 'tune') expect(ask.tune.notes.every(([midi]) => midi >= 55 && midi <= 84), createQuestion(spec).id).toBe(true);
    }
  });

  it('has a checkpoint that is half by ear, in three keys, with no review in it, and three places by sight that need one of D\'s black keys', () => {
    const firsts = new Set<string>();
    const keys = new Set<string>();
    const black = (question: Question): boolean => {
      // F# is the 3 of D and C# its 7. The 1 and the 6m have F#, and the 5 has C#.
      if (question.kind === 'findNote' || question.kind === 'nameNote') return question.key === 'D' && (question.degree === 3 || question.degree === 7);
      if (question.kind === 'spellChord') return question.key === 'D' && question.chord !== '4';
      if (question.kind === 'transposeChord') return [question.sourceKey, question.targetKey].includes('D') && question.degree !== 4;
      return false;
    };
    for (const seed of SEEDS) {
      const items = built('s4-checkpoint', seed);
      expect(kinds(items).map((kind) => (kind === 'findNote' || kind === 'nameNote' ? 'note' : kind))).toEqual(['nameChord', 'spellChord', 'pickChange', 'note', 'fillChange', 'transposeChord', 'nameChord', 'moveChart', 'hearBass', 'nameChord']);
      expect(items.filter(({ question }) => isListening(question))).toHaveLength(5);
      expect(items[2]?.question.kind === 'pickChange' ? items[2].question.given?.length : 0).toBe(2);
      expect(items.every(({ review }) => !review)).toBe(true);
      // A pass allows two misses, so a learner who never learned F# and C# has no pass.
      expect(items.filter(({ question }) => black(question)), seed).toHaveLength(3);
      firsts.add(String(items[0]?.question.answer));
      for (const { question } of items) for (const key of keysOf(question)) keys.add(key);
    }
    expect([...firsts].sort()).toEqual(['1', '4', '5', '6m']);
    expect([...keys].sort()).toEqual(['C', 'D', 'G']);
  });

  it('asks for a chord by sight whose keys are another chord in another key, so the key has to be read', () => {
    const pool = SECTION_4.lessons.find(({ id }) => id === 'three-keys')?.slots[0]?.pool.map(createQuestion) ?? [];
    const byKeys = new Map<string, Set<string>>();
    for (const question of pool) if (question.kind === 'nameChord') byKeys.set([...question.answer === '6m' ? ['6m'] : [], ...question.notes.map((midi) => midi % 12).sort((a, b) => a - b)].join(), (byKeys.get([...question.answer === '6m' ? ['6m'] : [], ...question.notes.map((midi) => midi % 12).sort((a, b) => a - b)].join()) ?? new Set()).add(`${question.key} ${question.answer}`));
    // G, B, D in three keys, C, E, G and D, F#, A in two, and each key's 6m.
    const majors = [...byKeys].filter(([keys]) => !keys.startsWith('6m')).map(([, seen]) => [...seen].sort().join());
    expect(majors.sort()).toEqual(['C 1,G 4', 'C 5,D 4,G 1', 'D 1,G 5']);
    expect(new Set(pool.map(({ answer }) => answer as string))).toEqual(new Set(['1', '4', '5', '6m']));
  });

  it('gives a mastery test questions in D and in the keys before it, six of them by ear', () => {
    const keys = new Set<string>();
    for (const seed of SEEDS) {
      const test = buildTest(SECTION_4, seed, POLICY.test.questions, POLICY.test.byEar);
      expect(test).toHaveLength(POLICY.test.questions);
      expect(test.filter(({ question }) => isListening(question))).toHaveLength(POLICY.test.byEar);
      expect(test.at(-1)?.question).toMatchObject({ kind: 'tuneChord', tune: 'come-thou-fount', key: 'D' });
      for (const { question } of test) for (const key of keysOf(question)) keys.add(key);
    }
    expect([...keys].sort()).toEqual(['C', 'D', 'G']);
  });

  it('keeps the two tiles section 3 gave a phrase with its ending to name, so a due one has them in every lesson here and in the review', () => {
    const endings = sectionPool(SECTION_3).filter((question) => SECTION_3.tilesOf?.has(question.id));
    expect(endings).toHaveLength(12);
    expect([...(SECTION_4.tilesOf?.keys() ?? [])].sort()).toEqual(endings.map(({ id }) => id).sort());
    // No lesson here asks one.
    expect(sectionPool(SECTION_4).some((question) => SECTION_4.tilesOf?.has(question.id))).toBe(false);
    for (const ending of endings) {
      const missed = [{ questionId: ending.id, correct: false, day: '2026-12-22' as const }];
      for (const seed of SEEDS.slice(0, 5)) {
        // The practice lesson's two places for what is due take questions by sight, and the checkpoint takes no review.
        const lessons = SECTION_4.lessons.filter((lesson) => lesson.kind === 'lesson' && !lesson.review);
        const items = [...lessons.flatMap((lesson) => buildLesson(SECTION_4, lesson.id, missed, '2026-12-23', seed, EARLIER).items), ...buildDailyReview(SECTION_4, missed, '2026-12-23', seed, EARLIER).items];
        const back = items.filter(({ question }) => question.id === ending.id);
        expect(back, `${ending.id} ${seed}`).toHaveLength(lessons.length + 1);
        for (const { choices } of back) expect(choices, ending.id).toEqual(['1', '6m']);
      }
    }
  });

  it('lights the stops of its ridge on every beat from the first note, and ends on the highest note of the tune', () => {
    const starts = stopBeats(SECTION_4.tune);
    const at = (SECTION_4.ridge ?? []).map((stop) => starts[stop] ?? -1);
    expect(at).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    const heights = SECTION_4.tune.stops.map((stop) => stop.position);
    expect(heights[SECTION_4.ridge?.at(-1) ?? 0]).toBe(Math.max(...heights));
  });
});
