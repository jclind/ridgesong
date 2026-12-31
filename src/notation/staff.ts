/**
 * A line of written music as SVG text: the staff, a treble clef, the meter, notes, rests,
 * beams, bar lines, and chord names. Pure markup. It breaks into rows at bar lines.
 *
 * It draws natural notes and no key signature, which is all a line in C needs. A sharp or a
 * flat is an error and not a wrong picture.
 */
import { staffPosition, writtenNotes } from '../engine/score';
import type { Score, WrittenNote } from '../engine/score';
import { GLYPHS } from './glyphs';
import type { GlyphName } from './glyphs';

/** Where one note was drawn. `x` is the middle of its head, and `y` the head's height. `left` and `right` are its column's sides. */
export interface Spot {
  readonly at: number;
  readonly row: number;
  readonly x: number;
  readonly y: number;
  readonly left: number;
  readonly right: number;
}
/** One row of the drawing: where it starts, and its staff's top and bottom lines. */
export interface Row {
  readonly top: number;
  readonly staffTop: number;
  readonly staffBottom: number;
}
export interface StaffDrawing {
  readonly spots: readonly Spot[];
  readonly rows: readonly Row[];
  /** The gap between two staff lines, in px. */
  readonly space: number;
}
export interface StaffOptions {
  /** The drawing's width, and the gap between two staff lines, in px. */
  readonly width: number;
  readonly space: number;
  /** The gap its rows are broken for, when it is drawn smaller than it would be with room to spare. Smaller notes would otherwise crowd onto fewer rows. */
  readonly breakAt?: number;
  /** Room under each staff, in staff spaces, for whatever the question puts there. */
  readonly under?: number;
  /** Markup drawn behind the notes, and in front of them, once their places are known. */
  readonly behind?: (drawn: StaffDrawing) => string;
  readonly front?: (drawn: StaffDrawing) => string;
  /** A class for a note, by its place in the line. */
  readonly classOf?: (at: number) => string;
  /** Whether a note's column takes a tap. */
  readonly taps?: boolean;
  readonly label: string;
}

const r = (n: number) => Math.round(n * 10) / 10;
const glyph = (name: GlyphName, x: number, y: number, space: number) => `<path transform="translate(${r(x)} ${r(y)}) scale(${space / 250})" d="${GLYPHS[name].d}"/>`;
const wide = (name: GlyphName, space: number) => (GLYPHS[name].width / 250) * space;
/** The dot that makes a note half as long again: three beats for a half, one and a half for a quarter. */
const dotted = (beats: number) => beats === 3 || beats === 1.5;
const dot = (x: number, y: number, space: number) => `<circle class="dotted" cx="${r(x)}" cy="${r(y)}" r="${r(space * 0.2)}"/>`;
const headOf = (beats: number): GlyphName => (beats >= 4 ? 'whole' : beats >= 2 ? 'half' : 'black');
/** Each rest, and the staff line it hangs on, counted down from the top one. */
const restOf = (beats: number): readonly [GlyphName, number] => (beats >= 4 ? ['restWhole', 1] : beats >= 2 ? ['restHalf', 2] : beats >= 1 ? ['restQuarter', 2] : ['restEighth', 2]);
/** How much of a row a note asks for, in staff spaces. */
const roomOf = (beats: number) => (beats >= 4 ? 5.6 : beats >= 3 ? 4.8 : beats >= 2 ? 4.2 : beats >= 1 ? 3.2 : 2.5);
/** The room a bar line takes, in staff spaces. */
const SIDE = 1.1;
/** Notes may sit this much closer than they ask to, when that keeps a line on one row. */
const SQUEEZE = 0.74;
/** A stem's length, in staff spaces, and the staff position from which it points down: the middle line. */
const STEM = 3.4;
const MIDDLE = 6;

interface Bar {
  readonly notes: readonly WrittenNote[];
  readonly room: number;
}

/** The bars of a line, each with the room it asks for. */
const barsOf = (score: Score, all: readonly WrittenNote[]) => score.bars.map((_, bar): Bar => {
  const notes = all.filter((note) => note.bar === bar);
  return { notes, room: notes.reduce((sum, { beats }) => sum + roomOf(beats), 0) + SIDE };
});
/** What stands before a row's first note: the clef, and on the first row the meter. */
const headRoom = (score: Score, row: number, space: number) =>
  space * 0.5 + wide('clef', space) + space * 0.9 + (row === 0 && score.meter !== 'free' ? wide('four', space) + space * 0.7 : 0);

/** The bars of a line in rows. They are shared out evenly where that fits, so no row is much fuller than another, and otherwise each row takes what it has room for. */
function inRows(score: Score, bars: readonly Bar[], width: number, space: number): readonly (readonly Bar[])[] {
  const fits = (row: readonly Bar[], k: number) => headRoom(score, k, space) + row.reduce((sum, bar) => sum + bar.room, 0) * space * SQUEEZE <= width + 0.5;
  const rows: Bar[][] = [[]];
  for (const bar of bars) {
    const row = rows.at(-1) ?? [];
    if (row.length && !fits([...row, bar], rows.length - 1)) rows.push([bar]);
    else row.push(bar);
  }
  const most = Math.ceil(bars.length / rows.length);
  const even = Array.from({ length: Math.ceil(bars.length / most) }, (_, k) => bars.slice(k * most, (k + 1) * most));
  return even.every((row, k) => row.length === 1 || fits(row, k)) ? even : rows;
}
/** How many rows a line takes at a width and a size. */
export const rowsOf = (score: Score, width: number, space: number): number => inRows(score, barsOf(score, writtenNotes(score)), width, space).length;

export function staff(score: Score, { width, space, breakAt = space, under = 2.6, behind, front, classOf, taps = false, label }: StaffOptions): string {
  const all = writtenNotes(score);
  if (score.key !== 'C' || all.some(({ pitch }) => pitch && pitch.accidental !== 0)) throw new Error('The staff draws natural notes in C');
  const free = score.meter === 'free';
  const bars = barsOf(score, all);
  /** The chords that start while a note sounds, and how far into it each does, as a share of its length. */
  const chordsIn = (note: WrittenNote) => (score.chords?.[note.bar] ?? []).filter(({ beat }) => beat >= note.beat && beat < note.beat + note.beats).map(({ beat, name }) => ({ name, along: (beat - note.beat) / note.beats }));
  const rows = inRows(score, bars, width, breakAt);

  const above = score.chords ? 3.4 : 1.6;
  const tall = (above + 4 + under) * space;
  const spots: Spot[] = [];
  const places: Row[] = [];
  let ink = '';
  let names = '';
  let ruled = '';
  let hits = '';
  rows.forEach((row, k) => {
    const top = k * tall;
    const staffTop = top + above * space;
    const staffBottom = staffTop + 4 * space;
    places.push({ top, staffTop, staffBottom });
    ink += glyph('clef', space * 0.5, staffTop + 3 * space, space);
    if (k === 0 && !free) {
      const x = headRoom(score, 1, space);
      ink += glyph(score.meter === '3-4' ? 'three' : 'four', x, staffTop + space, space) + glyph('four', x, staffTop + 3 * space, space);
    }
    const start = headRoom(score, k, space);
    const asked = row.reduce((sum, bar) => sum + bar.room, 0) * space;
    // Notes spread to fill the row, but one or two of them don't drift to its far end.
    const stretch = Math.min((width - start) / asked, free ? 2.1 : 3);
    // A line with no bars stands in the middle of the drawing, under the whole width of its staff.
    let x = free ? Math.max(start, (width - asked * stretch) / 2) : start;
    const ends = free ? width : Math.min(width, start + asked * stretch);
    for (let n = 0; n < 5; n++) ruled += `<path d="M0 ${r(staffTop + n * space)}H${r(ends)}"/>`;
    row.forEach((bar) => {
      x += free ? 0 : SIDE * space * stretch * 0.6;
      const drawn = bar.notes.map((note) => {
        const room = roomOf(note.beats) * space * stretch;
        const left = x;
        x += room;
        const step = note.pitch ? staffPosition(note.pitch) : MIDDLE;
        const headWide = wide(headOf(note.beats), space);
        const middle = free ? left + room / 2 : left + Math.min(room / 2, space * 1.6);
        const y = staffBottom - ((step - 2) * space) / 2;
        spots.push({ at: note.place, row: k, x: middle, y, left, right: left + room });
        return { note, middle, y, step, headWide, left, room };
      });
      x += SIDE * space * stretch * 0.4;
      /** The stem of the second of two beamed notes, which is drawn with that note, so it fades when the note does. */
      const beamed = new Map<number, string>();
      drawn.forEach((one, i) => {
        const { note, middle, y, step, headWide, left, room } = one;
        const { place, beats } = note;
        const cls = classOf?.(place) ?? '';
        let out = '';
        if (!note.pitch) {
          const [name, line] = restOf(beats);
          out += glyph(name, middle - wide(name, space) / 2, staffTop + line * space, space);
          if (dotted(beats)) out += dot(middle + wide(name, space) / 2 + space * 0.45, staffTop + space * 1.5, space);
        } else {
          // Its own short lines, under the staff from middle C down and over it from the A above.
          for (const s of [...Array.from({ length: Math.max(0, Math.floor(-step / 2) + 1) }, (_, n) => -2 * n), ...Array.from({ length: Math.max(0, Math.floor((step - 12) / 2) + 1) }, (_, n) => 12 + 2 * n)]) out += `<path class="ledger" d="M${r(middle - headWide / 2 - space * 0.45)} ${r(staffBottom - ((s - 2) * space) / 2)}H${r(middle + headWide / 2 + space * 0.45)}"/>`;
          out += glyph(headOf(beats), middle - headWide / 2, y, space);
          // A dot sits in a space, so a note on a line has its dot in the space over it.
          if (dotted(beats)) out += dot(middle + headWide / 2 + space * 0.55, step % 2 === 0 ? y - space / 2 : y, space);
          const next = drawn[i + 1];
          const pair = beats === 0.5 && Number.isInteger(note.beat) && next?.note.beats === 0.5 && next.note.pitch ? next : undefined;
          const thin = space * 0.12;
          const tip = (up: boolean, from: number) => (up ? from - space * STEM : from + space * STEM);
          if (pair) {
            // Two eighths share a beam, which leans the way they go, by half a space at most.
            const up = step + pair.step < MIDDLE * 2;
            const side = (of: typeof one) => (up ? of.middle + of.headWide / 2 - thin / 2 : of.middle - of.headWide / 2 + thin / 2);
            const lean = Math.max(-space / 2, Math.min(space / 2, (pair.y - y) / 2));
            const base = up ? Math.min(tip(up, y), tip(up, pair.y) - lean) : Math.max(tip(up, y), tip(up, pair.y) - lean);
            const thick = (up ? 1 : -1) * space * 0.5;
            out += `<path class="stem" d="M${r(side(one))} ${r(y)}V${r(base)}"/><path d="M${r(side(one) - thin / 2)} ${r(base)}L${r(side(pair) + thin / 2)} ${r(base + lean)}v${r(thick)}L${r(side(one) - thin / 2)} ${r(base + thick)}Z"/>`;
            beamed.set(pair.note.place, `<path class="stem" d="M${r(side(pair))} ${r(pair.y)}V${r(base + lean)}"/>`);
          } else if (beamed.has(place)) out += beamed.get(place) ?? '';
          else if (beats < 4) {
            const up = step < MIDDLE;
            const sx = up ? middle + headWide / 2 - thin / 2 : middle - headWide / 2 + thin / 2;
            const end = tip(up, y);
            out += `<path class="stem" d="M${r(sx)} ${r(y)}V${r(end)}"/>`;
            if (beats === 0.5) out += glyph(up ? 'flagUp' : 'flagDown', sx - thin / 2, end, space);
          }
        }
        for (const { name, along } of chordsIn(note)) names += `<text class="chordname" x="${r(middle - headWide / 2 + along * room)}" y="${r(staffTop - space * 1.75)}">${name}</text>`;
        ink += `<g class="nt${cls ? ` ${cls}` : ''}" data-at="${place}">${out}</g>`;
        if (taps && note.pitch) hits += `<rect class="nhit" data-n="${place}" x="${r(left)}" y="${r(top)}" width="${r(room)}" height="${r(tall)}"/>`;
      });
      if (!free) {
        const end = Math.min(x, width);
        if (bar === bars.at(-1)) ruled += `<path d="M${r(end - space * 0.85)} ${r(staffTop)}V${r(staffBottom)}"/><path class="endbar" d="M${r(end - space * 0.21)} ${r(staffTop)}V${r(staffBottom)}"/>`;
        else ruled += `<path d="M${r(end - 0.6)} ${r(staffTop)}V${r(staffBottom)}"/>`;
      }
    });
  });
  const drawing: StaffDrawing = { spots, rows: places, space };
  const height = rows.length * tall;
  return `<svg class="staff" viewBox="0 0 ${r(width)} ${r(height)}" width="${r(width)}" height="${r(height)}" style="--sp:${space}px" role="img" aria-label="${label}">`
    + `${behind?.(drawing) ?? ''}<g class="slines">${ruled}</g><g class="sink">${ink}</g>${names}${front?.(drawing) ?? ''}<g class="shits">${hits}</g></svg>`;
}
