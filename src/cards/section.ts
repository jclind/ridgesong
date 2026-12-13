/** A section's tune, as its card plays it. */
import type { SectionSpec } from '../engine/course';
import { tuneNotes } from '../home/ridge';
import type { CardFace } from './face';
import type { CardTune } from './tune';

type Named = CardTune & { readonly title: string; readonly words: string };

/** A section's tune with every note a stop, for the question that puts a word under each. */
export function wholeTune(section: SectionSpec): Named {
  const { title, stops } = section.tune;
  const { words, beat, chords } = section.card;
  return { title, words, beat, chords, notes: tuneNotes(section).map((midi, i) => [midi, stops[i]?.beats ?? 1]) };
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
