/**
 * Sections 4 to 12, which nobody has written yet, kept for when they are. No screen shows them. While a course lists some in `planned`, its page names them and the songbook
 * keeps a slot for each. `shape` is a line of the section's tune as a ridge of eight stops,
 * every one a public domain melody. The tune's name is a surprise the learner earns, so it
 * goes on no screen before then. No saved progress names a planned section, so any of this
 * can change until the section is written.
 */
import type { PlannedSection } from '../../engine/course';

export const PLANNED: readonly PlannedSection[] = [
  // "Come, Thou Fount of Every Blessing", the tune Nettleton.
  { id: '4', key: 'D', teaches: 'A third key, the same four chords', shape: [71, 69, 67, 67, 71, 74, 69, 69] },
  // Dvorak, Symphony No. 9, the Largo.
  { id: '5', key: 'C', teaches: 'The 2m and 3m chords', shape: [66, 69, 69, 66, 64, 62, 64, 66] },
  // "Go Down, Moses".
  { id: '6', key: 'A minor', teaches: 'The 6m as home, minor keys', shape: [71, 79, 79, 78, 78, 79, 79, 76] },
  // "All Through the Night".
  { id: '7', key: 'F', teaches: 'Bb, a key with a flat', shape: [70, 69, 67, 70, 72, 70, 69, 65] },
  // "Swing Low, Sweet Chariot".
  { id: '8', key: 'Bb', teaches: 'Inversions', shape: [79, 75, 79, 75, 72, 70, 79, 75] },
  // "Be Thou My Vision", the tune Slane.
  { id: '9', key: 'A', teaches: 'The 5 seven chord', shape: [76, 76, 78, 76, 73, 71, 71, 73] },
  // "O God, Our Help in Ages Past", the tune St. Anne.
  { id: '10', key: 'Eb', teaches: 'Minor sevenths', shape: [63, 60, 65, 63, 68, 68, 67, 68] },
  // Beethoven, "Für Elise".
  { id: '11', key: 'E minor', teaches: 'Minor home, the raised 7', shape: [76, 75, 76, 75, 76, 71, 74, 72] },
  // "God Rest You Merry, Gentlemen".
  { id: '12', key: 'D minor', teaches: 'Mixed practice, every key', shape: [62, 62, 69, 69, 67, 65, 64, 62] },
];
