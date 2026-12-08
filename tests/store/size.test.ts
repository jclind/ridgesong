import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/core/day';
import type { LocalDate } from '../../src/core/day';
import { newId } from '../../src/core/events';
import type { ListedQuestion, ProgressEvent, Run, RunResult } from '../../src/core/events';
import type { QuestionId } from '../../src/core/question-id';
import { SECTION_1 } from '../../src/courses/theory';
import { buildDailyReview, buildLesson, createQuestion, seededRandom, sectionPool } from '../../src/engine';
import { STORED_LIMIT, decodeDocument, encodeDocument } from '../../src/store/codec';
import type { StoredDocument } from '../../src/store/document';

/**
 * Two years of daily use, with the questions the app would really ask and IDs as random as
 * the real ones: the nine lessons, then a review lesson every day, a second sitting on one
 * day in three, a mastery test try every week, and a miss about one answer in six, each
 * miss coming back once more at the end of its lesson. Every sitting starts by saving its
 * question list, with the tiles of each label question, as a lesson does.
 */
function twoYears(): StoredDocument {
  const random = seededRandom('two years');
  const id = () => newId((bytes) => bytes.forEach((_, index) => (bytes[index] = Math.floor(random() * 256))));
  const events: ProgressEvent[] = [];
  let at = Date.parse('2026-12-07T23:00:00Z');
  const say = (day: LocalDate, run: Run, more: { questionId: string; correct: boolean } | { result: RunResult }) => {
    at += 3000 + Math.floor(random() * 9000);
    events.push(('result' in more ? { id: id(), day, at, type: 'end', run, ...more } : { id: id(), day, at, type: 'answer', run, ...more }) as ProgressEvent);
  };
  const sit = (day: LocalDate, run: Run, questions: readonly string[], result: RunResult) => {
    at += 1000;
    const listed = questions.map((questionId, index): ListedQuestion => (index % 2 ? { id: questionId as QuestionId, choices: ['1', '4', '5', '6m'] } : { id: questionId as QuestionId }));
    events.push({ id: id(), day, at, type: 'start', run, questions: listed });
    const again: string[] = [];
    for (const questionId of questions) {
      const correct = random() > 1 / 6;
      say(day, run, { questionId, correct });
      if (!correct) again.push(questionId);
    }
    for (const questionId of again) say(day, run, { questionId, correct: true });
    say(day, run, { result });
  };
  const testQuestions = [...sectionPool(SECTION_1), ...SECTION_1.testOnly.map(createQuestion)].map((question) => question.id);

  let day: LocalDate = '2026-12-07';
  for (let count = 0; count < 730; count++, day = addDays(day, 1)) {
    at = Date.parse(`${day}T23:00:00Z`);
    const answers = events.filter((event) => event.type === 'answer');
    const lesson = SECTION_1.lessons[count];
    if (count === 0) sit(day, { kind: 'warmup', id: id() }, ['v1:findHome:C', 'v1:findNote:C:3', 'v1:findNote:C:5'], 'completed');
    if (lesson) {
      const run: Run = { kind: lesson.kind, id: id(), section: SECTION_1.id, lesson: lesson.id };
      sit(day, run, buildLesson(SECTION_1, lesson.id, answers, day, run.id).items.map((item) => item.question.id), lesson.kind === 'checkpoint' ? 'passed' : 'completed');
    } else {
      for (let sitting = 0; sitting < (count % 3 === 0 ? 2 : 1); sitting++) {
        const run: Run = { kind: 'review', id: id() };
        sit(day, run, buildDailyReview(SECTION_1, answers, day, run.id).items.map((item) => item.question.id), 'completed');
      }
    }
    if (count > 9 && count % 7 === 0) {
      const run: Run = { kind: 'test', id: id(), section: SECTION_1.id };
      const start = Math.floor(random() * testQuestions.length);
      sit(day, run, Array.from({ length: 20 }, (_, index) => testQuestions[(start + index) % testQuestions.length] ?? ''), 'failed');
    }
  }
  return { version: 1, courses: { theory: { events: events as unknown as StoredDocument['courses'][string]['events'] } } };
}

describe('the size of the stored text', () => {
  const document = twoYears();

  it('two years of daily use stays under 1 MB as stored', async () => {
    const count = document.courses.theory?.events.length ?? 0;
    const plain = JSON.stringify(document).length;
    const stored = (await encodeDocument(document)).length;
    // More than twelve thousand events: this is a heavy two years, not a light one.
    expect(count).toBeGreaterThan(12_000);
    expect(stored).toBeLessThanOrEqual(STORED_LIMIT);
    expect(STORED_LIMIT).toBe(1_000_000);
    // Why the stored text is the compressed form: the same log as plain JSON is past the limit.
    expect(plain).toBeGreaterThan(STORED_LIMIT);
  }, 30_000);

  it('the whole of it comes back', async () => {
    const decoded = await decodeDocument(await encodeDocument(document));
    expect(decoded).toEqual({ kind: 'document', document });
  }, 30_000);
});
