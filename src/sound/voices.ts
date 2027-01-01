/**
 * The voices: every sound the app makes, built on the Web Audio API with no library.
 *
 * Two outputs. Lesson notes (the piano, and the synth that stands in until its samples
 * load) go to `out`. Everything else is a cue voice and goes to `cues`, one gain under
 * `out`, so cues can be set against the piano in one place.
 *
 * The numbers here were tuned by ear. The order in which a voice makes its nodes and sets
 * their values is part of what the sound check compares, so it is kept as it was tuned.
 */

/** What a voice needs: the context, the two outputs, and a source of randomness for noise. */
export interface Rig {
  readonly context: BaseAudioContext;
  /** Where lesson notes go. */
  out(): AudioNode;
  /** Where cue voices go. */
  cues(): AudioNode;
  /** Two seconds of white noise, made the first time a voice needs it. */
  hiss(): AudioBuffer;
  random(): number;
  /** The piano sample for an anchor note, or nothing until it has loaded. */
  sample(anchor: number): AudioBuffer | undefined;
}

/** How loud cues sit under the piano: the gain of the cue output. */
export const CUE_LEVEL = 0.3;

export const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

export interface PartOptions {
  readonly type?: OscillatorType;
  readonly attack?: number;
  /** Glides the pitch to this frequency. */
  readonly f1?: number;
  readonly glide?: number;
  /** A share of the peak reached in 30 ms, so a long attack can be heard from its start. */
  readonly floor?: number;
}

/** One partial: a quick rise, then an exponential fade. */
export function part(rig: Rig, f: number, t: number, peak: number, decay: number, { type = 'sine', attack = 0.003, f1 = 0, glide = decay, floor = 0 }: PartOptions = {}): void {
  const c = rig.context;
  const o = c.createOscillator();
  const g = c.createGain();
  // Silent until its first event, or one sample can pass at full level.
  g.gain.value = 0.0001;
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + glide);
  g.gain.setValueAtTime(0.0001, t);
  if (floor && attack > 0.06) g.gain.exponentialRampToValueAtTime(peak * floor, t + 0.03);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  o.connect(g).connect(rig.cues());
  o.start(t);
  o.stop(t + attack + decay + 0.05);
}

export interface NoiseOptions {
  readonly type?: BiquadFilterType;
  readonly f?: number;
  readonly f1?: number;
  readonly q?: number;
  readonly attack?: number;
  /** `decay` is a burst. `swell` grows to a peak near the end. */
  readonly shape?: 'decay' | 'swell';
  readonly floor?: number;
  /** How far through a swell its loudest moment is. */
  readonly peakAt?: number;
}

/** Filtered noise. */
export function noise(rig: Rig, t: number, dur: number, peak: number, { type = 'bandpass', f = 2000, f1 = 0, q = 1, attack = 0.002, shape = 'decay', floor = 0, peakAt = 0.8 }: NoiseOptions = {}): void {
  const c = rig.context;
  const hiss = rig.hiss();
  const src = c.createBufferSource();
  const bq = c.createBiquadFilter();
  const g = c.createGain();
  src.buffer = hiss;
  src.loop = true;
  g.gain.value = 0.0001;
  bq.type = type;
  bq.Q.value = q;
  bq.frequency.setValueAtTime(f, t);
  if (f1) bq.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  if (shape === 'swell') {
    if (floor) g.gain.exponentialRampToValueAtTime(peak * floor, t + 0.015);
    g.gain.exponentialRampToValueAtTime(peak, t + dur * peakAt);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  } else {
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }
  src.connect(bq).connect(g).connect(rig.cues());
  src.start(t, rig.random());
  src.stop(t + dur + 0.05);
}

/** Fills two seconds of white noise. The rig makes this once and keeps it. */
export function makeHiss(context: BaseAudioContext, random: () => number): AudioBuffer {
  const hiss = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
  const data = hiss.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = random() * 2 - 1;
  return hiss;
}

/** Marimba: a short sine with a strong fourth partial and a soft mallet tap. `len` under 1 damps it. */
export function marimba(rig: Rig, m: number, t: number, v = 1, len = 1): void {
  const f = hz(m);
  part(rig, f, t, 0.2 * v, 0.42 * len);
  part(rig, f * 4, t, 0.05 * v, 0.1 * len);
  part(rig, f * 9.2, t, 0.012 * v, 0.035);
  noise(rig, t, 0.02, 0.02 * v, { f: 1800, q: 0.8 });
}

/** Glass: partials that aren't whole multiples, so it rings like a tapped glass. */
export function glass(rig: Rig, m: number, t: number, v = 1, ring = 1): void {
  const f = hz(m);
  for (const [mul, a, d] of [[1, 0.1, 1.3], [2.76, 0.035, 0.8], [5.4, 0.016, 0.45], [8.93, 0.006, 0.25]] as const) part(rig, f * mul, t, a * v, d * ring, { attack: 0.002 });
}

/** Woodblock: a very short pitched knock. */
export function block(rig: Rig, t: number, v = 1, f = 950): void {
  part(rig, f, t, 0.16 * v, 0.05, { attack: 0.001 });
  part(rig, f * 1.51, t, 0.05 * v, 0.03, { attack: 0.001 });
  noise(rig, t, 0.015, 0.05 * v, { f: f * 2, q: 1.5, attack: 0.0005 });
}

export function tick(rig: Rig, t: number, v = 1, f = 3200): void {
  noise(rig, t, 0.012, 0.09 * v, { f, q: 2, attack: 0.0005 });
}

/** A low, soft knock whose pitch drops. */
export function thud(rig: Rig, t: number, v = 1, f = 150): void {
  part(rig, f, t, 0.3 * v, 0.16, { attack: 0.004, f1: f * 0.55, glide: 0.12 });
}

/** A bubble: one short note whose pitch glides from `f0` to `f1`. */
export function pop(rig: Rig, t: number, v = 1, f0 = 420, f1 = 880): void {
  part(rig, f0, t, 0.16 * v, 0.09, { f1, glide: 0.06 });
}

export function whoosh(rig: Rig, t: number, dur: number, v = 1, f0 = 500, f1 = 5000, floor = 0, peakAt = 0.8): void {
  noise(rig, t, dur, 0.09 * v, { f: f0, f1, q: 0.9, shape: 'swell', floor, peakAt });
}

/** A warm held chord: two triangles a few cents apart per note, behind a low-pass. */
export function pad(rig: Rig, ms: readonly number[], t: number, dur: number, v = 1): void {
  const c = rig.context;
  const lp = c.createBiquadFilter();
  const g = c.createGain();
  lp.type = 'lowpass';
  lp.frequency.value = 1500;
  lp.Q.value = 0.3;
  g.gain.value = 0.0001;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.055 * v, t + 0.14);
  g.gain.setValueAtTime(0.055 * v, t + dur);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.6);
  lp.connect(g).connect(rig.cues());
  for (const m of ms) {
    for (const cents of [-5, 5]) {
      const o = c.createOscillator();
      o.type = 'triangle';
      o.frequency.value = hz(m);
      o.detune.value = cents;
      o.connect(lp);
      o.start(t);
      o.stop(t + dur + 0.7);
    }
  }
}

/**
 * A rising pad: the same warm chord, growing as its filter opens, loudest at the end of
 * `dur`, then let go over `tail` seconds so whatever lands there takes over. Each note is
 * two triangles `cents` either side of the pitch. The higher one starts a few milliseconds
 * late, by just enough that the two line up at the end of `dur`.
 */
export function rise(rig: Rig, ms: readonly number[], t: number, dur: number, v = 1, tail = 0.18, f0 = 320, f1 = 2600, from = 0, cents = 6): void {
  const c = rig.context;
  const lp = c.createBiquadFilter();
  const g = c.createGain();
  lp.type = 'lowpass';
  lp.Q.value = 0.5;
  lp.frequency.setValueAtTime(f0, t);
  lp.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.value = 0.0001;
  g.gain.setValueAtTime(0.0001, t);
  if (from) g.gain.exponentialRampToValueAtTime(0.06 * v * from, t + 0.08);
  else g.gain.exponentialRampToValueAtTime(0.012 * v, t + dur * 0.35);
  g.gain.exponentialRampToValueAtTime(0.06 * v, t + dur);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + tail);
  lp.connect(g).connect(rig.cues());
  for (const m of ms) {
    const lo = hz(m) * 2 ** (-cents / 1200);
    const hi = hz(m) * 2 ** (cents / 1200);
    const late = (((hi - lo) * dur) % 1) / hi;
    for (const [f, wait] of [[lo, 0], [hi, late]] as const) {
      const o = c.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f;
      o.connect(lp);
      o.start(t + wait);
      o.stop(t + dur + tail + 0.05);
    }
  }
}

/** Ticks that speed up and grow. */
export function roll(rig: Rig, t: number, dur: number, v = 1, n = 9): void {
  for (let k = 0; k < n; k++) tick(rig, t + dur * (1 - ((n - k) / n) ** 2), v * (0.35 + (0.65 * k) / n));
}

/** The synth: a triangle and two sines with a plain decay. `dur` is the whole fade. It plays lesson notes until the piano has loaded. */
export function synth(rig: Rig, m: number, t: number, dur = 1.4, amp = 0.22): void {
  const c = rig.context;
  const f = hz(m);
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(amp, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  g.connect(rig.out());
  for (const [mul, type, level] of [[1, 'triangle', 1], [2, 'sine', 0.25], [3, 'sine', 0.08]] as const) {
    const o = c.createOscillator();
    const og = c.createGain();
    o.type = type;
    o.frequency.value = f * mul;
    og.gain.value = level;
    o.connect(og).connect(g);
    o.start(t);
    o.stop(t + dur);
  }
}

/** The piano has one sample every minor third from C2 to C6. A note plays the nearest, shifted at most a semitone. */
export const ANCHORS: readonly number[] = Array.from({ length: 17 }, (_, index) => 36 + index * 3);

/** The file name of an anchor's sample, without its ending: `C4`, `Ds4`, `Fs4`, `A4`. */
export const sampleName = (anchor: number): string => `${['C', 'Ds', 'Fs', 'A'][(anchor % 12) / 3] ?? ''}${Math.floor(anchor / 12) - 1}`;

export const nearestAnchor = (m: number): number => ANCHORS.reduce((best, x) => (Math.abs(x - m) < Math.abs(best - m) ? x : best));

/** How a piano note is let go: `at` is how far through its length the key comes up, `release` the time constant of the fade after. */
export interface Release {
  readonly release: number;
  readonly at: number;
}

/** The plain release: held for most of the length, then about a second of tail. */
export const RING: Release = { release: 0.16, at: 0.8 };
/** The release picked for lessons, for keys the learner taps, and for a stop's note: let go three tenths of the way through, then a slow fall. */
export const FADE: Release = { release: 0.28, at: 0.3 };

/** Seconds of near silence every sample opens with. The soonest any of them reaches a twentieth of its peak is 8 ms in. */
const QUIET = 0.008;

/** A piano note. Returns false when the sample has not loaded, and plays nothing. */
export function piano(rig: Rig, m: number, t: number, dur = 1.4, amp = 0.22, shape: Release = RING, struck = false): boolean {
  const c = rig.context;
  const a = nearestAnchor(m);
  const buffer = rig.sample(a);
  if (!buffer) return false;
  const src = c.createBufferSource();
  const g = c.createGain();
  src.buffer = buffer;
  src.playbackRate.value = 2 ** ((m - a) / 12);
  // The samples peak between a quarter and 0.4 of full scale. Times 3 puts one note near the
  // synth's level and keeps a four-note chord under full scale.
  g.gain.setValueAtTime(Math.min(1.2, amp * 3), t);
  g.gain.setTargetAtTime(0, t + dur * shape.at, shape.release);
  src.connect(g).connect(rig.out());
  if (struck) src.start(t, QUIET);
  else src.start(t);
  src.stop(t + dur * shape.at + Math.max(1.2, shape.release * 8));
  return true;
}

/** A lesson note: the piano, or the synth until the piano has loaded. */
export function tone(rig: Rig, m: number, t: number, dur?: number, amp?: number, shape: Release = RING, struck = false): void {
  if (!piano(rig, m, t, dur, amp, shape, struck)) synth(rig, m, t, dur, amp);
}
