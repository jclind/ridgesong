/**
 * The web's backend and store. The text sits in `localStorage`, and another tab's write
 * arrives as a `storage` event.
 */
import type { StorageBackend, Store } from '../core/storage';
import { createStore } from './store';
import type { Locks } from './store';

type TextStorage = Pick<Storage, 'getItem' | 'setItem'>;
type StorageEvents = Pick<Window, 'addEventListener' | 'removeEventListener'>;

/**
 * `storage` is a function because reading `window.localStorage` itself can throw, in a
 * browser set to block site data. A throw there, or a full store, rejects the call.
 */
export function webBackend(storage: () => TextStorage, events?: StorageEvents): StorageBackend {
  const backend: StorageBackend = {
    read: (key) => {
      try {
        return Promise.resolve(storage().getItem(key));
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error('Storage could not be read'));
      }
    },
    write: (key, text) => {
      try {
        storage().setItem(key, text);
        return Promise.resolve();
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error('Storage could not be written'));
      }
    },
  };
  if (!events) return backend;
  return {
    ...backend,
    watch(key, changed) {
      // A null key means the other tab cleared everything.
      const heard = (event: StorageEvent) => {
        if (event.key === null || event.key === key) changed();
      };
      events.addEventListener('storage', heard);
      return () => events.removeEventListener('storage', heard);
    },
  };
}

/** The store for a page in a browser. */
export function openWebStore(): Promise<Store> {
  const locks: Locks | null = typeof navigator !== 'undefined' && navigator.locks ? { request: (name, run) => navigator.locks.request(name, run) } : null;
  return createStore({ backend: webBackend(() => window.localStorage, window), now: () => Date.now(), locks });
}
