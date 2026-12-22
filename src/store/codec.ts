/**
 * The stored text. The document is written as JSON, compressed with raw deflate, and
 * encoded as URL-safe base64 behind a short prefix. A backup code is this same text.
 *
 * Plain JSON is still read, and it is what a browser with no CompressionStream writes.
 */
import { STORAGE_VERSION } from '../core/storage';
import { storedFromJson } from './document';
import type { StoredDocument } from './document';

/** The layout of the stored text. A new layout gets a new prefix. */
const LAYOUT = 1;
/** Marks compressed text, and names its layout. */
export const STORED_PREFIX = `rs${LAYOUT}.`;

/** The most characters the stored text may reach after two years of daily use. The size test holds this. */
export const STORED_LIMIT = 1_000_000;

/** The two stream classes, so a test can take one away. */
export interface Streams {
  readonly CompressionStream?: typeof CompressionStream | undefined;
  readonly DecompressionStream?: typeof DecompressionStream | undefined;
}

export type Decoded =
  | { readonly kind: 'document'; readonly document: StoredDocument }
  /** The text is no document: cut short, garbled, or something else entirely. */
  | { readonly kind: 'unreadable' }
  /** The text is compressed and this browser can't decompress. It may be a good document. */
  | { readonly kind: 'no-decoder' }
  /** The text says a newer build wrote it, in a layout this build can't read. It is not damaged. */
  | { readonly kind: 'newer-build' };

const FORMAT = 'deflate-raw';

/**
 * The stream, or `null` where the browser has no such class or the class refuses raw
 * deflate. Chromium shipped the classes some versions before it took this format.
 */
function streamOf<Stream>(Class: (new (format: CompressionFormat) => Stream) | undefined): Stream | null {
  if (typeof Class !== 'function') return null;
  try {
    return new Class(FORMAT);
  } catch {
    return null;
  }
}

const CHUNK = 0x8000;

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += CHUNK) binary += String.fromCharCode(...bytes.subarray(index, index + CHUNK));
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
    return bytes;
  } catch {
    return null;
  }
}

/** Thrown inside `through` when the output passes its limit. */
class TooLarge extends Error {}

/** Runs bytes through a stream. Past `limit` bytes of output it stops and throws, so a small text can't unpack into all of memory. */
async function through(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream, limit = Infinity): Promise<Uint8Array<ArrayBuffer>> {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new TooLarge();
    }
    chunks.push(value);
  }
  const out = new Uint8Array(new ArrayBuffer(size));
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/** The text to store for a document, and to hand out as a backup code. */
export async function encodeDocument(document: StoredDocument, streams: Streams = globalThis): Promise<string> {
  const json = JSON.stringify(document);
  const stream = streamOf(streams.CompressionStream);
  if (!stream) return json;
  const packed = await through(new TextEncoder().encode(json), stream);
  return STORED_PREFIX + toBase64Url(packed);
}

function parse(json: string): Decoded {
  try {
    const value: unknown = JSON.parse(json);
    const document = storedFromJson(value);
    if (document) return { kind: 'document', document };
    // A document this build can't lay out, with a later version on it, is a newer build's and not a damaged one.
    const version = typeof value === 'object' && value !== null ? (value as { version?: unknown }).version : undefined;
    return { kind: typeof version === 'number' && Number.isInteger(version) && version > STORAGE_VERSION ? 'newer-build' : 'unreadable' };
  } catch {
    return { kind: 'unreadable' };
  }
}

/**
 * Reads stored text or a pasted backup code. Whitespace anywhere in it is ignored, since a
 * code that was pasted through a message can pick up line breaks. Never throws.
 *
 * `limit` is for text a person pasted: text longer than that, or text that unpacks to more
 * bytes than that, is `unreadable`. The store's own text is read with no limit, so a long
 * log is never mistaken for a damaged one.
 */
export async function decodeDocument(text: string, streams: Streams = globalThis, limit = Infinity): Promise<Decoded> {
  if (text.length > limit) return { kind: 'unreadable' };
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) return parse(trimmed);
  const compact = trimmed.replace(/\s+/g, '');
  if (!compact.startsWith(STORED_PREFIX)) {
    // Only a later layout is a newer build's. `rs0.` or `rs01.` is a mistyped code.
    const layout = /^rs([1-9][0-9]*)\./.exec(compact);
    return { kind: layout && Number(layout[1]) > LAYOUT ? 'newer-build' : 'unreadable' };
  }
  const bytes = fromBase64Url(compact.slice(STORED_PREFIX.length));
  if (!bytes || !bytes.length) return { kind: 'unreadable' };
  const stream = streamOf(streams.DecompressionStream);
  if (!stream) return { kind: 'no-decoder' };
  try {
    const json = new TextDecoder('utf-8', { fatal: true }).decode(await through(bytes, stream, limit));
    return parse(json);
  } catch {
    return { kind: 'unreadable' };
  }
}
