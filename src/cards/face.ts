/** The face of a card the learner has: its key, its tune's name and words, and its ridge. Mastered, it is foil. */
import { esc } from '../shell/parts';
import { SHEEN } from './handle';
import { cardRidge } from './ridge';
import { ridgeNotes } from './tune';
import type { CardTune } from './tune';

export interface CardFace extends CardTune {
  /** The key, as the top line says it. */
  readonly key: string;
  readonly title: string;
  readonly words: string;
}

/** What a mastered card says at the right of its top line. */
export const BADGE = '<span class="badge40">Mastered</span>';
/** The classes that make a card foil. */
export const FOIL = ['fin40', 'foil40'] as const;

/** A card's face, as markup. `corner` goes at the right of its top line. */
export function cardFace({ key, title, words, ...tune }: CardFace, corner = ''): string {
  return `<div class="face">${SHEEN}<div class="facetop"><span>Key of ${esc(key)}</span>${corner}</div><h2>${esc(title)}</h2><p>${esc(words)}</p>${cardRidge(ridgeNotes(tune), { label: `${title} as a ridge` })}</div>`;
}

/** Makes a card foil where it is. */
export function turnFoil(card: HTMLElement): void {
  if (card.classList.contains(FOIL[1])) return;
  card.classList.add(...FOIL);
  card.querySelector('.facetop')?.insertAdjacentHTML('beforeend', BADGE);
}
