import { initializeApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore/lite';
import { describe, expect, it } from 'vitest';
import { COURSE_LIMIT, dayNumber, firestoreRemote, TEXT_LIMIT } from '../../src/sync/firestore';

const remote = firestoreRemote(getFirestore(initializeApp({ projectId: 'demo-ridgesong' }, 'size-test')), 'learner');
const encoder = new TextEncoder();

describe('Firestore event weight', () => {
  it('counts UTF-8 bytes and leaves oversized events out of batches', () => {
    for (const character of ['x', 'é', '€', '😀']) {
      const bytes = encoder.encode(character).length;
      const course = character.repeat(Math.floor(COURSE_LIMIT / bytes)) + 'x'.repeat(COURSE_LIMIT % bytes);
      const event = { id: 'one', text: character };
      expect(remote.weigh({ course, event })).toBe(encoder.encode(JSON.stringify(event)).length);
      expect(remote.weigh({ course: course + 'x', event })).toBeNull();
      const overhead = encoder.encode(JSON.stringify({ id: 'one', text: '' })).length;
      const room = TEXT_LIMIT - overhead;
      const text = character.repeat(Math.floor(room / bytes)) + 'x'.repeat(room % bytes);
      expect(remote.weigh({ course: 'theory', event: { id: 'one', text } })).toBe(TEXT_LIMIT);
      expect(remote.weigh({ course: 'theory', event: { id: 'one', text: text + 'x' } })).toBeNull();
    }
  });

  it('keeps the day of an old device clock and uses zero for carried events without a real day', () => {
    expect(dayNumber({ id: 'one', day: '1970-01-01' })).toBe(19700101);
    expect(dayNumber({ id: 'one' })).toBe(0);
    expect(dayNumber({ id: 'one', day: '2026-02-30' })).toBe(0);
  });
});
