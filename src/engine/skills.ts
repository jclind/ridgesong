/**
 * Skills. A skill groups question kinds the way the learner sees them: the mastery test's
 * miss screen and the practice lesson speak in these. `read` is written music.
 */
import type { QuestionId, SkillOf } from '../core/question-id';
import { questionById } from './questions';
import type { Question } from './questions';

export const SKILLS = ['find', 'hearNote', 'name', 'build', 'hearChord', 'tune', 'read'] as const;
export type Skill = (typeof SKILLS)[number];

export function skillOfQuestion(question: Question): Skill {
  switch (question.kind) {
    case 'findHome':
    case 'findNote':
    case 'nameNote':
      return 'find';
    case 'hearNote':
    case 'hearBass':
      return 'hearNote';
    case 'nameChord':
      return question.presentation === 'see' ? 'name' : 'hearChord';
    // A chart is read by sight: a chord's name to its number, or to its name in another key.
    case 'readChart':
    case 'moveChart':
      return 'name';
    case 'fillChange':
    case 'pickChange':
    case 'findHomeChord':
      return 'hearChord';
    case 'spellChord':
    case 'followChange':
    case 'transposeChord':
      return 'build';
    case 'tuneChord':
      return 'tune';
    case 'readNote':
    case 'playNote':
    case 'playLine':
    case 'playInTime':
    case 'markRhythm':
    case 'whichLine':
      return 'read';
  }
}

/** The skill a question ID belongs to, or `null` for an ID this build can't rebuild. */
export const skillOf: SkillOf<Skill> = (id: QuestionId) => {
  const question = questionById(id);
  return question ? skillOfQuestion(question) : null;
};
