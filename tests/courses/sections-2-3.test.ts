import { describe, expect, it } from 'vitest';
import { THEORY } from '../../src/courses';
import { SECTION_2, SECTION_3 } from '../../src/courses/theory';
import { buildLesson, isGuided, isListening, sectionsBefore } from '../../src/engine';
import type { LessonItem, SectionSpec } from '../../src/engine';
import { stopBeats } from '../../src/engine/tunes';

const SEEDS = Array.from({ length: 40 }, (_, index) => `run-${index}`);
const built = (section: SectionSpec, lesson: string, seed: string): readonly LessonItem[] => buildLesson(section, lesson, [], '2026-12-16', seed, sectionsBefore(THEORY, section)).items;
const kinds = (items: readonly LessonItem[]) => items.map(({ question }) => question.kind);

describe('sections 2 and 3 as data', () => {
  it('are in the theory course after section 1, each with its lessons in order', () => {
    expect(THEORY.sections.slice(1)).toEqual([SECTION_2, SECTION_3]);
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

  it("section 2 asks about section 1's tune in both keys, and about its own only in its mastery test", () => {
    const asked = new Set(SEEDS.flatMap((seed) => built(SECTION_2, 'tune-you-earned', seed).flatMap(({ question }) => (question.kind === 'tuneChord' ? [`${question.tune} ${question.key}`] : []))));
    expect([...asked].sort()).toEqual(['amazing-grace C', 'amazing-grace G']);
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

  it('section 3 meets the 6m in C beside its answers, and hears it alone from the lesson after', () => {
    for (const seed of SEEDS) {
      const first = built(SECTION_3, 'six-minor', seed);
      for (const { question } of first) {
        if (question.kind === 'nameChord' && question.presentation !== 'see' && question.chord === '6m') expect(isGuided(question), question.id).toBe(true);
        if ('key' in question && question.kind !== 'nameChord' && question.kind !== 'spellChord') expect(question.key === 'G' && JSON.stringify(question).includes('6m'), question.id).toBe(false);
      }
      expect(built(SECTION_3, 'six-minor-in-g', seed).some(({ question }) => question.kind === 'nameChord' && question.presentation === 'hear' && question.chord === '6m')).toBe(true);
    }
  });

  it('section 3 asks which ending is home in its fourth lesson and never in its checkpoint', () => {
    for (const seed of SEEDS) {
      expect(kinds(built(SECTION_3, 'which-is-home', seed)).filter((kind) => kind === 'findHomeChord')).toHaveLength(4);
      expect(kinds(built(SECTION_3, 's3-checkpoint', seed))).not.toContain('findHomeChord');
    }
  });

  it("section 3's checkpoint hears every chord, and the 6m at least twice", () => {
    for (const seed of SEEDS) {
      const items = built(SECTION_3, 's3-checkpoint', seed);
      const byEar = items.filter(({ question }) => isListening(question));
      expect(byEar).toHaveLength(5);
      const heard = byEar.flatMap(({ question }) => ('steps' in question ? question.steps : 'chord' in question ? [question.chord] : []));
      // The low note can be any chord's, so it is left out of the count.
      const counted = byEar.filter(({ question }) => question.kind !== 'hearBass').flatMap(({ question }) => ('steps' in question ? question.steps : 'chord' in question ? [question.chord] : []));
      for (const chord of ['1', '4', '5', '6m']) expect(heard, `${seed} ${chord}`).toContain(chord);
      expect(counted.filter((chord) => chord === '6m').length, seed).toBeGreaterThanOrEqual(2);
    }
  });

  it("section 3's lesson about a tune uses one that is on no card, in the key the section's card is in", () => {
    const [tune] = THEORY.tunes ?? [];
    expect(tune?.id).toBe('loch-lomond');
    expect(THEORY.sections.map((section) => section.tune.id)).not.toContain(tune?.id);
    expect(tune?.key).toBe(SECTION_3.key);
    const asked = new Set(SEEDS.flatMap((seed) => built(SECTION_3, 'under-a-tune', seed).flatMap(({ question }) => (question.kind === 'tuneChord' ? [question.tune] : []))));
    expect([...asked]).toEqual(['loch-lomond']);
  });

  it('light the stops of each ridge on a steady beat as the tune plays, two beats apart after a pickup note', () => {
    for (const section of [SECTION_2, SECTION_3]) {
      const starts = stopBeats(section.tune);
      const at = (section.ridge ?? []).map((stop) => starts[stop] ?? -1);
      const gaps = at.slice(1).map((beat, index) => beat - (at[index] ?? 0));
      expect(at).toHaveLength(8);
      expect(gaps.slice(1).every((gap) => gap === 2), `${section.id} ${gaps.join(' ')}`).toBe(true);
      expect([1, 2]).toContain(gaps[0]);
    }
  });
});
