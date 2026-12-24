/**
 * A learner's account, as a screen sees it. Signing in is what starts sync, and nothing is
 * sent anywhere before it. CONTRACTS.md, "Accounts", has the rules.
 */

/**
 * How sync stands for the account signed in.
 * - `starting`: the first pull and push of this visit are still under way.
 * - `ok`: the last sync went through.
 * - `offline`: the server didn't answer. The next try may work.
 * - `trouble`: the server said no to something, or the device couldn't save. The next sync tries again.
 * - `asking`: this device's progress belongs to another account, and nothing syncs until the learner says it may join this one.
 */
export type AccountSync = 'starting' | 'ok' | 'offline' | 'trouble' | 'asking';

export type AccountState =
  /** This build has no accounts. A screen draws nothing about them. */
  | { readonly status: 'unavailable' }
  | { readonly status: 'signed-out' }
  | { readonly status: 'signing-in' }
  | { readonly status: 'signed-in'; readonly id: string; readonly sync: AccountSync };

/** Why a sign-in or a delete didn't go through. `cancelled` is the learner closing the sheet: nothing is wrong. */
export type AccountFailure = 'cancelled' | 'offline' | 'failed';

/** What a sign-in or a delete came to. */
export type AccountResult = { readonly ok: true } | { readonly ok: false; readonly why: AccountFailure };

/** Thrown by whatever keeps accounts, so the three failures can be told apart. */
export class AccountError extends Error {
  constructor(readonly why: AccountFailure, cause?: unknown) {
    super(`Account ${why}`, { cause });
  }
}

/**
 * The account on this device. In a build with no accounts the state is `unavailable` and
 * every method does nothing. Progress on the device is never touched by any of these: the
 * store is the only writer of it, and sync only adds to it.
 */
export interface Account {
  /** What is known now. */
  state(): AccountState;
  /**
   * Loads what signing in needs, so the tap that signs in waits for nothing. A browser opens a
   * sign-in window only from a tap that waited for nothing. The page that offers the button calls this when it opens.
   */
  prepare(): void;
  /** Shows the way in. Call it from a tap. Sync starts once the learner is in. Never rejects. */
  signIn(): Promise<AccountResult>;
  /** Stops sync and signs out. Progress stays on this device and in the account. Never rejects. */
  signOut(): Promise<void>;
  /** The learner's yes to `asking`: this device's progress joins the account signed in, and sync starts. A no is `signOut`. Never rejects. */
  join(): Promise<void>;
  /**
   * Deletes the account and its events on the server, after the learner has proved once more
   * who they are. Progress stays on this device. Call it from a tap. Never rejects.
   */
  remove(): Promise<AccountResult>;
  /** Calls `changed` after the state changes. Returns a function that stops it. */
  subscribe(changed: () => void): () => void;
}
