/**
 * The voices and the cues built from them: which notes, when, and how they are wired. How
 * each sounds, sample by sample, is the parity check's job, against the designs. These
 * tests hold the facts a screen relies on.
 */
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as cue from '../../src/sound/cues';
import { CUE_TIMES } from '../../src/sound/cues';
import { ANCHORS, FADE, RING, hz, makeHiss, nearestAnchor, noise, piano, sampleName, tone } from '../../src/sound/voices';
import type { Rig } from '../../src/sound/voices';
import { FakeContext, pathsFrom } from '../support/audio';
import type { FakeNode } from '../support/audio';

const NOW = 100;

function bench(withPiano = true) {
  const context = new FakeContext();
  const out = context.createGain();
  out.connect(context.destination);
  const cues = context.createGain();
  cues.connect(out);
  let draws = 0;
  let hiss: AudioBuffer | null = null;
  let hissMade = 0;
  const random = () => {
    draws += 1;
    return 0.25;
  };
  const rig: Rig = {
    context: context as unknown as BaseAudioContext,
    out: () => out as unknown as AudioNode,
    cues: () => cues as unknown as AudioNode,
    hiss: () => {
      if (!hiss) {
        hissMade += 1;
        hiss = makeHiss(context as unknown as BaseAudioContext, random);
      }
      return hiss;
    },
    random,
    sample: (anchor) => (withPiano ? ({ anchor } as unknown as AudioBuffer) : undefined),
  };
  /** The start, in seconds from NOW, of every oscillator at this pitch. */
  const startsAt = (midi: number) =>
    context.oscillators
      .filter((node) => Math.abs(node.pitch - hz(midi)) < 1e-9)
      .map((node) => Number(((node.started?.at ?? 0) - NOW).toFixed(6)))
      .sort((a, b) => a - b);
  const pianoNotes = () => context.sources.filter((node) => node.kind === 'buffer' && !node.loop);
  return { context, rig, out, cues, startsAt, pianoNotes, draws: () => draws, hissMade: () => hissMade };
}
const through = (node: FakeNode | undefined) => (node ? pathsFrom(node)[0] : undefined);

describe('the piano', () => {
  it('has a file for every anchor note and no other file', () => {
    const files = readdirSync(path.resolve(import.meta.dirname, '../../src/sound/piano')).sort();
    expect(files).toEqual(ANCHORS.map((anchor) => `${sampleName(anchor)}.mp3`).sort());
    expect(ANCHORS).toHaveLength(17);
    expect([sampleName(36), sampleName(39), sampleName(42), sampleName(45), sampleName(60), sampleName(84)]).toEqual(['C2', 'Ds2', 'Fs2', 'A2', 'C4', 'C6']);
  });

  it('plays the nearest sample, shifted at most a semitone', () => {
    for (let midi = 36; midi <= 84; midi++) {
      const { context, rig } = bench();
      expect(piano(rig, midi, NOW)).toBe(true);
      const source = context.sources[0];
      const anchor = nearestAnchor(midi);
      expect(Math.abs(midi - anchor)).toBeLessThanOrEqual(1);
      expect(source?.buffer).toEqual({ anchor });
      expect(source?.playbackRate.value).toBeCloseTo(2 ** ((midi - anchor) / 12), 12);
    }
  });

  it('holds the note, lets it go, and stops the sample after the tail', () => {
    const { context, rig, out } = bench();
    piano(rig, 60, NOW, 2, 0.2, FADE);
    const source = context.sources[0];
    const gain = through(source)?.[0];
    expect(gain?.gain.calls).toEqual([
      ['setValueAtTime', 0.2 * 3, NOW],
      ['setTargetAtTime', 0, NOW + 2 * FADE.at, FADE.release],
    ]);
    expect(source?.started?.at).toBe(NOW);
    expect(source?.stopped).toBeCloseTo(NOW + 2 * FADE.at + FADE.release * 8, 9);
    // Straight to the output, not through the cue gain.
    expect(through(source)).toEqual([gain, out]);
  });

  it('never drives the sample past 1.2 times its level, and the long ring is the plain default', () => {
    const { context, rig } = bench();
    piano(rig, 60, NOW, 1.4, 5);
    const gain = through(context.sources[0])?.[0];
    expect(gain?.gain.calls[0]).toEqual(['setValueAtTime', 1.2, NOW]);
    expect(gain?.gain.calls[1]).toEqual(['setTargetAtTime', 0, NOW + 1.4 * RING.at, RING.release]);
  });

  it('with no sample it makes nothing and says so, and a lesson note falls back to the synth', () => {
    const { context, rig, out } = bench(false);
    expect(piano(rig, 60, NOW)).toBe(false);
    expect(context.nodes).toHaveLength(2);
    tone(rig, 60, NOW);
    expect(context.oscillators.map((node) => node.type)).toEqual(['triangle', 'sine', 'sine']);
    expect(through(context.oscillators[0])?.at(-1)).toBe(out);
  });
});

describe('noise', () => {
  it('makes its two seconds of noise once, and starts each burst at a place drawn then', () => {
    const { context, rig, cues, draws, hissMade } = bench();
    noise(rig, NOW, 0.02, 0.02);
    const filled = context.sampleRate * 2;
    expect(draws()).toBe(filled + 1);
    noise(rig, NOW, 0.02, 0.02);
    expect(hissMade()).toBe(1);
    expect(draws()).toBe(filled + 2);
    const sources = context.sources;
    expect(sources.map((node) => node.started)).toEqual([{ at: NOW, offset: 0.25 }, { at: NOW, offset: 0.25 }]);
    expect(sources.every((node) => node.loop)).toBe(true);
    expect(through(sources[0])?.map((node) => node.kind)).toEqual(['filter', 'gain', 'gain', 'gain']);
    expect(through(sources[0])?.[2]).toBe(cues);
  });
});

describe('the cues', () => {
  it('right is a grace note into the top, and wrong a step down', () => {
    const right = bench();
    cue.right(right.rig, NOW);
    expect(right.startsAt(79)).toEqual([0]);
    expect(right.startsAt(84)).toEqual([0.035]);
    const wrong = bench();
    cue.wrong(wrong.rig, NOW, 1);
    expect(wrong.startsAt(57)).toEqual([1]);
    expect(wrong.startsAt(55)).toEqual([1.08]);
  });

  it("the head start is the first two of the streak's notes, and five in a row is five notes going up", () => {
    const start = bench();
    cue.headStart(start.rig, NOW);
    expect([72, 79].map((midi) => start.startsAt(midi)[0])).toEqual([0, CUE_TIMES.headStart.step]);
    const five = bench();
    cue.five(five.rig, NOW);
    const { run, step } = CUE_TIMES.five;
    expect([72, 76, 79, 84, 88].map((midi) => five.startsAt(midi)[0])).toEqual([0, 1, 2, 3, 4].map((k) => Number((run + k * step).toFixed(6))));
  });

  it('every cue voice goes through the cue gain', () => {
    const { context, rig, cues } = bench(false);
    cue.right(rig, NOW);
    cue.card(rig, NOW);
    cue.chip(rig, NOW);
    cue.slot(rig, NOW);
    cue.headStart(rig, NOW);
    cue.five(rig, NOW);
    cue.stats(rig, NOW, [0.3, 0.63, 0.96]);
    cue.streak(rig, NOW, 0.55);
    cue.week(rig, NOW, ['played', 'freeze', 'played', 'played', 'played', 'played', 'played']);
    cue.barFull(rig, NOW);
    cue.reveal(rig, NOW);
    expect(context.sources.length).toBeGreaterThan(300);
    for (const source of context.sources) {
      const way = pathsFrom(source);
      expect(way).toHaveLength(1);
      expect(way[0]?.at(-2)).toBe(cues);
    }
  });

  it("the fill plays the stop's own note on the piano, let go the lesson way, and ends on it an octave up as the flag lands", () => {
    for (const stop of [60, 64, 67, 69, 72]) {
      const { context, rig, startsAt, pianoNotes, out } = bench();
      cue.fill(rig, NOW, stop);
      const [note] = pianoNotes();
      expect(pianoNotes()).toHaveLength(1);
      expect(note?.buffer).toEqual({ anchor: nearestAnchor(stop) });
      expect(note?.started?.at).toBe(NOW);
      const gain = through(note)?.[0];
      expect(gain?.gain.calls).toEqual([
        ['setValueAtTime', 0.2 * 3, NOW],
        ['setTargetAtTime', 0, NOW + 2.4 * FADE.at, FADE.release],
      ]);
      expect(through(note)?.at(-1)).toBe(out);
      expect(startsAt(stop + 12)).toEqual([CUE_TIMES.fill.flag]);
      // The whoosh: the one looping noise that starts before the flag.
      const whoosh = context.sources.filter((node) => node.loop).map((node) => Number(((node.started?.at ?? 0) - NOW).toFixed(6)));
      expect(Math.min(...whoosh)).toBe(CUE_TIMES.fill.whoosh);
    }
  });

  it('the fill lands its flag when it is told to, with the whoosh as long before it as ever', () => {
    const { context, rig, startsAt, pianoNotes } = bench();
    cue.fill(rig, NOW, 67, 0, 5);
    expect(pianoNotes()[0]?.started?.at).toBe(NOW);
    expect(startsAt(79)).toEqual([5]);
    const whoosh = context.sources.filter((node) => node.loop).map((node) => Number(((node.started?.at ?? 0) - NOW).toFixed(6)));
    expect(Math.min(...whoosh)).toBeCloseTo(5 - (CUE_TIMES.fill.flag - CUE_TIMES.fill.whoosh), 6);
  });

  it('a fill with no stop before it leaves its note out and keeps the flag', () => {
    const { rig, startsAt, pianoNotes } = bench();
    cue.fill(rig, NOW, 67, 0, undefined, false);
    expect(pianoNotes()).toHaveLength(0);
    expect(startsAt(79)).toEqual([CUE_TIMES.fill.flag]);
  });

  it('the card runs up the scale and lands on a chord, at the times it publishes', () => {
    const { startsAt, rig } = bench();
    cue.card(rig, NOW);
    // A marimba note also sounds two octaves up, so a pitch can be heard from two notes. These have one source each.
    expect(startsAt(62)).toEqual([Number((CUE_TIMES.card.run + 0.045).toFixed(6))]);
    expect(startsAt(83)).toEqual([Number((CUE_TIMES.card.run + 13 * 0.045).toFixed(6))]);
    // C is the first note of the run and the bottom of the chord.
    expect(startsAt(60)).toEqual([CUE_TIMES.card.run, CUE_TIMES.card.land]);
    for (const midi of [67, 72, 76, 84]) expect(startsAt(midi)).toContain(CUE_TIMES.card.land);
    expect(CUE_TIMES.card.run + 13 * 0.045).toBeLessThan(CUE_TIMES.card.land);
  });

  it('with a name leaping into it, the card taps at once, knocks as the name lands, and runs after', () => {
    const leap = 0.85;
    const { context, startsAt, rig } = bench();
    cue.card(rig, NOW, 0, leap);
    expect(startsAt(62)).toEqual([Number((leap + CUE_TIMES.card.run + 0.045).toFixed(6))]);
    expect(startsAt(60)).toEqual([leap + CUE_TIMES.card.run, leap + CUE_TIMES.card.land].map((time) => Number(time.toFixed(6))));
    const times = context.sources.map((node) => Number(((node.started?.at ?? 0) - NOW).toFixed(6)));
    expect(Math.min(...times)).toBe(0);
    expect(times).toContain(leap);
  });

  it('the chip is a whoosh and then two notes up', () => {
    const { context, startsAt, rig } = bench();
    cue.chip(rig, NOW);
    expect(startsAt(79)).toEqual([CUE_TIMES.chip.land]);
    expect(startsAt(84)).toEqual([Number((CUE_TIMES.chip.land + 0.09).toFixed(6))]);
    const first = Math.min(...context.sources.map((node) => node.started?.at ?? 0));
    expect(Number((first - NOW).toFixed(6))).toBe(CUE_TIMES.chip.whoosh);
  });

  it('a week is a scale up, silent on a day without a lesson, with a wood tap for a freeze', () => {
    const { startsAt, rig, context } = bench();
    const { from, step } = CUE_TIMES.week;
    cue.week(rig, NOW, ['played', 'silent', 'freeze', 'played', 'silent', 'silent', 'silent']);
    const time = (index: number) => Number((from + index * step).toFixed(6));
    expect(startsAt(72)).toEqual([time(0)]);
    expect(startsAt(77)).toEqual([time(3)]);
    for (const midi of [74, 76, 79, 81, 83, 84]) expect(startsAt(midi)).toEqual([]);
    const starts = [...new Set(context.sources.map((node) => Number(((node.started?.at ?? 0) - NOW).toFixed(6))))];
    expect(starts.sort()).toContain(time(2));
    expect(starts).not.toContain(time(1));
  });

  it('a full week ends on the C above', () => {
    const { startsAt, rig } = bench();
    cue.week(rig, NOW, Array.from({ length: 7 }, () => 'played' as const));
    expect(startsAt(83)).toEqual([Number((CUE_TIMES.week.from + 6 * CUE_TIMES.week.step).toFixed(6))]);
    expect(startsAt(84)).toEqual([Number((CUE_TIMES.week.from + 7 * CUE_TIMES.week.step).toFixed(6))]);
  });

  it('the slot is one low wood tap', () => {
    const { context, rig } = bench();
    cue.slot(rig, NOW, 0.5);
    expect(context.oscillators.map((node) => node.pitch)).toEqual([380, 380 * 1.51]);
    expect(context.sources.every((node) => node.started?.at === NOW + 0.5)).toBe(true);
  });

  it('the stats notes land when the screen says each tile lands, the last ringing longest', () => {
    const { context, startsAt, rig } = bench();
    cue.stats(rig, NOW, [0.3, 0.63, 0.96]);
    expect([startsAt(72), startsAt(79), startsAt(84)]).toEqual([[0.3], [0.63], [0.96]]);
    const length = (midi: number) => {
      const fundamental = context.oscillators.find((node) => Math.abs(node.pitch - hz(midi)) < 1e-9);
      return (fundamental?.stopped ?? 0) - (fundamental?.started?.at ?? 0);
    };
    expect(length(84)).toBeGreaterThan(length(72) * 1.5);
  });

  it('the streak build taps three keys, then the chord and the bass strike at one clock time', () => {
    const { context, startsAt, rig } = bench();
    cue.streak(rig, NOW, 0.55);
    const land = 0.55 + CUE_TIMES.streak.land;
    // Each chord note twice: the swell from the start of the build, and the strike.
    for (const midi of [79, 84]) expect(startsAt(midi)).toEqual([0.55, land]);
    // C also gets the bass's fourth harmonic at the strike.
    expect(startsAt(72)).toEqual([0.55, land, land]);
    // The taps, one per key, rising.
    const taps = [420, 520, 640].map((f) => context.oscillators.find((node) => node.pitch === f)?.started?.at ?? 0);
    expect(taps.map((at) => Number((at - NOW).toFixed(6)))).toEqual(CUE_TIMES.streak.taps.map((at) => Number((0.55 + at).toFixed(6))));
    // The bass C and its three harmonics, at the very time of the chord.
    const chordAt = context.oscillators.find((node) => Math.abs(node.pitch - hz(72)) < 1e-9 && node.started?.at !== NOW + 0.55)?.started?.at;
    for (const n of [1, 2, 3, 4]) {
      const partial = context.oscillators.filter((node) => Math.abs(node.pitch - hz(48) * n) < 1e-9 && node.started?.at === chordAt);
      expect(partial.length).toBeGreaterThanOrEqual(1);
    }
    expect(context.oscillators.find((node) => node.type === 'triangle')?.pitch).toBeCloseTo(hz(48), 9);
    // Today's key: a last low tap.
    const last = context.oscillators.filter((node) => node.pitch === 380).map((node) => Number(((node.started?.at ?? 0) - NOW).toFixed(6)));
    expect(last).toEqual([Number((0.55 + CUE_TIMES.streak.today).toFixed(6))]);
  });

  it('the bar filling is five glass notes up, after the right-answer cue', () => {
    const { startsAt, rig } = bench();
    cue.barFull(rig, NOW);
    const notes = [84, 88, 91, 96, 100];
    expect(notes.map((midi) => startsAt(midi)[0])).toEqual(notes.map((_, k) => Number((CUE_TIMES.barFull.run + k * CUE_TIMES.barFull.step).toFixed(6))));
  });

  it('the reveal builds from its start and hits when it says, with nothing of the hit early', () => {
    const { context, startsAt, rig } = bench();
    cue.reveal(rig, NOW);
    const starts = context.sources.map((node) => Number(((node.started?.at ?? 0) - NOW).toFixed(6)));
    expect(Math.min(...starts)).toBe(CUE_TIMES.reveal.build);
    // The low C of the hit's chord, and the boom under it.
    expect(startsAt(48)).toEqual([CUE_TIMES.reveal.hit, CUE_TIMES.reveal.hit, CUE_TIMES.reveal.hit]);
    expect(context.oscillators.filter((node) => node.pitch === 95).map((node) => Number(((node.started?.at ?? 0) - NOW).toFixed(6)))).toEqual([CUE_TIMES.reveal.hit]);
    // The run speeds up into the hit: each gap is shorter than the one before.
    // Notes of the run that nothing else in the cue sounds.
    const run = [55, 57, 59, 62, 64, 65, 69, 71, 74, 77].map((midi) => startsAt(midi)[0] ?? 0);
    for (let k = 2; k < run.length; k++) expect(run[k]).toBeGreaterThan(run[k - 1] ?? 0);
    expect(Math.max(...run)).toBeLessThan(CUE_TIMES.reveal.hit);
    // Glints after the hit.
    expect(startsAt(103)).toContain(Number((CUE_TIMES.reveal.glints + (1.5 * 8) / 10 + 0.04).toFixed(6)));
    expect(Math.max(...starts)).toBeGreaterThan(CUE_TIMES.reveal.glints + 1);
  });

  it('the climb is a C scale that stops short of the top C, then a low wood tap', () => {
    const { context, startsAt, rig } = bench();
    cue.climb(rig, NOW, [0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2], 1.5);
    [72, 74, 76, 77, 79, 81, 83].forEach((midi, k) => expect(startsAt(midi), String(midi)).toEqual([Number((0.6 + k / 10).toFixed(6))]));
    expect(startsAt(84)).toEqual([]);
    expect(context.oscillators.filter((node) => node.pitch === 300).map((node) => Number(((node.started?.at ?? 0) - NOW).toFixed(6)))).toEqual([1.5]);
  });

  it('a beat is one wood tap, higher and louder on the first of a bar', () => {
    const [strong, weak] = [true, false].map((first) => {
      const { context, rig } = bench();
      cue.beat(rig, NOW, first, 0.5);
      return context.oscillators.map((node) => [node.pitch, Number(((node.started?.at ?? 0) - NOW).toFixed(6))]);
    });
    expect(strong?.[0]).toEqual([950, 0.5]);
    expect(weak?.[0]).toEqual([700, 0.5]);
  });

  it('lanterns light up a scale, each with its firework, into the big one, and none of it is the tune', () => {
    const { context, startsAt, rig } = bench();
    cue.lanterns(rig, NOW);
    const { stops, bursts, land, shrink, end } = CUE_TIMES.lanterns;
    expect(stops.map((t) => Number(t.toFixed(3)))).toEqual([0.75, 1.028, 1.294, 1.548, 1.79, 2.02, 2.238, 2.444, 2.638]);
    expect([land, shrink, end].map((t) => Number(t.toFixed(3)))).toEqual([3.388, 5.488, 6.338]);
    expect(bursts).toHaveLength(12);
    [74, 77, 81, 83, 86].forEach((midi) => expect(startsAt(midi), String(midi)).toContain(Number((stops[[72, 74, 76, 77, 79, 81, 83, 84, 86].indexOf(midi)] ?? 0).toFixed(6))));
    // A low thump under every burst, and the biggest of the three lands with the chord.
    const booms = context.oscillators.filter((node) => node.pitch === 190).map((node) => Number(((node.started?.at ?? 0) - NOW).toFixed(6)));
    expect(booms.sort((a, b) => a - b)).toEqual([...bursts].sort((a, b) => a - b).map((t) => Number(t.toFixed(6))));
    expect(startsAt(67)).toContain(Number(land.toFixed(6)));
    expect(Math.max(...context.sources.map((node) => (node.started?.at ?? 0) - NOW))).toBeLessThan(end + 0.1);
  });

  it('lanterns for a ridge of eight climb to the C above and still land on the same beat', () => {
    const { context, startsAt, rig } = bench();
    cue.lanterns(rig, NOW, 0, false, 8);
    const { land } = CUE_TIMES.lanterns;
    const booms = context.oscillators.filter((node) => node.pitch === 190).map((node) => Number(((node.started?.at ?? 0) - NOW).toFixed(6)));
    expect(booms).toHaveLength(11);
    expect(startsAt(67)).toContain(Number(land.toFixed(6)));
  });

  it('the lanterns for a still picture are the three big bursts alone, from the moment it shows', () => {
    const { context, rig } = bench();
    cue.lanterns(rig, NOW, 0, true);
    const { bursts, land, settled } = CUE_TIMES.lanterns;
    const booms = context.oscillators.filter((node) => node.pitch === 190).map((node) => (node.started?.at ?? 0) - NOW);
    expect(booms).toHaveLength(3);
    const big = bursts.slice(-3).map((time) => settled + time - land).sort((x, y) => x - y);
    booms.sort((x, y) => x - y).forEach((time, i) => expect(time).toBeCloseTo(big[i] ?? 0, 6));
  });

  it('a cue asked for later starts later by exactly that much', () => {
    const at = (delay: number) => {
      const { context, rig } = bench();
      cue.reveal(rig, NOW, delay);
      cue.card(rig, NOW, delay);
      cue.chip(rig, NOW, delay);
      cue.fill(rig, NOW, 67, delay);
      cue.barFull(rig, NOW, delay);
      return context.sources.map((node) => node.started?.at ?? 0);
    };
    const [soon, late] = [at(0), at(2)];
    expect(late).toHaveLength(soon.length);
    late.forEach((time, index) => expect(time - (soon[index] ?? 0)).toBeCloseTo(2, 9));
  });
});
