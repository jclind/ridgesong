/**
 * Skills. A skill groups question kinds the way the learner sees them: the mastery test's
 * miss screen and the practice lesson speak in these six. The checkpoint counts in three
 * wider parts.
 */
import type { QuestionId, SkillOf } from '../core/question-id';
import type { Key } from './keys';
import { isListening, questionById } from './questions';
import type { Question } from './questions';

export const SKILLS = ['find', 'hearNote', 'name', 'build', 'hearChord', 'tune'] as const;
export type Skill = (typeof SKILLS)[number];

export function skillOfQuestion(question: Question): Skill {
  switch (question.kind) {
    case 'findHome':
    case 'findNote':
    case 'nameNote':
      return 'find';
    case 'hearNote':
      return 'hearNote';
    case 'nameChord':
      return question.presentation === 'hear' ? 'hearChord' : 'name';
    case 'spellChord':
    case 'followChange':
    case 'transposeChord':
      return 'build';
    case 'tuneChord':
      return 'tune';
  }
}

/** The skill a question ID belongs to, or `null` for an ID this build can't rebuild. */
export const skillOf: SkillOf<Skill> = (id: QuestionId) => {
  const question = questionById(id);
  return question ? skillOfQuestion(question) : null;
};

export const CHECKPOINT_PARTS = ['spelling', 'listening', 'namingOrTransfer'] as const;
export type CheckpointPart = (typeof CHECKPOINT_PARTS)[number];

/**
 * The part of a checkpoint a question counts toward, for a section whose home key is
 * `home`. Building a chord or a named change in the home key is spelling. Anything
 * answered by ear is listening. Naming, finding, and work in another key are the rest.
 */
export function checkpointPartOfQuestion(home: Key, question: Question): CheckpointPart {
  if (isListening(question)) return 'listening';
  if ((question.kind === 'spellChord' || question.kind === 'followChange') && question.key === home) return 'spelling';
  return 'namingOrTransfer';
}

export function checkpointPartOf(home: Key): SkillOf<CheckpointPart> {
  return (id: QuestionId) => {
    const question = questionById(id);
    return question ? checkpointPartOfQuestion(home, question) : null;
  };
}
