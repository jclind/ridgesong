import { describe, expect, it } from 'vitest';
import { scoreFrom } from '../../src/engine';
import type { Meter, Score } from '../../src/engine';
import { rowsOf, staff } from '../../src/notation/staff';
import type { StaffDrawing } from '../../src/notation/staff';

const line = (notes: string, meter: Meter = 'free', chords?: string): Score => {
  const score = scoreFrom(['treble', 'C', meter, notes, ...(chords ? [chords] : [])]);
  if (!score) throw new Error(notes);
  return score;
};
const SPACE = 10;
/** Draws a line and hands back where everything went. */
function drawn(score: Score, width = 350): StaffDrawing & { readonly svg: string } {
  let found: StaffDrawing | undefined;
  const svg = staff(score, { width, space: SPACE, label: 'a line', behind: (at) => ((found = at), '') });
  if (!found) throw new Error('nothing was drawn');
  return { ...found, svg };
}

describe('where a note goes', () => {
  it('is on the line or in the space it names, half a staff space apart, with the clef\'s G second from the bottom', () => {
    const { spots, rows } = drawn(line('C4q.D4q.E4q.F4q.G4q.A4q.B4q.C5q.D5q.E5q.F5q'));
    const bottom = rows[0]?.staffBottom ?? 0;
    // Middle C hangs a line under the staff, E is the bottom line, and F the top one.
    expect(spots.map(({ y }) => (bottom - y) / (SPACE / 2))).toEqual([-2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(rows[0]?.staffTop).toBe(bottom - 4 * SPACE);
  });

  it('has a short line of its own for middle C and for nothing on the staff', () => {
    expect(drawn(line('C4q')).svg.match(/class="ledger"/g)).toHaveLength(1);
    expect(drawn(line('D4q.E4q.G4q')).svg).not.toContain('ledger');
    // The A over the staff has one too, and the C over that has two.
    expect(drawn(line('G5q')).svg).not.toContain('ledger');
    expect(drawn(line('A5q')).svg.match(/class="ledger"/g)).toHaveLength(1);
    expect(drawn(line('C6q')).svg.match(/class="ledger"/g)).toHaveLength(2);
  });

  it('goes left to right, and none on another', () => {
    for (const width of [280, 350, 440]) {
      const { spots } = drawn(line('E4q.D4q.C4q.D4q_E4q.E4q.E4q.E4q', '4-4'), width);
      for (const [i, spot] of spots.slice(1).entries()) if (spot.row === spots[i]?.row) expect(spot.x - (spots[i]?.x ?? 0), `${width}`).toBeGreaterThan(SPACE * 1.2);
      expect(Math.max(...spots.map(({ x }) => x))).toBeLessThan(width - SPACE * 0.6);
    }
  });
});

describe('a note\'s shape', () => {
  const stems = (svg: string) => [...svg.matchAll(/class="stem" d="M[\d.-]+ ([\d.-]+)V([\d.-]+)/g)].map(([, from, to]) => (Number(to) < Number(from) ? 'up' : 'down'));
  it('has a stem, up under the middle line and down from it, and a whole note has none', () => {
    expect(stems(drawn(line('E4q.A4q.B4q.C5q')).svg)).toEqual(['up', 'up', 'down', 'down']);
    expect(stems(drawn(line('G4h.C5h', '4-4')).svg)).toEqual(['up', 'down']);
    expect(stems(drawn(line('G4w', '4-4')).svg)).toEqual([]);
  });

  it('has a dot after it when it lasts half as long again, in a space even when the note is on a line', () => {
    const dots = (score: Score) => [...drawn(score).svg.matchAll(/class="dotted" cx="([\d.]+)" cy="([\d.]+)"/g)].map(([, x, y]) => [Number(x), Number(y)] as const);
    const { spots } = drawn(line('G4hd.A4q', '4-4'));
    const [dot] = dots(line('G4hd.A4q', '4-4'));
    expect(dot?.[0]).toBeGreaterThan(spots[0]?.x ?? Infinity);
    expect(dot?.[0]).toBeLessThan(spots[1]?.left ?? 0);
    expect((spots[0]?.y ?? 0) - (dot?.[1] ?? 0)).toBe(SPACE / 2);
    expect(dots(line('G4h.A4h', '4-4'))).toEqual([]);
    expect(dots(line('F4qd.E4e.rh', '4-4'))[0]?.[1]).toBe(drawn(line('F4qd.E4e.rh', '4-4')).spots[0]?.y);
  });

  it('joins two eighths of one beat with a beam, and leaves one alone its flag', () => {
    const pair = drawn(line('A4e.G4e.F4q.E4h', '4-4')).svg;
    // Each note has its own stem, the second of a beamed pair too.
    expect(pair.match(/class="stem"/g)).toHaveLength(4);
    expect([...pair.matchAll(/<g class="nt" data-at="\d">(.*?)<\/g>/g)].map(([, one]) => (one ?? '').includes('class="stem"'))).toEqual([true, true, true, true]);
    const alone = drawn(line('A4q.re.G4e.F4h', '4-4')).svg;
    expect(alone.match(/class="stem"/g)).toHaveLength(3);
  });
});

describe('a line\'s rows', () => {
  it('break at a bar line, and two bars of the first section share a row on every phone', () => {
    const two = line('E4q.D4q.C4q.D4q_E4q.E4q.E4q.E4q', '4-4');
    for (const width of [335, 350, 390]) expect(rowsOf(two, width, 9.5), `${width}`).toBe(1);
    const four = line('E4q.G4q.C5h_A4q.A4e.G4e.F4h_G4q.F4q.D4q.rq_C4w', '4-4', 'C_F_G_C');
    const { rows, spots } = drawn(four);
    expect(rows).toHaveLength(2);
    expect(spots.map(({ row }) => row)).toEqual([0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1]);
  });

  it('never put more in a row than it has room for, even where the bars are not alike', () => {
    const uneven = line('E4e.F4e.E4e.F4e.E4e.F4e.E4e.F4e_G4w_G4w', '4-4');
    const { spots } = drawn(uneven, 260);
    const rows = [...new Set(spots.map(({ row }) => row))].map((row) => spots.filter((spot) => spot.row === row));
    for (const row of rows) for (const [i, spot] of row.slice(1).entries()) expect(spot.x - (row[i]?.x ?? 0)).toBeGreaterThan(SPACE * 1.4);
  });

  it('write each chord over the beat it starts on', () => {
    const { svg } = drawn(line('E4q.G4q.C5h_A4q.A4q.F4h', '4-4', 'C-1.Am-3_F'));
    expect([...svg.matchAll(/class="chordname"[^>]*>([^<]+)</g)].map(([, name]) => name)).toEqual(['C', 'Am', 'F']);
    // One that starts partway through a long note stands where its beat is.
    const [first, second] = [...drawn(line('C4w', '4-4', 'C-1.G-3')).svg.matchAll(/class="chordname" x="([\d.]+)"/g)].map(([, x]) => Number(x));
    expect((second ?? 0) - (first ?? 0)).toBeGreaterThan(SPACE * 2);
  });
});

it('draws no sharp, no flat, and no key but C, and says so before it draws a wrong note', () => {
  expect(() => staff(line('F#4q'), { width: 300, space: SPACE, label: '' })).toThrow();
  const inG = scoreFrom(['treble', 'G', 'free', 'G4q']);
  if (!inG) throw new Error('no line in G');
  expect(() => staff(inG, { width: 300, space: SPACE, label: '' })).toThrow();
});
