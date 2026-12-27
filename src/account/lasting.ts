/**
 * A save to the account that keeps going wrong. Sync tries again by itself, so one failure
 * is nothing a learner should hear of. This keeps the days on which the server refused or
 * the save failed, with nothing getting through between them, and says when there have been
 * enough for a screen to show it. A day offline is not one of them, and it clears nothing.
 */
import type { Lasting } from '../core/account';

/** How many days in a row the app was opened and the save went wrong, before a screen says so. */
export const LASTING_DAYS = 3;

/** What is kept: whose account it is about, how the last one went wrong, and each day it did. */
export interface Trouble {
  readonly account: string;
  readonly kind: Lasting['kind'];
  readonly days: readonly string[];
}

/** What is kept, from its text. Anything else is nothing kept. */
export function troubleFrom(text: string | null): Trouble | null {
  if (text === null) return null;
  try {
    const kept: unknown = JSON.parse(text);
    if (typeof kept !== 'object' || kept === null) return null;
    const { account, kind, days } = kept as { account?: unknown; kind?: unknown; days?: unknown };
    if (typeof account !== 'string' || (kind !== 'refused' && kind !== 'failed') || !Array.isArray(days) || !days.every((day) => typeof day === 'string')) return null;
    return { account, kind, days: days as string[] };
  } catch {
    return null;
  }
}

/** What is kept after a save for `account` went wrong on `today`. Another account's days are not this one's. */
export function troubled(before: Trouble | null, account: string, kind: Lasting['kind'], today: string): Trouble {
  const days = before?.account === account ? before.days : [];
  // Only as many days as it takes to say so are needed. The count a screen is told stops there.
  return { account, kind, days: days.includes(today) ? days : [...days, today].slice(-LASTING_DAYS) };
}

/** One count from two that were kept apart, as by a page whose storage was full and another tab's. `mine` says how it last went wrong. Another account's days are left out. */
export function together(mine: Trouble, theirs: Trouble): Trouble {
  if (theirs.account !== mine.account) return mine;
  return { ...mine, days: [...new Set([...theirs.days, ...mine.days])].sort().slice(-LASTING_DAYS) };
}

/** What a screen is told for `account`, once there have been enough days. */
export function lastingOf(kept: Trouble | null, account: string): Lasting | null {
  if (kept?.account !== account || kept.days.length < LASTING_DAYS) return null;
  return { kind: kept.kind, days: kept.days.length };
}
