/** A section's tune, as its card plays it. */
import type { SectionSpec } from '../engine/course';
import { stopNotes } from '../home/ridge';
import type { CardFace } from './face';
import type { CardTune } from './tune';

export function sectionTune(section: SectionSpec): CardTune & { readonly title: string; readonly words: string } {
  const { title, stops } = section.tune;
  const { words, beat, chords } = section.card;
  return { title, words, beat, chords, notes: stopNotes(section).map((midi, i) => [midi, stops[i]?.beats ?? 1]) };
}

/** A section's card as the songbook shows it. Mastered, it plays its arrangement once there is one. */
export function sectionFace(section: SectionSpec, mastered: boolean): CardFace {
  const arranged = mastered ? section.card.mastered : undefined;
  return { key: section.key, ...sectionTune(section), ...(arranged ? { arranged } : {}) };
}
