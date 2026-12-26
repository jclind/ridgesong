import type { Auth } from 'firebase/auth';
import { describe, expect, it } from 'vitest';
import { madeFor, revokeByCode } from '../../src/account/apple-app';
import type { AppleProof, Send } from '../../src/account/apple-app';
import { AccountError } from '../../src/core/account';

/** A token shaped like Apple's: three parts, the middle one its claims. */
const token = (claims: Record<string, unknown>) => `${btoa('{"alg":"RS256"}')}.${btoa(JSON.stringify(claims)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}.signature`;
const proof: AppleProof = { identityToken: token({ iss: 'https://appleid.apple.com', aud: 'com.jesselind.ridgesong', sub: '000123.abc' }), nonce: 'raw-nonce', authorizationCode: 'the-code' };

/** Firebase Auth as the request reads it: who is signed in, and the config's key and host. */
const auth = (signedIn: boolean | 'offline' = true, emulator = false) =>
  ({
    currentUser: signedIn === false ? null : { getIdToken: () => (signedIn === 'offline' ? Promise.reject(Object.assign(new Error('no network'), { code: 'auth/network-request-failed' })) : Promise.resolve('firebase-id-token')) },
    config: { apiHost: 'identitytoolkit.googleapis.com', apiKey: 'a key&more' },
    emulatorConfig: emulator ? { protocol: 'http', host: '127.0.0.1', port: 9099, options: { disableWarnings: true } } : null,
  }) as unknown as Auth;

function sender(answer: { ok: boolean; status: number; body?: string } | 'offline' = { ok: true, status: 200 }) {
  const sent: { url: string; init: RequestInit }[] = [];
  const send: Send = (url, init) => {
    sent.push({ url, init });
    if (answer === 'offline') return Promise.reject(new TypeError('Load failed'));
    return Promise.resolve({ ok: answer.ok, status: answer.status, text: () => Promise.resolve(answer.body ?? '') });
  };
  return { sent, send };
}

describe("who Apple's token was made for", () => {
  it("is the token's audience, which is the app's bundle ID", () => {
    expect(madeFor(proof.identityToken)).toBe('com.jesselind.ridgesong');
  });

  it('is empty for a token that has none or can not be read', () => {
    for (const text of ['', 'not a token', 'a.b.c', token({ sub: 'x' }), token({ aud: ['one', 'two'] }), '{"sub":"alice"}']) expect(madeFor(text), text).toBe('');
  });
});

describe("ending Apple's access from an authorization code", () => {
  it("is one request to Identity Platform: the code, as a code, with the learner's own session", async () => {
    const { sent, send } = sender();
    await revokeByCode(auth(), proof, send);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toBe('https://identitytoolkit.googleapis.com/v2/accounts:revokeToken?key=a%20key%26more');
    expect(sent[0]?.init.method).toBe('POST');
    expect(sent[0]?.init.headers).toEqual({ 'Content-Type': 'application/json', 'X-Ios-Bundle-Identifier': 'com.jesselind.ridgesong' });
    expect(JSON.parse(String(sent[0]?.init.body))).toEqual({ providerId: 'apple.com', tokenType: 'CODE', token: 'the-code', idToken: 'firebase-id-token' });
  });

  it("goes to the Auth emulator when Auth is on it, and never to Google's own address", async () => {
    const { sent, send } = sender();
    await revokeByCode(auth(true, true), proof, send);
    expect(sent[0]?.url).toBe('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v2/accounts:revokeToken?key=a%20key%26more');
  });

  it('names no app when the token names none', async () => {
    const { sent, send } = sender();
    await revokeByCode(auth(), { ...proof, identityToken: 'unreadable' }, send);
    expect(sent[0]?.init.headers).toEqual({ 'Content-Type': 'application/json' });
  });

  it('is offline when the request gets no answer, and failed when the answer is no', async () => {
    await expect(revokeByCode(auth(), proof, sender('offline').send)).rejects.toMatchObject({ why: 'offline' });
    await expect(revokeByCode(auth(), proof, sender({ ok: false, status: 400, body: '{"error":{"message":"INVALID_IDP_RESPONSE"}}' }).send)).rejects.toMatchObject({ why: 'failed' });
    await expect(revokeByCode(auth('offline'), proof, sender().send)).rejects.toMatchObject({ why: 'offline' });
  });

  it('asks nothing when nobody is signed in', async () => {
    const { sent, send } = sender();
    await expect(revokeByCode(auth(false), proof, send)).rejects.toBeInstanceOf(AccountError);
    expect(sent).toEqual([]);
  });
});
