/**
 * Question IDs. One ID names one question, for good. CONTRACTS.md has the rules.
 *
 * Layout: `v<version>:<kind>:<part>:<part>...`, for example `v1:spellChord:C:1` or
 * `v1:nameChord:F#m:7-m7b5:hear`.
 */

export type QuestionId = `v${number}:${string}`;

/** The version new IDs are written with. */
export const QUESTION_ID_VERSION = 1;

export interface QuestionIdParts {
  readonly version: number;
  /** The question kind, such as `spellChord`. */
  readonly kind: string;
  /** What the kind needs to rebuild the question, in the kind's own order. */
  readonly parts: readonly string[];
}

const VERSION = /^v([1-9]\d*)$/;
const KIND = /^[a-z][A-Za-z0-9]*$/;
const PART = /^[A-Za-z0-9#][A-Za-z0-9#._-]*$/;

/** Builds an ID at the current version. Throws on a kind or part the layout can't hold. */
export function questionId(kind: string, ...parts: readonly (string | number)[]): QuestionId {
  if (!KIND.test(kind)) throw new Error(`Invalid question kind: ${kind}`);
  const texts = parts.map(String);
  for (const part of texts) if (!PART.test(part)) throw new Error(`Invalid question ID part: ${part}`);
  return `v${QUESTION_ID_VERSION}:${[kind, ...texts].join(':')}`;
}

/** Splits an ID. Returns `null` for text that is not laid out as one. It does not say whether the engine knows the question. */
export function parseQuestionId(id: string): QuestionIdParts | null {
  const [versionText = '', kind = '', ...parts] = id.split(':');
  const version = VERSION.exec(versionText);
  if (!version || !KIND.test(kind) || !parts.every((part) => PART.test(part))) return null;
  return { version: Number(version[1]), kind, parts };
}

export function isQuestionId(id: unknown): id is QuestionId {
  return typeof id === 'string' && parseQuestionId(id) !== null;
}

/**
 * Sorts a question into a skill, such as spelling or listening. The engine owns the skill
 * names and supplies this function. Rules that need a skill take it as an argument, so
 * they never import the engine. `null` means the ID is unknown to this build.
 */
export type SkillOf<Skill extends string = string> = (id: QuestionId) => Skill | null;
