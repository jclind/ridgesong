import { describe, expect, it } from 'vitest';
import { firebaseConfig } from '../../src/account/config';

describe("the build's Firebase config", () => {
  it('is none when the build was given none, which is what leaves a build with no accounts', () => {
    for (const unset of [undefined, null, '', '   ', 0, false]) expect(firebaseConfig(unset)).toBeNull();
  });

  it('is read from JSON text', () => {
    const config = { apiKey: 'key', authDomain: 'example.firebaseapp.com', projectId: 'example', appId: '1:2:web:3' };
    expect(firebaseConfig(JSON.stringify(config))).toEqual(config);
  });

  it('is none for text that is no config: not JSON, no key, no project, or a field that is no text', () => {
    for (const text of ['{', '[]', '"key"', '{}', '{"apiKey":"key"}', '{"projectId":"example"}', '{"apiKey":"","projectId":"example"}', '{"apiKey":"key","projectId":"example","appId":3}']) expect(firebaseConfig(text), text).toBeNull();
  });
});
