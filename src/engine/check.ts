/**
 * Checks course data before a learner meets it. The builders trust a section to be laid out
 * right: ten places a lesson, something to draw in each, nothing asked before it is taught.
 * A section that breaks one of those builds a short lesson, or throws in the middle of one.
 *
 * `tests/courses/every-section.test.ts` runs these on every section of every course, so a
 * new section is checked the moment it joins `COURSES`. Each problem is one plain sentence.
 */
import { LESSON_LENGTH, lessonPool, opensAt, ridgeOf, sectionPool } from './course';
import type { CourseSpec, SectionSpec, WarmupSpec } from './course';
import { answerMode, createQuestion, isListening, isTested } from './questions';
import type { Question, QuestionSpec } from './questions';
import { chordByNumber } from './chords';
import { scale } from './keys';
import { isMidi, pitchClass } from './pitch';
import { TUNES, chordUnder, isTuneId, stopBeats } from './tunes';
import type { Tune } from './tunes';

/** The lowest and highest notes of the lesson keyboard. */
const KEYBOARD = [60, 76] as const;

function built(spec: QuestionSpec): Question | null {
  try {
    return createQuestion(spec);
  } catch {
    return null;
  }
}

function repeats(values: readonly string[]): string[] {
  return [...new Set(values.filter((value, index) => values.indexOf(value) !== index))];
}

type Played = readonly { readonly beat: number; readonly notes: readonly number[] }[];

/**
 * What is wrong with a tune's second set of chords as it is played: the tune and what plays
 * it have one or neither, its chords are in order, and under each word a question can ask
 * about, the chord that sounds is the chord the answer names. `where` starts each sentence.
 */
function secondSetProblems(where: string, tune: Tune, key: Parameters<typeof chordByNumber>[0], played: Played | undefined): string[] {
  if (Boolean(tune.second) !== Boolean(played)) return [`${where} and its tune don't both have a second set of chords.`];
  if (!played) return [];
  const beats = tune.stops.reduce((sum, stop) => sum + stop.beats, 0);
  if (played.some((chord, i) => chord.beat < 0 || chord.beat >= beats || chord.beat <= (played[i - 1]?.beat ?? -1) || !chord.notes.length || !chord.notes.every(isMidi))) return [`${where} has a chord of its second set out of order, past its end, or with a note that can't be played.`];
  const problems: string[] = [];
  stopBeats(tune).forEach((starts, i) => {
    const under = chordUnder(tune, i, true);
    if (!under || !tune.stops[i]?.syllable) return;
    const want = new Set(chordByNumber(key, under).pitchClasses);
    const got = new Set((played.filter((chord) => chord.beat <= starts).at(-1)?.notes ?? []).map(pitchClass));
    if (got.size !== want.size || [...want].some((pc) => !got.has(pc))) problems.push(`${where} doesn't play the ${under} chord under its tune's note ${i}, in its second set of chords.`);
  });
  return problems;
}

/** A ridge this short has no halves to tell apart. */
const HALVES_FROM = 6;

/**
 * Whether a ridge's second half draws its first half again. Each half is measured from its
 * own first stop, so the same shape drawn higher or lower counts. A ridge with an odd count
 * of stops leaves its middle one out. Heights are scale positions.
 */
export function repeatsItself(heights: readonly number[]): boolean {
  if (heights.length < HALVES_FROM) return false;
  const half = Math.floor(heights.length / 2);
  const [first, second] = [heights.slice(0, half), heights.slice(-half)];
  return first.every((height, i) => height - (first[0] ?? 0) === (second[i] ?? 0) - (second[0] ?? 0));
}

/** What is wrong with a section's data, one sentence each. Empty when nothing is. */
export function sectionProblems(section: SectionSpec): string[] {
  const problems: string[] = [];
  const where = `Section ${section.id}`;
  const ideas = section.ideas.map((idea) => idea.id);
  const known = new Set(ideas);

  for (const id of repeats(ideas)) problems.push(`${where} lists the idea ${id} twice.`);
  for (const id of repeats(section.lessons.map((lesson) => lesson.id))) problems.push(`${where} has two lessons called ${id}.`);
  if (!section.lessons.length) problems.push(`${where} has no lessons.`);

  const named: [string, readonly string[]][] = [
    ['before', section.before],
    ['after', section.after],
    ['chords', section.chords.map((item) => item.idea)],
    ...section.lessons.flatMap((lesson): [string, readonly string[]][] => [
      [`lesson ${lesson.id}'s teaches`, lesson.teaches],
      [`lesson ${lesson.id}'s reviews`, lesson.reviews],
    ]),
  ];
  for (const [place, list] of named) {
    for (const idea of list) if (!known.has(idea)) problems.push(`${where}: ${place} names the idea ${idea}, which the section doesn't list.`);
  }
  const taught = [...section.before, ...section.lessons.flatMap((lesson) => lesson.teaches)];
  for (const idea of repeats(taught)) problems.push(`${where} teaches the idea ${idea} more than once.`);

  section.lessons.forEach((lesson, index) => {
    const at = index + 1;
    const here = `${where}, lesson ${lesson.id}`;
    const last = index === section.lessons.length - 1;
    if (lesson.kind === 'checkpoint' && !last) problems.push(`${here} is a checkpoint and isn't the last lesson.`);
    if (lesson.review && (lesson.kind === 'checkpoint' || lesson.teaches.length > 0)) problems.push(`${here} is a review lesson and can't be a checkpoint or teach anything.`);
    if (lesson.review && !lesson.slots.some((slot) => slot.yields)) problems.push(`${here} is a review lesson with no place for a review.`);
    if (lesson.slots.length !== LESSON_LENGTH) problems.push(`${here} has ${lesson.slots.length} places, not ${LESSON_LENGTH}.`);
    for (const part of lesson.teach?.parts ?? []) {
      if (!part.notes.length || part.notes.some((midi) => midi < KEYBOARD[0] || midi > KEYBOARD[1])) problems.push(`${here} teaches ${part.label} on keys the lesson keyboard doesn't have.`);
    }
    let sound = true;
    lesson.slots.forEach((slot, place) => {
      if (!slot.pool.length) {
        problems.push(`${here}, place ${place + 1} has nothing to draw from.`);
        sound = false;
      }
      for (const spec of slot.pool) {
        if (!built(spec)) {
          problems.push(`${here}, place ${place + 1} holds a ${spec.kind} question that can't be built.`);
          sound = false;
        }
      }
    });
    if (!sound) return;
    // A checkpoint can't be passed by building alone: half its places are answered by ear, whatever each draws.
    if (lesson.kind === 'checkpoint') {
      const byEar = lesson.slots.filter((slot) => slot.pool.every((spec) => isListening(createQuestion(spec)))).length;
      if (byEar * 2 < lesson.slots.length) problems.push(`${here} is a checkpoint with ${byEar} of its ${lesson.slots.length} places by ear, and half have to be.`);
    }
    for (const question of lessonPool(lesson)) {
      if (lesson.kind === 'checkpoint' && !isTested(question)) problems.push(`${here} is a checkpoint and asks ${question.id}, which only teaches.`);
      const about = section.ideasOf(question);
      if (!about || !about.length) problems.push(`${here} asks ${question.id}, which isn't about any idea in the section.`);
      else if (opensAt(section, question) > at) problems.push(`${here} asks ${question.id} before the section allows it, at lesson ${opensAt(section, question)}.`);
    }
  });

  const { tune } = section;
  const ridge = ridgeOf(section);
  if (ridge.some((at, i) => !tune.stops[at] || at <= (ridge[i - 1] ?? -1))) problems.push(`${where}'s ridge names a note its tune doesn't have, or names its notes out of order.`);
  else {
    if (section.lessons.length && ridge.length !== section.lessons.length) problems.push(`${where} has ${section.lessons.length} lessons, and its ridge has ${ridge.length} stops.`);
    if (repeatsItself(ridge.map((at) => tune.stops[at]?.position ?? 0))) problems.push(`${where}'s ridge is one shape twice: its second half goes up and down as its first half does.`);
  }
  if (!section.teaches) problems.push(`${where} doesn't say what it teaches.`);
  const { names, beat, chords } = section.card;
  if (!names.includes(tune.title)) problems.push(`${where}'s card doesn't offer its own tune, ${tune.title}, as a name.`);
  for (const name of repeats(names)) problems.push(`${where}'s card offers the name ${name} twice.`);
  if (names.length < 2) problems.push(`${where}'s card has nothing to guess between.`);
  if (beat <= 0) problems.push(`${where}'s card plays its tune at no speed.`);
  const beats = tune.stops.reduce((sum, stop) => sum + stop.beats, 0);
  if (chords.some((chord, i) => chord.beat < 0 || chord.beat >= beats || chord.beat <= (chords[i - 1]?.beat ?? -1))) problems.push(`${where}'s card has a chord out of order, or past the end of its tune.`);
  else {
    // Under each word a question can ask about, the card plays the chord the question's answer names.
    stopBeats(tune).forEach((starts, i) => {
      const under = chordUnder(tune, i);
      if (!under || !tune.stops[i]?.syllable) return;
      const want = new Set(chordByNumber(section.key, under).pitchClasses);
      const got = new Set((chords.filter((chord) => chord.beat <= starts).at(-1)?.notes ?? []).map(pitchClass));
      if (got.size !== want.size || [...want].some((pc) => !got.has(pc))) problems.push(`${where}'s card doesn't play the ${under} chord under its tune's note ${i}.`);
    });
  }
  problems.push(...secondSetProblems(`${where}'s card`, tune, section.key, section.card.second));

  const { mastered } = section.card;
  if (mastered) {
    if (!mastered.length) problems.push(`${where}'s mastered card has no notes.`);
    const wrong = mastered.findIndex(({ midi, start, length, level, release, stop }, i) =>
      !isMidi(midi) || !(start >= (mastered[i - 1]?.start ?? 0)) || !(length > 0) || (release !== undefined && !(release > 0)) || !(level > 0 && level <= 1) || (stop !== undefined && !tune.stops[stop]));
    if (wrong >= 0) problems.push(`${where}'s mastered card has a note that can't be played, or is out of order, at ${wrong}.`);
  }

  for (const spec of section.testOnly) {
    const question = built(spec);
    if (!question) problems.push(`${where}'s test holds a ${spec.kind} question that can't be built.`);
    else if (!section.ideasOf(question)?.length) problems.push(`${where}'s test asks ${question.id}, which isn't about any idea in the section.`);
    else if (!isTested(question)) problems.push(`${where}'s test asks ${question.id}, which only teaches.`);
  }
  if (section.testKeeps) {
    const { pool, bySight } = section.testKeeps;
    const asked = new Set(sectionPool(section).map((question) => question.id));
    if (!(Number.isInteger(bySight) && bySight > 0)) problems.push(`${where}'s test keeps no whole number of places.`);
    for (const spec of pool) {
      const question = built(spec);
      if (!question) problems.push(`${where}'s test keeps a place for a ${spec.kind} question that can't be built.`);
      else if (isListening(question)) problems.push(`${where}'s test keeps a place by sight for ${question.id}, which is by ear.`);
      else if (!asked.has(question.id)) problems.push(`${where}'s test keeps a place for ${question.id}, which no lesson of the section asks.`);
    }
  }
  if (!problems.length && !sectionPool(section).length) problems.push(`${where} has no questions at all.`);
  return problems;
}

/** What is wrong with a first visit's data, one sentence each. */
export function warmupProblems({ questions, tune }: WarmupSpec): string[] {
  const problems: string[] = [];
  if (!questions.length) problems.push('The first visit asks no questions.');
  const ids: string[] = [];
  questions.forEach(({ spec, choices }, place) => {
    const here = `The first visit's question ${place + 1}`;
    const question = built(spec);
    if (!question) return void problems.push(`${here} can't be built.`);
    ids.push(question.id);
    if (answerMode(question) !== 'label') {
      if (choices) problems.push(`${here} has answer tiles and is answered on the keys.`);
    } else if (!choices?.includes(String(question.answer))) problems.push(`${here} has no tile with the right answer.`);
  });
  for (const id of repeats(ids)) problems.push(`The first visit asks ${id} twice.`);
  if (tune.notes.length <= 3) problems.push('The first visit\'s tune has nothing left to hear after its first three notes.');
  for (const [midi, beats] of tune.notes) if (midi < KEYBOARD[0] || midi > KEYBOARD[1] || !(beats > 0)) problems.push(`The first visit's tune has a note the keyboard can't play: ${midi} for ${beats} beats.`);
  if (!tune.names.includes(tune.title)) problems.push('The first visit\'s tune is not among the names to pick from.');
  for (const name of repeats(tune.names)) problems.push(`The first visit offers the name ${name} twice.`);
  problems.push(...askedTuneProblems(tune));
  return problems;
}

/** What is wrong with the first visit's tune as a lesson asks about it: its notes and its chords have to be the ones the questions are built from. */
function askedTuneProblems(tune: WarmupSpec['tune']): string[] {
  const { chords } = tune;
  if (!chords) return [];
  if (!isTuneId(tune.id)) return [`The first visit's tune has chords, and no question can ask about ${tune.id}.`];
  const known = TUNES[tune.id];
  const problems: string[] = [];
  const home = scale(tune.key);
  const same = tune.notes.length === known.stops.length && tune.notes.every(([midi, beats], i) => {
    const stop = known.stops[i];
    const note = stop && home[((stop.position % 7) + 7) % 7];
    return stop !== undefined && note !== undefined && beats === stop.beats && pitchClass(midi) === pitchClass(note);
  });
  if (!same) problems.push(`The first visit's tune is not ${tune.id} note for note.`);
  const beats = tune.notes.reduce((sum, [, length]) => sum + length, 0);
  if (chords.some((chord, i) => chord.beat < 0 || chord.beat >= beats || chord.beat <= (chords[i - 1]?.beat ?? -1) || !chord.notes.length || !chord.notes.every(isMidi))) problems.push('The first visit\'s tune has a chord out of order, past its end, or with a note that can\'t be played.');
  else {
    // Under each word a question can ask about, the chord that sounds is the chord the question's answer names.
    stopBeats(known).forEach((starts, i) => {
      const under = chordUnder(known, i);
      const sounding = chords.filter((chord) => chord.beat <= starts).at(-1);
      if (!under || !known.stops[i]?.syllable) return;
      const want = new Set(chordByNumber(tune.key, under).pitchClasses);
      const got = new Set((sounding?.notes ?? []).map(pitchClass));
      if (got.size !== want.size || [...want].some((pc) => !got.has(pc))) problems.push(`The first visit's tune doesn't play the ${under} chord under its note ${i}.`);
    });
  }
  return problems;
}

/** What is wrong with the tunes a course's lessons ask about that are on no card: each is one of `TUNES`, on no card, and plays the chord each question's answer names. */
function lessonTuneProblems(course: CourseSpec): string[] {
  const problems: string[] = [];
  const held = new Set([...course.sections.map((section) => section.tune.id), ...(course.warmup ? [course.warmup.tune.id] : [])]);
  for (const id of repeats((course.tunes ?? []).map((tune) => tune.id))) problems.push(`Course ${course.id} lists the lesson tune ${id} twice.`);
  for (const tune of course.tunes ?? []) {
    const here = `The lesson tune ${tune.id}`;
    if (held.has(tune.id)) problems.push(`${here} is a section's tune or the first visit's.`);
    if (!isTuneId(tune.id)) {
      problems.push(`${here} is a tune no question can ask about.`);
      continue;
    }
    const known: Tune = TUNES[tune.id];
    const beats = known.stops.reduce((sum, stop) => sum + stop.beats, 0);
    if (tune.beat <= 0) problems.push(`${here} plays at no speed.`);
    problems.push(...secondSetProblems(here, known, tune.key, tune.second));
    if (tune.chords.some((chord, i) => chord.beat < 0 || chord.beat >= beats || chord.beat <= (tune.chords[i - 1]?.beat ?? -1) || !chord.notes.length || !chord.notes.every(isMidi))) {
      problems.push(`${here} has a chord out of order, past its end, or with a note that can't be played.`);
      continue;
    }
    stopBeats(known).forEach((starts, i) => {
      const under = chordUnder(known, i);
      if (!under || !known.stops[i]?.syllable) return;
      const want = new Set(chordByNumber(tune.key, under).pitchClasses);
      const got = new Set((tune.chords.filter((chord) => chord.beat <= starts).at(-1)?.notes ?? []).map(pitchClass));
      if (got.size !== want.size || [...want].some((pc) => !got.has(pc))) problems.push(`${here} doesn't play the ${under} chord under its note ${i}.`);
    });
  }
  // A question about a tune needs the tune to play: a section's, the first visit's, or one listed here.
  const playable = new Set([...held, ...(course.tunes ?? []).map((tune) => tune.id)]);
  for (const section of course.sections) {
    for (const spec of [...section.lessons.flatMap((lesson) => lesson.slots.flatMap((slot) => slot.pool)), ...section.testOnly]) {
      if (spec.kind === 'tuneChord' && !playable.has(spec.tune)) problems.push(`Section ${section.id} asks about the tune ${spec.tune}, which the course has no way to play.`);
    }
  }
  return [...new Set(problems)];
}

/** What is wrong with the sections a course's sections say they replace. */
function lineageProblems(course: CourseSpec): string[] {
  const problems: string[] = [];
  const live = new Set(course.sections.map((section) => section.id));
  const replaced = course.sections.flatMap((section) => (section.replaces ?? []).map((item) => item.section));
  for (const id of repeats(replaced)) problems.push(`Course ${course.id} has two sections that replace section ${id}.`);
  for (const section of course.sections) {
    const own = new Set(section.lessons.map((lesson) => lesson.id));
    for (const item of section.replaces ?? []) {
      if (live.has(item.section)) problems.push(`Section ${section.id} replaces section ${item.section}, which the course still holds.`);
      if (!Object.keys(item.lessons).length) problems.push(`Section ${section.id} replaces section ${item.section} and lists none of its lessons.`);
      for (const [old, now] of Object.entries(item.lessons)) if (now !== null && !own.has(now)) problems.push(`Section ${section.id} counts ${item.section}'s lesson ${old} as ${now}, which it doesn't have.`);
    }
  }
  return problems;
}

/** What is wrong with a course's data: each section's problems, sections that share an ID, and the first visit's. */
export function courseProblems(course: CourseSpec): string[] {
  const problems: string[] = [];
  if (!course.sections.length) problems.push(`Course ${course.id} has no sections.`);
  for (const id of repeats(course.sections.map((section) => section.id))) problems.push(`Course ${course.id} has two sections called ${id}.`);
  // A saved event knows a lesson or a tune by its ID alone.
  for (const id of repeats(course.sections.flatMap((section) => [...new Set(section.lessons.map((lesson) => lesson.id))]))) problems.push(`Course ${course.id} has lessons called ${id} in two sections.`);
  for (const id of repeats(course.sections.map((section) => section.tune.id))) problems.push(`Course ${course.id} has two sections on the tune ${id}.`);
  for (const section of course.sections) problems.push(...sectionProblems(section));
  // A tune's name is a surprise its section's checkpoint earns, so no other card offers it as a wrong guess, and neither does the first visit.
  const guesses: [string, readonly string[]][] = [...course.sections.map((section): [string, readonly string[]] => [`Section ${section.id}'s card`, section.card.names]), ...(course.warmup ? [['The first visit', course.warmup.tune.names] as [string, readonly string[]]] : [])];
  for (const section of course.sections) {
    for (const [where, names] of guesses) {
      if (where !== `Section ${section.id}'s card` && names.includes(section.tune.title)) problems.push(`${where} offers ${section.tune.title} as a name, which is section ${section.id}'s tune to earn.`);
    }
  }
  problems.push(...lessonTuneProblems(course));
  problems.push(...lineageProblems(course));
  if (course.warmup) problems.push(...warmupProblems(course.warmup));
  return problems;
}
