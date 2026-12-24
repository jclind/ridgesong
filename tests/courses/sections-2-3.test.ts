import { describe, expect, it } from 'vitest';
import { THEORY } from '../../src/courses';
import { SECTION_2, SECTION_3, SECTION_4 } from '../../src/courses/theory';
import { buildLesson, isGuided, isListening, sectionsBefore } from '../../src/engine';
import type { LessonItem, SectionSpec } from '../../src/engine';
import { stopBeats } from '../../src/engine/tunes';

const SEEDS = Array.from({ length: 40 }, (_, index) => `run-${index}`);
const built = (section: SectionSpec, lesson: string, seed: string): readonly LessonItem[] => buildLesson(section, lesson, [], '2026-12-16', seed, sectionsBefore(THEORY, section)).items;
const kinds = (items: readonly LessonItem[]) => items.map(({ question }) => question.kind);

describe('sections 2 and 3 as data', () => {
  it('are in the theory course after section 1, each with its lessons in order', () => {
    expect(THEORY.sections.slice(1, 3)).toEqual([SECTION_2, SECTION_3]);
    expect(SECTION_2.lessons.map((lesson) => lesson.id)).toEqual(['hear-g', 'spell-g', 'move-a-chart', 'four-chords', 's2-practice', 'four-chords-in-g', 'tune-you-earned', 's2-checkpoint']);
    expect(SECTION_3.lessons.map((lesson) => lesson.id)).toEqual(['six-minor', 'six-minor-in-g', 'loops', 'which-is-home', 's3-practice', 'loops-in-g', 'under-a-tune', 's3-checkpoint']);
    for (const section of [SECTION_2, SECTION_3]) {
      expect(section.lessons.map((lesson) => lesson.review === true)).toEqual([false, false, false, false, true, false, false, false]);
      expect(section.lessons.at(-1)?.kind).toBe('checkpoint');
    }
  });

  it('keep every title to a line and every teaching screen to the shortest phone, as section 1 does', () => {
    for (const section of THEORY.sections) {
      for (const lesson of section.lessons) {
        expect(lesson.title.length, lesson.title).toBeLessThanOrEqual(17);
        if (!lesson.teach) continue;
        expect(lesson.teach.title.length, lesson.teach.title).toBeLessThanOrEqual(17);
        expect(lesson.teach.text.length, lesson.teach.title).toBeLessThanOrEqual(125);
        expect(lesson.teach.parts.length, lesson.teach.title).toBeLessThanOrEqual(4);
      }
    }
  });

  it('ask ten different questions in every lesson, whatever the run', () => {
    for (const section of [SECTION_2, SECTION_3]) {
      for (const lesson of section.lessons) {
        for (const seed of SEEDS) {
          const ids = built(section, lesson.id, seed).map(({ question }) => question.id);
          expect(new Set(ids).size, `${lesson.id} ${seed}`).toBe(10);
        }
      }
    }
  });

  it('section 2 hears G before it spells it: its first lesson asks for no note or chord of G by sight', () => {
    for (const seed of SEEDS) {
      for (const { question } of built(SECTION_2, 'hear-g', seed)) expect(isListening(question), question.id).toBe(true);
      expect(kinds(built(SECTION_2, 'hear-g', seed)).slice(0, 3)).toEqual(['nameChord', 'nameChord', 'nameChord']);
      expect(built(SECTION_2, 'hear-g', seed).slice(0, 3).every(({ question }) => isGuided(question))).toBe(true);
    }
  });

  it('section 2 names four chords in C first, and in G two lessons on', () => {
    const keysOf = (lesson: string) => new Set(SEEDS.flatMap((seed) => built(SECTION_2, lesson, seed).flatMap(({ question }) => (question.kind === 'pickChange' ? [question.key] : []))));
    expect([...keysOf('four-chords')]).toEqual(['C']);
    expect([...keysOf('four-chords-in-g')]).toEqual(['G']);
  });

  it("section 2 asks about section 1's tune in both keys and the first visit's in G, and about its own only in its mastery test", () => {
    const asked = new Set(SEEDS.flatMap((seed) => built(SECTION_2, 'tune-you-earned', seed).flatMap(({ question }) => (question.kind === 'tuneChord' ? [`${question.tune} ${question.key}`] : []))));
    expect([...asked].sort()).toEqual(['amazing-grace C', 'amazing-grace G', 'hot-cross-buns G']);
    // Two words of each tune, and no place that holds the same chord every time, or the same word twice.
    const answers = Array.from({ length: 10 }, () => new Set<string>());
    for (const seed of SEEDS) {
      const items = built(SECTION_2, 'tune-you-earned', seed);
      const tunes = items.flatMap(({ question }) => (question.kind === 'tuneChord' ? [question] : []));
      expect(tunes.map(({ tune }) => tune)).toEqual(['amazing-grace', 'hot-cross-buns', 'amazing-grace', 'hot-cross-buns']);
      expect(new Set(tunes.map(({ tune, syllable }) => `${tune} ${syllable}`)).size).toBe(4);
      items.forEach(({ question }, place) => { if (question.kind === 'tuneChord') answers[place]?.add(question.answer); });
    }
    expect(answers.filter((seen) => seen.size > 0).map((seen) => [...seen].sort().join())).toEqual(['1,4', '1,5', '1,4', '1,5']);
    expect(SECTION_2.testOnly.every((spec) => spec.kind === 'tuneChord' && spec.tune === SECTION_2.tune.id)).toBe(true);
    expect(SECTION_2.lessons.flatMap((lesson) => lesson.slots.flatMap((slot) => slot.pool)).some((spec) => spec.kind === 'tuneChord' && spec.tune === SECTION_2.tune.id)).toBe(false);
  });

  it("section 2's checkpoint is half by ear: a chord in G, four chords, a missing chord, a low note, and a chord in C", () => {
    for (const seed of SEEDS) {
      const items = built(SECTION_2, 's2-checkpoint', seed);
      expect(kinds(items)).toEqual(['nameChord', 'spellChord', 'pickChange', 'moveChart', 'fillChange', 'transposeChord', 'hearBass', 'readChart', 'nameChord', 'nameChord']);
      expect(items.filter(({ question }) => isListening(question))).toHaveLength(5);
      expect(items[8]?.question).toMatchObject({ key: 'C', presentation: 'hear' });
      expect(items.every(({ review }) => !review)).toBe(true);
    }
  });

  it('section 3 meets the 6m in C beside its answers, and hears it alone from the lesson after, in places that do not say which chord they hold', () => {
    let alone = 0;
    const places = Array.from({ length: 10 }, () => new Set<string>());
    for (const seed of SEEDS) {
      for (const { question } of built(SECTION_3, 'six-minor', seed)) {
        if (question.kind === 'nameChord' && question.presentation !== 'see' && question.chord === '6m') expect(isGuided(question), question.id).toBe(true);
      }
      const second = built(SECTION_3, 'six-minor-in-g', seed);
      if (second.some(({ question }) => question.kind === 'nameChord' && question.presentation === 'hear' && question.chord === '6m')) alone += 1;
      second.forEach(({ question }, place) => { if (question.kind === 'nameChord' && question.presentation === 'hear') places[place]?.add(question.chord); });
    }
    // Most sittings hear the 6m alone, and each place by ear has held more than one chord. It is one of three chords in four places, in every spacing, so neither the place nor the spacing says which.
    expect(alone / SEEDS.length).toBeGreaterThanOrEqual(0.8);
    for (const seen of places.filter((one) => one.size > 0)) expect(seen.size).toBeGreaterThanOrEqual(2);
  });

  it('section 3 tries a phrase with each ending once, then names the ending that was heard, and neither is in its checkpoint', () => {
    for (const seed of SEEDS) {
      const items = built(SECTION_3, 'which-is-home', seed);
      expect(kinds(items).slice(0, 3)).toEqual(['findHomeChord', 'fillChange', 'fillChange']);
      expect(kinds(items).filter((kind) => kind === 'findHomeChord')).toHaveLength(1);
      // A phrase heard whole with its last chord to name: the 1 or the 6m, and those two tiles.
      const endings = items.filter(({ question }) => question.kind === 'fillChange' && question.missing === 3);
      expect(endings).toHaveLength(3);
      for (const { question, choices } of endings) {
        expect(choices).toEqual(['1', '6m']);
        expect(['1', '6m']).toContain(question.answer);
      }
      expect(kinds(built(SECTION_3, 's3-checkpoint', seed))).not.toContain('findHomeChord');
      expect(built(SECTION_3, 's3-checkpoint', seed).some(({ question }) => question.kind === 'fillChange' && question.missing === 3)).toBe(false);
    }
    // Each opening comes with both endings, so the three numbers on the screen don't say which one sounded.
    const pool = SECTION_3.lessons[3]?.slots[1]?.pool.flatMap((spec) => (spec.kind === 'fillChange' ? [spec] : [])) ?? [];
    const byOpening = new Map<string, Set<string>>();
    for (const spec of pool) byOpening.set(`${spec.key} ${spec.steps.slice(0, 3).join(' ')}`, (byOpening.get(`${spec.key} ${spec.steps.slice(0, 3).join(' ')}`) ?? new Set()).add(spec.steps[3] ?? ''));
    expect(byOpening.size).toBe(6);
    for (const endings of byOpening.values()) expect([...endings].sort()).toEqual(['1', '6m']);
  });

  it("section 3's checkpoint is half by ear and builds the 6m, and no place by ear says which chord it holds", () => {
    const firsts = new Set<string>();
    for (const seed of SEEDS) {
      const items = built(SECTION_3, 's3-checkpoint', seed);
      expect(kinds(items)).toEqual(['nameChord', 'spellChord', 'pickChange', 'readChart', 'fillChange', 'spellChord', 'nameChord', 'moveChart', 'hearBass', 'nameChord']);
      expect(items.filter(({ question }) => isListening(question))).toHaveLength(5);
      expect(items[1]?.question).toMatchObject({ kind: 'spellChord', chord: '6m' });
      firsts.add(String(items[0]?.question.answer));
    }
    expect([...firsts].sort()).toEqual(['1', '4', '5', '6m']);
  });

  it("section 3's lesson about a tune uses one that is on no card, in the key the section's card is in", () => {
    const [tune] = THEORY.tunes ?? [];
    expect(tune?.id).toBe('loch-lomond');
    expect(THEORY.sections.map((section) => section.tune.id)).not.toContain(tune?.id);
    expect(tune?.key).toBe(SECTION_3.key);
    const asked = new Set(SEEDS.flatMap((seed) => built(SECTION_3, 'under-a-tune', seed).flatMap(({ question }) => (question.kind === 'tuneChord' ? [question.tune] : []))));
    expect([...asked]).toEqual(['loch-lomond']);
  });

  it('light the stops of each ridge on a steady beat as the tune plays: two beats apart after a pickup note, and one beat apart in section 4\'s tune of three beats a bar', () => {
    for (const [section, apart] of [[SECTION_2, 2], [SECTION_3, 2], [SECTION_4, 1]] as const) {
      const starts = stopBeats(section.tune);
      const at = (section.ridge ?? []).map((stop) => starts[stop] ?? -1);
      const gaps = at.slice(1).map((beat, index) => beat - (at[index] ?? 0));
      expect(at).toHaveLength(8);
      expect(gaps.slice(1).every((gap) => gap === apart), `${section.id} ${gaps.join(' ')}`).toBe(true);
      // The first stop is the tune's first note, a pickup or not, so the first gap is no longer than the rest.
      expect(at[0]).toBe(0);
      expect(gaps[0] === apart || gaps[0] === 1, `${section.id} ${gaps.join(' ')}`).toBe(true);
    }
  });
});
