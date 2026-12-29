/**
 * The stored document as the store handles it: looser than the types screens see, because
 * a merge has to carry what this build doesn't understand. CONTRACTS.md has the rules.
 */
import { isLocalDate } from '../core/day';
import type { LocalDate } from '../core/day';
import { isRunKind } from '../core/events';
import type { ProgressEvent } from '../core/events';
import { COURSE_IDS, JOURNAL_VERSION, STORAGE_VERSION } from '../core/storage';
import type { CourseId } from '../core/storage';

/** One entry in a stored log. Merging needs its ID and nothing else. */
export type StoredEvent = { readonly id: string } & Readonly<Record<string, unknown>>;

export interface StoredLog {
  readonly events: readonly StoredEvent[];
}

/** The document with every course and every entry it came with, known to this build or not. */
export interface StoredDocument {
  readonly version: number;
  readonly courses: Readonly<Record<CourseId, StoredLog>>;
}

export function emptyStored(): StoredDocument {
  return { version: STORAGE_VERSION, courses: {} };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStoredEvent(value: unknown): value is StoredEvent {
  return isRecord(value) && typeof value.id === 'string' && value.id !== '';
}

/** Day, then clock time, then ID. An entry with no usable day or time sorts first. */
export function inOrder(a: StoredEvent, b: StoredEvent): number {
  const [dayA, dayB] = [typeof a.day === 'string' ? a.day : '', typeof b.day === 'string' ? b.day : ''];
  if (dayA !== dayB) return dayA < dayB ? -1 : 1;
  const [atA, atB] = [typeof a.at === 'number' && Number.isFinite(a.at) ? a.at : 0, typeof b.at === 'number' && Number.isFinite(b.at) ? b.at : 0];
  if (atA !== atB) return atA - atB;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Reads parsed JSON as a document, or returns `null` when it isn't one.
 * An entry with no ID can't be merged and is left out. Everything else is kept as it came.
 */
export function storedFromJson(value: unknown): StoredDocument | null {
  if (!isRecord(value) || !Number.isInteger(value.version) || (value.version as number) < 1 || !isRecord(value.courses)) return null;
  const courses: [CourseId, StoredLog][] = [];
  const seen = new Set<string>();
  for (const [course, log] of Object.entries(value.courses)) {
    if (!isRecord(log) || !Array.isArray(log.events)) return null;
    courses.push([course, { events: uniqueInOrder((log.events as unknown[]).filter(isStoredEvent), seen) }]);
  }
  return { version: value.version as number, courses: Object.fromEntries(courses) };
}

function uniqueInOrder(events: readonly StoredEvent[], seen = new Set<string>()): readonly StoredEvent[] {
  const byId = new Map<string, StoredEvent>();
  for (const event of events) if (!seen.has(event.id)) {
    seen.add(event.id);
    byId.set(event.id, event);
  }
  return [...byId.values()].sort(inOrder);
}

/**
 * The union of two documents, by event ID. Where both hold an ID, the first one's copy is
 * kept; events never change, so either would do. Every course of both is kept.
 */
export function mergeStored(first: StoredDocument, second: StoredDocument): StoredDocument {
  const seen = new Set<string>();
  const courses = new Map<CourseId, StoredEvent[]>();
  // Visit every held course before taking anything from the incoming document.
  for (const document of [first, second]) {
    for (const [course, log] of Object.entries(document.courses)) {
      const events = courses.get(course) ?? [];
      for (const event of uniqueInOrder(log.events, seen)) events.push(event);
      courses.set(course, events);
    }
  }
  return { version: Math.max(first.version, second.version), courses: Object.fromEntries([...courses].map(([course, events]) => [course, { events: events.sort(inOrder) }])) };
}

function eventsOf(document: StoredDocument, course: CourseId): readonly StoredEvent[] {
  return Object.hasOwn(document.courses, course) ? (document.courses[course]?.events ?? []) : [];
}

/**
 * The document with one more event in a course's log. A new event nearly always belongs at
 * the end, and then nothing is sorted again: `Store.record` runs inside a tap.
 */
export function withEvent(document: StoredDocument, course: CourseId, event: StoredEvent): StoredDocument {
  const events = eventsOf(document, course);
  const last = events[events.length - 1];
  if (last && inOrder(last, event) >= 0) return mergeStored(document, { version: document.version, courses: Object.fromEntries([[course, { events: [event] }]]) });
  if (Object.values(document.courses).some((log) => log.events.some((held) => held.id === event.id))) return document;
  return { version: document.version, courses: Object.fromEntries([...Object.entries(document.courses).filter(([name]) => name !== course), [course, { events: [...events, event] }]]) };
}

/** How many entries the document holds, in every course. */
export function countStored(document: StoredDocument): number {
  let count = 0;
  for (const log of Object.values(document.courses)) count += log.events.length;
  return count;
}

/** True when `inner` holds no event that `outer` lacks. */
export function holdsAll(outer: StoredDocument, inner: StoredDocument): boolean {
  const ids = idsOf(outer);
  for (const log of Object.values(inner.courses)) {
    for (const event of log.events) if (!ids.has(event.id)) return false;
  }
  return true;
}

/**
 * The latest readable day in a course this build has, or `null`. `dayOf` takes this. The
 * learner's name is in no course, so it is no part of it: a name given on a device whose
 * clock runs ahead moves no day of progress, here or on any other device.
 */
export function lastDayStored(document: StoredDocument): LocalDate | null {
  let last: LocalDate | null = null;
  for (const [course, log] of Object.entries(document.courses)) {
    if (!COURSE_IDS.includes(course)) continue;
    for (const event of log.events) if (isReadable(event) && isUsableDay(event.day) && (last === null || event.day > last)) last = event.day;
  }
  return last;
}

/**
 * A day the rules can count from. A phone's clock gives nothing outside 1970 to 2999, so a
 * day outside them came from an edited code: a streak counted from the year 100 would take
 * seconds a draw, and a day near 9999 has no day after it.
 */
const isUsableDay = (value: unknown): value is LocalDate => isLocalDate(value) && value >= '1970-01-01' && value <= '2999-12-31';
/** The most milliseconds from 1970 a `Date` can hold. A time past it can't be shown as a time of day. */
const LATEST_TIME = 8.64e15;

const isText = (value: unknown): boolean => typeof value === 'string' && value !== '';

/**
 * A run of a kind this build writes has to carry what that kind carries: its section, and
 * its lesson for a lesson or a checkpoint. A kind this build doesn't know is taken as it comes.
 */
function isRun(value: unknown): boolean {
  if (!isRecord(value) || !isText(value.id) || !isText(value.kind)) return false;
  if (!isRunKind(value.kind)) return true;
  const needsSection = value.kind !== 'warmup' && value.kind !== 'review';
  const needsLesson = value.kind === 'lesson' || value.kind === 'checkpoint';
  return (!needsSection || isText(value.section)) && (!needsLesson || isText(value.lesson));
}

/**
 * True for an entry the rules can read: one of the three event types this build knows, laid
 * out as that type. Its run kind may be one this build doesn't know.
 */
export function isReadable(event: StoredEvent): boolean {
  if (!isUsableDay(event.day) || typeof event.at !== 'number' || !(Math.abs(event.at) <= LATEST_TIME) || !isRun(event.run)) return false;
  if (event.type === 'answer') return typeof event.questionId === 'string' && event.questionId !== '' && typeof event.correct === 'boolean';
  if (event.type === 'end') return event.result === 'completed' || event.result === 'passed' || event.result === 'failed';
  if (event.type === 'start') {
    return Array.isArray(event.questions) && event.questions.every((item: unknown) => isRecord(item) && isText(item.id) && (item.choices === undefined || (Array.isArray(item.choices) && item.choices.every((choice: unknown) => typeof choice === 'string'))));
  }
  return false;
}

/**
 * A course's events for the rules, oldest day first. An entry of a type this build doesn't
 * know, or one not laid out as its type, stays in the document and is left out here.
 * An event from a run kind this build doesn't know is handed over.
 */
export function readableEvents(document: StoredDocument, course: CourseId): readonly ProgressEvent[] {
  return eventsOf(document, course).filter(isReadable) as unknown as readonly ProgressEvent[];
}

/** The text of one journal entry. Plain JSON: it is written inside a tap, and compressing takes too long for that. */
export function journalText(course: CourseId, event: StoredEvent): string {
  return JSON.stringify({ version: JOURNAL_VERSION, course, event });
}

/**
 * Reads one journal entry as a document that holds its one event, ready to merge.
 * `null` for text that is no entry of a layout this build knows. Such text is left where
 * it is: a newer build may have written it.
 */
export function journalEntry(text: string): { readonly id: string; readonly document: StoredDocument } | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(value) || value.version !== JOURNAL_VERSION || typeof value.course !== 'string' || value.course === '' || !isStoredEvent(value.event)) return null;
  return { id: value.event.id, document: { version: STORAGE_VERSION, courses: Object.fromEntries([[value.course, { events: [value.event] }]]) } };
}

/** The ID of every entry in the document, in every course. */
export function idsOf(document: StoredDocument): Set<string> {
  const ids = new Set<string>();
  for (const log of Object.values(document.courses)) for (const event of log.events) ids.add(event.id);
  return ids;
}
