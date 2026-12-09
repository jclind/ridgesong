import { describe, expect, it } from 'vitest';
import { createHandoff } from '../../src/core';

describe('a note left for the next screen', () => {
  it('is read once, and a later note takes the place of one never read', () => {
    const note = createHandoff<string>();
    expect(note.take()).toBeNull();
    note.leave('a');
    note.leave('b');
    expect(note.take()).toBe('b');
    expect(note.take()).toBeNull();
  });
});
