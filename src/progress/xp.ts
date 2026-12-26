/**
 * XP, worked out from the log. Nothing about it is saved, so a changed rule scores every
 * lesson again, and anything that brings the log across devices brings the XP with it.
 */
import { isRunKind } from '../core/events';
import type { ProgressEvent, RunId, RunKind } from '../core/events';
import { POLICY } from './policy';
import type { XpRule } from './policy';

/** Which questions of a run were asked, and how many of them were right the first time. */
export interface FirstTries {
  /** The run's questions: its saved list, or the ones answered where it saved none. */
  readonly asked: readonly string[];
  readonly right: number;
}

/** A run's questions and its first-try rights. A missed question comes back until it's right, so any miss means its first try was one. */
export function firstTries(events: readonly ProgressEvent[], runId: RunId): FirstTries {
  const tried = new Set<string>();
  const missed = new Set<string>();
  const listed = new Set<string>();
  for (const event of events) {
    if (event.run.id !== runId) continue;
    if (event.type === 'start') for (const question of event.questions) listed.add(question.id);
    if (event.type !== 'answer') continue;
    tried.add(event.questionId);
    if (!event.correct) missed.add(event.questionId);
  }
  const asked = listed.size ? [...listed] : [...tried];
  return { asked, right: asked.filter((id) => tried.has(id) && !missed.has(id)).length };
}

/** `done`: finishing the run. `right`: one for each question right the first time. `clean`: every question right the first time. */
export type XpPartKind = 'done' | 'right' | 'clean';

export interface XpPart {
  readonly kind: XpPartKind;
  readonly xp: number;
}

export interface RunXp {
  readonly kind: RunKind;
  /** In the order they add in. A part worth nothing is left out. */
  readonly parts: readonly XpPart[];
  readonly total: number;
  /** First-try rights, and the questions asked, for the page that says them. */
  readonly right: number;
  readonly asked: number;
}

/** What one finished run earned, or `null` for a run that hasn't finished. A failed run earns nothing. */
export function runXp(events: readonly ProgressEvent[], runId: RunId, rule: XpRule = POLICY.xp): RunXp | null {
  const ended = events.find((event) => event.type === 'end' && event.run.id === runId);
  if (!ended || ended.type !== 'end' || !isRunKind(ended.run.kind)) return null;
  const kind = ended.run.kind;
  const { asked, right } = firstTries(events, runId);
  const parts: XpPart[] = [];
  if (ended.result !== 'failed') {
    parts.push({ kind: 'done', xp: rule.done[kind] ?? 0 });
    if (rule.countsRights[kind] === true) {
      parts.push({ kind: 'right', xp: right * rule.perRight });
      if (asked.length > 0 && right === asked.length) parts.push({ kind: 'clean', xp: rule.clean });
    }
  }
  const earned = parts.filter((part) => part.xp > 0);
  return { kind, parts: earned, total: earned.reduce((sum, part) => sum + part.xp, 0), right, asked: asked.length };
}

/** Every finished run's XP, added up. A run that ended twice, in two tabs, counts once. */
export function totalXp(events: readonly ProgressEvent[], rule: XpRule = POLICY.xp): number {
  const seen = new Set<RunId>();
  let total = 0;
  for (const event of events) {
    if (event.type !== 'end' || seen.has(event.run.id)) continue;
    seen.add(event.run.id);
    total += runXp(events, event.run.id, rule)?.total ?? 0;
  }
  return total;
}
