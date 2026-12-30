/** A section's tune, as its card plays it. */
import type { LessonTune, SectionSpec } from '../engine/course';
import type { Tune } from '../engine/tunes';
import { tuneNotes } from '../home/ridge';
import type { CardFace } from './face';
import type { CardTune } from './tune';

type Named = CardTune & { readonly title: string; readonly words: string };

/** A section's tune with every note a stop, for the question that puts a word under each. With `second`, over its second set of chords, where it has one. */
export function wholeTune(section: SectionSpec, second = false): Named {
  const { title, stops } = section.tune;
  const { words, beat, chords } = section.card;
  return { title, words, beat, chords: (second ? section.card.second : undefined) ?? chords, notes: tuneNotes(section).map((midi, i) => [midi, stops[i]?.beats ?? 1]) };
}

/** A tune that is on no card, every note a stop, as it plays over its chords in its own key. With `second`, over its second set, where it has one. */
export function lessonTune(tune: LessonTune, { stops }: Tune, second = false): CardTune & { readonly title: string } {
  const { title, key, beat, chords } = tune;
  return { title, beat, chords: (second ? tune.second : undefined) ?? chords, notes: tuneNotes({ key, tune: { stops } }).map((midi, i) => [midi, stops[i]?.beats ?? 1]) };
}

/** A section's tune as its card has it: every note plays, and the ridge's stops are the ones drawn and lit. */
export function sectionTune(section: SectionSpec): Named {
  return { ...wholeTune(section), ...(section.ridge ? { stops: section.ridge } : {}) };
}

/** A section's card as the songbook shows it. Mastered, it plays its arrangement once there is one. */
export function sectionFace(section: SectionSpec, mastered: boolean): CardFace {
  const arranged = mastered ? section.card.mastered : undefined;
  return { key: section.key, ...sectionTune(section), ...(arranged ? { arranged } : {}) };
}
