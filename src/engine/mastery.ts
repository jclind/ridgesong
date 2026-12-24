/**
 * The questions of a mastery test and of the practice lesson after it. Both are drawn from
 * what one section teaches, and both are pure: the same section and seed give the same
 * questions, and a new seed, which is a new run's ID, gives new ones.
 */
import { sectionPool } from './course';
import type { SectionSpec } from './course';
import { choicesFor, evenAnswer, placeTiles } from './lesson';
import type { LessonItem } from './lesson';
import { createQuestion, heardAs, heardOnce, isGuided, isTested } from './questions';
import type { Question } from './questions';
import { pick, seededRandom, shuffled } from './random';
import type { Random } from './random';
import { skillOfQuestion } from './skills';
import type { Skill } from './skills';

/** The skills that share out a test, the ones to get a spare question first. The tune is not among them: it comes at the end. */
const SHARING: readonly Skill[] = ['build', 'hearChord', 'find', 'name', 'hearNote'];
/** How many questions about the tune end a test, and how many are in a practice lesson on everything. */
const TUNE = { test: 1, practice: 1 } as const;
/** A practice lesson's questions in order: `M` from the skills that were missed, `O` from the others. */
const PRACTICE = ['M', 'M', 'O', 'M', 'M', 'O', 'M', 'M'] as const;
export const PRACTICE_LENGTH = PRACTICE.length;
/** The `M` places, counting from 0, that bring a missed question back: the second, fourth, and seventh questions. */
const MISSED_AT: readonly number[] = [1, 2, 4];

/** Every question a section's card may ask: what its lessons teach, and the test's own. A question that only teaches is left out. */
export function cardPool(section: SectionSpec): readonly Question[] {
  // A question that lets each answer be played teaches and doesn't test.
  return [...sectionPool(section), ...section.testOnly.map(createQuestion)].filter((question) => isTested(question) && !isGuided(question));
}

/**
 * What a question asks and its answer, as `heardAs` gives them, and for a word of a tune, the
 * tune in its key and the chord under the word. A tune has fewer words over one chord than over
 * another, so a test picks the chord first and then a word over it.
 */
const askedAs = (question: Question) => heardAs(question) ?? (question.kind === 'tuneChord' ? { asks: `tuneChord:${question.key}:${question.tune}`, answer: question.answer } : null);

/** The questions about the same tune in the same key as `question`. */
const sameTune = (pool: readonly Question[], question: Question) =>
  question.kind === 'tuneChord' ? pool.filter((other) => other.kind === 'tuneChord' && other.tune === question.tune && other.key === question.key) : [];

/** Draws a section's questions with none repeated, and gives them out by skill. */
function dealer(section: SectionSpec, random: Random) {
  const used = new Set<string>();
  let whole = false;
  const isWhole = (question: Question) => question.kind === 'pickChange' && !question.given;
  const decks = new Map<Skill, Question[]>();
  for (const question of shuffled(cardPool(section), random)) decks.set(skillOfQuestion(question), [...(decks.get(skillOfQuestion(question)) ?? []), question]);
  // Two questions answered on the keys can read the same, such as finding home and finding 1. One of them is enough.
  const reads = (question: Question) => (typeof question.answer === 'string' ? question.id : question.prompt);
  // A change is heard once, and a change with a chord left out shows its screen once, so the answer to one isn't the answer to another.
  const sounds = (question: Question) => heardOnce(question) ?? question.id;
  const fresh = (question: Question) => !used.has(question.id) && !used.has(reads(question)) && !used.has(sounds(question));
  const mark = (question: Question) => void used.add(question.id).add(reads(question)).add(sounds(question));
  return {
    skills: [...decks.keys()],
    use: mark,
    /** A fresh question of a skill, one that `first` likes if there is one, or `undefined` when the skill has none left. With `only`, one that `first` likes or none. */
    draw(skill: Skill, first: (question: Question) => boolean = () => false, only = false): Question | undefined {
      const unused = (decks.get(skill) ?? []).filter(fresh);
      // One change named whole is enough for a test or a practice lesson: four chords right at once, where one miss by ear is all a pass allows.
      const light = whole ? unused.filter((question) => !isWhole(question)) : unused;
      const left = light.length ? light : unused;
      const found = left.find(first) ?? (only ? undefined : left[0]);
      // By ear, the answer is drawn first and the spacing or the word second, so each chord is as likely as the others.
      const drawn = found && evenAnswer(found, left, random, (list) => list[0] as Question, askedAs);
      if (drawn && isWhole(drawn)) whole = true;
      if (drawn) mark(drawn);
      return drawn;
    },
  };
}

/** The skills answered by ear, apart from the tune, and the ones that aren't. */
const BY_EAR: readonly Skill[] = ['hearChord', 'hearNote'];
const BY_SIGHT: readonly Skill[] = ['build', 'find', 'name'];

/**
 * `count` questions shared out among everything a section teaches, the last few about its tune when it has questions on one.
 * With `byEar`, that many are answered by ear, the tune's among them, where the section has them to ask.
 */
function spread(section: SectionSpec, count: number, tune: number, random: Random, byEar?: number): readonly Question[] {
  const deal = dealer(section, random);
  // A question about a tune is about the section's own tune first, which no lesson asks about.
  const own = (question: Question) => question.kind === 'tuneChord' && question.tune === section.tune.id;
  const draw = (skill: Skill, most: number) => {
    const drawn: Question[] = [];
    for (let question; drawn.length < most && (question = deal.draw(skill, own)); ) drawn.push(question);
    return drawn;
  };
  const last = draw('tune', Math.min(tune, count));
  const groups = new Map<Skill, Question[]>(SHARING.map((skill) => [skill, []]));
  let wanted = count - last.length;
  // The questions the section's test keeps places for, and how many of its places by sight are still owed to them.
  const kept = new Set((section.testKeeps?.pool ?? []).map((spec) => createQuestion(spec).id));
  let owed = byEar === undefined ? 0 : (section.testKeeps?.bySight ?? 0);
  /** A question of a skill: one the test keeps a place for while any is owed and the skill has one, or any. */
  const next = (skill: Skill): Question | undefined => {
    const question = (owed > 0 ? deal.draw(skill, ({ id }) => kept.has(id), true) : undefined) ?? draw(skill, 1)[0];
    if (question && kept.has(question.id)) owed -= 1;
    return question;
  };
  /** Takes up to `most` questions from `skills`, one from each in turn. */
  const share = (skills: readonly Skill[], most: number) => {
    let left = Math.min(most, wanted);
    for (let took = true; took && left > 0; ) {
      took = false;
      for (const skill of skills) {
        const question = left > 0 ? next(skill) : undefined;
        if (!question) continue;
        groups.get(skill)?.push(question);
        left -= 1;
        wanted -= 1;
        took = true;
      }
    }
  };
  // The ear's share first, then as many by sight as are left. Whatever either couldn't fill is shared out below.
  if (byEar !== undefined) {
    share(BY_EAR, Math.max(0, byEar - last.length));
    share(BY_SIGHT, count - Math.max(byEar, last.length));
  }
  for (let took = true; took && wanted > 0; ) {
    took = false;
    for (const skill of SHARING) {
      const [question] = wanted > 0 ? draw(skill, 1) : [];
      if (!question) continue;
      groups.get(skill)?.push(question);
      wanted -= 1;
      took = true;
    }
  }
  // A section too small for that asks more about its tune, and then goes around again.
  last.push(...draw('tune', wanted));
  // One skill after another, never the same one twice running while there is another to ask.
  const mixed: Question[] = [];
  let before: Skill | undefined;
  for (;;) {
    const left = [...groups].filter(([, questions]) => questions.length > 0);
    const apart = left.filter(([skill]) => skill !== before);
    const from = apart.length ? apart : left;
    if (!from.length) break;
    const most = Math.max(...from.map(([, questions]) => questions.length));
    const [skill, questions] = pick(from.filter(([, list]) => list.length === most), random);
    const question = questions.pop();
    if (question) mixed.push(question);
    before = skill;
  }
  const all = [...mixed, ...last];
  for (let index = 0; all.length && all.length < count; index++) all.push(all[index] as Question);
  return all;
}

/**
 * A question as a card asks it: every chord the section teaches may be among its answer tiles.
 * A word of a tune has the chords under the tune's other words the card may ask, so no tile is one the tune never has.
 */
const asked = (section: SectionSpec, questions: readonly Question[], random: Random): readonly LessonItem[] => {
  const pool = cardPool(section);
  return questions.map((question) => {
    const choices = placeTiles(sameTune(pool, question), question) ?? choicesFor(section, Infinity, question, random);
    return choices ? { question, choices, review: false } : { question, review: false };
  });
};

/**
 * A mastery test: `count` different questions, from every skill the section teaches, `byEar` of them answered by ear
 * where the section has that many. `seed` is the run's ID.
 */
export function buildTest(section: SectionSpec, seed: string, count: number, byEar?: number): readonly LessonItem[] {
  const random = seededRandom(`${seed}:${section.id}:test`);
  return asked(section, spread(section, count, TUNE.test, random, byEar), random);
}

/**
 * A practice lesson: six questions from the skills `missed` is about and two from others.
 * The missed questions come second and fourth, after one like them, and a third comes
 * seventh. Two skills take turns. With nothing missed it is a little of everything.
 */
export function buildPractice(section: SectionSpec, seed: string, missed: readonly Question[]): readonly LessonItem[] {
  const random = seededRandom(`${seed}:${section.id}:practice`);
  const skills = [...new Set(missed.map(skillOfQuestion))];
  if (!skills.length) return asked(section, spread(section, PRACTICE_LENGTH, TUNE.practice, random), random);
  const deal = dealer(section, random);
  for (const question of missed) deal.use(question);
  const kinds = new Set(missed.map((question) => question.kind));
  const others = shuffled(deal.skills.filter((skill) => !skills.includes(skill)), random);
  const owed = [...missed];
  const chosen: Question[] = [];
  const draw = (from: readonly Skill[], first?: (question: Question) => boolean): Question => {
    for (const skill of from) {
      const question = deal.draw(skill, first);
      if (question) return question;
    }
    // Nothing the section has is left: ask one again.
    return pick(chosen.length ? chosen : missed, random);
  };
  let [mine, rest] = [0, 0];
  for (const place of PRACTICE) {
    if (place === 'O') {
      const turn = others[rest++ % Math.max(1, others.length)];
      chosen.push(draw([...(turn ? [turn] : []), ...others, ...skills]));
      continue;
    }
    // The skill missed first is on the second question, so it is on every other one from there.
    const skill = skills[(mine + skills.length - 1) % skills.length] as Skill;
    // A third miss, which a test now allows before it ends, comes back seventh. One with no turn of its own skill left takes the turn it has.
    const turn = MISSED_AT.includes(mine) && owed.length > 0;
    const own = turn ? owed.findIndex((question) => skillOfQuestion(question) === skill) : -1;
    const again = turn && own < 0 ? 0 : own;
    const [question] = again < 0 ? [] : owed.splice(again, 1);
    chosen.push(question ?? draw([skill, ...skills, ...others], ({ kind }) => kinds.has(kind)));
    mine += 1;
  }
  return asked(section, chosen, random);
}
