(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.LibreMilesPrototypeBackground = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const NATIVE_APP_ID = 'org.libremiles.prototype.safari-wallet';
  const STORAGE_KEY = 'libremiles_prototype_last_sync';

  function createBackgroundHandler({ ext, parser }) {
    async function persistStatus(statusObj) {
      if (!ext || !ext.storage || !ext.storage.local) return;
      try {
        await ext.storage.local.set({ [STORAGE_KEY]: statusObj });
      } catch {
        // Ignore popup status cache failure; native delivery is primary.
      }
    }

    async function handleBalanceCandidate(rawMessage, sender) {
      if (!parser) {
        return { ok: false, error: 'Parser unavailable' };
      }

      // Enforce top-level frame only (frameId must be 0 when provided).
      if (!sender || (typeof sender.frameId === 'number' && sender.frameId !== 0)) {
        return { ok: false, error: 'Rejected non-top-level sender frame' };
      }

      const senderFrameUrl = typeof sender.url === 'string' ? sender.url : '';
      const senderTabUrl = sender.tab && typeof sender.tab.url === 'string' ? sender.tab.url : '';
      const effectiveUrl = senderFrameUrl || senderTabUrl;

      const originCheck = parser.classifyTargetOrigin(effectiveUrl);
      if (!originCheck.ok) {
        return { ok: false, error: 'Rejected unsupported sender origin' };
      }

      if (senderFrameUrl && senderTabUrl) {
        const tabOriginCheck = parser.classifyTargetOrigin(senderTabUrl);
        if (!tabOriginCheck.ok || tabOriginCheck.host !== originCheck.host) {
          return { ok: false, error: 'Sender frame and tab origin mismatch' };
        }
      }

      const validated = parser.validateIncomingPayload(rawMessage && rawMessage.payload);
      if (!validated.ok) {
        return { ok: false, error: validated.reason };
      }

      const payload = validated.payload;
      if (payload.sourceMode !== originCheck.mode || payload.sourceHost !== originCheck.host) {
        return { ok: false, error: 'Sender origin mismatch' };
      }

      try {
        const existing =
          ext && ext.storage && ext.storage.local
            ? await ext.storage.local.get(STORAGE_KEY)
            : null;
        const last = existing && existing[STORAGE_KEY];
        if (
          last &&
          last.ok === true &&
          last.balance === payload.balance &&
          last.sourceMode === payload.sourceMode
        ) {
          return {
            ok: true,
            deduped: true,
            balance: payload.balance,
            sourceMode: payload.sourceMode,
            experimental: payload.experimental,
          };
        }
      } catch {
        // Proceed to native messaging even if storage cache read fails.
      }

      try {
        const nativeResponse = await ext.runtime.sendNativeMessage(NATIVE_APP_ID, {
          action: 'syncMaharajaBalance',
          payload,
        });

        const ok = Boolean(nativeResponse && nativeResponse.ok === true);
        const statusRecord = {
          ok,
          balance: payload.balance,
          unit: payload.unit,
          sourceMode: payload.sourceMode,
          sourceHost: payload.sourceHost,
          experimental: payload.experimental,
          adapterStatus: payload.adapterStatus,
          capturedAt: payload.capturedAt,
          deliveredAt: (nativeResponse && nativeResponse.deliveredAt) || new Date().toISOString(),
          error: ok ? null : (nativeResponse && nativeResponse.error) || 'Native handler rejected payload',
        };
        await persistStatus(statusRecord);
        return statusRecord;
      } catch (err) {
        const errorMessage = err && err.message ? err.message : 'Native messaging unavailable';
        const statusRecord = {
          ok: false,
          balance: payload.balance,
          unit: payload.unit,
          sourceMode: payload.sourceMode,
          sourceHost: payload.sourceHost,
          experimental: payload.experimental,
          adapterStatus: payload.adapterStatus,
          capturedAt: payload.capturedAt,
          error: errorMessage,
        };
        await persistStatus(statusRecord);
        return statusRecord;
      }
    }

    return { handleBalanceCandidate };
  }

  const ext = typeof browser !== 'undefined' ? browser : typeof chrome !== 'undefined' ? chrome : null;
  if (ext && ext.runtime && ext.runtime.onMessage) {
    const handler = createBackgroundHandler({
      ext,
      parser: globalThis.LibreMilesPrototypeParser,
    });
    ext.runtime.onMessage.addListener((message, sender) => {
      if (!message || message.type !== 'MAHARAJA_BALANCE_CANDIDATE') {
        return undefined;
      }
      return handler.handleBalanceCandidate(message, sender);
    });
  }

  return { createBackgroundHandler, NATIVE_APP_ID, STORAGE_KEY };
});
