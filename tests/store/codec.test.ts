import { COURSES } from '../../src/courses';
import { COURSE_IDS } from '../../src/core/storage';
import { describe, expect, it } from 'vitest';
import { STORED_PREFIX, decodeDocument, encodeDocument } from '../../src/store/codec';
import type { Streams } from '../../src/store/codec';
import { countStored, emptyStored, holdsAll, lastDayStored, mergeStored, storedFromJson } from '../../src/store/document';
import type { StoredDocument } from '../../src/store/document';

const doc = (...ids: string[]): StoredDocument => ({ version: 1, courses: { theory: { events: ids.map((id, index) => ({ id, day: '2026-12-07', at: index })) } } });

describe('the stored text', () => {
  it('goes out and comes back unchanged', async () => {
    const document = doc('a', 'b', 'c');
    const text = await encodeDocument(document);
    expect(text.startsWith(STORED_PREFIX)).toBe(true);
    expect(await decodeDocument(text)).toEqual({ kind: 'document', document });
  });

  it('holds text outside ASCII', async () => {
    const document: StoredDocument = { version: 1, courses: { 'théorie ♭': { events: [{ id: 'a', note: 'B♭ and F♯, 音楽' }] } } };
    expect(await decodeDocument(await encodeDocument(document))).toEqual({ kind: 'document', document });
  });

  it('handles a document far larger than one chunk', async () => {
    const document = doc(...Array.from({ length: 20_000 }, (_, index) => `event-${index}-${Math.sin(index)}`));
    const decoded = await decodeDocument(await encodeDocument(document));
    expect(decoded.kind === 'document' && countStored(decoded.document)).toBe(20_000);
  });

  it('never throws on text that is not a document', async () => {
    for (const bad of ['', ' ', 'rs1.', 'rs.AAAA', 'xrs2.AAAA', 'rs1.****', 'rs1.AAAA', 'null', '{', '{}', '{"version":0,"courses":{}}', '{"version":1.5,"courses":{}}', '{"version":1,"courses":[]}', '{"version":1,"courses":{"a":null}}']) {
      expect(await decodeDocument(bad), JSON.stringify(bad)).toEqual({ kind: 'unreadable' });
    }
  });

  it('says so when the text is compressed and there is nothing to decompress it with', async () => {
    const text = await encodeDocument(doc('a'));
    expect(await decodeDocument(text, {})).toEqual({ kind: 'no-decoder' });
    expect(await encodeDocument(doc('a'), {})).toBe(JSON.stringify(doc('a')));
  });

  it('a browser whose stream classes refuse raw deflate is a browser with none: plain JSON out, and compressed text is not called damaged', async () => {
    const Refuses = function () {
      throw new TypeError('Unsupported compression format: deflate-raw');
    };
    const old = { CompressionStream: Refuses, DecompressionStream: Refuses } as unknown as Streams;
    expect(await encodeDocument(doc('a'), old)).toBe(JSON.stringify(doc('a')));
    expect(await decodeDocument(await encodeDocument(doc('a')), old)).toEqual({ kind: 'no-decoder' });
    expect(await decodeDocument(JSON.stringify(doc('a')), old)).toEqual({ kind: 'document', document: doc('a') });
  });

  it('tells a newer build\'s text from a damaged one: a later prefix, or a later version in a layout it cannot read', async () => {
    for (const newer of ['rs2.AAAA', 'rs10.x', ' rs2.\nAAAA ', '{"version":2,"courses":[]}', '{"version":3,"log":"elsewhere"}', '{"version":2,"courses":{"theory":{"events":"packed"}}}']) {
      expect(await decodeDocument(newer), newer).toEqual({ kind: 'newer-build' });
    }
    for (const damaged of ['{"version":1,"courses":[]}', '{"version":"2","courses":[]}', '{"version":2.5}', 'rs1.AAAA']) {
      expect(await decodeDocument(damaged), damaged).toEqual({ kind: 'unreadable' });
    }
  });
});

describe('merging', () => {
  it('is the union of events by ID, in every course', () => {
    const merged = mergeStored(doc('a', 'b'), { version: 1, courses: { theory: { events: [{ id: 'b' }, { id: 'c' }] }, rhythm: { events: [{ id: 'r' }] } } });
    expect(merged.courses.theory?.events.map((event) => event.id).sort()).toEqual(['a', 'b', 'c']);
    expect(merged.courses.rhythm?.events).toEqual([{ id: 'r' }]);
  });

  it('changes nothing the second time', () => {
    const once = mergeStored(doc('a', 'b'), doc('b', 'c'));
    expect(mergeStored(once, doc('b', 'c'))).toEqual(once);
    expect(mergeStored(once, once)).toEqual(once);
  });

  it('gives the same log whichever side comes first', () => {
    const [left, right] = [doc('a', 'b'), doc('c', 'd')];
    expect(mergeStored(left, right).courses.theory?.events.map((event) => event.id)).toEqual(mergeStored(right, left).courses.theory?.events.map((event) => event.id));
  });

  it('is safe with a course named like a built-in', () => {
    const odd = storedFromJson(JSON.parse('{"version":1,"courses":{"__proto__":{"events":[{"id":"p"}]},"constructor":{"events":[{"id":"c"}]}}}'));
    if (!odd) throw new Error('unreadable');
    const merged = mergeStored(emptyStored(), odd);
    expect(countStored(merged)).toBe(2);
    expect(Object.keys(merged.courses).sort()).toEqual(['__proto__', 'constructor']);
    expect(({} as Record<string, unknown>).events).toBeUndefined();
  });

  it('knows when one document holds everything in another', () => {
    expect(holdsAll(doc('a', 'b'), doc('a'))).toBe(true);
    expect(holdsAll(doc('a'), doc('a', 'b'))).toBe(false);
    expect(holdsAll(doc('a'), emptyStored())).toBe(true);
  });

  it('finds the latest day and ignores a day that is not a date', () => {
    const document: StoredDocument = { version: 1, courses: { a: { events: [{ id: '1', day: '2026-12-05' }, { id: '2', day: '9999-99-99' }, { id: '3', day: 20261209 }] }, b: { events: [{ id: '4', day: '2026-12-08' }] } } };
    // Dates without readable events do not hold the app's day ahead.
    expect(lastDayStored(document)).toBeNull();
    const event = { id: 'known', day: '2026-12-08', at: 1, type: 'end', run: { kind: 'review', id: 'review' }, result: 'completed' };
    expect(lastDayStored({ version: 1, courses: { theory: { events: [event] } } })).toBe('2026-12-08');
    expect(lastDayStored(emptyStored())).toBeNull();
  });
});


it('reads each ID only once across courses, keeping the first occurrence', () => {
  const document = storedFromJson({ version: 1, courses: { a: { events: [{ id: 'same', value: 1 }] }, b: { events: [{ id: 'same', value: 2 }] } } });
  expect(document?.courses.a?.events).toEqual([{ id: 'same', value: 1 }]);
  expect(document?.courses.b?.events).toEqual([]);
});

it('keeps a held ID even when the incoming course comes first in the document', () => {
  const first: StoredDocument = { version: 1, courses: { a: { events: [] }, b: { events: [{ id: 'same', value: 'held' }] } } };
  const second: StoredDocument = { version: 1, courses: { a: { events: [{ id: 'same', value: 'incoming' }] } } };
  expect(mergeStored(first, second).courses.b?.events).toEqual(first.courses.b?.events);
  expect(mergeStored(first, second).courses.a?.events).toEqual([]);
});


it('knows exactly the courses the build holds', () => {
  expect([...COURSE_IDS].sort()).toEqual(Object.keys(COURSES).sort());
});


it('counts an ID held in another course as already stored, in either merge direction', () => {
  const a = doc('same');
  const b: StoredDocument = { version: 1, courses: { other: { events: [{ id: 'same' }] } } };
  expect(holdsAll(a, mergeStored(b, a))).toBe(true);
  expect(holdsAll(b, mergeStored(a, b))).toBe(true);
});
