import { describe, expect, it } from 'vitest';
import { contentPolicy, headersFile } from '../../tools/headers';

const STRICT = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
const config = { apiKey: 'a-key', projectId: 'a-project', authDomain: 'a-project.firebaseapp.com' };
/** A policy as its directives, each a list of what it allows. */
const parts = (policy: string) => Object.fromEntries(policy.split('; ').map((directive) => [directive.split(' ')[0], directive.split(' ').slice(1)]));

describe("the site's content policy", () => {
  it('lets a build with no Firebase config ask only the site itself, word for word what the site has always sent', () => {
    expect(contentPolicy(null)).toBe(STRICT);
    expect(headersFile(null)).toBe(`/*\n  Content-Security-Policy: ${STRICT}\n`);
  });

  it('adds for a build with a config only what signing in and saving ask, each by its full address', () => {
    const [strict, wide] = [parts(STRICT), parts(contentPolicy(config))];
    expect(wide['script-src']).toEqual(["'self'", 'https://apis.google.com']);
    expect(wide['connect-src']).toEqual(["'self'", 'https://identitytoolkit.googleapis.com', 'https://securetoken.googleapis.com', 'https://firestore.googleapis.com']);
    expect(wide['frame-src']).toEqual(['https://a-project.firebaseapp.com']);
    // Every other directive is the strict one's.
    for (const [name, allowed] of Object.entries(strict)) if (name !== 'script-src' && name !== 'connect-src') expect(wide[name], name).toEqual(allowed);
    expect(Object.keys(wide).sort()).toEqual([...Object.keys(strict), 'frame-src'].sort());
    // Scripts never run inline or from text, and no address is a pattern.
    expect(wide['script-src']?.join(' ')).not.toMatch(/unsafe|\*/);
    expect(contentPolicy(config)).not.toContain('*');
  });

  it('allows no frame when the config names no sign-in domain, or one that is not a plain host name', () => {
    for (const authDomain of [undefined, '', 'a b', "x'; script-src *", 'https://x.example', 'x.example/path', 'x.example;']) {
      const policy = contentPolicy({ apiKey: 'a-key', projectId: 'a-project', ...(authDomain === undefined ? {} : { authDomain }) });
      expect(policy.includes('frame-src'), String(authDomain)).toBe(false);
      expect(policy.split('; ')).toHaveLength(11);
    }
  });
});
