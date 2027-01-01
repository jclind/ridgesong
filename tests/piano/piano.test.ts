import { describe, expect, it } from 'vitest';
import { createPiano, isControls, readMidi } from '../../src/piano';

describe('a message from a piano', () => {
  it('is a key down or up on any channel, and a key down with no strength is a key up', () => {
    expect(readMidi([0x90, 60, 80])).toEqual({ key: 60, down: true });
    expect(readMidi([0x93, 60, 1])).toEqual({ key: 60, down: true });
    expect(readMidi([0x90, 60, 0])).toEqual({ key: 60, down: false });
    expect(readMidi([0x80, 60, 64])).toEqual({ key: 60, down: false });
  });

  it('is the sustain pedal, and nothing else a keyboard sends', () => {
    expect(readMidi([0xb0, 64, 127])).toEqual({ pedal: true });
    expect(readMidi([0xb0, 64, 0])).toEqual({ pedal: false });
    // The second and third are a drum pad.
    for (const other of [[0xb0, 1, 90], [0x99, 36, 80], [0x89, 36, 0], [0xe0, 0, 64], [0xfe], [0xf8], []]) expect(readMidi(other)).toBeNull();
  });
});

describe('an input of a keyboard', () => {
  it('is left alone when it carries buttons and no keys', () => {
    expect(['Launchkey 49 Launchkey InControl', 'Launchkey MK4 49 DAW Out'].map(isControls)).toEqual([true, true]);
    expect(['Launchkey 49 Launchkey MIDI', 'USB-MIDI', 'Dawson Grand'].map(isControls)).toEqual([false, false, false]);
  });
});

describe('a piano a screen hears', () => {
  const heard = () => {
    const input = createPiano(false);
    const said: string[] = [];
    const abort = new AbortController();
    input.piano.listen({ down: (midi, held) => said.push(`${midi} of ${held.join(' ')}`), lifted: () => said.push('lifted'), pedal: () => said.push('pedal') }, abort.signal);
    return { input, said, abort };
  };

  it('says which keys are held together, and when the last comes up', () => {
    const { input, said } = heard();
    for (const key of [60, 64, 67]) input.hear({ key, down: true });
    for (const key of [64, 60, 67]) input.hear({ key, down: false });
    expect(said).toEqual(['60 of 60', '64 of 60 64', '67 of 60 64 67', 'lifted']);
  });

  it('says a pedal once for each press, however often a half pedal reports', () => {
    const { input, said } = heard();
    for (const pedal of [true, true, false, false, true]) input.hear({ pedal });
    expect(said).toEqual(['pedal', 'pedal']);
  });

  it('holds no key once the piano is unplugged, and is silent once the screen is gone', () => {
    const { input, said, abort } = heard();
    input.hear({ key: 60, down: true });
    input.forget();
    input.hear({ key: 62, down: true });
    abort.abort();
    input.hear({ key: 64, down: true });
    expect(said).toEqual(['60 of 60', '62 of 62']);
  });

  it('can have the app play its keys, or not, and be changed while it is heard', () => {
    const { piano, setSounds } = createPiano(true);
    expect(piano.sounds).toBe(true);
    setSounds(false);
    expect(piano.sounds).toBe(false);
  });
});
