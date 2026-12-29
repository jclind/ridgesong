/**
 * What the app says to a learner about an account: the push to make one, with their own
 * numbers in it, the question a second account is asked, what signing out and deleting
 * leave, and the one line for a save that keeps going wrong. Every screen that says any of
 * it takes the words from here, so they say it the same way.
 *
 * Nothing here says "sync". A learner saves progress to an account, or has it only on the
 * device in their hand.
 */
import type { AccountFailure, AccountState, Lasting } from '../core/account';
import { aStreak, count } from './saved';
import type { Saved } from './saved';

/** What the delete page says when Apple will show the way in once more. */
export const ASKS_AGAIN = 'Apple will ask you to sign in once more first.';

/** Where progress is kept: a browser's storage, or the app on an iPhone. The app runs on no other device. */
export type Place = 'browser' | 'phone';

const NAMES: Readonly<Record<Place, { readonly it: string; readonly on: string; readonly its: string }>> = {
  browser: { it: 'this browser', on: 'in this browser', its: "This browser's" },
  phone: { it: 'this iPhone', on: 'on this iPhone', its: "This iPhone's" },
};
/** `this browser`, or `this iPhone`. */
export const placeName = (place: Place): string => NAMES[place].it;
/** `in this browser`, or `on this iPhone`. */
export const placeOn = (place: Place): string => NAMES[place].on;

type Counted = Pick<Saved, 'lessons' | 'streak'>;

/** The heading over the push. With no streak there is none to save, so it names progress. */
export const pushHead = ({ streak }: Counted): string => (streak > 0 ? 'Create an account to save your streak' : 'Create an account to save your progress');

/** What the learner has that an account would keep, counted, and where it is now. The row after a lesson says this, since nothing else on that page shows the numbers. */
export function countedLine({ lessons, streak }: Counted, place: Place): string {
  const { on } = NAMES[place];
  if (lessons > 0 && streak > 0) return `${count(lessons, 'lesson')} and ${aStreak(streak)} are saved only ${on}.`;
  if (lessons > 0) return `${count(lessons, 'lesson')} ${lessons === 1 ? 'is' : 'are'} saved only ${on}.`;
  if (streak > 0) return `${aStreak(streak).replace(/^a/, 'A')} is saved only ${on}.`;
  return onlyLine(place);
}

/** Where the learner's progress is while they have no account, in one line. The You page says this under the heading, since its blocks already show the numbers. */
export const onlyLine = (place: Place): string => `Your progress is saved only ${NAMES[place].on}.`;

/**
 * The page after a card, or after a tap on the stats page's push: what there is to lose, and
 * the one thing to do. The page draws one card, the newest, so it speaks of that one however
 * many there are. With no card it draws the section the learner is in, and speaks of progress.
 */
export function offerWords({ cards }: Pick<Saved, 'cards'>): { readonly head: string; readonly line: string } {
  return { head: cards > 0 ? "Don't lose your card" : "Don't lose your progress", line: 'Create an account to keep it.' };
}

/** True while a signed-out learner is offered an account. A build with no accounts offers none. */
export const offersAccount = (state: AccountState): boolean => state.status === 'signed-out' || state.status === 'signing-in';

/** The question a second account is asked before it takes what the device holds. */
export const askTitle = (place: Place): string => `Add ${NAMES[place].it}'s progress?`;
export function askLine({ lessons, streak }: Counted, place: Place): string {
  const { its } = NAMES[place];
  const tail = "into the account you just signed in to. That can't be undone.";
  if (lessons > 0 && streak > 0) return `${its} ${count(lessons, 'lesson')} and ${streak} day streak were saved to another account. Adding them copies them ${tail}`;
  return `${its} progress was saved to another account. Adding it copies it ${tail}`;
}
export const ASK_YES = 'Add it to this account';
export const ASK_NO = 'Sign out';

export const signOutLine = (place: Place): string => `Your progress is saved to your account. ${place === 'phone' ? 'This iPhone' : 'This browser'} goes back to the start, and signing in brings your progress back.`;
export const SIGNED_OUT = 'Signed out. Your progress is saved to your account.';
export const DANGER_ZONE = 'Danger zone';
export const START_OVER = 'Start over';
export const START_OVER_TITLE = 'Start over?';
export const CANCEL = 'Cancel';
export const ERASED = 'Progress erased.';
export const startOverLine = (place: Place): string => `This erases everything saved ${placeOn(place)}: your lessons, streak, cards, and name. This can't be undone.`;
export const signOutSaid = (why: AccountFailure): string => `Couldn't sign out. Your latest progress isn't saved to your account yet. Try again ${why === 'offline' ? "when you're online" : 'in a moment'}.`;
export const ERASE_FAILED = "Couldn't erase your progress. Try again.";
export const removeLine = (place: Place): string =>
  `This deletes your account and the progress saved to it. Progress ${NAMES[place].on} stays. Your other devices are signed out and keep what's on them. This can't be undone.`;
/** What a learner sees at the end of the Sign out row, and under You's blocks. */
export const SIGNED_IN = 'Signed in with Apple';

/** A save that keeps going wrong, in one line. */
export const problemLine = (place: Place): string => `New progress isn't being saved to your account. For now it's only ${NAMES[place].on}.`;
/** The code a report carries, so whoever reads it knows how the save went wrong and for how long: `R3` is refused on three days, `F3` failed. */
export const problemCode = ({ kind, days }: Lasting): string => `${kind === 'refused' ? 'R' : 'F'}${days}`;
/** A message to `contact` with the code and the build in its subject. */
export const reportHref = (contact: string, lasting: Lasting, build: string): string => `mailto:${contact}?subject=${encodeURIComponent(`Ridgesong ${problemCode(lasting)}-${build}`)}`;

/** What a page says after a sign-in that didn't go through. Closing the sheet says nothing. */
export function signInSaid(why: AccountFailure): string | null {
  if (why === 'cancelled') return null;
  return why === 'offline' ? "Couldn't reach the server. Check your connection, then try again." : "Signing in didn't work. Try again.";
}

/** What a page says after a delete that didn't go through. Backing out of signing in again says nothing. */
export function removeSaid(why: AccountFailure): string | null {
  if (why === 'cancelled') return null;
  return why === 'offline' ? "Couldn't delete your account. Check your connection, then try again." : "Couldn't delete your account. Try again.";
}
/** What You says of an account that is marked as being deleted, whose delete didn't finish, and the one thing to do about it. */
export const LEAVING = "Deleting your account didn't finish.";
export const LEAVING_FINISH = 'Finish deleting';
/** What You says by the button that signs in, after a delete that didn't finish and left nobody signed in. */
export const UNDELETED = "Your account wasn't deleted. Sign in to finish deleting it.";
