import { describe, expect, it } from 'vitest';
import { alike, isEven, widest, writeLine, writeLines } from '../../src/engine/lines';
import type { LineRules } from '../../src/engine/lines';
import { nth } from '../../src/engine/nth';
import { seededRandom } from '../../src/engine/random';
import { scoreFrom, scoreParts, staffPosition } from '../../src/engine/score';
import type { Score } from '../../src/engine/score';
import { TUNES } from '../../src/engine/tunes';

const rules: LineRules = { key: 'C', low: 'C4', high: 'G4', meter: '4-4', bars: 2, lengths: ['q', 'h', 'w'], moves: [0, 1, 2] };
const free: LineRules = { ...rules, meter: 'free', bars: 1, count: 3, starts: ['C4', 'F4', 'G4'], lengths: ['q'], moves: [0, 1] };
const skips: LineRules = { ...rules, bars: 1, lengths: ['q'], needs: [2] };
const positions = (score: Score) => score.bars.flat().flatMap(({ pitch }) => pitch ? [staffPosition(pitch)] : []);
const moves = (score: Score) => {
  const notes = positions(score);
  return notes.slice(1).map((note, i) => note - nth(notes, i));
};

describe('new lines to read', () => {
  it('draws the same prefix, even when the pool is exhausted', () => {
    for (const rule of [rules, free, { ...free, count: 4 }, skips]) {
      const pool = writeLines(rule, 60, 'review');
      expect(pool[0]).toEqual(writeLine(rule, seededRandom('review')));
      expect(pool.slice(0, 4)).toEqual(writeLines(rule, 4, 'review'));
      expect(new Set(pool.map((score) => scoreParts(score).join(':'))).size).toBe(pool.length);
      expect(pool).not.toEqual(writeLines(rule, 60, 'practice'));
    }
  });

  it('shares endings across the first section, including every legal short line', () => {
    for (const [rule, count] of [[free, 15], [{ ...free, count: 4 }, 5], [skips, 60], [rules, 60]] as const) {
      for (let seed = 0; seed < 20; seed++) {
        const pool = writeLines(rule, 60, String(seed));
        expect(pool).toHaveLength(count);
        const ends = pool.map((score) => positions(score).at(-1));
        const home = ends.filter((note) => note === 0 || note === 2 || note === 4);
        expect(home.length / count).toBeGreaterThanOrEqual(0.4);
        expect(home.length / count).toBeLessThanOrEqual(0.6);
        for (const end of new Set(ends)) expect(ends.filter((note) => note === end).length / count).toBeLessThanOrEqual(0.45);
      }
    }
  });

  it('respects the range, starts, lengths, moves, turns and runs', () => {
    for (const rule of [free, { ...free, count: 4 }, skips, rules, { ...rules, bars: 3, lengths: ['q'] as const, moves: [0, 1, 2, 3], needs: [0, 3] }]) {
      for (const score of writeLines(rule, 60, 'shape')) {
        const notes = positions(score);
        expect(notes.every((note) => note >= 0 && note <= 4)).toBe(true);
        if (rule.meter === 'free') {
          expect(notes).toHaveLength(rule.count ?? 0);
          expect([0, 3, 4]).toContain(notes[0]);
          expect(score.bars.flat().every(({ beats }) => beats === 1)).toBe(true);
        } else {
          expect(score.bars).toHaveLength(rule.bars);
          for (const bar of score.bars) expect(bar.reduce((sum, note) => sum + note.beats, 0)).toBe(4);
          if (rule.lengths.length > 1) expect([2, 4]).toContain(score.bars.flat().at(-1)?.beats);
        }
        const steps = moves(score);
        expect(steps.every((move) => rule.moves.includes(Math.abs(move)))).toBe(true);
        for (const need of rule.needs ?? []) expect(steps.map(Math.abs)).toContain(need);
        expect(steps.some((move, i) => move === 0 && steps[i - 1] === 0)).toBe(false);
        if (notes.length >= 4) {
          expect(new Set(notes).size).toBeGreaterThanOrEqual(3);
          const directions = steps.filter(Boolean).map(Math.sign);
          expect(directions.filter((d, i) => i && d !== directions[i - 1]).length).toBeGreaterThanOrEqual(notes.length >= 6 ? 2 : 1);
          expect(directions.map((d) => d > 0 ? 'u' : 'd').join('')).not.toMatch(/u{5}|d{5}/);
        }
      }
    }
  });

  it('uses the scale and required lengths, including in three', () => {
    const line = writeLine({ ...rules, meter: '3-4', low: 'D4', high: 'A4', key: 'G', starts: ['F#4'], needsLengths: ['h', 'q'], needs: [2] }, seededRandom('in three'));
    expect(line.bars.flat()[0]?.midi).toBe(66);
    expect(line.bars.flat().map(({ beats }) => beats)).toContain(2);
    expect(line.bars.flat().every(({ midi }) => [62, 64, 66, 67, 69].includes(Number(midi)))).toBe(true);
    expect(widest(line)).toBe('skip');
    expect(isEven(line)).toBe(false);
    expect(widest(writeLine(free, seededRandom('step')))).toBe('step');
    expect(isEven(writeLine(free, seededRandom('even')))).toBe(true);
  });

  it('gives both guessers fewer than two percent of whole lines', () => {
    const lines = writeLines(rules, 60, 'guess').map(moves);
    expect(lines.filter((steps) => steps.every((step) => step === steps[0])).length / lines.length).toBeLessThan(0.02);
    expect(lines.filter((steps) => steps.every((step) => step === 1)).length / lines.length).toBeLessThan(0.02);
  });

  it('picks evenly among a step down, a repeat and a step up when all three fit', () => {
    const counts = new Map<number, number>();
    for (let i = 0; i < 600; i++) {
      const line = writeLine({ ...free, starts: ['E4'] }, seededRandom('move' + i));
      const move = nth(moves(line), 0);
      counts.set(move, (counts.get(move) ?? 0) + 1);
    }
    for (const move of [-1, 0, 1]) expect(Math.abs((counts.get(move) ?? 0) - 200)).toBeLessThan(40);
  });

  it('uses the longest lengths that can actually end the bar', () => {
    const line = writeLine({ ...rules, bars: 1, meter: '3-4', lengths: ['w', 'hd', 'h', 'q'], needsLengths: ['q'] }, () => 0);
    expect(line.bars.flat().map(({ beats }) => beats)).toEqual([1, 2]);
  });

  it('avoids the first six notes of a tune in any key, and only with the same rhythm', () => {
    const rule = { ...free, count: 6, moves: [0, 1, 2] };
    const source = writeLine(rule, seededRandom('extra'));
    const stops = positions(source).map((position) => ({ position: position + 7, syllable: '', beats: 1 }));
    const tune = { title: 'Extra', stops, chords: [] };
    expect(writeLine(rule, seededRandom('extra'), [tune])).not.toEqual(source);
    expect(writeLines(rule, 100, 'extra', [tune]).some((score) => moves(score).join() === moves(source).join())).toBe(false);
    expect(writeLine(rule, seededRandom('extra'), [{ ...tune, stops: stops.map((stop) => ({ ...stop, beats: 2 })) }])).toEqual(source);
    for (const line of writeLines(rules, 300, 'tunes')) {
      const notes = positions(line);
      const lengths = line.bars.flat().map(({ beats }) => beats);
      for (const { stops } of Object.values(TUNES)) {
        expect(stops.slice(0, 6).every((stop, i) => stop.beats === lengths[i] && stop.position - nth(stops, 0).position === nth(notes, i) - nth(notes, 0))).toBe(false);
      }
    }
  });

  it('stops when no line fits, even with a constant source of picks', () => {
    for (const bad of [
      { ...free, starts: ['A4'] }, { ...free, bars: 2 }, { ...free, moves: [0] }, { ...free, needs: [2] },
      { ...free, high: 'D4', count: 4 }, { ...rules, bars: 0 }, { ...rules, lengths: ['hd'] as const },
      { ...free, count: 100, moves: [0, 4] },
      { ...rules, lengths: ['w'] as const, needsLengths: ['q'] as const }, { ...rules, needs: [5] },
    ]) expect(() => writeLine(bad, () => 0)).toThrow(/line/);
  });
});

describe('other lines for the ear', () => {
  it('keeps the first note, rests, lengths and direction while changing audible distances', () => {
    const score = scoreFrom(['treble', 'C', '4-4', 'C4q.rq.E4h_E4q.F4q.C4h']);
    if (!score) throw new Error('The line is missing.');
    expect(widest(score)).toBe('leap');
    const pair = alike(score, seededRandom('listen'), 'C4', 'G4');
    if (!pair) throw new Error('Expected two alternatives.');
    const lines = [score, ...pair];
    for (const [i, line] of lines.entries()) {
      expect(line.key).toBe(score.key);
      expect(line.meter).toBe(score.meter);
      expect(line.bars.flat().map(({ beats, pitch }) => [beats, !!pitch])).toEqual(score.bars.flat().map(({ beats, pitch }) => [beats, !!pitch]));
      expect(positions(line)[0]).toBe(0);
      expect(positions(line).every((note) => note >= 0 && note <= 4)).toBe(true);
      expect(moves(line).map(Math.sign)).toEqual(moves(score).map(Math.sign));
      for (const other of lines.slice(0, i)) {
        expect(moves(line)).not.toEqual(moves(other));
        expect(line.bars.flat().some(({ midi }, j) => Math.abs(Number(midi) - Number(other.bars.flat()[j]?.midi)) >= 2)).toBe(true);
      }
    }
  });

  it('cannot give two audible alternatives when the range is too small', () => {
    const score = scoreFrom(['treble', 'C', 'free', 'C4q.D4q']);
    if (!score) throw new Error('The line is missing.');
    expect(alike(score, seededRandom('listen'), 'C4', 'F4')).toBeNull();
  });
});
