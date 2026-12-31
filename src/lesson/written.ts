/**
 * Written music as the lesson screen shows it: a line to play, a line over its beats, and
 * three lines to tell apart. Pure markup, and the chords under a line as they sound.
 *
 * The staff lies bare on the page. A played note fades, so the eye goes on to the next, and a
 * soft column stands behind the one the next key goes to. Nothing is drawn over or under a
 * note before Check, where a dot or a short bar would be music.
 */
import { parseNote, pitchClass } from '../engine/pitch';
import { noteText, writtenNotes } from '../engine/score';
import type { Score, WrittenNote } from '../engine/score';
import type { Take } from '../engine/timing';
import { rowsOf, staff } from '../notation/staff';
import type { StaffDrawing } from '../notation/staff';
import type { BeatsAsk, LinesAsk } from './asks';
import { letter } from './keys';

const r = (n: number) => Math.round(n * 10) / 10;

/** The notes of a line that sound, each with its place among all of them, rests counted. */
export const played = (score: Score): readonly (WrittenNote & { readonly midi: number })[] =>
  writtenNotes(score).flatMap((note) => (note.midi === null ? [] : [{ ...note, midi: note.midi }]));

/** The page a line is drawn on: how wide the line may be, and how tall the screen is before it has to scroll. `scale` is how much of its usual size the staff has, on a screen that is short of room. */
export interface Page {
  readonly width: number;
  readonly tall: number;
  readonly scale?: number;
}

/** The gap between two staff lines, in px: as big as the page has room for, and small enough that two bars share a row where they can. */
const spaceFor = (score: Score, page: Page): number => usual(score, page) * (page.scale ?? 1);
function usual(score: Score, { width, tall }: Page): number {
  const count = writtenNotes(score).length;
  if (count === 1) return tall < 620 ? 12 : tall >= 740 ? 19 : 15;
  const long = score.bars.length > 2;
  const most = long ? (tall < 620 ? 7 : tall < 720 ? 9.5 : 11.5) : tall < 620 ? 10.5 : 13;
  const least = long ? most : 9.5;
  for (let space = most; space >= least; space -= 0.5) if (rowsOf(score, width, space) <= Math.ceil(score.bars.length / 2)) return space;
  return most;
}

export interface LineState extends Page {
  /** The key played for each note that sounds, in order. */
  readonly given: readonly (number | null)[];
  /** The note the next key goes to, among those that sound. */
  readonly at?: number | undefined;
  readonly checked: boolean;
  /** How a line played with the beat went, once it is checked. */
  readonly take?: Take | undefined;
  /** True for a line that is played with the beat, whose column follows the beat and not the keys. */
  readonly time?: boolean;
  /** True when the letters under the notes are the answer and nothing on the line was played. */
  readonly named?: boolean;
  /** True on a teaching screen, where the line is a picture: it needs no room for an answer, and leaves the page to the words and the keys. */
  readonly shown?: boolean;
}

/** How far a note's mark goes to one side for being early or late, in px, and how late that is, in ms. */
const LATE = { px: 11, ms: 220 } as const;
/** A note within this many ms of the beat counts as on it, where the mark stays in the middle. */
const ON = 45;

/** A line to play. After Check it holds each note's letter, what was played where that was another key, and for a line in time how early or late each came. */
export function lineHTML(score: Score, state: LineState): string {
  const { given, at, checked, take, time = false, named = false, shown = false, width } = state;
  const notes = played(score);
  const space = shown ? Math.min(12, usual(score, state)) * (state.scale ?? 1) : spaceFor(score, state);
  const one = notes.length === 1;
  // Room for what comes with Check: the right letter, then what was played, and under those the timing.
  const under = shown ? 1.8 : one ? 4.2 : (2.1 * space + 38 + (time ? 16 : 0)) / space;
  const indexOf = new Map(notes.map(({ place }, i) => [place, i]));
  const okAt = (i: number) => given[i] === notes[i]?.midi;
  const each = ({ spots, rows }: StaffDrawing, mark: (i: number, spot: StaffDrawing['spots'][number], row: StaffDrawing['rows'][number]) => string) =>
    spots.map((spot) => {
      const i = indexOf.get(spot.at);
      const row = rows[spot.row];
      return i === undefined || !row ? '' : mark(i, spot, row);
    }).join('');

  const behind = (drawn: StaffDrawing) => each(drawn, (i, spot, row) => {
    if (checked) return named ? '' : `<rect class="${okAt(i) ? 'goodnote' : 'badnote'}" x="${r(spot.x - space * 1.1)}" y="${r(spot.y - space * 0.95)}" width="${r(space * 2.2)}" height="${r(space * 1.9)}" rx="${r(space * 0.95)}"/>`;
    if (named || (!time && i !== at)) return '';
    const half = Math.min(space * 1.3, (spot.right - spot.left) / 2);
    return `<rect class="column101${i === at ? ' on' : ''}" data-col="${i}" x="${r(spot.x - half)}" y="${r(row.staffTop - space * 1.1)}" width="${r(half * 2)}" height="${r(space * 6.9)}" rx="${r(space * 0.7)}"/>`;
  });
  const front = (drawn: StaffDrawing) => {
    if (!checked) return '';
    const names = each(drawn, (i, spot, row) => {
      const note = notes[i];
      if (!note?.pitch) return '';
      const base = row.staffBottom + space * 2.1 + 10;
      const got = given[i] ?? null;
      const right = `<text class="lname101" x="${r(spot.x)}" y="${r(base)}">${noteText(note.pitch)}</text>`;
      const you = named || okAt(i) || got === null ? '' : `<g class="you101"><rect x="${r(spot.x - 11)}" y="${r(base + 4)}" width="22" height="17" rx="8.5"/><text x="${r(spot.x)}" y="${r(base + 17)}">${letter(got)}</text></g>`;
      const late = take?.notes[i]?.adjusted ?? null;
      if (!time || late === null) return right + you;
      const by = Math.abs(late) <= ON ? 0 : Math.max(-1, Math.min(1, late / LATE.ms)) * LATE.px;
      const y = base + 31;
      return `${right}${you}<path class="beat101" d="M${r(spot.x)} ${r(y - 6)}V${r(y + 6)}"/><circle class="tap101${by === 0 ? ' on' : ''}" cx="${r(spot.x + by)}" cy="${r(y)}" r="4"/>`;
    });
    // The dot that goes along the line as the sheet's button plays it. Each note's place is on the note.
    const dots = each(drawn, (i, spot, row) => `<circle class="playdot101" data-dot="${i}" cx="${r(spot.x)}" cy="${r(row.staffTop - space * 0.85)}" r="4"/>`);
    return names + dots;
  };
  const said = `${one ? 'One note' : `${notes.length} notes`} on a treble staff${checked ? `: ${notes.map(({ pitch }) => (pitch ? noteText(pitch) : '')).join(', ')}` : ''}`;
  const drawn = staff(score, {
    width, space, breakAt: usual(score, state), under, label: said, behind, front, taps: !checked && !time && !named && !one,
    classOf: (place) => {
      const i = indexOf.get(place);
      return i === undefined || checked || time || (given[i] ?? null) === null || i === at ? '' : 'done';
    },
  });
  const all = checked && !named && notes.every((_, i) => okAt(i));
  return `<div class="line101${checked ? ' marked' : ''}${all ? ' allright' : ''}">${drawn}</div>`;
}

/** The numbers of a bar's beats, each lit as it sounds, over a line that is played in time. */
export const countHTML = (meter: number): string => `<div class="count101" aria-hidden="true">${Array.from({ length: meter }, (_, k) => `<b data-k="${k}">${k + 1}</b>`).join('')}</div>`;

/** The line over a row of its beats. */
export function beatsHTML({ score, meter, bars, answer }: BeatsAsk, { marked, checked, ...page }: Page & { readonly marked: readonly string[]; readonly checked: boolean }): { material: string; stage: string } {
  const drawn = staff(score, { width: page.width, space: spaceFor(score, page), breakAt: usual(score, page), under: 1.6, label: `${played(score).length} notes in ${bars === 1 ? 'one bar' : `${bars} bars`}` });
  const cell = (bar: number, k: number) => {
    const beat = `${bar * meter + k + 1}`;
    const [on, want] = [marked.includes(beat), answer.includes(beat)];
    const looks = checked ? (on && want ? ' right' : on ? ' wrong' : want ? ' fix' : ' dim') : on ? ' on' : '';
    const said = `Bar ${bar + 1}, beat ${k + 1}${checked ? (want ? ', a note starts' : on ? ', nothing starts' : '') : ''}`;
    return `<button type="button" class="cell101${looks}" data-b="${beat}" aria-label="${said}" aria-pressed="${on}"${checked ? ' tabindex="-1"' : ''}>${k + 1}</button>`;
  };
  const rows = Array.from({ length: bars }, (_, bar) => `<div class="bar101">${Array.from({ length: meter }, (_none, k) => cell(bar, k)).join('')}</div>`).join('');
  return { material: `<div class="line101 rhythm101">${drawn}</div>`, stage: `<div class="beats101" role="group" aria-label="The beats, ${bars === 1 ? 'one bar' : `${bars} bars`}">${rows}</div>` };
}

/** The three lines, each a tile. */
export function linesHTML({ scores, choices, answer }: LinesAsk, { picked, checked, ...page }: Page & { readonly picked?: string | undefined; readonly checked: boolean }): string {
  const space = (page.tall < 620 ? 7.5 : page.tall < 720 ? 8.5 : 10) * (page.scale ?? 1);
  return `<div class="lines101" role="group" aria-label="Answers">${scores.map((score, i) => {
    const value = choices[i]?.value ?? '';
    const looks = checked ? (value === answer ? (picked === answer ? ' right' : ' fix') : value === picked ? ' wrong' : ' dim') : value === picked ? ' on' : '';
    // The chosen line says its notes once the answer is out, so the ear can be put to them.
    const label = checked ? `Line ${value}: ${played(score).map(({ pitch }) => (pitch ? noteText(pitch) : '')).join(', ')}` : `Line ${value}`;
    return `<button type="button" class="tile${looks}" data-a="${value}" aria-label="${label}" aria-pressed="${value === picked}"${checked ? ' tabindex="-1"' : ''}><b>${value}</b>${staff(score, { width: page.width - 58, space, under: 1.7, label: '' })}</button>`;
  }).join('')}</div>`;
}

/** A named chord as it sounds under a line: its notes close together, in the octave under middle C. */
export function under(name: string): readonly number[] {
  const [, root = 'C', kind = ''] = /^([A-G][#b]?)(m|7)?$/.exec(name) ?? [];
  const from = pitchClass(parseNote(root));
  return [0, kind === 'm' ? 3 : 4, 7, ...(kind === '7' ? [10] : [])].map((step) => 48 + ((from + step) % 12)).sort((a, b) => a - b);
}
/** A line's chords, each on the beat it starts, counted from 0, with how many beats it lasts. */
export function chordsOf({ chords, bars, meter }: Score): readonly { readonly start: number; readonly beats: number; readonly notes: readonly number[] }[] {
  if (!chords || meter === 'free') return [];
  const size = Number(meter[0]);
  const all = chords.flatMap((bar, i) => bar.map(({ beat, name }) => ({ start: i * size + beat - 1, name })));
  return all.map(({ start, name }, i) => ({ start, beats: (all[i + 1]?.start ?? bars.length * size) - start, notes: under(name) }));
}
