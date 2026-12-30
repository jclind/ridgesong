/**
 * What is one thing to review in a key first asked in section 4: a key's four-chord changes,
 * and a word of a tune over either of its sets of chords. A missed one comes back as another
 * loop, or over the other set, so yesterday's answer sheet doesn't answer it.
 */
import { describe, expect, it } from 'vitest';
import { THEORY } from '../../src/courses';
import { SECTION_3, SECTION_4 } from '../../src/courses/theory';
import { buildDailyReview, buildLesson, createQuestion, familyMembers, questionById, reviewKey, reviewSchedule, sectionPool, sectionsBefore } from '../../src/engine';
import type { LessonItem } from '../../src/engine';

const SEEDS = Array.from({ length: 30 }, (_, index) => `run-${index}`);
const EARLIER = sectionsBefore(THEORY, SECTION_4);
const missed = (questionId: string, day = '2026-12-22') => ({ questionId, correct: false, day: day as '2026-12-22' });
const reviews = (items: readonly LessonItem[]) => items.filter(({ review }) => review).map(({ question }) => question);

describe('the family a question is reviewed in', () => {
  it('is one for a key\'s loops named whole and one for its loops with two to name, in D', () => {
    expect(reviewKey('v1:pickChange:D:1-5-6m-4')).toBe('change:D');
    expect(reviewKey('v1:pickChange:D:6m-4-1-5')).toBe('change:D');
    expect(reviewKey('v1:pickChange:D:1-5-6m-4:0.3')).toBe('changeGiven:D');
    expect(reviewKey('v1:pickChange:D:6m-4-1-5:0.1')).toBe('changeGiven:D');
  });

  it('is still the question itself for a change in C or G, which shipped that way, so no saved answer moves', () => {
    for (const id of ['v1:pickChange:C:1-5-6m-4', 'v1:pickChange:G:1-4-5-1', 'v1:pickChange:C:1-4-5-1:0.3', 'v1:pickChange:G:6m-4-1-5:0.3']) expect(reviewKey(id), id).toBe(id);
    // Every question sections 1 to 3 ask is in the family it was in before: its own, or a chord, a low note, or a note heard.
    for (const section of THEORY.sections.slice(0, 3)) {
      for (const { id } of sectionPool(section)) expect(reviewKey(id) === id || /^(hear|hearNote|hearBass):/.test(reviewKey(id)), id).toBe(true);
    }
  });

  it('is one for a word of a tune over either of its sets, named by the question over the tune\'s own set', () => {
    const own = 'v1:tuneChord:D:auld-lang-syne:9';
    expect(reviewKey(`${own}:second`)).toBe(own);
    expect(reviewKey(own)).toBe(own);
    expect(familyMembers(own)?.map(({ id }) => id)).toEqual([own, `${own}:second`]);
    // A tune with one set of chords is a family of one, as it was.
    expect(familyMembers('v1:tuneChord:C:amazing-grace:6')).toBeNull();
    expect(reviewKey('v1:tuneChord:C:amazing-grace:6')).toBe('v1:tuneChord:C:amazing-grace:6');
  });

  it('moves as one: a loop in D missed one day and another answered right the next leaves one family, due once', () => {
    const schedule = reviewSchedule([missed('v1:pickChange:D:1-5-6m-4', '2026-12-20'), { questionId: 'v1:pickChange:D:6m-4-1-5', correct: true, day: '2026-12-21' }], '2026-12-21');
    expect(schedule.map(({ family }) => family)).toEqual(['change:D']);
  });
});

describe('a missed question in D comes back changed', () => {
  it('a loop named whole comes back as another loop named whole, in a lesson and in the daily review', () => {
    const was = 'v1:pickChange:D:1-5-6m-4';
    for (const seed of SEEDS) {
      for (const items of [buildLesson(SECTION_4, 'three-keys', [missed(was)], '2026-12-23', seed, EARLIER).items, buildDailyReview(SECTION_4, [missed(was)], '2026-12-23', seed, EARLIER).items]) {
        const back = reviews(items).filter((question) => question.kind === 'pickChange' && question.key === 'D');
        expect(back, seed).toHaveLength(1);
        expect(back[0]?.id, seed).not.toBe(was);
        expect(back[0]?.kind === 'pickChange' && back[0].given, seed).toBeUndefined();
        // It is one of the section's own loops, not any four chords.
        expect(sectionPool(SECTION_4).some(({ id }) => id === back[0]?.id), back[0]?.id).toBe(true);
      }
    }
  });

  it('and not as the loop that was missed, when another was answered after it that day', () => {
    // As a lesson leaves it: the loop missed, put right at the lesson's end, and another loop named right later the same day.
    const [was, later] = ['v1:pickChange:D:6m-4-5-1', 'v1:pickChange:D:1-5-6m-4'];
    const history = [missed(was), { questionId: was, correct: true, day: '2026-12-22' as const }, { questionId: later, correct: true, day: '2026-12-22' as const }];
    for (const seed of SEEDS) {
      const back = reviews(buildLesson(SECTION_4, 'three-keys', history, '2026-12-23', seed, EARLIER).items).filter((question) => question.kind === 'pickChange');
      expect(back, seed).toHaveLength(1);
      expect([was, later], seed).not.toContain(back[0]?.id);
    }
  });

  it('a loop with two to name comes back as another with two to name', () => {
    const was = 'v1:pickChange:D:1-5-6m-4:0.3';
    for (const seed of SEEDS) {
      const back = reviews(buildLesson(SECTION_4, 'tunes-in-d', [missed(was)], '2026-12-23', seed, EARLIER).items);
      expect(back.map(({ id }) => reviewKey(id))).toEqual(['changeGiven:D']);
      expect(back[0]?.id).not.toBe(was);
    }
  });

  it('a word of a tune comes back over the other set of chords, with another chord under it, as the last question of the daily review', () => {
    // After the lesson on tunes comes the checkpoint, which takes no review, so the daily review is where a missed word returns: a word of the lesson's tunes, or of the section's own.
    for (const [was, now] of [['v1:tuneChord:D:auld-lang-syne:9:second', 'v1:tuneChord:D:auld-lang-syne:9'], ['v1:tuneChord:D:loch-lomond:20', 'v1:tuneChord:D:loch-lomond:20:second'], ['v1:tuneChord:D:come-thou-fount:10', 'v1:tuneChord:D:come-thou-fount:10:second']] as const) {
      for (const seed of SEEDS) {
        const last = buildDailyReview(SECTION_4, [missed(was)], '2026-12-23', seed, EARLIER).items.at(-1);
        expect(last?.question.id, seed).toBe(now);
        expect(last?.review, seed).toBe(true);
        expect(questionById(was)?.answer).not.toBe(last?.question.answer);
      }
    }
  });

  it('the word a daily review ends on is in none of its other places, over either set', () => {
    const was = 'v1:tuneChord:D:auld-lang-syne:9:second';
    // Every other question of the section answered right a day later, so the word's own-set question is what was seen longest ago and would fill a place first.
    const others = sectionPool(SECTION_4).filter(({ id }) => reviewKey(id) !== 'v1:tuneChord:D:auld-lang-syne:9').map(({ id }) => ({ questionId: id, correct: true, day: '2026-12-22' as const }));
    for (const seed of [...SEEDS, 'probe']) {
      const items = buildDailyReview(SECTION_4, [missed(was, '2026-12-21'), ...others], '2026-12-23', seed, EARLIER).items;
      expect(items.at(-1)?.question.id, seed).toBe('v1:tuneChord:D:auld-lang-syne:9');
      expect(items.filter(({ question }) => reviewKey(question.id) === 'v1:tuneChord:D:auld-lang-syne:9'), seed).toHaveLength(1);
      expect(new Set(items.map(({ question }) => question.id)).size, seed).toBe(10);
    }
  });

  it('with nothing due about a tune, the daily review ends on a card\'s tune, as it did', () => {
    for (const seed of SEEDS) {
      const last = buildDailyReview(SECTION_4, [], '2026-12-23', seed, EARLIER).items.at(-1)?.question;
      expect(last?.kind === 'tuneChord' ? THEORY.sections.map(({ tune }) => tune.id).includes(last.tune) : false, seed).toBe(true);
      // Nor does a due word of a lesson's tune that has one set of chords, in a course that ends at that section: the first visit's tune, which section 1's lesson asks.
      const first = THEORY.sections[0];
      if (!first) throw new Error('no section 1');
      const alone = buildDailyReview(first, [missed('v1:tuneChord:C:hot-cross-buns:1')], '2026-12-23', seed, []).items.at(-1)?.question;
      expect(alone?.kind === 'tuneChord' ? alone.tune : '', seed).toBe('amazing-grace');
      // A due word of an earlier section's lesson tune doesn't end it: that section's lessons are behind the learner, as before.
      const older = buildDailyReview(SECTION_4, [missed('v1:tuneChord:G:loch-lomond:4')], '2026-12-23', seed, EARLIER).items.at(-1)?.question;
      expect(older?.id, seed).not.toBe('v1:tuneChord:G:loch-lomond:4');
    }
  });

  it('and a missed loop in C or G still comes back as itself, as sections 2 and 3 have it', () => {
    const was = 'v1:pickChange:G:1-5-6m-4';
    for (const seed of SEEDS.slice(0, 10)) {
      expect(reviews(buildLesson(SECTION_3, 'under-a-tune', [missed(was)], '2026-12-23', seed, sectionsBefore(THEORY, SECTION_3)).items).map(({ id }) => id)).toEqual([was]);
      expect(reviews(buildLesson(SECTION_4, 'three-keys', [missed(was)], '2026-12-23', seed, EARLIER).items).map(({ id }) => id)).toEqual([was]);
    }
    expect(createQuestion({ kind: 'pickChange', key: 'G', steps: ['1', '5', '6m', '4'] }).id).toBe(was);
  });
});
