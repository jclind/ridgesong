/**
 * What a learner can't work out from the screen alone. Each rule here closes a shortcut a
 * review of the lessons found: an answer the visible chords give away, a place in a
 * checkpoint that always holds the same chord, an answer tile that is never right.
 */
import { describe, expect, it } from 'vitest';
import { THEORY } from '../../src/courses';
import { buildDailyReview, buildLesson, buildPractice, buildTest, cardPool, createQuestion, heardNotes, isGuided, isListening, isTested, pitchClass, sectionPool, sectionsBefore, voiceRooted } from '../../src/engine';
import type { ChordNumber, LessonItem, Question, QuestionSpec, SectionSpec } from '../../src/engine';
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

  it('has changes that show only the 1, so the 4 and the 5 have no number on the screen to be matched to by sound', () => {
    for (const section of THEORY.sections.slice(0, 2)) {
      const bare = [...new Map(specsOf(section).flatMap((spec) => (spec.kind === 'fillChange' && spec.steps.every((step, place) => place === spec.missing || step === '1') ? [[createQuestion(spec).id, spec] as const] : []))).values()];
      expect(new Set(bare.map((spec) => spec.steps[spec.missing])), section.id).toEqual(new Set(['1', '4', '5']));
    }
  });

  it('is right for the chord that is not on the screen no more often than a guess would be', () => {
    for (const section of THEORY.sections) {
      const all = [...new Map(specsOf(section).flatMap((spec) => (spec.kind === 'fillChange' && spec.missing !== 3 ? [[createQuestion(spec).id, spec] as const] : []))).values()];
      // A learner who never listens picks a tile whose chord is not on the screen. With two such tiles that is a coin flip.
      const tiles = section.chords.map(({ chord }) => chord as string);
      const chance = all.map((spec) => {
        const absent = tiles.filter((tile) => !spec.steps.some((step, place) => place !== spec.missing && step === tile));
        return absent.includes(spec.steps[spec.missing] ?? '') ? 1 / absent.length : 0;
      });
      expect(chance.reduce((sum, one) => sum + one, 0) / all.length, section.id).toBeLessThanOrEqual(1 / tiles.length + 0.01);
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

  it('are not under a tune in section 4: each of the four chords is the answer in the lesson about tunes, and each tune has all four', () => {
    const fourth = THEORY.sections.find(({ id }) => id === 'key-of-d');
    if (!fourth) throw new Error('no section 4');
    const seen = new Map<string, Set<string>>();
    for (const seed of SEEDS) for (const { question } of built(fourth, 'tunes-in-d', seed)) if (question.kind === 'tuneChord') seen.set(question.tune, (seen.get(question.tune) ?? new Set()).add(question.answer));
    expect([...seen.keys()].sort()).toEqual(['auld-lang-syne', 'loch-lomond']);
    for (const [tune, answers] of seen) expect([...answers].sort(), tune).toEqual(['1', '4', '5', '6m']);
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

  it('are not among the loops in D: every chord starts at least two of them, so the first chord heard never gives the rest', () => {
    const fourth = THEORY.sections.find(({ id }) => id === 'key-of-d');
    if (!fourth) throw new Error('no section 4');
    const loops = [...new Map(specsOf(fourth).flatMap((spec) => (spec.kind === 'pickChange' && !spec.given && spec.key === 'D' ? [[spec.steps.join(' '), spec.steps] as const] : []))).values()];
    expect(loops.length).toBeGreaterThanOrEqual(16);
    expect(loops.some((steps) => new Set(steps).size < 4)).toBe(true);
    expect(loops.some((steps) => !steps.includes('6m'))).toBe(true);
    const byFirst = new Map<string, number>();
    for (const steps of loops) byFirst.set(steps[0] ?? '', (byFirst.get(steps[0] ?? '') ?? 0) + 1);
    expect([...byFirst.keys()].sort()).toEqual(['1', '4', '5', '6m']);
    for (const [first, count] of byFirst) expect(count, first).toBeGreaterThanOrEqual(3);
    // Nor does the first chord give the last: a loop that starts on any chord ends on more than one.
    for (const first of byFirst.keys()) expect(new Set(loops.filter((steps) => steps[0] === first).map((steps) => steps[3])).size, first).toBeGreaterThanOrEqual(2);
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
    const [, second, third, fourth] = THEORY.sections;
    if (!second || !third || !fourth) throw new Error('no sections 2 to 4');
    for (const [section, lesson] of [[second, 'four-chords'], [third, 'loops'], [fourth, 'loops-in-d']] as const) {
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
  it('asks nothing that lets each answer be played first, ends on one word of the section\'s own tune, and allows one miss by ear', () => {
    expect(POLICY.test).toMatchObject({ questions: 12, byEar: 6, missesToFail: 3, earMisses: 1 });
    for (const section of THEORY.sections) {
      expect(cardPool(section).some(isGuided), section.id).toBe(false);
      for (const seed of SEEDS.slice(0, 30)) {
        const test = buildTest(section, seed, POLICY.test.questions, POLICY.test.byEar);
        expect(test.some(({ question }) => isGuided(question)), section.id).toBe(false);
        expect(test.at(-1)?.question, `${section.id} ${seed}`).toMatchObject({ kind: 'tuneChord', tune: section.tune.id });
        // The rest of its by-ear half is chords, changes, and low notes, with no tune of two chords to lean on.
        expect(test.filter(({ question }) => question.kind === 'tuneChord'), `${section.id} ${seed}`).toHaveLength(1);
        expect(test.filter(({ question }) => isListening(question)), `${section.id} ${seed}`).toHaveLength(POLICY.test.byEar);
      }
    }
  });

  it('asks its tune with only the chords the tune has on the tiles, each as likely to be the answer as the others', () => {
    for (const section of THEORY.sections) {
      const has = [...new Set(cardPool(section).flatMap((question) => (question.kind === 'tuneChord' && question.tune === section.tune.id ? [question.answer] : [])))].sort();
      const answers = new Map<string, number>();
      for (const seed of Array.from({ length: 600 }, (_, index) => `tune-${index}`)) {
        const last = buildTest(section, seed, POLICY.test.questions, POLICY.test.byEar).at(-1);
        expect([...(last?.choices ?? [])].sort(), `${section.id} ${seed}`).toEqual(has);
        const answer = String(last?.question.answer);
        answers.set(answer, (answers.get(answer) ?? 0) + 1);
      }
      expect([...answers.keys()].sort(), section.id).toEqual(has);
      for (const answer of has) expect(share(answers, answer), `${section.id} ${answer}`).toBeCloseTo(1 / has.length, 1);
    }
  });
});

describe('what the first answer gives away about the next', () => {
  it('is nothing for a chord by ear: where a lesson hears three or more chords alone, the same chord can come twice', () => {
    const [first, second, third, fourth] = THEORY.sections;
    if (!first || !second || !third || !fourth) throw new Error('the course has fewer than four sections');
    for (const [section, lesson] of [[first, 's1-practice'], [second, 'hear-g'], [third, 's3-practice'], [fourth, 'hear-d']] as const) {
      const twice = SEEDS.filter((seed) => {
        const heard = built(section, lesson, seed).flatMap(({ question }) => (question.kind === 'nameChord' && question.presentation === 'hear' ? [question.chord] : []));
        return new Set(heard).size < heard.length;
      });
      expect(twice.length, `${section.id} ${lesson}`).toBeGreaterThan(SEEDS.length / 10);
    }
  });

  it('is nothing in section 3 for the chord that is new: no place by ear holds the 6m every time', () => {
    const [, , third] = THEORY.sections;
    if (!third) throw new Error('no section 3');
    for (const lesson of third.lessons) {
      const places = Array.from({ length: 10 }, () => new Set<string>());
      for (const seed of SEEDS) built(third, lesson.id, seed).forEach(({ question }, place) => { if ((question.kind === 'nameChord' && question.presentation === 'hear') || question.kind === 'hearBass') places[place]?.add(String(question.answer)); });
      places.forEach((seen, place) => { if (seen.size > 0) expect(seen.size, `${lesson.id} place ${place + 1}`).toBeGreaterThanOrEqual(2); });
    }
  });

  it('a heard note has the tiles 1, 4, and 5 wherever section 1 asks it: in a lesson, as a review in a later section, and in its mastery test', () => {
    const [first, second] = THEORY.sections;
    if (!first || !second) throw new Error('no sections 1 and 2');
    const missed = [1, 4, 5].map((degree) => ({ questionId: `v1:hearNote:C:${degree}` as const, correct: false, day: '2026-12-15' as const }));
    const tiles = new Set<string>();
    for (const seed of SEEDS.slice(0, 20)) {
      for (const { question, choices, review } of buildLesson(second, 'spell-g', missed, '2026-12-16', seed, [first]).items) if (question.kind === 'hearNote' && review) tiles.add((choices ?? []).join());
      for (const { question, choices } of buildTest(first, seed, POLICY.test.questions, POLICY.test.byEar)) if (question.kind === 'hearNote') tiles.add((choices ?? []).join());
    }
    expect([...tiles]).toEqual(['1,4,5']);
  });

  it('a question that lets each answer be played first never comes back as a review', () => {
    const [first, second] = THEORY.sections;
    if (!first || !second) throw new Error('no sections 1 and 2');
    const missed = ['v1:nameChord:C:1:compare', 'v1:nameChord:C:5:compare', 'v1:nameChord:C:4:compare', 'v1:hearNote:C:4:compare'].map((questionId) => ({ questionId, correct: false, day: '2026-12-15' as const }));
    for (const seed of SEEDS.slice(0, 20)) {
      for (const lesson of ['low-note', 's1-practice', 'hear-a-change']) expect(buildLesson(first, lesson, missed, '2026-12-16', seed).items.some(({ question }) => isGuided(question)), lesson).toBe(false);
      expect(buildLesson(second, 'spell-g', missed, '2026-12-16', seed, [first]).items.some(({ question, review }) => review && isGuided(question))).toBe(false);
    }
  });
});

describe('what round three of the review asked for', () => {
  it('a mastery test holds no more than one change named whole', () => {
    for (const section of THEORY.sections) {
      for (const seed of SEEDS) expect(buildTest(section, seed, POLICY.test.questions, POLICY.test.byEar).filter(({ question }) => question.kind === 'pickChange' && !question.given).length, `${section.id} ${seed}`).toBeLessThanOrEqual(1);
    }
  });

  it('a lesson takes one review of a tune before a second, so three words of one tune do not fill its review places', () => {
    const [first, , third] = THEORY.sections;
    if (!first || !third) throw new Error('no sections 1 and 3');
    const missed = ['v1:tuneChord:C:hot-cross-buns:1', 'v1:tuneChord:C:hot-cross-buns:2', 'v1:tuneChord:C:hot-cross-buns:6', 'v1:spellChord:C:4', 'v1:nameChord:C:5:see'].map((questionId) => ({ questionId, correct: false, day: '2026-12-15' as const }));
    for (const seed of SEEDS.slice(0, 20)) {
      const reviews = buildLesson(third, 'loops', missed, '2026-12-16', seed, sectionsBefore(THEORY, third)).items.filter(({ review }) => review).map(({ question }) => question.kind);
      expect(reviews).toHaveLength(3);
      expect(reviews.filter((kind) => kind === 'tuneChord')).toHaveLength(1);
    }
  });

  it('a note heard in G is not section 2\'s or section 3\'s to ask, so a due one comes back in C on section 1\'s tiles', () => {
    const [, second, third] = THEORY.sections;
    if (!second || !third) throw new Error('no sections 2 and 3');
    const inG = createQuestion({ kind: 'hearNote', key: 'G', degree: 4 });
    expect(second.ideasOf(inG)).toBeNull();
    expect(third.ideasOf(inG)).toBeNull();
  });

  it('a note heard in any key is not section 4\'s to ask either', () => {
    const fourth = THEORY.sections.find(({ id }) => id === 'key-of-d');
    if (!fourth) throw new Error('no section 4');
    for (const key of ['C', 'G', 'D'] as const) expect(fourth.ideasOf(createQuestion({ kind: 'hearNote', key, degree: 4 })), key).toBeNull();
  });
});

describe('what two outside runs found on 2026-12-22', () => {
  const missed = (questionId: string) => [{ questionId, correct: false, day: '2026-12-15' as const }];
  const daily = (section: SectionSpec, history: ReturnType<typeof missed>, seed: string) => buildDailyReview(section, history, '2026-12-16', seed, sectionsBefore(THEORY, section)).items;
  const rooted = (question: Question) => question.kind !== 'nameChord' || question.presentation !== 'hear' || pitchClass(Math.min(...heardNotes(question))) === pitchClass(voiceRooted(question.key, question.chord as ChordNumber, 'low').midi[0] ?? 0);

  it('a chord heard alone that comes back due has its own number as its low note, in a lesson and in a review', () => {
    for (const section of THEORY.sections) {
      for (const chord of section.chords.map((item) => item.chord)) {
        const history = missed(`v2:nameChord:${section.key}:${chord}:hear:low`);
        // Every lesson of a section for each chord, so fewer seeds than the rest: with four sections, eight keep it well under CI's 20 second limit.
        for (const seed of SEEDS.slice(0, 8)) {
          const items = [...section.lessons.flatMap((lesson) => buildLesson(section, lesson.id, history, '2026-12-16', seed, sectionsBefore(THEORY, section)).items), ...daily(section, history, seed)];
          for (const { question } of items) expect(rooted(question), `${section.id}: ${question.id}`).toBe(true);
        }
      }
    }
  });

  it('a review asks nothing guided and nothing that only teaches, whether it is due or fills a place', () => {
    for (const section of THEORY.sections) {
      const guided = sectionPool(section).filter((question) => isGuided(question) || !isTested(question));
      for (const seed of SEEDS) {
        for (const history of [[], ...guided.slice(0, 4).map((question) => missed(question.id))]) {
          for (const { question } of daily(section, history, seed)) expect(isGuided(question) || !isTested(question), `${section.id}: ${question.id}`).toBe(false);
        }
      }
    }
  });

  it('a phrase with its ending to name has the tiles 1 and 6m wherever it is asked: in the mastery test, a practice lesson, and a review', () => {
    const section = THEORY.sections.find(({ id }) => id === 'six-minor');
    if (!section) throw new Error('no section 3');
    const endings = sectionPool(section).filter((question) => section.tilesOf?.has(question.id));
    expect(endings.length).toBeGreaterThan(0);
    const [ending] = endings;
    if (!ending) throw new Error('no ending');
    for (const seed of SEEDS) {
      const items = [...buildTest(section, seed, POLICY.test.questions, POLICY.test.byEar), ...buildPractice(section, seed, [ending]), ...daily(section, missed(ending.id), seed)];
      for (const { question, choices } of items) if (section.tilesOf?.has(question.id)) expect(choices, question.id).toEqual(['1', '6m']);
    }
  });

  it('a moved chart\'s tiles are in the order of their names, so a tile\'s place says nothing of its number', () => {
    for (const section of THEORY.sections) {
      for (const lesson of section.lessons) {
        for (const { question, choices } of built(section, lesson.id, 'run-0')) {
          if (question.kind === 'moveChart') expect(choices).toEqual([...(choices ?? [])].sort());
        }
      }
    }
  });

  it('a chart\'s every bar asks for each of its section\'s chords once, so which bar is ringed says nothing', () => {
    for (const section of THEORY.sections) {
      const chords = section.chords.map(({ chord }) => chord as string).sort();
      const charts = sectionPool(section).filter((question) => question.kind === 'readChart');
      for (const key of new Set(charts.map((question) => (question.kind === 'readChart' ? question.key : '')))) {
        for (let bar = 0; bar < 4; bar++) {
          const answers = charts.filter((question) => question.kind === 'readChart' && question.key === key && question.bar === bar).map(({ answer }) => answer as string).sort();
          expect(answers, `${section.id} in ${key}, bar ${bar}`).toEqual(chords);
        }
      }
    }
  });

  it('a change with two chords to name comes with every pair of its section\'s chords, so what shows says nothing about what to name', () => {
    for (const section of THEORY.sections) {
      const chords = section.chords.map(({ chord }) => chord as string);
      const shown = new Map<string, Set<string>>();
      for (const question of sectionPool(section)) {
        if (question.kind !== 'pickChange' || !question.given) continue;
        const given = question.given;
        const screen = `${question.key} ${question.steps.map((step, place) => (given.includes(place) ? step : '?')).join(' ')}`;
        shown.set(screen, (shown.get(screen) ?? new Set()).add(question.steps.filter((_, place) => !given.includes(place)).join(' ')));
      }
      if (!shown.size) continue;
      for (const [screen, pairs] of shown) expect(pairs.size, `${section.id}: ${screen}`).toBe(chords.length ** 2);
    }
  });

  it('a sitting hears a change once, and shows a change with a chord left out once, so the answer to one is never the answer to another', () => {
    const heardTwice = (items: readonly LessonItem[]) => {
      const heard = items.flatMap(({ question }) => (question.kind === 'pickChange' ? [`${question.key} ${question.steps.join('-')}`] : question.kind === 'fillChange' ? [`${question.key} ${question.steps.map((step, place) => (place === question.missing ? '?' : step)).join(' ')}`] : []));
      return heard.length !== new Set(heard).size;
    };
    for (const section of THEORY.sections) {
      for (const seed of SEEDS.slice(0, 24)) {
        for (const lesson of section.lessons) expect(heardTwice(built(section, lesson.id, seed)), `${section.id}/${lesson.id}`).toBe(false);
        expect(heardTwice(buildTest(section, seed, POLICY.test.questions, POLICY.test.byEar)), `${section.id} test`).toBe(false);
      }
    }
  });

  it('two due reviews of one change come back as one, in a lesson and in the daily review', () => {
    const second = THEORY.sections.find(({ id }) => id === 'key-of-g');
    if (!second) throw new Error('no section 2');
    const history = [...missed('v1:pickChange:G:1-4-5-1'), ...missed('v1:pickChange:G:1-4-5-1:0.3')];
    const heard = (items: readonly LessonItem[]) => items.filter(({ question }) => question.kind === 'pickChange' && question.key === 'G' && question.steps.join('-') === '1-4-5-1').length;
    for (const seed of SEEDS) {
      expect(heard(buildLesson(second, 'tune-you-earned', history, '2026-12-16', seed, sectionsBefore(THEORY, second)).items), seed).toBe(1);
      expect(heard(daily(second, history, seed)), seed).toBe(1);
    }
  });

  it('a lesson\'s place by ear shows no tile its pool can\'t have as the answer', () => {
    const seeds = Array.from({ length: 36 }, (_, index) => `tile-${index}`);
    for (const section of THEORY.sections) {
      for (const lesson of section.lessons) {
        const tiles = new Map<number, Set<string>>();
        const answers = new Map<number, Set<string>>();
        for (const seed of seeds) {
          built(section, lesson.id, seed).forEach(({ question, choices, review }, place) => {
            if (review || !choices || !isListening(question) || isGuided(question) || typeof question.answer !== 'string') return;
            for (const choice of choices) tiles.set(place, (tiles.get(place) ?? new Set()).add(choice));
            answers.set(place, (answers.get(place) ?? new Set()).add(question.answer));
          });
        }
        for (const [place, shown] of tiles) for (const tile of shown) expect(answers.get(place), `${section.id}/${lesson.id} place ${place + 1}: ${tile}`).toContain(tile);
      }
    }
  });

  describe('a chord, a low note, or a note by ear comes again as often as chance says', () => {
    const seeds = Array.from({ length: 1000 }, (_, index) => `again-${index}`);
    /** How often two places of a lesson hold the same answer. */
    const sameAt = (section: SectionSpec, lesson: string, first: number, second: number) => seeds.filter((seed) => {
      const items = buildLesson(section, lesson, [], '2026-12-16', seed, sectionsBefore(THEORY, section)).items;
      return items[first]?.question.answer === items[second]?.question.answer;
    }).length / seeds.length;
    const [one, two] = THEORY.sections;
    if (!one || !two) throw new Error('no sections 1 and 2');

    it('a checkpoint\'s two chords heard alone', () => {
      expect(sameAt(one, 's1-checkpoint', 0, 4)).toBeCloseTo(1 / 3, 1);
    });

    it('a practice lesson\'s two low notes and two notes', () => {
      expect(sameAt(one, 's1-practice', 1, 5)).toBeCloseTo(1 / 3, 1);
      expect(sameAt(one, 's1-practice', 2, 6)).toBeCloseTo(1 / 3, 1);
    });

    it('a mastery test\'s low notes in one key', () => {
      let pairs = 0;
      let same = 0;
      for (const seed of seeds.slice(0, 800)) {
        const lows = buildTest(two, seed, POLICY.test.questions, POLICY.test.byEar).flatMap(({ question }) => (question.kind === 'hearBass' ? [question] : []));
        for (let a = 0; a < lows.length; a++) for (let b = a + 1; b < lows.length; b++) {
          if (lows[a]?.key !== lows[b]?.key) continue;
          pairs += 1;
          if (lows[a]?.chord === lows[b]?.chord) same += 1;
        }
      }
      expect(pairs).toBeGreaterThan(100);
      expect(same / pairs).toBeCloseTo(1 / 3, 1);
    });
  });
});
