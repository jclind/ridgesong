import { describe, expect, it } from 'vitest';
import type { ProgressEvent, Run } from '../../src/core/events';
import { parseQuestionId } from '../../src/core/question-id';
import type { QuestionId } from '../../src/core/question-id';
import { THEORY } from '../../src/courses';
import { WARMUP } from '../../src/courses/theory';
import { buildLesson, dueQuestionIds, questionById, skillOf } from '../../src/engine';
import { firstVisit, nameTuneId, startTuneId, warmupAsks, warmupList } from '../../src/first/place';
import { streakOn } from '../../src/progress';
import { answer, day, done, end, runs } from '../support/log';

const { tune } = WARMUP;
const ids = warmupList(WARMUP).map((item) => item.id);
const start = (run: Run): ProgressEvent => ({ id: `s-${run.id}`, day: day(0), at: 0, type: 'start', run, questions: warmupList(WARMUP) });
const right = (run: Run, id: QuestionId) => answer(run, day(0), true, id);
const wrong = (run: Run, id: QuestionId) => answer(run, day(0), false, id);
const page = (events: readonly ProgressEvent[]) => firstVisit(events, WARMUP).page;
const asked = (run: Run) => [start(run), ...ids.map((id) => right(run, id))];

describe('where a learner is in the first visit', () => {
  const run = runs.warmup();

  it('starts on hello, and moves to the questions once Continue has started a run', () => {
    expect(firstVisit([], WARMUP)).toMatchObject({ page: 'hello', run: null });
    expect(firstVisit([start(run)], WARMUP)).toMatchObject({ page: 'questions', run: { id: run.id } });
  });

  it('stays on the questions until every one has been right', () => {
    const [one, ...rest] = ids as [QuestionId, ...QuestionId[]];
    expect(page([start(run), right(run, one)])).toBe('questions');
    // The first question missed, the rest right: the miss still has to come back.
    const missed = [start(run), wrong(run, one), ...rest.map((id) => right(run, id))];
    expect(page(missed)).toBe('questions');
    expect(page([...missed, wrong(run, one)])).toBe('questions');
    expect(page([...missed, wrong(run, one), right(run, one)])).toBe('tune');
  });

  it('goes to the dotted keys, then the card, then is over', () => {
    const events = asked(run);
    expect(page(events)).toBe('tune');
    events.push(right(run, startTuneId(tune)));
    expect(page(events)).toBe('card');
    events.push(wrong(run, nameTuneId(tune)));
    expect(firstVisit(events, WARMUP)).toMatchObject({ page: 'card', guessedWrong: true });
    // A right guess that was cut off before its end was saved can be made again.
    events.push(right(run, nameTuneId(tune)));
    expect(page(events)).toBe('card');
    events.push(end(run, day(0)));
    expect(page(events)).toBeNull();
  });

  it('never shows to someone who has finished a lesson, wherever a first visit stopped', () => {
    expect(page([done.lesson(day(0))])).toBeNull();
    expect(page([...asked(run), done.lesson(day(0))])).toBeNull();
  });

  it('shows to someone who only opened a lesson', () => {
    expect(page([answer(runs.lesson(), day(0))])).toBe('hello');
  });

  it('counts two tabs as one visit, under the run that started first', () => {
    const other = runs.warmup();
    const [one, two, ...rest] = ids as [QuestionId, QuestionId, ...QuestionId[]];
    const events = [start(run), start(other), right(run, one), right(other, two), wrong(other, one)];
    expect(firstVisit(events, WARMUP)).toMatchObject({ page: 'questions', run: { id: run.id } });
    for (const id of [...rest, one]) events.push(right(run, id));
    expect(page(events)).toBe('tune');
    events.push(right(other, startTuneId(tune)), end(other, day(0)));
    expect(page(events)).toBeNull();
  });
});

describe("the first visit's questions", () => {
  it('are a few, found on the keys or picked from tiles, each with a hint', () => {
    const asks = warmupAsks(WARMUP);
    expect(asks.length).toBeGreaterThanOrEqual(3);
    expect(asks.length).toBeLessThanOrEqual(5);
    expect(asks[0]).toMatchObject({ id: 'v1:findHome:C', text: 'Find home: the 1', form: 'keys' });
    for (const ask of asks) expect(ask.hint?.length ?? 0, ask.text).toBeGreaterThan(5);
    expect(asks.map((ask) => ask.id)).toEqual(ids);
  });
});

describe("the tune's saved answers", () => {
  const events = [...asked(runs.warmup()), right(runs.warmup(), startTuneId(tune)), wrong(runs.warmup(), nameTuneId(tune))];

  it('are laid out as question IDs that no build turns into a question', () => {
    for (const id of [startTuneId(tune), nameTuneId(tune)]) {
      expect(parseQuestionId(id)).not.toBeNull();
      expect(questionById(id)).toBeNull();
      expect(skillOf(id)).toBeNull();
    }
  });

  it('come due like any other answer and are left out of the lesson', () => {
    const answers = events.filter((event) => event.type === 'answer');
    expect(dueQuestionIds(answers, day(1))).toContain(nameTuneId(tune));
    const [section] = THEORY.sections;
    if (!section) throw new Error('no section');
    const lesson = buildLesson(section, section.lessons[1]?.id ?? '', answers, day(1), 'run');
    expect(lesson.items).toHaveLength(10);
  });

  it("don't count as the day's lesson, and neither does the visit", () => {
    expect(streakOn([...events, end(runs.warmup(), day(0))], day(0))).toMatchObject({ current: 0, todayDone: false });
  });
});
