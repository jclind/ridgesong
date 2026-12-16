/** What a failed checkpoint says to work on. Pure. */
import type { ProgressEvent, RunId } from '../core/events';
import type { QuestionId } from '../core/question-id';
import { taughtIn } from '../engine/course';
import type { LessonSpec, SectionSpec } from '../engine/course';
import { createQuestion, questionById } from '../engine/questions';

/**
 * The lesson a question comes from. A lesson that teaches something opens on the thing it is
 * about, so a question that opens one belongs to it. Any other belongs to the lesson that
 * taught the newest of the ideas in it. A practice lesson teaches nothing, so no question is its.
 */
export function lessonBehind(section: SectionSpec, id: QuestionId): LessonSpec | null {
  const opens = section.lessons.find((lesson) => lesson.kind === 'lesson' && !lesson.review && lesson.slots[0]?.pool.some((spec) => createQuestion(spec).id === id));
  if (opens) return opens;
  const question = questionById(id);
  const ideas = question && section.ideasOf(question);
  if (!ideas?.length) return null;
  return section.lessons[Math.max(...ideas.map((idea) => taughtIn(section, idea))) - 1] ?? null;
}

/**
 * The title of the lesson to go back to, or `null` when no lesson covers what was missed.
 * Of several it is the earliest, because the later ones build on it.
 */
export function topicOf(events: readonly ProgressEvent[], section: SectionSpec, run: RunId): string | null {
  const missed = new Set(events.flatMap((event) => (event.type === 'answer' && event.run.id === run && !event.correct ? [event.questionId] : [])));
  const behind = new Set([...missed].map((id) => lessonBehind(section, id)));
  return section.lessons.find((lesson) => behind.has(lesson))?.title ?? null;
}
