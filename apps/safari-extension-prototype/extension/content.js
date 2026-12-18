(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.LibreMilesPrototypeContent = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function createContentScanner({ parser, runtime, doc, win }) {
    let lastDeliveredKey = null;
    let inFlight = false;
    let debounceTimer = null;

    async function scanAndSend() {
      if (!parser || !runtime || typeof runtime.sendMessage !== 'function') {
        return { ok: false, reason: 'unavailable' };
      }

      // Top-level document only; ignore iframes.
      if (win && win.top && win.self && win.top !== win.self) {
        return { ok: false, reason: 'non_top_frame' };
      }

      const href = win && win.location ? win.location.href : '';
      const originCheck = parser.classifyTargetOrigin(href);
      if (!originCheck.ok) {
        return { ok: false, reason: originCheck.reason };
      }

      const result = parser.extractMaharajaPointsFromDocument(doc, href);
      if (!result.ok || !result.payload) {
        // Do not clear previously synced wallet balance when signed out or away from summary view.
        return { ok: false, reason: result.reason };
      }

      const payload = result.payload;
      const dedupeKey = `${payload.sourceMode}:${payload.balance}`;
      if (dedupeKey === lastDeliveredKey || inFlight) {
        return { ok: true, skipped: true, reason: inFlight ? 'in_flight' : 'deduped' };
      }

      inFlight = true;
      try {
        const ack = await Promise.resolve(
          runtime.sendMessage({
            type: 'MAHARAJA_BALANCE_CANDIDATE',
            payload,
          })
        );
        if (ack && ack.ok === true) {
          lastDeliveredKey = dedupeKey;
          return { ok: true, delivered: true, ack };
        }
        // Negative acknowledgement: do not mark delivered so next mutation or reload can retry.
        lastDeliveredKey = null;
        return { ok: false, reason: (ack && ack.error) || 'negative_ack' };
      } catch {
        lastDeliveredKey = null;
        return { ok: false, reason: 'send_failed' };
      } finally {
        inFlight = false;
      }
    }

    function scheduleScan() {
      if (debounceTimer !== null) {
        clearTimeout(debounceTimer);
      }
      debounceTimer = setTimeout(function () {
        debounceTimer = null;
        void scanAndSend();
      }, 150);
    }

    return {
      scanAndSend,
      scheduleScan,
      getLastDeliveredKey: () => lastDeliveredKey,
    };
  }

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const parser = globalThis.LibreMilesPrototypeParser;
    const runtime =
      typeof browser !== 'undefined' && browser.runtime
        ? browser.runtime
        : typeof chrome !== 'undefined' && chrome.runtime
          ? chrome.runtime
          : null;

    if (parser && runtime && window.top === window.self) {
      const scanner = createContentScanner({
        parser,
        runtime,
        doc: document,
        win: window,
      });

      void scanner.scanAndSend();

      if (typeof MutationObserver === 'function' && document.documentElement) {
        const observer = new MutationObserver(function () {
          scanner.scheduleScan();
        });
        observer.observe(document.documentElement, {
          childList: true,
          subtree: true,
          characterData: true,
          attributes: true,
          attributeFilter: ['hidden', 'aria-hidden', 'style', 'class', 'data-fixture-auth-state'],
        });
      }

      window.addEventListener('popstate', scanner.scheduleScan);
      window.addEventListener('hashchange', scanner.scheduleScan);
    }
  }

  return { createContentScanner };
});
