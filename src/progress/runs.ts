/** Small readers of the log that the rules share. */
import { isRunKind } from '../core/events';
import type { AnswerEvent, ProgressEvent, Run, RunEndEvent, RunKind } from '../core/events';

/**
 * The event's run, when its kind is one this build knows. A log can hold events from a
 * newer build's run kinds. A rule that reads by kind gets `null` for those and skips them.
 */
export function knownRun(event: ProgressEvent): Run | null {
  return isRunKind(event.run.kind) ? event.run : null;
}

/** The run of an event when it is of `kind`, narrowed to that kind's shape. */
export function runOfKind<Kind extends RunKind>(event: ProgressEvent, kind: Kind): Extract<Run, { kind: Kind }> | null {
  return event.run.kind === kind ? (event.run as Extract<Run, { kind: Kind }>) : null;
}

export function endsIn(events: readonly ProgressEvent[]): readonly RunEndEvent[] {
  return events.filter((event) => event.type === 'end');
}

export function answersIn(events: readonly ProgressEvent[]): readonly AnswerEvent[] {
  return events.filter((event) => event.type === 'answer');
}

/** Clock time, then ID. For events of one day, where the order has to be the same every time. */
export function byTime(a: ProgressEvent, b: ProgressEvent): number {
  return a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
