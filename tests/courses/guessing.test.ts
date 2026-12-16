/**
 * What a learner can't work out from the screen alone. Each rule here closes a shortcut a
 * review of the lessons found: an answer the visible chords give away, a place in a
 * checkpoint that always holds the same chord, an answer tile that is never right.
 */
import { describe, expect, it } from 'vitest';
import { THEORY } from '../../src/courses';
import { buildLesson, buildTest, cardPool, createQuestion, isGuided, isListening, sectionsBefore } from '../../src/engine';
import type { LessonItem, QuestionSpec, SectionSpec } from '../../src/engine';
import { POLICY } from '../../src/progress';

const SEEDS = Array.from({ length: 60 }, (_, index) => `run-${index}`);
const built = (section: SectionSpec, lesson: string, seed: string): readonly LessonItem[] => buildLesson(section, lesson, [], '2026-12-16', seed, sectionsBefore(THEORY, section)).items;
const specsOf = (section: SectionSpec): readonly QuestionSpec[] => section.lessons.flatMap((lesson) => lesson.slots.flatMap((slot) => slot.pool));
const share = (counts: Map<string, number>, of: string) => (counts.get(of) ?? 0) / [...counts.values()].reduce((sum, n) => sum + n, 0);

describe('a change heard with a chord left out', () => {
  it('shows chords that never say which one is missing: each thing the screen can show has every taught chord as its answer', () => {
    for (const section of THEORY.sections) {
      const tiles = section.chords.length;
      const seen = new Map<string, Set<string>>();
      for (const spec of specsOf(section)) {
        // A phrase with its ending to name has two tiles of its own, and is held to its own rule with section 3.
        if (spec.kind !== 'fillChange' || (spec.missing === 3 && section.id === 'six-minor' && ['1', '6m'].includes(spec.steps[3] ?? '') && spec.steps.length === 4 && ['1 4 5', '6m 4 5', '6m 5 4'].includes(spec.steps.slice(0, 3).join(' ')))) continue;
        const shown = `${spec.key} ${spec.steps.map((step, place) => (place === spec.missing ? '?' : step)).join(' ')}`;
        seen.set(shown, (seen.get(shown) ?? new Set()).add(spec.steps[spec.missing] ?? ''));
      }
      expect(seen.size, section.id).toBeGreaterThanOrEqual(3);
      for (const [shown, answers] of seen) expect(answers.size, `${section.id}: ${shown}`).toBe(tiles);
    }
  });

  it('is right for the chord that is not on the screen no more often than a guess would be', () => {
    for (const section of THEORY.sections) {
      const all = [...new Map(specsOf(section).flatMap((spec) => (spec.kind === 'fillChange' && spec.missing !== 3 ? [[createQuestion(spec).id, spec] as const] : []))).values()];
      const byElimination = all.filter((spec) => !spec.steps.some((step, place) => place !== spec.missing && step === spec.steps[spec.missing]));
      expect(byElimination.length / all.length, section.id).toBeLessThanOrEqual(1 / section.chords.length + 0.01);
    }
  });
});

describe('a checkpoint', () => {
  it('has no place by ear that holds the same answer every time', () => {
    for (const section of THEORY.sections) {
      const checkpoint = section.lessons.at(-1)?.id ?? '';
      const answers = Array.from({ length: 10 }, () => new Set<string>());
      for (const seed of SEEDS) built(section, checkpoint, seed).forEach(({ question }, place) => answers[place]?.add(isListening(question) ? JSON.stringify(question.answer) : '-'));
      answers.forEach((seen, place) => {
        if (!seen.has('-')) expect(seen.size, `${section.id} place ${place + 1}`).toBeGreaterThanOrEqual(3);
      });
    }
  });

  it('is five by ear and five by sight in every section, and a pass allows one miss by ear', () => {
    expect(POLICY.checkpoint).toMatchObject({ questions: 10, right: 8, earMisses: 1 });
    for (const section of THEORY.sections) {
      for (const seed of SEEDS.slice(0, 20)) {
        const items = built(section, section.lessons.at(-1)?.id ?? '', seed);
        expect(items.filter(({ question }) => isListening(question)), section.id).toHaveLength(5);
        expect(items.some(({ question }) => isGuided(question)), section.id).toBe(false);
        // The second place is by sight, so a try's first two answers are never both by ear.
        expect(items[1] !== undefined && isListening(items[1].question), section.id).toBe(false);
      }
    }
  });
});

describe('answers that are never right', () => {
  it('are not on a chart: each number a section has taught is the answer about as often as the others', () => {
    for (const section of THEORY.sections) {
      const counts = new Map<string, number>();
      for (const spec of new Map(specsOf(section).flatMap((one) => (one.kind === 'readChart' ? [[createQuestion(one).id, one] as const] : []))).values()) counts.set(spec.steps[spec.bar] ?? '', (counts.get(spec.steps[spec.bar] ?? '') ?? 0) + 1);
      for (const { chord } of section.chords) expect(share(counts, chord), `${section.id} ${chord}`).toBeGreaterThanOrEqual(0.2);
    }
  });

  it('are not under a tune in section 2: each of the three chords is the answer in the lesson about tunes', () => {
    const [, second] = THEORY.sections;
    if (!second) throw new Error('no section 2');
    const seen = new Set(SEEDS.flatMap((seed) => built(second, 'tune-you-earned', seed).flatMap(({ question }) => (question.kind === 'tuneChord' ? [question.answer] : []))));
    expect([...seen].sort()).toEqual(['1', '4', '5']);
  });

  it('are not among the loops: a loop can repeat a chord or leave one out, and they do not all start the same way', () => {
    const [, , third] = THEORY.sections;
    if (!third) throw new Error('no section 3');
    const loops = [...new Map(specsOf(third).flatMap((spec) => (spec.kind === 'pickChange' && !spec.given && spec.key === 'C' ? [[spec.steps.join(' '), spec.steps] as const] : []))).values()];
    expect(loops.length).toBeGreaterThanOrEqual(8);
    expect(loops.some((steps) => new Set(steps).size < 4)).toBe(true);
    expect(loops.some((steps) => !steps.includes('6m'))).toBe(true);
    // The first chord alone never gives the rest: every first chord starts at least two loops.
    const byFirst = new Map<string, number>();
    for (const steps of loops) byFirst.set(steps[0] ?? '', (byFirst.get(steps[0] ?? '') ?? 0) + 1);
    for (const [first, count] of byFirst) if (first === '1' || first === '6m') expect(count, first).toBeGreaterThanOrEqual(2);
  });
});

describe('the steps up to the hard questions', () => {
  it('a note is first heard beside its answers, and section 1 asks only for the notes its chords stand on', () => {
    const [first] = THEORY.sections;
    if (!first) throw new Error('no section 1');
    for (const seed of SEEDS) {
      const notes = built(first, 'five-chord', seed).filter(({ question }) => question.kind === 'hearNote');
      expect(notes).toHaveLength(3);
      expect(notes[0] !== undefined && isGuided(notes[0].question)).toBe(true);
      expect(notes.slice(1).some(({ question }) => isGuided(question))).toBe(false);
      for (const { question, choices } of notes) {
        expect(choices).toEqual(['1', '4', '5']);
        expect(['1', '4', '5']).toContain(question.answer);
      }
    }
  });

  it('two chords are named before four: the lessons that bring four chords by ear open on two changes with two numbers given', () => {
    const [, second, third] = THEORY.sections;
    if (!second || !third) throw new Error('no sections 2 and 3');
    for (const [section, lesson] of [[second, 'four-chords'], [third, 'loops']] as const) {
      const shown = new Map<string, Set<string>>();
      for (const seed of SEEDS) {
        const items = built(section, lesson, seed);
        for (const { question } of items.slice(0, 2)) {
          expect(question, `${lesson} ${seed}`).toMatchObject({ kind: 'pickChange', prompt: 'Name the missing chords' });
          if (question.kind !== 'pickChange' || !question.given) throw new Error('not a change with places given');
          expect(question.given).toHaveLength(2);
          const screen = question.steps.map((step, place) => (question.given?.includes(place) ? step : '?')).join(' ');
          shown.set(screen, (shown.get(screen) ?? new Set()).add(question.steps.join(' ')));
        }
        expect(items.slice(2).some(({ question }) => question.kind === 'pickChange' && !question.given), `${lesson} ${seed}`).toBe(true);
      }
      // What the screen shows never has one answer only.
      for (const [screen, answers] of shown) expect(answers.size, `${lesson}: ${screen}`).toBeGreaterThanOrEqual(2);
    }
  });

  it('a practice lesson is eight places by ear and two for what is due', () => {
    for (const section of THEORY.sections) {
      const practice = section.lessons.find((lesson) => lesson.review);
      if (!practice) throw new Error(`${section.id} has no practice lesson`);
      expect(practice.slots.filter((slot) => slot.yields)).toHaveLength(2);
      for (const seed of SEEDS.slice(0, 20)) expect(built(section, practice.id, seed).filter(({ question }) => isListening(question)), `${section.id} ${seed}`).toHaveLength(8);
    }
  });
});

describe('a mastery test', () => {
  it('asks nothing that lets each answer be played first, and ends on three words of the section\'s own tune', () => {
    for (const section of THEORY.sections) {
      expect(cardPool(section).some(isGuided), section.id).toBe(false);
      for (const seed of SEEDS.slice(0, 30)) {
        const test = buildTest(section, seed, POLICY.test.questions, POLICY.test.byEar);
        expect(test.some(({ question }) => isGuided(question)), section.id).toBe(false);
        for (const { question } of test.slice(-3)) expect(question, `${section.id} ${seed}`).toMatchObject({ kind: 'tuneChord', tune: section.tune.id });
      }
    }
  });
});
