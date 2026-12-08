/**
 * The stored text. The document is written as JSON, compressed with raw deflate, and
 * encoded as URL-safe base64 behind a short prefix. A backup code is this same text.
 *
 * Plain JSON is still read, and it is what a browser with no CompressionStream writes.
 */
import { storedFromJson } from './document';
import type { StoredDocument } from './document';

/** Marks compressed text, and names its layout. A new layout gets a new prefix. */
export const STORED_PREFIX = 'rs1.';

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
  | { readonly kind: 'no-decoder' };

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

async function through(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
  const piped = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(piped).arrayBuffer());
}

/** The text to store for a document, and to hand out as a backup code. */
export async function encodeDocument(document: StoredDocument, streams: Streams = globalThis): Promise<string> {
  const json = JSON.stringify(document);
  if (typeof streams.CompressionStream !== 'function') return json;
  const packed = await through(new TextEncoder().encode(json), new streams.CompressionStream('deflate-raw'));
  return STORED_PREFIX + toBase64Url(packed);
}

function parse(json: string): Decoded {
  try {
    const document = storedFromJson(JSON.parse(json));
    return document ? { kind: 'document', document } : { kind: 'unreadable' };
  } catch {
    return { kind: 'unreadable' };
  }
}

/**
 * Reads stored text or a pasted backup code. Whitespace anywhere in it is ignored, since a
 * code that was pasted through a message can pick up line breaks. Never throws.
 */
export async function decodeDocument(text: string, streams: Streams = globalThis): Promise<Decoded> {
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) return parse(trimmed);
  const compact = trimmed.replace(/\s+/g, '');
  if (!compact.startsWith(STORED_PREFIX)) return { kind: 'unreadable' };
  const bytes = fromBase64Url(compact.slice(STORED_PREFIX.length));
  if (!bytes || !bytes.length) return { kind: 'unreadable' };
  if (typeof streams.DecompressionStream !== 'function') return { kind: 'no-decoder' };
  try {
    const json = new TextDecoder('utf-8', { fatal: true }).decode(await through(bytes, new streams.DecompressionStream('deflate-raw')));
    return parse(json);
  } catch {
    return { kind: 'unreadable' };
  }
}
