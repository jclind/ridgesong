/**
 * Sign in with Apple on the site, in the window Firebase opens for it. A build loads this
 * file only when it has a Firebase config, and then only once a learner signs in or has
 * before. The app has its own way, in `apple-app.ts`, and loads none of this.
 *
 * Apple is asked for nothing: no name and no email. The account is the ID Apple gives this
 * app for the learner, and that is all the server keeps of them.
 */
import { browserPopupRedirectResolver, OAuthProvider, reauthenticateWithPopup, revokeAccessToken, signInWithPopup } from 'firebase/auth';
import { AccountError } from '../core/account';
import type { FirebaseConfig } from './config';
import { firebaseServer } from './firebase';
import type { Way } from './firebase';
import type { Server } from './server';

/** Apple, with nothing added to what it is asked for. */
const apple = () => new OAuthProvider('apple.com');

/** The site's way in. Each server has its own, since it holds what the last sign-in before a delete handed back. */
export function appleWay(): Way {
  /** Apple's token from the sign-in a delete asked for, and whose it is. It is what tells Apple the site's access is over. */
  let held: { readonly account: string; readonly token: string } | undefined;
  /** Goes up with each sign-in a delete asks for, so one that was given up on and ends late keeps nothing. */
  let asked = 0;
  return {
    asks: true,
    // The window's code is handed to Firebase as it starts, so it is ready before the tap. Safari opens a window only from a tap that waited for nothing.
    // In Safari and on a phone Firebase then loads Google's script and the sign-in domain's frame at once, before any tap.
    popup: browserPopupRedirectResolver,
    signIn: (auth) => signInWithPopup(auth, apple()),
    again: async (user) => {
      const mine = ++asked;
      held = undefined;
      const token = OAuthProvider.credentialFromResult(await reauthenticateWithPopup(user, apple()))?.accessToken;
      if (mine === asked && token) held = { account: user.uid, token };
    },
    revoke: async (auth) => {
      const mine = held;
      // Used once, whether or not it goes through: the next try signs in again first.
      held = undefined;
      // With no token of this learner's there is nothing to tell Apple with, and the account stays until there is.
      if (!mine || auth.currentUser?.uid !== mine.account) throw new AccountError('failed');
      await revokeAccessToken(auth, mine.token);
    },
  };
}

/** The server's side of an account for the site: Firebase, with Apple's window as the way in. */
export const appleServer = (config: FirebaseConfig): Promise<Server> => firebaseServer({ config, way: appleWay() });
