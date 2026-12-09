/**
 * A made-up Web Audio for tests: nodes that remember what was asked of them, a context
 * whose state and clock the test sets, and the page clock and timers the sound engine's
 * rules run on.
 */
import type { AudioSessionLike, SoundEnv } from '../../src/sound/engine';

export type ParamCall = readonly [method: string, ...values: number[]];

export class FakeParam {
  calls: ParamCall[] = [];
  private held = 0;
  get value(): number {
    return this.held;
  }
  set value(next: number) {
    this.held = next;
    this.calls.push(['value', next]);
  }
  setValueAtTime(value: number, at: number): this {
    this.calls.push(['setValueAtTime', value, at]);
    return this;
  }
  linearRampToValueAtTime(value: number, at: number): this {
    this.calls.push(['linearRampToValueAtTime', value, at]);
    return this;
  }
  exponentialRampToValueAtTime(value: number, at: number): this {
    this.calls.push(['exponentialRampToValueAtTime', value, at]);
    return this;
  }
  setTargetAtTime(value: number, at: number, constant: number): this {
    this.calls.push(['setTargetAtTime', value, at, constant]);
    return this;
  }
}

export class FakeNode {
  readonly to: FakeNode[] = [];
  disconnected = false;
  type = '';
  loop = false;
  buffer: unknown = null;
  started: { at: number; offset: number | undefined } | null = null;
  stopped: number | null = null;
  readonly gain = new FakeParam();
  readonly frequency = new FakeParam();
  readonly detune = new FakeParam();
  readonly Q = new FakeParam();
  readonly playbackRate = new FakeParam();
  constructor(
    readonly kind: 'gain' | 'oscillator' | 'buffer' | 'filter' | 'destination',
    readonly context: FakeContext,
  ) {}
  connect(node: FakeNode): FakeNode {
    this.to.push(node);
    return node;
  }
  disconnect(): void {
    this.disconnected = true;
    this.to.length = 0;
  }
  start(at = 0, offset?: number): void {
    this.started = { at, offset };
  }
  stop(at = 0): void {
    this.stopped = at;
  }
  /** The frequency this node was first set to. */
  get pitch(): number {
    const first = this.frequency.calls[0];
    return first ? (first[0] === 'value' ? first[1] : first[1]) ?? 0 : 0;
  }
}

/** `slow`: it runs `startsIn` ms after the first resume asked for while `allowed`, as on a phone that has to wake its speakers. */
export type ResumeMode = 'works' | 'ignored' | 'rejects' | 'slow';

export class FakeContext {
  state: 'suspended' | 'running' | 'closed' | 'interrupted';
  currentTime = 0;
  sampleRate = 44100;
  outputLatency: number | undefined = undefined;
  resumeMode: ResumeMode = 'works';
  /** Starts it, for a `slow` context. Does nothing while the browser would not allow it. */
  startSlowly: () => void = () => {};
  resumes = 0;
  closed = 0;
  readonly nodes: FakeNode[] = [];
  readonly destination: FakeNode;
  private readonly heard = new Set<() => void>();
  constructor(state: FakeContext['state'] = 'running') {
    this.state = state;
    this.destination = new FakeNode('destination', this);
  }
  private make(kind: FakeNode['kind']): FakeNode {
    const node = new FakeNode(kind, this);
    this.nodes.push(node);
    return node;
  }
  createGain(): FakeNode {
    const node = this.make('gain');
    node.gain.calls.length = 0;
    return node;
  }
  createOscillator(): FakeNode {
    const node = this.make('oscillator');
    node.type = 'sine';
    return node;
  }
  createBufferSource(): FakeNode {
    return this.make('buffer');
  }
  createBiquadFilter(): FakeNode {
    return this.make('filter');
  }
  createBuffer(_channels: number, length: number, rate: number): { getChannelData(): Float32Array; length: number; sampleRate: number } {
    const data = new Float32Array(length);
    return { getChannelData: () => data, length, sampleRate: rate };
  }
  addEventListener(_type: 'statechange', listener: () => void): void {
    this.heard.add(listener);
  }
  /** Sets the state the way the browser does, telling whoever listens. */
  become(state: FakeContext['state']): void {
    this.state = state;
    for (const listener of [...this.heard]) listener();
  }
  resume(): Promise<void> {
    this.resumes += 1;
    if (this.resumeMode === 'rejects') return Promise.reject(new DOMException('not allowed', 'NotAllowedError'));
    if (this.resumeMode === 'slow') this.startSlowly();
    if (this.resumeMode === 'works' && this.state !== 'closed') this.become('running');
    return Promise.resolve();
  }
  close(): Promise<void> {
    this.closed += 1;
    this.become('closed');
    return Promise.resolve();
  }
  /** Sources that were started: oscillators and buffer sources. */
  get sources(): FakeNode[] {
    return this.nodes.filter((node) => node.started !== null);
  }
  get oscillators(): FakeNode[] {
    return this.nodes.filter((node) => node.kind === 'oscillator' && node.started !== null);
  }
}

/** Every way from a node to the speakers, each as the nodes passed through. */
export function pathsFrom(node: FakeNode): FakeNode[][] {
  const found: FakeNode[][] = [];
  for (const next of node.to) {
    if (next.kind === 'destination') found.push([]);
    else for (const rest of pathsFrom(next)) found.push([next, ...rest]);
  }
  return found;
}

export interface FakeEnv extends SoundEnv {
  /** Every context made, in order. */
  readonly made: FakeContext[];
  /** The newest context. */
  readonly context: FakeContext;
  /** What the next context starts as. */
  startAs: FakeContext['state'];
  /** How the next context answers `resume`. */
  resumeMode: ResumeMode;
  /** How long a `slow` context takes to start. */
  startsIn: number;
  /** Whether the browser counts this moment as a tap. A `slow` context starts only then. */
  allowed: boolean;
  /** False makes `makeContext` return null, as a browser with no Web Audio does. */
  hasAudio: boolean;
  theSession: (AudioSessionLike & { type?: string; state?: string; tell(): void }) | undefined;
  /** Moves the page clock on and runs the timers that come due, in order. */
  advance(ms: number): void;
  readonly waiting: number;
}

export function fakeEnv(): FakeEnv {
  const made: FakeContext[] = [];
  const timers: { at: number; run: () => void }[] = [];
  let clock = 0;
  let seed = 1;
  const env: FakeEnv = {
    made,
    get context() {
      const last = made[made.length - 1];
      if (!last) throw new Error('no context was made');
      return last;
    },
    startAs: 'running',
    resumeMode: 'works',
    startsIn: 0,
    allowed: true,
    hasAudio: true,
    theSession: undefined,
    makeContext() {
      if (!env.hasAudio) return null;
      const context = new FakeContext(env.startAs);
      context.resumeMode = env.resumeMode;
      let asked = false;
      context.startSlowly = () => {
        if (asked || !env.allowed) return;
        asked = true;
        env.later(() => {
          if (context.state !== 'closed') context.become('running');
        }, env.startsIn);
      };
      made.push(context);
      return context as unknown as AudioContext;
    },
    now: () => clock,
    later: (run, ms) => void timers.push({ at: clock + ms, run }),
    session: () => env.theSession,
    random: () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    },
    stamp: () => '12:00:00',
    advance(ms) {
      const end = clock + ms;
      for (;;) {
        const next = timers.filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        timers.splice(timers.indexOf(next), 1);
        clock = next.at;
        next.run();
      }
      clock = end;
    },
    get waiting() {
      return timers.length;
    },
  };
  return env;
}

/** A session object like `navigator.audioSession`. `state` is left out when not given, as on iOS 27. */
export function fakeSession(state?: string): NonNullable<FakeEnv['theSession']> {
  const heard: (() => void)[] = [];
  const session: NonNullable<FakeEnv['theSession']> = {
    type: 'auto',
    addEventListener: (_type, listener) => void heard.push(listener),
    tell: () => heard.forEach((listener) => listener()),
  };
  if (state !== undefined) session.state = state;
  return session;
}
