import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/core/day';
import type { LocalDate } from '../../src/core/day';
import { questionIdAt } from '../../src/core/question-id';
import { SECTION_1 } from '../../src/courses/theory';
import {
  MAJOR_KEYS, VOICINGS, buildDailyReview, buildLesson, createQuestion, dueQuestionIds, familyMembers, heardNotes, isListening, questionById, reviewKey, reviewSchedule,
  skillOf, voiceRooted,
} from '../../src/engine';
import type { ReviewAnswer } from '../../src/engine';
import { askFor } from '../../src/lesson/asks';

const DAY: LocalDate = '2026-12-07';
const NEXT = addDays(DAY, 1);
const answer = (questionId: string, correct: boolean, day: LocalDate = DAY): ReviewAnswer => ({ questionId, correct, day });
const SEEDS = Array.from({ length: 40 }, (_, i) => `seed-${i}`);

describe('a heard chord in a spacing of its own', () => {
  it('has a version 2 ID that says its spacing, and is built again from it', () => {
    const question = createQuestion({ kind: 'nameChord', key: 'C', chord: '4', presentation: 'hear', voicing: 'mid' });
    expect(question.id).toBe('v2:nameChord:C:4:hear:mid');
    expect(questionById(question.id)).toEqual(question);
    expect(question.answer).toBe('4');
    expect(isListening(question)).toBe(true);
    expect(skillOf(question.id)).toBe('hearChord');
  });

  it('has its root at the bottom: close from the C below middle C, close from middle C, or spread wide', () => {
    const notes = (voicing: (typeof VOICINGS)[number], chord: '1' | '4' | '5' | '6m' = '4') => createQuestion({ kind: 'nameChord', key: 'C', chord, presentation: 'hear', voicing }).notes;
    expect(notes('low')).toEqual([53, 57, 60]);
    expect(notes('mid')).toEqual([65, 69, 72]);
    expect(notes('wide')).toEqual([53, 60, 69]);
    expect(notes('low', '1')).toEqual([48, 52, 55]);
    expect(notes('wide', '6m')).toEqual([57, 64, 72]);
    for (const key of MAJOR_KEYS) for (const chord of ['1', '2m', '3m', '4', '5', '6m'] as const) for (const voicing of VOICINGS) {
      const voiced = voiceRooted(key, chord, voicing);
      expect(voiced.midi[0] as number % 12, `${key} ${chord} ${voicing}`).toBe(voiced.pitchClasses[0]);
      expect([...voiced.midi].sort((a, b) => a - b)).toEqual(voiced.midi);
      expect(new Set(voiced.midi.map((midi) => midi % 12))).toEqual(new Set(voiced.pitchClasses));
      expect(Math.min(...voiced.midi)).toBeGreaterThanOrEqual(48);
      expect(Math.max(...voiced.midi)).toBeLessThanOrEqual(84);
    }
  });

  it('leaves every version 1 question as it shipped', () => {
    const heard = createQuestion({ kind: 'nameChord', key: 'C', chord: '4', presentation: 'hear' });
    expect(heard.id).toBe('v1:nameChord:C:4:hear');
    expect(heard.voicing).toBeUndefined();
    expect(questionById('v1:nameChord:C:4:hear')).toEqual(heard);
  });

  it('is the only version 2 question: every other version 2 ID, and a spacing on anything else, builds nothing', () => {
    for (const id of ['v2:nameChord:C:4:see:mid', 'v2:nameChord:C:4:hear', 'v2:nameChord:C:4:hear:tall', 'v2:spellChord:C:1', 'v2:hearNote:C:5', 'v1:nameChord:C:4:hear:mid', 'v3:nameChord:C:4:hear:mid', 'v2:nameChord:C:9:hear:mid']) {
      expect(questionById(id), id).toBeNull();
    }
    expect(() => createQuestion({ kind: 'nameChord', key: 'C', chord: '4', presentation: 'see', voicing: 'mid' })).toThrow(/Only a heard chord/);
    expect(() => createQuestion({ kind: 'nameChord', key: 'C', chord: '5-7', presentation: 'hear', voicing: 'mid' })).toThrow(/not a triad/);
    expect(questionIdAt(2, 'nameChord', 'C', '4', 'hear', 'mid')).toBe('v2:nameChord:C:4:hear:mid');
    expect(() => questionIdAt(3, 'nameChord', 'C')).toThrow(/version/);
  });

  it('sounds as it is spaced, and shows on the keys from its root', () => {
    const item = (voicing?: 'low' | 'wide') => ({ question: createQuestion({ kind: 'nameChord', key: 'C', chord: '1', presentation: 'hear', ...(voicing ? { voicing } : {}) }), choices: ['1', '4', '5'], review: false });
    const wide = askFor(item('wide'));
    expect(wide).toMatchObject({ form: 'listen', target: [60, 64, 67], voiced: [48, 55, 64], answer: '1' });
    const plain = askFor(item());
    expect(plain.form === 'listen' && plain.voiced).toBeUndefined();
  });
});

describe('a review family', () => {
  it('is a chord heard in any key and any spacing, or a note heard in any key', () => {
    expect(reviewKey('v1:nameChord:C:4:hear')).toBe('hear:4');
    expect(reviewKey('v1:nameChord:G:4:hear')).toBe('hear:4');
    expect(reviewKey('v2:nameChord:G:4:hear:wide')).toBe('hear:4');
    expect(reviewKey('v1:nameChord:Am:4m:hear')).toBe('hear:4m');
    expect(reviewKey('v1:hearNote:C:5')).toBe('hearNote:5');
    expect(reviewKey('v1:hearNote:G:5')).toBe('hearNote:5');
  });

  it('is one question for everything else, named by its ID', () => {
    for (const id of ['v1:nameChord:C:4:see', 'v1:spellChord:G:5', 'v1:findNote:C:5', 'v1:nameNote:C:5', 'v1:followChange:C:1-4-5', 'v1:tuneChord:C:amazing-grace:6', 'v9:someKind:x', 'q', 'not an id']) {
      expect(reviewKey(id)).toBe(id);
      expect(familyMembers(reviewKey(id))).toBeNull();
    }
  });

  it('lists every question in it, each of which names the same family', () => {
    const members = familyMembers('hear:4') ?? [];
    const ids = members.map(({ id }) => id);
    expect(ids).toEqual(expect.arrayContaining(['v1:nameChord:C:4:hear', 'v2:nameChord:C:4:hear:low', 'v2:nameChord:C:4:hear:mid', 'v2:nameChord:C:4:hear:wide', 'v1:nameChord:G:4:hear', 'v2:nameChord:G:4:hear:wide']));
    expect(new Set(ids).size).toBe(ids.length);
    for (const { id } of members) expect(reviewKey(id)).toBe('hear:4');
    for (const { id } of familyMembers('hearNote:5') ?? []) expect(reviewKey(id)).toBe('hearNote:5');
    expect(familyMembers('hearNote:5')?.map(({ id }) => id)).toContain('v1:hearNote:G:5');
    // A chord in four notes has no spacing of its own yet, so its family is version 1 alone.
    expect(familyMembers('hear:5-7')?.every(({ id }) => id.startsWith('v1:'))).toBe(true);
  });

  it('builds nothing for a family that names no chord or note, as a pasted backup might', () => {
    for (const family of ['hear:zzz', 'hear:9', 'hearNote:8', 'hearNote:x', 'hear:', 'hear:4:more']) expect(familyMembers(family)).toBeNull();
    expect(reviewSchedule([answer('v1:nameChord:C:zzz:hear', false)], NEXT)).toHaveLength(1);
    expect(buildLesson(SECTION_1, 'low-note', [answer('v1:nameChord:C:zzz:hear', false)], NEXT, 'a').items.filter((item) => item.review)).toEqual([]);
  });
});

describe('review, by family', () => {
  it('moves a family on whichever of its questions was answered, and names the one answered last', () => {
    const history = [answer('v1:nameChord:C:4:hear', false, '2026-12-01'), answer('v2:nameChord:G:4:hear:low', true, '2026-12-02')];
    expect(reviewSchedule(history, '2026-12-02')).toEqual([{ family: 'hear:4', questionId: 'v2:nameChord:G:4:hear:low', box: 1, dueDay: '2026-12-04', lastDay: '2026-12-02', missDays: 1 }]);
    // A miss on any of them, on any day, brings the family back the next day.
    history.push(answer('v2:nameChord:C:4:hear:wide', false, '2026-12-04'));
    expect(reviewSchedule(history, '2026-12-04')).toMatchObject([{ family: 'hear:4', questionId: 'v2:nameChord:C:4:hear:wide', box: 0, dueDay: '2026-12-05', missDays: 2 }]);
    expect(dueQuestionIds(history, '2026-12-05')).toEqual(['v2:nameChord:C:4:hear:wide']);
  });

  it('keeps seeing a chord and hearing it apart, and one chord apart from another', () => {
    const history = [answer('v1:nameChord:C:4:hear', false), answer('v1:nameChord:C:4:see', true), answer('v1:nameChord:C:5:hear', true)];
    expect(reviewSchedule(history, DAY).map(({ family, box }) => [family, box])).toEqual([['hear:4', 0], ['hear:5', 1], ['v1:nameChord:C:4:see', 1]]);
  });

  it('counts answers saved before there were families, under the family each is in', () => {
    const old = ['2026-11-01', '2026-11-03', '2026-11-07'].map((day) => answer('v1:nameChord:C:5:hear', true, day as LocalDate));
    expect(reviewSchedule(old, '2026-11-07')).toMatchObject([{ family: 'hear:5', questionId: 'v1:nameChord:C:5:hear', box: 3, dueDay: '2026-11-15' }]);
  });
});

describe('a due family in a lesson', () => {
  const lesson = 'low-note';
  const reviews = (history: readonly ReviewAnswer[], seed: string) => buildLesson(SECTION_1, lesson, history, NEXT, seed).items.filter((item) => item.review).map((item) => item.question.id);

  it('comes back as the same chord, in a key the lesson may ask, and never as the question asked last', () => {
    const back = new Set(SEEDS.flatMap((seed) => reviews([answer('v1:nameChord:C:1:hear', false)], seed)));
    expect(back).toEqual(new Set(['v2:nameChord:C:1:hear:low', 'v2:nameChord:C:1:hear:mid', 'v2:nameChord:C:1:hear:wide']));
    // After a spaced one, the plain one is among those it can come back as.
    const after = new Set(SEEDS.flatMap((seed) => reviews([answer('v2:nameChord:C:4:hear:low', false)], seed)));
    expect(after).toEqual(new Set(['v1:nameChord:C:4:hear', 'v2:nameChord:C:4:hear:mid', 'v2:nameChord:C:4:hear:wide']));
  });

  it('never comes back under another ID as the very notes it was missed on', () => {
    // The 4 as version 1 has it and the 4 spaced `mid` are the same three notes.
    const [plain, mid] = [questionById('v1:nameChord:C:4:hear'), questionById('v2:nameChord:C:4:hear:mid')];
    expect(plain?.kind === 'nameChord' && mid?.kind === 'nameChord' && heardNotes(plain).join() === heardNotes(mid).join()).toBe(true);
    expect(new Set(SEEDS.flatMap((seed) => reviews([answer('v1:nameChord:C:4:hear', false)], seed)))).toEqual(new Set(['v2:nameChord:C:4:hear:low', 'v2:nameChord:C:4:hear:wide']));
    expect(new Set(SEEDS.flatMap((seed) => reviews([answer('v2:nameChord:C:4:hear:mid', false)], seed)))).toEqual(new Set(['v2:nameChord:C:4:hear:low', 'v2:nameChord:C:4:hear:wide']));
  });

  it('builds the same lesson again from the same seed', () => {
    const history = [answer('v1:nameChord:C:4:hear', false), answer('v1:nameChord:C:1:hear', false), answer('v1:hearNote:C:3', false)];
    for (const seed of SEEDS.slice(0, 10)) expect(buildLesson(SECTION_1, lesson, history, NEXT, seed)).toEqual(buildLesson(SECTION_1, lesson, history, NEXT, seed));
  });

  it('takes one place however many of its questions were missed', () => {
    const history = [answer('v1:nameChord:C:4:hear', false), answer('v2:nameChord:C:4:hear:low', false), answer('v2:nameChord:C:4:hear:wide', false)];
    for (const seed of SEEDS.slice(0, 10)) expect(reviews(history, seed).filter((id) => reviewKey(id) === 'hear:4')).toHaveLength(1);
  });

  it('leaves a question that is a family of its own exactly as it was', () => {
    expect(reviews([answer('v1:spellChord:C:4', false)], 'a')).toEqual(['v1:spellChord:C:4']);
    expect(reviews([answer('v1:nameChord:C:4:see', false)], 'a')).toEqual(['v1:nameChord:C:4:see']);
  });

  it('has the tiles of the lesson it is asked in, like any review', () => {
    const built = buildLesson(SECTION_1, lesson, [answer('v1:nameChord:C:4:hear', false)], NEXT, 'a').items.find((item) => item.review);
    expect(built?.choices).toEqual(['1', '4', '5']);
  });
});

describe('a due family in the lesson a section keeps for review', () => {
  const heard = (history: readonly ReviewAnswer[], seed: string) => buildLesson(SECTION_1, 's1-practice', history, NEXT, seed).items.map((item) => item.question).filter((question) => question.kind === 'nameChord' && question.presentation === 'hear');

  it('comes back in a by-ear place once, as another of its questions, and no chord is asked in the same spacing twice', () => {
    const history = [answer('v1:nameChord:C:1:hear', false)];
    for (const seed of SEEDS.slice(0, 20)) {
      const asked = heard(history, seed);
      expect(asked).toHaveLength(4);
      expect(new Set(asked.map(({ id }) => id)).size).toBe(4);
      // The due chord is there, in a spacing other than the one it was missed in.
      expect(asked.some(({ id }) => /^v2:nameChord:C:1:hear:(low|mid|wide)$/.test(id))).toBe(true);
      for (const { id } of asked) expect(id).toMatch(/^v2:nameChord:C:[145]:hear:(low|mid|wide)$/);
    }
    // What is due comes first once. After that the places draw any chord, so the due one doesn't fill them all.
    const ones = SEEDS.map((seed) => heard(history, seed).filter(({ id }) => reviewKey(id) === 'hear:1').length);
    expect(Math.min(...ones)).toBe(1);
    expect(ones.filter((count) => count === 4)).toHaveLength(0);
  });

  it('asks four chords by ear when none is due, any of the three in any spacing, so the last is not known from the ones before', () => {
    const lasts = new Set<string>();
    for (const seed of SEEDS) {
      const asked = heard([], seed);
      expect(asked).toHaveLength(4);
      expect(new Set(asked.map(({ id }) => id)).size).toBe(4);
      for (const { id } of asked) expect(id).toMatch(/^v2:nameChord:C:[145]:hear:(low|mid|wide)$/);
      // A chord can come twice, in another spacing.
      lasts.add(`${new Set(asked.slice(0, 3).map(({ id }) => reviewKey(id))).size}:${reviewKey(asked[3]?.id ?? '')}`);
    }
    expect(lasts.size).toBeGreaterThan(3);
  });
});

describe('an ID this build does not write', () => {
  it('is a family of its own, whatever it looks like, and moves no family this build knows', () => {
    for (const id of ['v9:nameChord:C:4:hear', 'v1:nameChord:C:4:hear:mid', 'v2:nameChord:C:4:hear', 'v3:nameChord:C:4:hear:mid', 'v2:hearNote:C:5', 'v1:hearNote:C:5:more']) expect(reviewKey(id)).toBe(id);
    // The right version and shape, with a spacing, a key, a chord, or a note this build doesn't have.
    for (const id of ['v2:nameChord:C:4:hear:tall', 'v2:nameChord:X:4:hear:mid', 'v1:nameChord:X:4:hear', 'v1:nameChord:C:9:hear', 'v2:nameChord:C:9:hear:mid', 'v1:hearNote:X:5', 'v1:hearNote:C:8', 'v1:hearNote:C:05']) {
      expect(questionById(id), id).toBeNull();
      expect(reviewKey(id), id).toBe(id);
    }
    const history = [answer('v1:nameChord:C:4:hear', true, '2026-12-01'), answer('v9:nameChord:C:4:hear', false, '2026-12-03')];
    expect(reviewSchedule(history, '2026-12-03').map(({ family, box }) => [family, box])).toEqual([['hear:4', 1], ['v9:nameChord:C:4:hear', 0]]);
    expect(buildLesson(SECTION_1, 'low-note', [answer('v9:nameChord:C:4:hear', false)], NEXT, 'a').items.filter((item) => item.review)).toEqual([]);
    const tall = [answer('v1:nameChord:C:4:hear', true, '2026-12-01'), answer('v2:nameChord:C:4:hear:tall', false, '2026-12-03')];
    expect(reviewSchedule(tall, '2026-12-03').map(({ family, box }) => [family, box])).toEqual([['hear:4', 1], ['v2:nameChord:C:4:hear:tall', 0]]);
    expect(buildLesson(SECTION_1, 'low-note', [answer('v2:nameChord:C:4:hear:tall', false)], NEXT, 'a').items.filter((item) => item.review)).toEqual([]);
  });
});

describe('what a heard chord sounds', () => {
  it('is what the lesson plays, for every chord of section 1 in every form', () => {
    for (const chord of ['1', '2m', '3m', '4', '5', '6m'] as const) for (const key of ['C', 'G'] as const) for (const voicing of [undefined, ...VOICINGS]) {
      const question = createQuestion({ kind: 'nameChord', key, chord, presentation: 'hear', ...(voicing ? { voicing } : {}) });
      const ask = askFor({ question, choices: ['1', '4'], review: false });
      expect(ask.form === 'listen' && (ask.voiced ?? ask.target), question.id).toEqual(heardNotes(question));
    }
  });
});

describe('a due family in the daily review', () => {
  it('comes back once, as a question not asked last, and the rest of the review leaves its family alone', () => {
    const history = [answer('v1:nameChord:C:4:hear', false)];
    for (const seed of SEEDS.slice(0, 20)) {
      const items = buildDailyReview(SECTION_1, history, NEXT, seed).items;
      const four = items.filter((item) => reviewKey(item.question.id) === 'hear:4');
      expect(four).toHaveLength(1);
      expect(four[0]?.review).toBe(true);
      expect(four[0]?.question.id).not.toBe('v1:nameChord:C:4:hear');
      expect(items).toHaveLength(10);
    }
  });
});
