/** A section's tune, as its card plays it. */
import type { SectionSpec } from '../engine/course';
import { TUNES } from '../engine/tunes';
import { stopNotes } from '../home/ridge';
import type { CardTune } from './tune';

export function sectionTune(section: SectionSpec): CardTune & { readonly title: string; readonly words: string } {
  const { title, stops } = TUNES[section.tune];
  const { words, beat, chords } = section.card;
  return { title, words, beat, chords, notes: stopNotes(section).map((midi, i) => [midi, stops[i]?.beats ?? 1]) };
}
