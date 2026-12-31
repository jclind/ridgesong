/**
 * Where a checkpoint ends. A try that failed is the climb. One that passed is the
 * celebration and the section's card, or the stats page when the card was won before.
 * The course's first card goes on to the page about its mastery test, and then the stats.
 *
 * The log says which, and the lesson has already saved it. The page plays only with the
 * note the lesson left, so a reload, Back, or another tab finds it at rest and silent.
 */
import type { Dispose, Mount } from '../core/controller';
import { opensOn, tellsOfTest } from '../cards/opens';
import { daysBetween } from '../core/day';
import type { RunEndEvent } from '../core/events';
import type { Handoff } from '../core/handoff';
import { questionId } from '../core/question-id';
import type { CourseSpec } from '../engine/course';
import type { Finished, TryEnded } from '../lesson/next';
import { isHeardId } from '../engine/questions';
import { checkpointEnds, checkpointScore, lostByEar } from '../progress/checkpoint';
import { testWaits } from '../progress/mastery';
import { POLICY } from '../progress/policy';
import { HOME } from '../shell/routes';
import type { AppRoute, CheckpointEndRoute } from '../shell/routes';
import { earnedSlots } from '../songbook/slots';
import { sectionCard } from './card';
import { climbPage } from './climb';
import { topicOf } from './topic';

export interface CheckpointEndOptions {
  readonly course: CourseSpec;
  /** What the lesson left as the try ended. */
  readonly tried: Handoff<TryEnded>;
  /** Where the page says a try was finished, for the stats, the streak, and home. */
  readonly finished: Handoff<Finished>;
}

export function checkpointEndMount({ course, tried, finished }: CheckpointEndOptions): Mount<CheckpointEndRoute, AppRoute> {
  return (el, ctx): Dispose => {
    const { run = '', streak } = ctx.route.params ?? {};
    const left = tried.take();
    const note = left?.run === run ? left : null;
    const log = () => ctx.store.events(course.id);
    const go = (to: AppRoute) => ctx.nav.go(to, { replace: true });
    const passOn: Dispose = () => {};

    const ended = log().find((event): event is RunEndEvent => event.type === 'end' && event.run.id === run);
    const spot = ended?.run.kind === 'checkpoint' ? ended.run : null;
    const section = course.sections.find((item) => item.id === spot?.section);
    // No such try, or one from long enough ago that it isn't news: home says how things stand.
    if (!ended || !spot || !section || daysBetween(ended.day, ctx.store.today()) > 1) {
      go(HOME);
      return passOn;
    }

    // A key held down from the page before presses nothing here.
    el.addEventListener('keydown', (event) => {
      if (!event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return;
      event.preventDefault();
      event.stopPropagation();
    }, { capture: true, signal: ctx.signal });

    const streakPage = (id: string): AppRoute => ({ name: 'lesson-end', params: { run: id, day: 'first', page: 'streak' } });
    /** Says which run the next page is about, so it plays. A streak page still owed, by this run or a failed try before it, is played once. */
    const leave = (id: string) => finished.leave({ run: id, firstToday: streak !== undefined });

    if (ended.result !== 'passed') {
      const score = checkpointScore(log(), run, isHeardId);
      climbPage(el, ctx, {
        got: Math.min(POLICY.checkpoint.right - 1, score.right), goal: POLICY.checkpoint.right, byEar: lostByEar(score),
        topic: topicOf(log(), section, run), note,
        onAgain: () => go({ name: 'lesson', params: { section: section.id, lesson: spot.lesson, ...(streak === undefined ? {} : { streak }) } }),
        // The streak page waits until the learner leaves, so the climb isn't followed by a party.
        onLeave: () => {
          if (streak === undefined) return go(HOME);
          leave(streak);
          go(streakPage(streak));
        },
      });
      return () => el.classList.remove('climb58b', 'climb58c');
    }

    /** On to the stats, by way of the page about the mastery test when the card won is the one that has it. */
    const stats = (told = false) => {
      leave(run);
      go({ name: 'lesson-end', params: { run, ...(streak === undefined ? {} : { day: 'first' }), ...(told ? { page: 'test' } : {}) } });
    };
    // The card is won once. Passed again, the checkpoint ends as a lesson does.
    const first = checkpointEnds(log(), section.id, spot.lesson).find((event) => event.result === 'passed');
    if (first && first.run.id !== run) {
      stats();
      return passOn;
    }
    const nameIt = questionId('nameTune', section.tune.id);
    // The card's test opens some days on. The course's first card is followed by a page that says so and what
    // the test is for. Every card after says the day under its strip, so the wait is known from the start.
    const waits = testWaits(log(), section, ctx.store.today());
    const told = waits > 0 && tellsOfTest(course, section);
    const guessed = (right: boolean) => log().some((event) => event.type === 'answer' && event.run.id === run && event.questionId === nameIt && event.correct === right);
    sectionCard(el, ctx, {
      section, number: course.sections.indexOf(section) + 1,
      before: earnedSlots(ctx.store, course, ctx.store.today()).length - 1,
      plays: note !== null, named: guessed(true), missed: guessed(false), ...(waits > 0 && !told ? { opens: opensOn(ctx.store.today(), waits) } : {}),
      onGuess: (right, name) => ctx.store.record(course.id, { type: 'answer', run: spot, questionId: nameIt, correct: right, given: { label: name } }),
      onNext: () => stats(told),
      onLeave: () => {
        leave(run);
        go(HOME);
      },
    });
    return passOn;
  };
}
