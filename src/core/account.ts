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
 * - `leaving`: the account is marked as being deleted, and a delete of it didn't finish. Nothing syncs, and the account
 *   can only be finished deleting, with `remove`.
 */
export type AccountSync = 'starting' | 'ok' | 'offline' | 'trouble' | 'asking' | 'leaving';

/**
 * A save to the account that has gone wrong for days: the server said no (`refused`) or the
 * save failed (`failed`) on `days` days in a row that the app was opened, with nothing
 * getting through between. One failure is not this, and neither is being offline.
 */
export interface Lasting {
  readonly kind: 'refused' | 'failed';
  readonly days: number;
}

export type AccountState =
  /** This build has no accounts. A screen draws nothing about them. */
  | { readonly status: 'unavailable' }
  /** `undeleted` is there after a delete that didn't finish and left nobody signed in: the account was not known to be gone. It goes at the next sign-in. */
  | { readonly status: 'signed-out'; readonly undeleted?: true }
  | { readonly status: 'signing-in' }
  /** `lasting` is there only while a failure has lasted. It is the one sync problem a learner is shown. */
  | { readonly status: 'signed-in'; readonly id: string; readonly sync: AccountSync; readonly lasting?: Lasting };

/** Why an account action didn't go through. `cancelled` is the learner closing the sheet: nothing is wrong. */
export type AccountFailure = 'cancelled' | 'offline' | 'failed';

/** What an account action came to. `erased` confirms this tab's commit, even if new progress arrived afterward. */
export type AccountResult = { readonly ok: true; readonly erased?: true } | { readonly ok: false; readonly why: AccountFailure };

/** Thrown by whatever keeps accounts, so the three failures can be told apart. */
export class AccountError extends Error {
  constructor(readonly why: AccountFailure, cause?: unknown) {
    super(`Account ${why}`, { cause });
  }
}

/**
 * The account on this device. In a build with no accounts the state is `unavailable` and
 * every method does nothing. Settings sign-out asks the store to erase saved progress only after the account holds it.
 */
export interface Account {
  /**
   * True when deleting will show the way in once more first, so the page that asks can say
   * so. False while that is not known: the server's side loads when a learner signs in or
   * has before, and `prepare` loads it.
   */
  asksAgain(): boolean;
  /** What is known now. */
  state(): AccountState;
  /**
   * Loads what signing in needs, so the tap that signs in waits for nothing. A browser opens a
   * sign-in window only from a tap that waited for nothing. The page that offers the button calls this when it opens.
   */
  prepare(): void;
  /** Shows the way in. Call it from a tap. Sync starts once the learner is in. Never rejects. */
  signIn(): Promise<AccountResult>;
  /** Ends the session and keeps progress on the device. Never rejects. */
  signOut(): Promise<void>;
  /** Settings saves everything to the account, erases the device, and ends the session. Unjoined progress stays. Never rejects. */
  signOutAndErase(): Promise<AccountResult>;
  /** The learner's yes to `asking`: this device's progress joins the account signed in, and sync starts. A no is `signOut`. Never rejects. */
  join(): Promise<void>;
  /**
   * Deletes the account and its events on the server, after the learner has proved once more
   * who they are. Progress stays on this device. Call it from a tap. Never rejects. Deleting is
   * one way from the moment the account is marked on the server: one that fails after that
   * leaves the account `leaving`, and calling this again finishes it.
   */
  remove(): Promise<AccountResult>;
  /** Calls `changed` after the state or `asksAgain()` changes. Returns a function that stops it. */
  subscribe(changed: () => void): () => void;
}
