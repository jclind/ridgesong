import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { APPLE, APPLE_LOGO_MARK, appleButton, showsAppleLogo } from '../../src/offer/apple';
import { CANCEL, DANGER_ZONE, ERASED, SIGNED_OUT, START_OVER, START_OVER_TITLE, startOverLine, signOutSaid, ASK_NO, ASK_YES, LEAVING, LEAVING_FINISH, SIGNED_IN, UNDELETED, askLine, askTitle, countedLine, offerWords, offersAccount, onlyLine, placeName, placeOn, problemCode, problemLine, pushHead, removeLine, removeSaid, reportHref, signInSaid, signOutLine } from '../../src/offer/words';

describe('the push to make an account', () => {
  it('says where progress is in one line on the You page, whose blocks already show the numbers', () => {
    expect(onlyLine('phone')).toBe('Your progress is saved only on this iPhone.');
    expect(onlyLine('browser')).toBe('Your progress is saved only in this browser.');
  });

  it("counts the learner's own lessons and streak after a lesson, and says where they are", () => {
    expect(countedLine({ lessons: 11, streak: 12 }, 'phone')).toBe('11 lessons and a 12 day streak are saved only on this iPhone.');
    expect(countedLine({ lessons: 11, streak: 12 }, 'browser')).toBe('11 lessons and a 12 day streak are saved only in this browser.');
  });

  it('says an 8, an 11, and an 18 day streak, as they are said aloud', () => {
    for (const [days, said] of [[8, 'an 8'], [11, 'an 11'], [18, 'an 18'], [80, 'an 80'], [800, 'an 800'], [1, 'a 1'], [10, 'a 10'], [12, 'a 12'], [81, 'an 81'], [110, 'a 110'], [118, 'a 118'], [180, 'a 180']] as const) {
      expect(countedLine({ lessons: 3, streak: days }, 'phone'), String(days)).toBe(`3 lessons and ${said} day streak are saved only on this iPhone.`);
    }
    expect(countedLine({ lessons: 0, streak: 8 }, 'browser')).toBe('An 8 day streak is saved only in this browser.');
  });

  it('counts one lesson and a one day streak in the singular', () => {
    expect(countedLine({ lessons: 1, streak: 1 }, 'phone')).toBe('1 lesson and a 1 day streak are saved only on this iPhone.');
    expect(countedLine({ lessons: 1, streak: 0 }, 'phone')).toBe('1 lesson is saved only on this iPhone.');
  });

  it('counts only what there is: no streak, no lesson, or neither', () => {
    expect(countedLine({ lessons: 4, streak: 0 }, 'browser')).toBe('4 lessons are saved only in this browser.');
    expect(countedLine({ lessons: 0, streak: 1 }, 'browser')).toBe('A 1 day streak is saved only in this browser.');
    expect(countedLine({ lessons: 0, streak: 0 }, 'phone')).toBe('Your progress is saved only on this iPhone.');
  });

  it('promises to save a streak only when there is one', () => {
    expect(pushHead({ lessons: 3, streak: 2 })).toBe('Create an account to save your streak');
    expect(pushHead({ lessons: 3, streak: 0 })).toBe('Create an account to save your progress');
  });

  it('speaks of the one card the page draws, however many there are, and with none of the progress', () => {
    expect(offerWords({ cards: 1 })).toEqual({ head: "Don't lose your card", line: 'Create an account to keep it.' });
    expect(offerWords({ cards: 2 })).toEqual({ head: "Don't lose your card", line: 'Create an account to keep it.' });
    expect(offerWords({ cards: 0 })).toEqual({ head: "Don't lose your progress", line: 'Create an account to keep it.' });
  });

  it('is offered to a learner who is signed out, and to nobody in a build with no accounts', () => {
    expect(offersAccount({ status: 'signed-out' })).toBe(true);
    expect(offersAccount({ status: 'signing-in' })).toBe(true);
    expect(offersAccount({ status: 'unavailable' })).toBe(false);
    expect(offersAccount({ status: 'signed-in', id: 'a', sync: 'ok' })).toBe(false);
  });

  it('has one button, which says so while a sign-in is under way and takes no tap then', () => {
    expect(appleButton()).toBe(`<button type="button" class="apple99" id="apple"><span class="logo99" aria-hidden="true">&#xF8FF;</span>${APPLE}</button>`);
    expect(APPLE).toBe('Continue with Apple');
    expect(appleButton(true)).toBe('<button type="button" class="apple99" id="apple" disabled>Signing in</button>');
  });
});

describe("Apple's logo on the button", () => {
  it('is drawn in the iOS app always, and on the site on an iPhone, an iPad, or a Mac, in any browser', () => {
    const android = 'Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
    expect(showsAppleLogo({ inApp: true, userAgent: '' })).toBe(true);
    expect(showsAppleLogo({ inApp: true, userAgent: android })).toBe(true);
    for (const userAgent of [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1',
      'Mozilla/5.0 (iPad; CPU OS 27_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Safari/605.1.15',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0',
    ]) expect(showsAppleLogo({ inApp: false, userAgent }), userAgent).toBe(true);
  });

  it('is left out anywhere else, where the character would be an empty box', () => {
    for (const userAgent of [
      'Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
      'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0',
      'Mozilla/5.0 (X11; CrOS x86_64 16000.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
      '',
    ]) expect(showsAppleLogo({ inApp: false, userAgent }), userAgent).toBe(false);
  });

  it('is hidden unless the page is marked, is decoration to a screen reader, and is gone while a sign-in is under way', () => {
    const css = readFileSync('src/screens.css', 'utf8');
    expect(css).toContain('.logo99 { display: none;');
    expect(css).toContain(`html[${APPLE_LOGO_MARK}] .logo99 { display: inline; }`);
    // Nothing else may show it: one rule turns it on.
    expect(css.match(/\.logo99[^{]*\{[^}]*display: inline/g)).toHaveLength(1);
    expect(appleButton()).toContain('<span class="logo99" aria-hidden="true">&#xF8FF;</span>Continue with Apple');
    expect(appleButton(true)).not.toContain('logo99');
    // The entry marks the page, once, by what this part says.
    expect(readFileSync('src/main.ts', 'utf8')).toContain('document.documentElement.toggleAttribute(APPLE_LOGO_MARK, showsAppleLogo({ inApp, userAgent: window.navigator.userAgent }));');
  });
});

describe('what the account pages say', () => {
  it('asks a second account before it takes what the device holds, with the numbers when there are both', () => {
    expect(askTitle('phone')).toBe("Add this iPhone's progress?");
    expect(askTitle('browser')).toBe("Add this browser's progress?");
    expect(askLine({ lessons: 11, streak: 12 }, 'phone')).toBe("This iPhone's 11 lessons and 12 day streak were saved to another account. Adding them copies them into the account you just signed in to. That can't be undone.");
    expect(askLine({ lessons: 0, streak: 0 }, 'browser')).toBe("This browser's progress was saved to another account. Adding it copies it into the account you just signed in to. That can't be undone.");
    expect([ASK_YES, ASK_NO]).toEqual(['Add it to this account', 'Sign out']);
  });

  it('says what signing out leaves, and what deleting takes and leaves', () => {
    expect(signOutLine('phone')).toBe("Your progress is saved to your account. This iPhone goes back to the start, and signing in brings your progress back.");
    expect(removeLine('browser')).toBe("This deletes your account and the progress saved to it. Progress in this browser stays. Your other devices are signed out and keep what's on them. This can't be undone.");
    expect(SIGNED_IN).toBe('Signed in with Apple');
  });

  it('says a save keeps going wrong in one line, and gives a report a code for how and for how long', () => {
    expect(problemLine('phone')).toBe("New progress isn't being saved to your account. For now it's only on this iPhone.");
    expect(problemCode({ kind: 'refused', days: 3 })).toBe('R3');
    expect(problemCode({ kind: 'failed', days: 3 })).toBe('F3');
    expect(reportHref('apps@jesselind.com', { kind: 'refused', days: 3 }, '4c1e9a7')).toBe('mailto:apps@jesselind.com?subject=Ridgesong%20R3-4c1e9a7');
  });

  it('says nothing when the learner closed the sheet, and what to do when the network or the sign-in failed', () => {
    expect(signInSaid('cancelled')).toBeNull();
    expect(signInSaid('offline')).toContain('Check your connection');
    expect(signInSaid('failed')).toBe("Signing in didn't work. Try again.");
    expect(removeSaid('cancelled')).toBeNull();
    expect(removeSaid('offline')).toBe("Couldn't delete your account. Check your connection, then try again.");
    expect(removeSaid('failed')).toBe("Couldn't delete your account. Try again.");
    // A delete that didn't finish is said on You, in one short line each way it can leave the learner.
    expect(LEAVING).toBe("Deleting your account didn't finish.");
    expect(LEAVING_FINISH).toBe('Finish deleting');
    expect(UNDELETED).toBe("Your account wasn't deleted. Sign in to finish deleting it.");
  });

  it('never says sync: a learner saves to an account, or has progress only on the device', () => {
    const said = [
      ...(['phone', 'browser'] as const).flatMap((place) => [placeName(place), placeOn(place), onlyLine(place), countedLine({ lessons: 2, streak: 2 }, place), askTitle(place), askLine({ lessons: 2, streak: 2 }, place), askLine({ lessons: 0, streak: 0 }, place), signOutLine(place), removeLine(place), problemLine(place)]),
      pushHead({ lessons: 1, streak: 1 }),
      pushHead({ lessons: 1, streak: 0 }),
      ...[0, 1, 2].flatMap((cards) => Object.values(offerWords({ cards }))),
      ...(['offline', 'failed'] as const).flatMap((why) => [signInSaid(why), removeSaid(why)]),
      LEAVING,
      LEAVING_FINISH,
      UNDELETED,
      ASK_YES,
      ASK_NO,
      SIGNED_IN,
      APPLE,
    ];
    for (const text of said) expect(text, String(text)).not.toMatch(/sync/i);
  });
});


it('says what each clearing action takes and leaves, with words for both places and both refusal reasons', () => {
  expect(signOutLine('browser')).toBe('Your progress is saved to your account. This browser goes back to the start, and signing in brings your progress back.');
  expect(startOverLine('browser')).toBe("This erases everything saved in this browser: your lessons, streak, cards, and name. This can't be undone.");
  expect(startOverLine('phone')).toBe("This erases everything saved on this iPhone: your lessons, streak, cards, and name. This can't be undone.");
  expect(signOutSaid('offline')).toBe("Couldn't sign out. Your latest progress isn't saved to your account yet. Try again when you're online.");
  expect(signOutSaid('failed')).toBe("Couldn't sign out. Your latest progress isn't saved to your account yet. Try again in a moment.");
  expect([DANGER_ZONE, START_OVER, START_OVER_TITLE, CANCEL, ERASED, SIGNED_OUT]).toEqual(['Danger zone', 'Start over', 'Start over?', 'Cancel', 'Progress erased.', 'Signed out. Your progress is saved to your account.']);
  for (const words of [startOverLine('phone'), startOverLine('browser'), signOutSaid('offline'), signOutSaid('failed'), SIGNED_OUT, ERASED]) expect(words).not.toMatch(/sync/i);
});
