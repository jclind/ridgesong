/**
 * Where a learner is in the first visit, read from the log. Pure. Every page asks this
 * before it draws, so a reload, a typed address, and a second tab all agree.
 *
 * The visit is one `warmup` run. Continue under the keyboard to try saves its `start`, each
 * question saves its answers, and the tune saves two of its own: one for its three notes
 * and one a guess at its name. Naming it saves the run's `end`, which is also what says the
 * learner has the tune.
 */
import type { AnswerEvent, ListedQuestion, ProgressEvent, Run } from '../core/events';
import { questionId } from '../core/question-id';
import type { QuestionId } from '../core/question-id';
import type { WarmupSpec, WarmupTune } from '../engine/course';
import { createQuestion } from '../engine/questions';
import { askFor } from '../lesson/asks';
import type { Ask } from '../lesson/asks';
import { openSitting } from '../lesson/sitting';
import { firstVisitOver } from '../progress/path';
import { answersIn, runOfKind } from '../progress/runs';

export type Page = 'hello' | 'questions' | 'tune' | 'card';

export interface FirstVisit {
  /** The page the learner is on, or `null` when the visit is over. */
  readonly page: Page | null;
  /** The visit's run, once Continue on the hello page has started one. */
  readonly run: Run | null;
  /** The questions' answers so far, by question, each one's misses before its right answer. */
  readonly answers: ReadonlyMap<QuestionId, readonly boolean[]>;
  /** True when a guess at the tune's name was wrong. */
  readonly guessedWrong: boolean;
}

/** The saved answer for playing the tune's first three notes. No question is rebuilt from it. */
export const startTuneId = (tune: WarmupTune): QuestionId => questionId('startTune', tune.id);
/** The saved answer for a guess at the tune's name. No question is rebuilt from it. */
export const nameTuneId = (tune: WarmupTune): QuestionId => questionId('nameTune', tune.id);

/** The first visit's questions as the lesson screen shows them. */
export function warmupAsks({ questions }: WarmupSpec): readonly Ask[] {
  return questions.map(({ spec, text, hint, choices }): Ask => {
    const question = createQuestion(spec);
    const ask = askFor({ question, review: false, ...(choices ? { choices } : {}) });
    return { ...ask, ...(hint === undefined ? {} : { hint }), ...(text === undefined ? {} : { text }) };
  });
}

/** The question list the run's `start` saves. */
export function warmupList({ questions }: WarmupSpec): readonly ListedQuestion[] {
  return questions.map(({ spec, choices }) => ({ id: createQuestion(spec).id, ...(choices ? { choices } : {}) }));
}

export function firstVisit(events: readonly ProgressEvent[], warmup: WarmupSpec): FirstVisit {
  const own = events.filter((event) => runOfKind(event, 'warmup') !== null);
  // Two tabs can each start one. Their answers count together, and both go on under the first.
  const run = own.find((event) => event.type === 'start')?.run ?? null;
  const answers = new Map<QuestionId, boolean[]>();
  const given = answersIn(own);
  for (const { questionId: id, correct } of given) {
    const tries = answers.get(id) ?? [];
    if (correct) tries.push(true);
    else tries.unshift(false);
    answers.set(id, tries);
  }
  const { tune } = warmup;
  const page = (): Page | null => {
    if (firstVisitOver(events)) return null;
    if (!run) return 'hello';
    if (openSitting(warmupAsks(warmup), { again: true, resume: answers }).place() !== 'end') return 'questions';
    return answers.has(startTuneId(tune)) ? 'card' : 'tune';
  };
  const wrong = ({ questionId: id, correct }: AnswerEvent) => id === nameTuneId(tune) && !correct;
  return { page: page(), run, answers, guessedWrong: given.some(wrong) };
}
