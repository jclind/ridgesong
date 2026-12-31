/** A test's questions by skill, as its miss screen shows them. Pure. */
import type { QuestionId } from '../core/question-id';
import { SKILLS, skillOfQuestion } from '../engine/skills';
import type { Skill } from '../engine/skills';
import type { Question } from '../engine/questions';
import type { TryAnswer } from '../progress/mastery';

/** Each skill's name, and what a screen reader calls a miss in it, or two. */
const WORDS: Readonly<Record<Skill, { readonly name: string; readonly one: string; readonly both: string }>> = {
  find: { name: 'Finding numbers', one: 'finding a number', both: 'finding numbers' },
  hearNote: { name: 'Hearing notes', one: 'hearing a note', both: 'hearing notes' },
  name: { name: 'Naming chords', one: 'naming a chord', both: 'naming chords' },
  build: { name: 'Building chords', one: 'building a chord', both: 'building chords' },
  hearChord: { name: 'Hearing chords', one: 'hearing a chord', both: 'hearing chords' },
  read: { name: 'Reading', one: 'reading a line', both: 'reading' },
  tune: { name: 'The tune', one: 'on the tune', both: 'on the tune' },
};

export type Mark = 'right' | 'miss' | 'left';

export interface SkillRow {
  readonly skill: Skill;
  readonly name: string;
  /** Its questions in the order asked: how each went, and its place in the test, counting from 0. */
  readonly marks: readonly { readonly mark: Mark; readonly place: number }[];
}

/** One row a skill, in the skills' own order. A skill the test asks nothing about has none. `left` is a question the test never reached. */
export function skillRows(questions: readonly Question[], answers: readonly TryAnswer[]): readonly SkillRow[] {
  const went = new Map<QuestionId, boolean>(answers.map(({ questionId, correct }) => [questionId, correct]));
  const marks = questions.map((question, place) => ({ skill: skillOfQuestion(question), place, mark: (went.has(question.id) ? (went.get(question.id) ? 'right' : 'miss') : 'left') as Mark }));
  return SKILLS.flatMap((skill) => {
    const own = marks.filter((one) => one.skill === skill).map(({ mark, place }) => ({ mark, place }));
    return own.length ? [{ skill, name: WORDS[skill].name, marks: own }] : [];
  });
}

/** How a row went, for a screen reader: `2 right, 1 missed, 1 not reached`. */
export function rowSaid({ marks }: SkillRow): string {
  const count = (mark: Mark) => marks.filter((one) => one.mark === mark).length;
  return ([['right', 'right'], ['miss', 'missed'], ['left', 'not reached']] as const).flatMap(([mark, word]) => (count(mark) ? [`${count(mark)} ${word}`] : [])).join(', ');
}

/** Where the misses were, in a sentence for a screen reader. Empty with none. */
export function missesSaid(rows: readonly SkillRow[]): string {
  const missed = rows.flatMap(({ skill, marks }) => marks.filter((one) => one.mark === 'miss').map(() => skill));
  const [first, second] = missed;
  if (!first) return '';
  if (!second) return `The miss was ${WORDS[first].one}.`;
  if (missed.every((skill) => skill === first)) return `Both misses were ${WORDS[first].both}.`;
  return `One miss was ${WORDS[first].one}, one was ${WORDS[second].one}.`;
}

/** The missed skills as a practice lesson names them: `naming chords and hearing notes`. */
export function missedSkills(rows: readonly SkillRow[]): string {
  return rows.filter(({ marks }) => marks.some((one) => one.mark === 'miss')).map(({ skill }) => (skill === 'tune' ? 'the tune' : WORDS[skill].both)).join(' and ');
}
