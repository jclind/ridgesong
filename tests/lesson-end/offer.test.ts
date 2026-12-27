import { describe, expect, it } from 'vitest';
import { keepMarkup, offerMarkup, wonCardWith } from '../../src/lesson-end/offer';

describe('the offer of an account after a lesson', () => {
  const card = '<div class="card99">a card</div>';

  it('shows what there is to lose, the one thing to do, the button, and Not now', () => {
    const page = offerMarkup(card, { cards: 1 });
    expect(page).toContain(`${card}<h1>Don't lose your card</h1><p>Create an account to keep it.</p>`);
    expect(page).toContain('<button type="button" class="apple99" id="apple"><span class="logo99" aria-hidden="true">&#xF8FF;</span>Continue with Apple</button><button type="button" class="plain99" id="notnow">Not now</button>');
    expect(page).not.toContain('said79');
  });

  it('takes no second tap on the button while a sign-in is under way, keeps Not now in reach all the while, and says what went wrong under them after', () => {
    expect(offerMarkup(card, { cards: 2 }, true)).toContain('id="apple" disabled>Signing in</button><button type="button" class="plain99" id="notnow">Not now</button>');
    expect(offerMarkup(card, { cards: 2 }, false, "Signing in didn't work. Try again.")).toContain(`<p class="said79 bad" id="said">Signing in didn't work. Try again.</p>`);
  });

  it("is one row over the stats page's Continue after any other lesson, in the learner's own numbers, and a link to the page", () => {
    expect(keepMarkup({ lessons: 3, streak: 3 }, 'phone', '#/lesson-end?page=offer&run=r')).toMatch(/^<a class="keep99" id="keep" href="#\/lesson-end\?page=offer&amp;run=r"><span><b>Create an account to save your streak<\/b><small>3 lessons and a 3 day streak are saved only on this iPhone\.<\/small><\/span><svg class="go79"/);
    // No Apple button of its own: it would sit right over the app's own Continue.
    expect(keepMarkup({ lessons: 3, streak: 3 }, 'browser', '#/x')).not.toContain('apple');
  });
});

describe('the run that won a card', () => {
  const end = (id: string, kind: 'lesson' | 'checkpoint', result: 'completed' | 'passed' | 'failed', section = '1') => ({ type: 'end', run: { kind, id, section, lesson: 'x' }, result }) as unknown as Parameters<typeof wonCardWith>[0][number];

  it("is its checkpoint's first pass, and no pass after it", () => {
    const events = [end('a', 'lesson', 'completed'), end('b', 'checkpoint', 'failed'), end('c', 'checkpoint', 'passed'), end('d', 'checkpoint', 'passed')];
    expect(wonCardWith(events, '1', 'c')).toBe(true);
    // Passed again, it wins nothing, and its stats offer an account as any other lesson's do.
    expect(wonCardWith(events, '1', 'd')).toBe(false);
    expect(wonCardWith(events, '1', 'b')).toBe(false);
    expect(wonCardWith(events, '2', 'c')).toBe(false);
  });
});
