/**
 * Sign in with Apple in the iOS app, on the system's own sheet. The app's `RidgeApple`
 * plugin shows the sheet and hands back what Apple gave, and this file signs in to Firebase
 * with it. It imports none of Firebase's code for the site's sign-in window and hands Auth
 * none, so in the app none of that code runs and nothing asks Google for its script.
 *
 * The sheet asks Apple for nothing: no name and no email.
 */
import { OAuthProvider, reauthenticateWithCredential, signInWithCredential } from 'firebase/auth';
import type { Auth } from 'firebase/auth';
import { AccountError } from '../core/account';
import type { FirebaseConfig } from './config';
import { firebaseServer } from './firebase';
import type { Way } from './firebase';
import type { Server } from './server';

/** What the sheet hands back. */
export interface AppleProof {
  /** Apple's word on who signed in, made for this one sheet. */
  readonly identityToken: string;
  /** The nonce the token was made for. Firebase checks the token against it. */
  readonly nonce: string;
  /** Good once, for five minutes: what Firebase trades with Apple to end the app's access when an account is deleted. */
  readonly authorizationCode: string;
}

/** Shows the sheet. Rejects with an `AccountError`, `cancelled` when the learner closed it. */
export type AppleSheet = () => Promise<AppleProof>;

/** How long the request that ends Apple's access may take. Past it the request is given up on, and the delete with it. */
export const REVOKE_LIMIT = 20_000;

/** Sends a request, as `fetch` does. */
export type Send = (url: string, init: RequestInit) => Promise<{ readonly ok: boolean; readonly status: number; text(): Promise<string> }>;

const credential = ({ identityToken, nonce }: AppleProof) => new OAuthProvider('apple.com').credential({ idToken: identityToken, rawNonce: nonce });

/** Who a token of Apple's was made for: the app's bundle ID. Empty when the token can't be read. */
export function madeFor(identityToken: string): string {
  try {
    const part = identityToken.split('.')[1] ?? '';
    const text = atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '='));
    const claims: unknown = JSON.parse(text);
    const aud: unknown = typeof claims === 'object' && claims !== null && 'aud' in claims ? claims.aud : '';
    return typeof aud === 'string' ? aud : '';
  } catch {
    return '';
  }
}

/**
 * Has Firebase tell Apple the app's access is over, from an authorization code. Firebase's
 * web SDK does this only from a token the site's window gives, so this is the request its
 * iOS SDK makes, written out: Identity Platform's `accounts:revokeToken`, which trades the
 * code for a token with Apple and revokes that. It carries nothing secret. The key is the
 * web config's, the ID token is the learner's own session, and the code is theirs.
 */
export async function revokeByCode(auth: Auth, proof: AppleProof, send: Send): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new AccountError('failed');
  let idToken: string;
  try {
    idToken = await user.getIdToken();
  } catch (error) {
    throw new AccountError(typeof error === 'object' && error !== null && 'code' in error && error.code === 'auth/network-request-failed' ? 'offline' : 'failed', error);
  }
  const app = madeFor(proof.identityToken);
  // On the emulators the request goes to them, as every request of Firebase's own does, and never to Google with a made-up key.
  const emulator = auth.emulatorConfig;
  const base = emulator ? `${emulator.protocol}://${emulator.host}${emulator.port === null ? '' : `:${emulator.port}`}/${auth.config.apiHost}` : `https://${auth.config.apiHost}`;
  let answer: Awaited<ReturnType<Send>>;
  // A request that never gets an answer would hold the delete, and the lock it holds, for good. So it is given up on, as every request to the server is.
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      stop.abort();
      reject(new AccountError('offline'));
    }, REVOKE_LIMIT);
  });
  try {
    answer = await Promise.race([
      send(`${base}/v2/accounts:revokeToken?key=${encodeURIComponent(auth.config.apiKey)}`, {
        method: 'POST',
        // Firebase's iOS SDK names the app on every request, and the code was made for the app.
        headers: { 'Content-Type': 'application/json', ...(app ? { 'X-Ios-Bundle-Identifier': app } : {}) },
        body: JSON.stringify({ providerId: 'apple.com', tokenType: 'CODE', token: proof.authorizationCode, idToken }),
        signal: stop.signal,
      }),
      late,
    ]);
  } catch (error) {
    // `fetch` rejects only when the request never got an answer.
    throw error instanceof AccountError ? error : new AccountError('offline', error);
  } finally {
    clearTimeout(timer);
  }
  if (answer.ok) return;
  // Only the server's own word for what went wrong, so nothing that was sent can come back into the log.
  let why = '';
  try {
    const said: unknown = JSON.parse(await answer.text());
    const message: unknown = typeof said === 'object' && said !== null && 'error' in said && typeof said.error === 'object' && said.error !== null && 'message' in said.error ? said.error.message : '';
    if (typeof message === 'string' && /^[A-Z0-9_ :.-]{1,80}$/.test(message)) why = message;
  } catch {
    // An answer that is no JSON says nothing worth keeping.
  }
  console.warn(`ridgesong: Apple's access was not ended (${answer.status}) ${why}`);
  throw new AccountError('failed');
}

/** The app's way in. `sheet` is the plugin's, handed in by the entry. */
export function appWay(sheet: AppleSheet, send: Send = (url, init) => fetch(url, init)): Way {
  /** What the sign-in a delete asked for handed back, and whose it is. Its code is fresh, and Apple takes a code once. */
  let held: { readonly account: string; readonly proof: AppleProof } | undefined;
  /** Goes up with each sign-in a delete asks for, so one that was given up on and ends late keeps nothing. */
  let asked = 0;
  return {
    asks: true,
    signIn: async (auth) => signInWithCredential(auth, credential(await sheet())),
    again: async (user) => {
      const mine = ++asked;
      held = undefined;
      const proof = await sheet();
      await reauthenticateWithCredential(user, credential(proof));
      if (mine === asked) held = { account: user.uid, proof };
    },
    revoke: async (auth) => {
      const mine = held;
      // Used once, whether or not it goes through: the next try shows the sheet again first.
      held = undefined;
      // With no code of this learner's there is nothing to tell Apple with, and the account stays until there is.
      if (!mine || auth.currentUser?.uid !== mine.account) throw new AccountError('failed');
      await revokeByCode(auth, mine.proof, send);
    },
  };
}

/** The server's side of an account for the app: Firebase, with the system's sheet as the way in. */
export const appServer = (config: FirebaseConfig, sheet: AppleSheet): Promise<Server> => firebaseServer({ config, way: appWay(sheet) });
