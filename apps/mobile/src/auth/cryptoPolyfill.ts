import 'react-native-url-polyfill/auto';
import * as ExpoCrypto from 'expo-crypto';

type SubtleDigest = (
  algorithm: string | { name: string },
  data: ArrayBuffer | ArrayBufferView,
) => Promise<ArrayBuffer>;

type CryptoLike = {
  getRandomValues?: <T extends ArrayBufferView>(array: T) => T;
  subtle?: {
    digest?: SubtleDigest;
  };
};

function toExactUint8Array(
  data: ArrayBuffer | ArrayBufferView,
): Uint8Array<ArrayBuffer> {
  const source = ArrayBuffer.isView(data)
    ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    : new Uint8Array(data);
  const copy = new Uint8Array(new ArrayBuffer(source.byteLength));
  copy.set(source);
  return copy;
}

export function installCryptoPolyfill(): void {
  const globalRecord = globalThis as unknown as { crypto?: CryptoLike };
  let cryptoObj = globalRecord.crypto;

  if (!cryptoObj || typeof cryptoObj !== 'object') {
    cryptoObj = {};
    try {
      Object.defineProperty(globalRecord, 'crypto', {
        value: cryptoObj,
        configurable: true,
        writable: true,
        enumerable: true,
      });
    } catch {
      globalRecord.crypto = cryptoObj;
    }
  }

  if (typeof cryptoObj.getRandomValues !== 'function') {
    try {
      cryptoObj.getRandomValues = <T extends ArrayBufferView>(array: T): T =>
        ExpoCrypto.getRandomValues(
          array as unknown as Parameters<typeof ExpoCrypto.getRandomValues>[0],
        ) as unknown as T;
    } catch {
      // Ignore if host environment exposes read-only getRandomValues
    }
  }

  const hasSubtleDigest =
    Boolean(cryptoObj.subtle) && typeof cryptoObj.subtle?.digest === 'function';

  if (!hasSubtleDigest) {
    const digest: SubtleDigest = async (algorithm, data) => {
      const name = (
        typeof algorithm === 'string' ? algorithm : (algorithm?.name ?? '')
      ).toUpperCase();
      if (name !== 'SHA-256') {
        throw new Error(`Unsupported crypto.subtle.digest algorithm: ${name}`);
      }
      return ExpoCrypto.digest(
        ExpoCrypto.CryptoDigestAlgorithm.SHA256,
        toExactUint8Array(data),
      );
    };

    if (cryptoObj.subtle && typeof cryptoObj.subtle === 'object') {
      try {
        cryptoObj.subtle.digest = digest;
      } catch {
        // Ignore read-only subtle
      }
    } else {
      try {
        Object.defineProperty(cryptoObj, 'subtle', {
          value: { digest },
          configurable: true,
          writable: true,
          enumerable: true,
        });
      } catch {
        cryptoObj.subtle = { digest };
      }
    }
  }
}

installCryptoPolyfill();
