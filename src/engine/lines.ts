import { scale } from './keys';
import type { MajorKey } from './keys';
import { nth } from './nth';
import { noteName, pitchToMidi } from './pitch';
import { seededRandom, shuffled } from './random';
import type { Random } from './random';
import { LENGTHS, parseWritten, staffPosition } from './score';
import type { LengthName, Meter, Score, WrittenPitch } from './score';
import { TUNES } from './tunes';
import type { Tune } from './tunes';

export interface LineRules {
  readonly key: MajorKey;
  readonly low: string;
  readonly high: string;
  readonly meter: Meter;
  readonly bars: number;
  readonly count?: number;
  readonly lengths: readonly LengthName[];
  readonly needsLengths?: readonly LengthName[];
  readonly moves: readonly number[];
  readonly needs?: readonly number[];
  readonly starts?: readonly string[];
  /** True when a line may end on its shortest length. A question about rhythm needs that, or every last bar would be known before it's read. */
  readonly endsShort?: boolean;
}

interface Sound {
  readonly pitch: WrittenPitch;
  readonly midi: number;
}

function range(key: MajorKey, low: string, high: string): readonly Sound[] {
  const from = parseWritten(low);
  const to = parseWritten(high);
  const bottom = pitchToMidi(from, from.octave);
  const top = pitchToMidi(to, to.octave);
  const notes = scale(key);
  const out: Sound[] = [];
  for (let octave = from.octave; octave <= to.octave; octave++) {
    for (const note of notes) {
      const pitch = { ...note, octave };
      if (staffPosition(pitch) < staffPosition(from) || staffPosition(pitch) > staffPosition(to)) continue;
      const midi = pitchToMidi(pitch, octave);
      if (midi >= bottom && midi <= top) out.push({ pitch, midi });
    }
  }
  return out.sort((a, b) => a.midi - b.midi);
}

function impossible(): never {
  throw new Error('No line fits these rules.');
}

/** There are few ways to fill one bar. Keep those, and pick bars as we go. */
function rhythms(rules: LineRules, lengths: readonly number[]): readonly (readonly number[])[] {
  if (!lengths.length || lengths.some((beats) => !(beats > 0)) || rules.needsLengths?.some((name) => !rules.lengths.includes(name))) impossible();
  if (rules.meter === 'free') {
    const count = rules.count ?? 0;
    if (rules.bars !== 1 || !Number.isSafeInteger(count) || count < 1 || !rules.lengths.includes('q') || rules.needsLengths?.some((name) => name !== 'q')) impossible();
    return [Array.from({ length: count }, () => 1)];
  }
  const bars: number[][] = [];
  function fill(left: number, bar: number[]) {
    if (!left) bars.push(bar);
    for (const beats of lengths) if (beats <= left) fill(left - beats, [...bar, beats]);
  }
  fill(rules.meter === '4-4' ? 4 : 3, []);
  return bars;
}

/** A tune can give away a line even when the first note has moved. */
function familiar(notes: readonly number[], beats: readonly number[], tunes: readonly Tune[]): boolean {
  return tunes.some(({ stops }) => {
    if (stops.length < 6) return false;
    const shift = nth(notes, 0) - nth(stops, 0).position;
    for (let i = 0; i < 6; i++) {
      const stop = nth(stops, i);
      if (stop.position + shift !== notes[i] || stop.beats !== beats[i]) return false;
    }
    return true;
  });
}

function lines(rules: LineRules, count: number, random: Random, avoid: readonly Tune[]): readonly Score[] {
  const { key, meter, bars, moves, needsLengths = [] } = rules;
  const needs = [...new Set(rules.needs)];
  if (!Number.isSafeInteger(bars) || bars < 1 || !moves.every((step) => Number.isInteger(step) && step >= 0)) impossible();
  const sounds = range(key, rules.low, rules.high);
  const places = sounds.map((_, i) => i);
  const starts = places.filter((i) => {
    const { pitch } = nth(sounds, i);
    return !rules.starts || rules.starts.includes(noteName(pitch) + pitch.octave);
  });
  if (!starts.length || needs.some((step) => !moves.includes(step) || step >= sounds.length)) impossible();
  const next = places.map((i) => places.filter((j) => moves.includes(Math.abs(i - j))));
  // A large jump can strand a line on just two notes even in a wide range.
  const longStarts = starts.filter((i) => {
    const neighbors = nth(next, i);
    return new Set([i, ...neighbors, ...neighbors.flatMap((j) => nth(next, j))]).size >= 3;
  });
  const home = scale(key).filter((_, i) => i === 0 || i === 2 || i === 4).map((note) => note.letter);
  const atHome = sounds.map(({ pitch }) => home.includes(pitch.letter));
  const tunes = [...Object.values(TUNES), ...avoid];
  const lengths = [...new Set(rules.lengths.map((name) => LENGTHS[name]))].sort((a, b) => b - a);
  const patterns = rhythms(rules, lengths);
  // Of the lengths that can end a full bar, take the longest two, excluding the shortest allowed.
  const long: readonly number[] = lengths.filter((length, i) => (lengths.length === 1 || i < lengths.length - 1) && patterns.some((bar) => bar.at(-1) === length)).slice(0, 2);
  const endings = meter === 'free' || rules.endsShort ? patterns : patterns.filter((bar) => long.includes(nth(bar, bar.length - 1)));
  if (!endings.length || needsLengths.some((name) => !patterns.some((bar) => bar.includes(LENGTHS[name])))) impossible();

  const out: Score[] = [];
  const used = new Set<string>();
  const finals = places.map(() => 0);
  let homeCount = 0;
  const notes: number[] = [];
  const beats: number[] = [];
  const rhythm: (readonly number[])[] = [];
  const balanceLimit = 2000;
  let tries = 0;

  // Try legal moves in random order. Back up when a required move, turn or ending
  // won't fit. Even a source of picks that always returns zero can exhaust a small pool.
  function melody(balance: boolean, run = 0, turns = 0): boolean {
    const i = notes.length;
    const previous = notes[i - 1];
    if (i === 6 && familiar(notes, beats, tunes)) return false;
    const requiredTurns = beats.length < 4 ? 0 : beats.length < 6 ? 1 : 2;
    if (turns + beats.length - i < requiredTurns) return false;
    if (i === beats.length && previous !== undefined) {
      if (i >= 4 && new Set(notes).size < 3) return false;
      if (needs.some((step) => !notes.some((note, j) => j > 0 && Math.abs(note - nth(notes, j - 1)) === step))) return false;
      const id = beats.join(',') + ':' + notes.join(',');
      if (used.has(id)) return false;
      used.add(id);
      let place = 0;
      out.push({ key, meter, clef: 'treble', bars: rhythm.map((bar) => bar.map((length) => ({ ...nth(sounds, nth(notes, place++)), beats: length }))) });
      finals[previous] = nth(finals, previous) + 1;
      if (atHome[previous]) homeCount++;
      return true;
    }
    const choices = previous === undefined ? (beats.length >= 4 ? longStarts : starts) : nth(next, previous);
    for (const note of shuffled(choices, random)) {
      if (balance && ++tries > balanceLimit) return false;
      if (note === previous && note === notes[i - 2]) continue;
      if (balance && i === beats.length - 1) {
        const side = atHome[note] ? homeCount : out.length - homeCount;
        if (side >= Math.ceil((out.length + 1) * 0.55) || (sounds.length >= 4 && nth(finals, note) >= Math.ceil((out.length + 1) * 0.4))) continue;
      }
      // A repeated note neither changes direction nor counts as another move.
      const direction = previous === undefined ? 0 : Math.sign(note - previous);
      const turn = direction * run < 0;
      const along = turn ? direction : run + direction;
      if (Math.abs(along) > 4) continue;
      notes.push(note);
      const found = melody(balance, along, turns + Number(turn));
      notes.pop();
      if (found) return true;
    }
    return false;
  }

  function chooseBars(balance: boolean): boolean {
    if (rhythm.length === bars) {
      if (beats.length <= needs.length) return false;
      if (needsLengths.some((name) => !beats.includes(LENGTHS[name]))) return false;
      // Prefer lines long enough for a turn before using up the shorter ones.
      if (balance && bars >= 2 && beats.length < 4) return false;
      return melody(balance);
    }
    for (const bar of shuffled(rhythm.length === bars - 1 ? endings : patterns, random)) {
      if (balance && ++tries > balanceLimit) return false;
      rhythm.push(bar);
      beats.push(...bar);
      const found = chooseBars(balance);
      beats.length -= bar.length;
      rhythm.pop();
      if (found) return true;
    }
    return false;
  }

  // A range might only allow home notes. Limit the search for a preferred
  // ending, then give every remaining line a chance.
  while (out.length < count) {
    tries = 0;
    if (!chooseBars(true) && !chooseBars(false)) break;
  }
  if (!out.length) impossible();
  return out;
}

export function writeLine(rules: LineRules, random: Random, avoid: readonly Tune[] = []): Score {
  return nth(lines(rules, 1, random, avoid), 0);
}

export function writeLines(rules: LineRules, count: number, seed: string, avoid: readonly Tune[] = []): readonly Score[] {
  if (!Number.isSafeInteger(count) || count < 0) impossible();
  return count === 0 ? [] : lines(rules, count, seededRandom(seed), avoid);
}

export function widest(score: Score): 'step' | 'skip' | 'leap' {
  let previous: number | undefined;
  let size = 0;
  for (const note of score.bars.flat()) {
    if (!note.pitch) continue;
    const here = staffPosition(note.pitch);
    if (previous !== undefined) size = Math.max(size, Math.abs(here - previous));
    previous = here;
  }
  return size < 2 ? 'step' : size === 2 ? 'skip' : 'leap';
}

export function isEven(score: Score): boolean {
  const notes = score.bars.flat();
  return notes.every(({ beats }) => beats === notes[0]?.beats);
}

/** Keep the shape the eye sees, but change a distance enough for the ear to tell. No move is wider than `widestMove`, in scale steps. */
export function alike(score: Score, random: Random, low = 'C4', high = 'G4', widestMove = 4): readonly [Score, Score] | null {
  const sounds = range(score.key, low, high);
  const original = score.bars.flat().flatMap(({ pitch }) => pitch ? [pitch] : []);
  const first = sounds.findIndex(({ pitch }) => pitch.octave === original[0]?.octave && noteName(pitch) === noteName(original[0]));
  if (first < 0) return null;
  const positions = original.map(staffPosition);
  const midi = original.map((pitch) => pitchToMidi(pitch, pitch.octave));
  const path = [first];
  const others: number[][] = [];

  function changed(places: readonly number[]): Score {
    let i = 0;
    return { ...score, bars: score.bars.map((bar) => bar.map((note) => note.pitch ? { ...nth(sounds, nth(places, i++)), beats: note.beats } : note)) };
  }

  function find(): readonly [Score, Score] | null {
    const i = path.length;
    if (i === positions.length) {
      const heard = path.map((place) => nth(sounds, place).midi);
      if (!heard.some((note, j) => Math.abs(note - nth(midi, j)) >= 2)) return null;
      const other = others.find((line) => heard.some((note, j) => Math.abs(note - nth(sounds, nth(line, j)).midi) >= 2));
      if (other) return [changed(other), changed(path)];
      others.push([...path]);
      return null;
    }
    const direction = Math.sign(nth(positions, i) - nth(positions, i - 1));
    const previous = nth(path, i - 1);
    for (const size of direction ? shuffled([1, 2, 3, 4].filter((step) => step <= widestMove), random) : [0]) {
      const place = previous + direction * size;
      if (!sounds[place]) continue;
      path.push(place);
      const pair = find();
      path.pop();
      if (pair) return pair;
    }
    return null;
  }
  return find();
}
