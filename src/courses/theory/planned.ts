/**
 * Sections 2 to 12, which nobody has written yet. The course lists them and the songbook
 * keeps a slot for each. `shape` is the first line of the section's tune as a ridge, every
 * one a public domain melody. The tune's name is a surprise the learner earns, so it goes
 * on no screen before then.
 */
import type { PlannedSection } from '../../engine/course';

export const PLANNED: readonly PlannedSection[] = [
  // "Come, Thou Fount of Every Blessing", the tune Nettleton.
  { id: '2', key: 'G', teaches: 'F#, numbers in a new key', shape: [71, 69, 67, 67, 71, 74, 69, 69] },
  // Dvorak, Symphony No. 9, the Largo.
  { id: '3', key: 'D', teaches: 'C#, reading chord charts', shape: [66, 69, 69, 66, 64, 62, 64, 66, 69, 66, 64] },
  // "Silent Night".
  { id: '4', key: 'F', teaches: 'Bb, inversions', shape: [72, 74, 72, 69, 72, 74, 72, 69] },
  // "All Through the Night".
  { id: '5', key: 'Bb', teaches: 'The 5 seven chord', shape: [70, 69, 67, 70, 72, 70, 69, 65, 67, 69, 69, 70] },
  // "Auld Lang Syne".
  { id: '6', key: 'A', teaches: 'Minor sevenths', shape: [64, 69, 69, 69, 73, 71, 69, 71] },
  // "Swing Low, Sweet Chariot".
  { id: '7', key: 'Eb', teaches: '2, 5, 1 with sevenths', shape: [79, 75, 79, 75, 75, 72, 70] },
  // "Be Thou My Vision", the tune Slane.
  { id: '8', key: 'E', teaches: 'Chords that lead to 5', shape: [76, 76, 78, 76, 73, 71, 71, 73, 76, 76, 78, 80] },
  // "O God, Our Help in Ages Past", the tune St. Anne.
  { id: '9', key: 'Ab', teaches: 'The diminished seventh', shape: [63, 60, 65, 63, 68, 68, 67, 68] },
  // Beethoven, "Für Elise".
  { id: '10', key: 'A minor', teaches: 'Minor home, the raised 7', shape: [76, 75, 76, 75, 76, 71, 74, 72, 69] },
  // "Go Down, Moses".
  { id: '11', key: 'E minor', teaches: 'Minor in a new key', shape: [71, 79, 79, 78, 78, 79, 79, 76] },
  // "God Rest You Merry, Gentlemen".
  { id: '12', key: 'D minor', teaches: 'Mixed practice, every key', shape: [62, 62, 69, 69, 67, 65, 64, 62] },
];
