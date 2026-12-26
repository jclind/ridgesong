/**
 * The learner's name: the one thing saved that is about the person and not their playing.
 * They type it on the You page, and it is kept as events, so it merges, syncs, and rides a
 * backup code the way an answer does. CONTRACTS.md, "The learner's name", has the rules.
 */
import { isLocalDate } from './day';
import type { EventStamp } from './events';

/**
 * The most characters a name holds, counted as a reader counts them: a letter with its accent is one, and so is a
 * flag, a face with its skin tone, or a family. `Intl.Segmenter` says where each ends.
 */
export const NAME_LIMIT = 24;
/**
 * The most code points a name holds, whatever a reader would count. One character can be many code points, and
 * without a ceiling twenty-four of them could be a long text.
 */
export const NAME_CEILING = 64;

const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
/** The characters of a text as a reader counts them. Where the browser can't say, they are its code points. */
export const charactersOf = (text: string): string[] => (segmenter ? Array.from(segmenter.segment(text), (part) => part.segment) : Array.from(text));

/** The start of `text`: at most `NAME_LIMIT` characters and `NAME_CEILING` code points, with no character cut in half. */
function cut(text: string): string {
  let kept = '';
  let points = 0;
  for (const [count, character] of charactersOf(text).entries()) {
    points += Array.from(character).length;
    if (count >= NAME_LIMIT || points > NAME_CEILING) break;
    kept += character;
  }
  return kept;
}

/**
 * The log a name is kept in. It is no course: it sits beside the courses in the stored
 * document, under a name no course has, so a build from before names carries it as it
 * carries any course it has never heard of.
 */
export const LEARNER_LOG = 'learner';

/** The highest count an edit carries. Past it, edits tie and the later one by the log's order wins. */
export const EDIT_LIMIT = 1_000_000_000;

/**
 * The learner gave their name, changed it, or took it away. Nothing edits or removes one of
 * these: a new name is a new event, and the newest stands.
 */
export interface NameEvent extends EventStamp {
  readonly type: 'name';
  /** The name, trimmed, at most `NAME_LIMIT` characters. Empty for a name taken away. */
  readonly name: string;
  /**
   * Which edit this is: one more than the highest the device had seen when it was made.
   * The highest stands, so an edit made after another one beats it whatever either clock said.
   */
  readonly edit: number;
}

/** A name as it is kept: trimmed, and cut to `NAME_LIMIT` characters, and `NAME_CEILING` code points, without cutting one in half. Anything that is no text is no name. */
export function cleanName(text: unknown): string {
  if (typeof text !== 'string') return '';
  return cut(text.trim()).trim();
}

/** What a field holds while a name is typed: the text as it is, spaces and all, cut the way a name is. */
export const typedName = (text: string): string => cut(text);

/** The most milliseconds from 1970 a `Date` can hold. */
const LATEST_TIME = 8.64e15;

/**
 * True for a stored entry that is a name this build can read. One that is not laid out as a
 * name, such as a name too long or with space around it, stays in the stored text and
 * counts for nothing, as with every other kind of entry.
 */
export function isNameEvent(entry: unknown): entry is NameEvent {
  if (typeof entry !== 'object' || entry === null) return false;
  const { id, type, name, edit, day, at } = entry as Record<string, unknown>;
  return (
    type === 'name' &&
    typeof id === 'string' &&
    id !== '' &&
    typeof name === 'string' &&
    cleanName(name) === name &&
    typeof edit === 'number' &&
    Number.isInteger(edit) &&
    edit >= 1 &&
    edit <= EDIT_LIMIT &&
    isLocalDate(day) &&
    day >= '1970-01-01' &&
    day <= '2999-12-31' &&
    typeof at === 'number' &&
    Math.abs(at) <= LATEST_TIME
  );
}

/** True when `b` is the newer edit: a higher count, and for the same count the later by day, then clock, then ID, which is the log's own order. */
function newer(a: NameEvent, b: NameEvent): boolean {
  if (a.edit !== b.edit) return b.edit > a.edit;
  if (a.day !== b.day) return b.day > a.day;
  if (a.at !== b.at) return b.at > a.at;
  return b.id > a.id;
}

/**
 * The name event that stands, from a log's entries in any order, or `null` when there is
 * none. Every device that holds the same entries picks the same one.
 */
export function newestName(entries: readonly unknown[]): NameEvent | null {
  let newest: NameEvent | null = null;
  for (const entry of entries) if (isNameEvent(entry) && (newest === null || newer(newest, entry))) newest = entry;
  return newest;
}

/** The name's first letter, in capitals, for the badge beside it. Empty for no name. */
export function initialOf(name: string): string {
  const first = charactersOf(name.trim())[0];
  return first === undefined ? '' : first.toLocaleUpperCase();
}
