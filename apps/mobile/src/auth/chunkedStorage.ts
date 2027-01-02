export interface RawSecureStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export type AuthStorageAdapter = RawSecureStore;

export const DEFAULT_SECURE_CHUNK_BYTES = 1800;

function utf8ByteLengthForCodePoint(codePoint: number): number {
  if (codePoint <= 0x7f) return 1;
  if (codePoint <= 0x7ff) return 2;
  if (codePoint <= 0xffff) return 3;
  return 4;
}

export function normalizeSecureStoreKey(key: string): string {
  return key.replace(/[^a-zA-Z0-9._-]/g, '_');
}

export function splitIntoUtf8Chunks(
  value: string,
  maxBytes = DEFAULT_SECURE_CHUNK_BYTES,
): string[] {
  if (maxBytes < 4) {
    throw new Error('Chunk byte limit must be at least 4 bytes');
  }
  if (value.length === 0) {
    return [''];
  }

  const chunks: string[] = [];
  let start = 0;
  let currentBytes = 0;
  let index = 0;

  while (index < value.length) {
    const codePoint = value.codePointAt(index)!;
    const codeUnitWidth = codePoint > 0xffff ? 2 : 1;
    const charBytes = utf8ByteLengthForCodePoint(codePoint);

    if (currentBytes + charBytes > maxBytes && index > start) {
      chunks.push(value.slice(start, index));
      start = index;
      currentBytes = 0;
    }

    currentBytes += charBytes;
    index += codeUnitWidth;
  }

  if (start < value.length) {
    chunks.push(value.slice(start));
  }

  return chunks;
}

function parseChunkCount(raw: string | null): number {
  if (!raw) return 0;
  const parsed = Number.parseInt(raw, 10);
  if (
    !Number.isFinite(parsed) ||
    parsed <= 0 ||
    String(parsed) !== raw.trim()
  ) {
    return 0;
  }
  return parsed;
}

/**
 * Wraps a key-value secure store whose entries are size-bounded (e.g. 2048 bytes in expo-secure-store)
 * by splitting oversized values along valid UTF-8 code-point boundaries and tracking chunk count.
 */
export function createChunkedSecureStorage(
  backing: RawSecureStore,
  maxChunkBytes = DEFAULT_SECURE_CHUNK_BYTES,
): AuthStorageAdapter {
  const metaKeyFor = (safeKey: string) => `${safeKey}.__chunks`;
  const chunkKeyFor = (safeKey: string, idx: number) =>
    `${safeKey}.__chunk_${idx}`;
  let pending: Promise<void> = Promise.resolve();

  function serialize<T>(operation: () => Promise<T>): Promise<T> {
    const next = pending.then(operation, operation);
    pending = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  async function deleteChunkRange(
    safeKey: string,
    fromIdx: number,
    count: number,
  ): Promise<void> {
    for (let i = fromIdx; i < count; i += 1) {
      await backing.removeItem(chunkKeyFor(safeKey, i));
    }
  }

  return {
    getItem(rawKey: string): Promise<string | null> {
      return serialize(async () => {
        const safeKey = normalizeSecureStoreKey(rawKey);
        const chunkCount = parseChunkCount(
          await backing.getItem(metaKeyFor(safeKey)),
        );
        if (chunkCount > 0) {
          const parts: string[] = [];
          for (let i = 0; i < chunkCount; i += 1) {
            const part = await backing.getItem(chunkKeyFor(safeKey, i));
            if (part === null) {
              return null;
            }
            parts.push(part);
          }
          return parts.join('');
        }
        return backing.getItem(safeKey);
      });
    },

    setItem(rawKey: string, value: string): Promise<void> {
      return serialize(async () => {
        const safeKey = normalizeSecureStoreKey(rawKey);
        const metaKey = metaKeyFor(safeKey);
        const prevChunkCount = parseChunkCount(await backing.getItem(metaKey));
        const chunks = splitIntoUtf8Chunks(value, maxChunkBytes);

        if (chunks.length <= 1) {
          await backing.setItem(safeKey, value);
          await backing.removeItem(metaKey);
          await deleteChunkRange(safeKey, 0, prevChunkCount);
          return;
        }

        for (let i = 0; i < chunks.length; i += 1) {
          await backing.setItem(chunkKeyFor(safeKey, i), chunks[i]!);
        }
        await backing.setItem(metaKey, String(chunks.length));
        await backing.removeItem(safeKey);
        await deleteChunkRange(safeKey, chunks.length, prevChunkCount);
      });
    },

    removeItem(rawKey: string): Promise<void> {
      return serialize(async () => {
        const safeKey = normalizeSecureStoreKey(rawKey);
        const metaKey = metaKeyFor(safeKey);
        const prevChunkCount = parseChunkCount(await backing.getItem(metaKey));

        await backing.removeItem(safeKey);
        await backing.removeItem(metaKey);
        await deleteChunkRange(safeKey, 0, prevChunkCount);
      });
    },
  };
}
