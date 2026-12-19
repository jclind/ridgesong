/**
 * What the iOS app adds to the page: saved progress mirrored to the app's own files, and
 * haptics played on Core Haptics. The entry loads this only inside the app, so the site
 * never downloads it. The two plugins are Swift in `ios/App/App`.
 */
import { registerPlugin } from '@capacitor/core';
import type { Haptics, HapticTiming } from '../core/controller';
import type { AppFiles } from '../store';
import { partsFor } from './haptics';
import type { HapticPart } from './haptics';

interface RidgeStorePlugin {
  read(options: { key: string }): Promise<{ text: string | null }>;
  write(options: { key: string; text: string }): Promise<void>;
  keys(options: { prefix: string }): Promise<{ keys: string[] }>;
  remove(options: { key: string }): Promise<void>;
}

interface RidgeHapticsPlugin {
  play(options: { events: HapticPart['events']; curve: NonNullable<HapticPart['curve']>; sharp: NonNullable<HapticPart['sharp']>; delay: number }): Promise<unknown>;
  stop(): Promise<void>;
}

const RidgeStore = registerPlugin<RidgeStorePlugin>('RidgeStore');
const RidgeHaptics = registerPlugin<RidgeHapticsPlugin>('RidgeHaptics');

/** The app's files, through the RidgeStore plugin. */
export const appFiles: AppFiles = {
  read: async (key) => (await RidgeStore.read({ key })).text ?? null,
  write: (key, text) => RidgeStore.write({ key, text }),
  keys: async (prefix) => (await RidgeStore.keys({ prefix })).keys,
  remove: (key) => RidgeStore.remove({ key }),
};

/** Plays each part of a pattern. A part that fails is dropped: a missed buzz is no reason to stop a page. */
function playParts(parts: readonly HapticPart[]): void {
  for (const part of parts) void RidgeHaptics.play({ events: part.events, curve: part.curve ?? [], sharp: part.sharp ?? [], delay: part.delay ?? 0 }).catch(() => {});
}

export const appHaptics: Haptics = {
  tap: () => playParts(partsFor('tap')),
  notify: (kind) => playParts(partsFor(kind)),
  play: (name: string, timing?: HapticTiming) => playParts(partsFor(name, timing)),
  stop: () => void RidgeHaptics.stop().catch(() => {}),
};
