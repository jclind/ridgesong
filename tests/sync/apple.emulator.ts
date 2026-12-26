/**
 * The app's Sign in with Apple against the Auth emulator: the real Firebase code, signing in
 * with what the sheet hands back. The sheet is stood in for, and so is the one request the
 * emulator has no answer to, the one that ends Apple's access. `npm run check:sync` runs this.
 */
import { connectAuthEmulator } from 'firebase/auth';
import { connectFirestoreEmulator } from 'firebase/firestore/lite';
import { beforeEach, describe, expect, it } from 'vitest';
import { appWay } from '../../src/account/apple-app';
import type { AppleProof, Send } from '../../src/account/apple-app';
import { AUTH_EMULATOR, EMULATOR_PROJECT, FIRESTORE_EMULATOR } from '../../src/account/emulator';
import { firebaseServer } from '../../src/account/firebase';
import { AccountError } from '../../src/core/account';

beforeEach(async () => {
  await fetch(`${AUTH_EMULATOR}/emulator/v1/projects/${EMULATOR_PROJECT}/accounts`, { method: 'DELETE' });
});

let devices = 0;
/** An iPhone: the sheet signs in whoever `who` names, with a new nonce and code each time it shows. */
async function phone(who: () => string, answer: { ok: boolean; status: number } = { ok: true, status: 200 }) {
  let shown = 0;
  const sheets: AppleProof[] = [];
  const sent: { url: string; body: Record<string, unknown> }[] = [];
  const next: { fails: AccountError | null } = { fails: null };
  /** What happens while the request that ends Apple's access is on its way. */
  const during: { revoke: (() => Promise<void>) | null } = { revoke: null };
  const sheet = (): Promise<AppleProof> => {
    if (next.fails) return Promise.reject(next.fails);
    shown += 1;
    // The Auth emulator takes an Apple token that is plain JSON, and gives the same account to the same `sub`.
    const proof = { identityToken: JSON.stringify({ sub: who() }), nonce: `nonce-${shown}`, authorizationCode: `code-${shown}` };
    sheets.push(proof);
    return Promise.resolve(proof);
  };
  const send: Send = (url, init) => {
    sent.push({ url, body: JSON.parse(String(init.body)) as Record<string, unknown> });
    return (during.revoke?.() ?? Promise.resolve()).then(() => ({ ...answer, text: () => Promise.resolve('') }));
  };
  const server = await firebaseServer({
    config: { apiKey: 'demo', projectId: EMULATOR_PROJECT },
    way: appWay(sheet, send),
    connect(auth, db) {
      connectAuthEmulator(auth, AUTH_EMULATOR, { disableWarnings: true });
      connectFirestoreEmulator(db, FIRESTORE_EMULATOR.host, FIRESTORE_EMULATOR.port);
    },
    name: `phone-${devices++}`,
  });
  return { server, sheets, sent, next, during, shown: () => shown };
}

describe("the app's Sign in with Apple, on Firebase", () => {
  it('signs in with the token and the nonce the sheet handed back, and gives one learner one account on every phone', async () => {
    const [one, two, other] = [await phone(() => 'alice'), await phone(() => 'alice'), await phone(() => 'bob')];
    const alice = await one.server.identity.signIn();
    expect(alice).toMatch(/\S/);
    expect(one.server.identity.current()).toBe(alice);
    expect(await two.server.identity.signIn()).toBe(alice);
    expect(await other.server.identity.signIn()).not.toBe(alice);
    expect(one.shown()).toBe(1);
    // Signing in asks Apple to end nothing.
    expect(one.sent).toEqual([]);
  });

  it('says a delete will show the sheet once more, and signs nobody in when the learner closes it', async () => {
    const it = await phone(() => 'alice');
    expect(it.server.identity.asks).toBe(true);
    it.next.fails = new AccountError('cancelled');
    const error: unknown = await it.server.identity.signIn().catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(AccountError);
    expect((error as AccountError).why).toBe('cancelled');
    expect(it.server.identity.current()).toBeNull();
  });

  it("deletes the account after the sheet has shown once more, ending Apple's access with that sheet's code", async () => {
    const it = await phone(() => 'alice');
    const alice = await it.server.identity.signIn();
    await it.server.identity.again(alice);
    expect(it.shown()).toBe(2);
    await it.server.identity.remove(alice);
    expect(it.server.identity.current()).toBeNull();
    // One request, to the emulator, with the code of the second sheet and the learner's own session.
    expect(it.sent).toHaveLength(1);
    expect(it.sent[0]?.url).toBe(`${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v2/accounts:revokeToken?key=demo`);
    expect(it.sent[0]?.body).toMatchObject({ providerId: 'apple.com', tokenType: 'CODE', token: 'code-2' });
    expect(String(it.sent[0]?.body['idToken'])).toMatch(/\S{20,}/);
    // The same learner is then somebody new.
    expect(await it.server.identity.signIn()).not.toBe(alice);
  });

  it('deletes nothing until the sheet has shown once more: there is no code to tell Apple with', async () => {
    const it = await phone(() => 'alice');
    const alice = await it.server.identity.signIn();
    await expect(it.server.identity.remove(alice)).rejects.toMatchObject({ why: 'failed' });
    expect(it.sent).toEqual([]);
    expect(it.server.identity.current()).toBe(alice);
    expect(await it.server.identity.confirm()).toBe(true);
  });

  it("leaves the account standing when Apple's access could not be ended, and a second try shows the sheet again", async () => {
    const it = await phone(() => 'alice', { ok: false, status: 400 });
    const alice = await it.server.identity.signIn();
    await it.server.identity.again(alice);
    await expect(it.server.identity.remove(alice)).rejects.toMatchObject({ why: 'failed' });
    expect(await it.server.identity.confirm()).toBe(true);
    // The code was spent on the try, so nothing is sent again without a new sheet.
    await expect(it.server.identity.remove(alice)).rejects.toMatchObject({ why: 'failed' });
    expect(it.sent).toHaveLength(1);
    await it.server.identity.again(alice);
    await expect(it.server.identity.remove(alice)).rejects.toMatchObject({ why: 'failed' });
    expect(it.sent.map(({ body }) => body['token'])).toEqual(['code-2', 'code-3']);
  });

  it('deletes nothing when the learner was signed out from elsewhere while Apple was being told', async () => {
    const it = await phone(() => 'alice');
    const alice = await it.server.identity.signIn();
    await it.server.identity.again(alice);
    // Another tab's sign-out lands while the request is on its way.
    it.during.revoke = () => it.server.identity.signOut();
    await expect(it.server.identity.remove(alice)).rejects.toMatchObject({ why: 'failed' });
    expect(it.sent).toHaveLength(1);
    // The account stands: the same learner signs in to it again.
    it.during.revoke = null;
    expect(await it.server.identity.signIn()).toBe(alice);
  });

  it('will not sign in once more as somebody else', async () => {
    let who = 'alice';
    const it = await phone(() => who);
    const alice = await it.server.identity.signIn();
    who = 'bob';
    await expect(it.server.identity.again(alice)).rejects.toBeInstanceOf(AccountError);
    // Nothing was proved, so nothing is deleted.
    await expect(it.server.identity.remove(alice)).rejects.toMatchObject({ why: 'failed' });
    expect(it.sent).toEqual([]);
    expect(it.server.identity.current()).toBe(alice);
  });
});
