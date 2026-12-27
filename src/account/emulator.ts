/**
 * The server's side of an account on Firebase's emulators, for a build that is not
 * production: the same code as the real one, with a made-up way in. The Auth emulator takes
 * an Apple sign-in whose token is plain JSON, and gives the same account to the same `sub`
 * each time, so two browsers that name one learner are one account.
 */
import { connectAuthEmulator, OAuthProvider, reauthenticateWithCredential, signInWithCredential } from 'firebase/auth';
import { connectFirestoreEmulator } from 'firebase/firestore/lite';
import type { Server } from './server';
import { firebaseServer } from './firebase';
import type { FirebaseOptions, Way } from './firebase';

/** The project the emulators run as. A name that starts with `demo-` never reaches a real project. */
export const EMULATOR_PROJECT = 'demo-ridgesong';
export const AUTH_EMULATOR = 'http://127.0.0.1:9099';
export const FIRESTORE_EMULATOR = { host: '127.0.0.1', port: 8085 } as const;

/** An Apple sign-in for the learner named `name`, as the Auth emulator takes one. */
const credential = (name: string) => new OAuthProvider('apple.com').credential({ idToken: JSON.stringify({ sub: name }) });

/** Signs in as whoever `who` names, with no sheet to show. */
export const emulatorWay = (who: () => string): Way => ({
  signIn: (auth) => signInWithCredential(auth, credential(who())),
  again: (user) => reauthenticateWithCredential(user, credential(who())),
});

const connect: NonNullable<FirebaseOptions['connect']> = (auth, db) => {
  connectAuthEmulator(auth, AUTH_EMULATOR, { disableWarnings: true });
  connectFirestoreEmulator(db, FIRESTORE_EMULATOR.host, FIRESTORE_EMULATOR.port);
};

export function emulatorServer(who: () => string, name?: string): Promise<Server> {
  return firebaseServer({ config: { apiKey: 'demo', projectId: EMULATOR_PROJECT }, way: emulatorWay(who), connect, ...(name ? { name } : {}) });
}

/**
 * The site's own way in on the emulators: the window `apple.ts` opens, with a page of the
 * Auth emulator's standing in for Apple's. It is how `npm run check:accounts` drives the
 * real sign-in code in a browser. The sign-in domain is made up, and nothing asks it for anything.
 */
export async function emulatorWindowServer(): Promise<Server> {
  const { appleWay } = await import('./apple');
  return firebaseServer({ config: { apiKey: 'demo', projectId: EMULATOR_PROJECT, authDomain: `${EMULATOR_PROJECT}.firebaseapp.com` }, way: appleWay(), connect });
}
