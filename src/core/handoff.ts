/**
 * A note one screen leaves for the next, such as "this lesson was just finished". It is
 * read once and lives in memory, so a reload forgets it. That is how a screen that plays a
 * sequence on arriving knows not to play it again when it is reloaded or come back to.
 */
export interface Handoff<Note> {
  /** Leaves a note, in place of any that was never read. */
  leave(note: Note): void;
  /** Reads the note and takes it away. `null` when there is none. */
  take(): Note | null;
}

export function createHandoff<Note>(): Handoff<Note> {
  let held: Note | null = null;
  return {
    leave(note) {
      held = note;
    },
    take() {
      const note = held;
      held = null;
      return note;
    },
  };
}
