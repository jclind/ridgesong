/**
 * Live browser pages hold a named lock for their lifetime. Before a confirmed erase, each
 * answers with its in-memory events, including any whose journal write failed. A frozen
 * page that cannot answer makes the erase fail. Closed pages hold no lock and owe no answer.
 */
import type { CarriedEvent } from '../core/storage';

export interface ProgressPeers {
  start(read: () => readonly CarriedEvent[], resume: (committed: boolean) => void): Promise<void>;
  collect(): Promise<readonly CarriedEvent[]>;
  release(committed: boolean): void;
}

const PREFIX = 'ridgesong.progress.page.';
interface Message {
  readonly kind: 'ask' | 'answer' | 'resume';
  readonly from: string;
  readonly request: string;
  readonly events?: readonly CarriedEvent[];
  readonly committed?: boolean;
}

export function progressPeers(manager: Pick<LockManager, 'request' | 'query'>, channel: Pick<BroadcastChannel, 'postMessage' | 'addEventListener'>, id: string, wait = 2000): ProgressPeers {
  let read = (): readonly CarriedEvent[] => [];
  let resume: (committed: boolean) => void = () => {};
  let request = '';
  let serial = 0;
  let waiting: { ids: Set<string>; events: CarriedEvent[]; done(): void } | null = null;
  let pausedBy = '';
  channel.addEventListener('message', (event: MessageEvent<Message>) => {
    const message = event.data;
    if (message.from === id) return;
    if (message.kind === 'ask') {
      pausedBy = message.request;
      channel.postMessage({ kind: 'answer', from: id, request: message.request, events: read() } satisfies Message);
    } else if (message.kind === 'resume' && pausedBy === message.request) {
      pausedBy = '';
      resume(message.committed === true);
    } else if (message.kind === 'answer' && message.request === request && waiting?.ids.delete(message.from)) {
      waiting.events.push(...message.events ?? []);
      if (waiting.ids.size === 0) waiting.done();
    }
  });
  return {
    start(snapshot, unpause) {
      read = snapshot;
      resume = unpause;
      return new Promise<void>((resolve, reject) => {
        // The browser releases this lock when the document closes. It is never awaited by an erase.
        void manager.request(PREFIX + id, () => {
          resolve();
          return new Promise<void>(() => {});
        }).catch(reject);
      });
    },
    async collect() {
      const state = await manager.query();
      const ids = new Set((state.held ?? []).flatMap(({ name }) => name?.startsWith(PREFIX) && name !== PREFIX + id ? [name.slice(PREFIX.length)] : []));
      request = `${id}:${++serial}`;
      if (ids.size === 0) return [];
      return new Promise<readonly CarriedEvent[]>((resolve, reject) => {
        const timer = setTimeout(() => {
          waiting = null;
          reject(new Error('Another page could not confirm its progress'));
        }, wait);
        const events: CarriedEvent[] = [];
        waiting = { ids, events, done() { clearTimeout(timer); waiting = null; resolve(events); } };
        channel.postMessage({ kind: 'ask', from: id, request } satisfies Message);
      });
    },
    release(committed) {
      channel.postMessage({ kind: 'resume', from: id, request, committed } satisfies Message);
    },
  };
}
