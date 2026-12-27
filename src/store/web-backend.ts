/**
 * The web's backend and store. The text sits in `localStorage`, and another tab's write
 * arrives as a `storage` event.
 */
import type { StorageBackend, Store } from '../core/storage';
import { createStore } from './store';
import { progressPeers } from './peers';
import type { ProgressPeers } from './peers';
import type { Locks } from './store';

type TextStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;
type StorageEvents = Pick<Window, 'addEventListener' | 'removeEventListener'>;

/**
 * `storage` is a function because reading `window.localStorage` itself can throw, in a
 * browser set to block site data. A throw there, or a full store, rejects the call.
 * `localStorage` is synchronous, so a write is stored before `write` returns.
 */
export function webBackend(storage: () => TextStorage, events?: StorageEvents): StorageBackend {
  const backend: StorageBackend = {
    peek: (key) => storage().getItem(key),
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
    keys: (prefix) => {
      try {
        const store = storage();
        const found: string[] = [];
        for (let index = 0; index < store.length; index++) {
          const key = store.key(index);
          if (key !== null && key.startsWith(prefix)) found.push(key);
        }
        return Promise.resolve(found);
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error('Storage could not be read'));
      }
    },
    remove: (key) => {
      try {
        storage().removeItem(key);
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
        // The event carries the text the other tab stored, which may already be written over.
        if (event.key === key) changed(event.newValue);
        else if (event.key === null) changed();
      };
      events.addEventListener('storage', heard);
      return () => events.removeEventListener('storage', heard);
    },
  };
}

export interface WebStoreOptions {
  /** The clock the store stamps events with. Left out, it is the device clock. A scripted run passes a shifted one. */
  readonly now?: (() => number) | undefined;
}

/** The store for a page in a browser. */
export function openWebStore(options: WebStoreOptions = {}): Promise<Store> {
  const locks: Locks | null = typeof navigator !== 'undefined' && navigator.locks ? { request: (name, run) => navigator.locks.request(name, run) } : null;
  let peers: ProgressPeers | undefined;
  if (locks) {
    peers = {
      start: () => Promise.resolve(),
      collect: () => Promise.reject(new Error('The browser cannot confirm other pages')),
      release: () => {},
    };
    try {
      if (typeof BroadcastChannel !== 'undefined') peers = progressPeers(navigator.locks, new BroadcastChannel('ridgesong.progress.pages'), crypto.randomUUID());
    } catch {
      // Progress still works where the browser blocks channels. A confirmed erase is refused.
    }
  }
  return createStore({ ...(peers ? { peers } : {}), backend: webBackend(() => window.localStorage, window), now: options.now ?? (() => Date.now()), locks, onErase: () => window.location.reload() });
}
