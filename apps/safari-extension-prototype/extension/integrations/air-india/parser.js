(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.LibreMilesPrototypeParser = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MIN_POINTS = 0;
  const MAX_POINTS = 50_000_000;
  const SYNTHETIC_FIXTURE_MARKER = 'libremiles-synthetic-maharaja-fixture-v1';
  const SYNTHETIC_FIXTURE_PATH_PREFIX = '/maharaja-club-fixture';
  const ALLOWED_LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);
  const OFFICIAL_AIRINDIA_HOST = 'www.airindia.com';

  const IGNORED_TAGS = new Set([
    'SCRIPT',
    'STYLE',
    'NOSCRIPT',
    'TEMPLATE',
    'SVG',
    'INPUT',
    'TEXTAREA',
    'SELECT',
    'OPTION',
  ]);

  const MAHARAJA_LABEL_REGEX =
    /^(?:fixture\s+)?(?:your\s+)?(?:available\s+|total\s+|current\s+)?maharaja\s+points(?:\s+balance)?\s*:?$/i;

  const MAHARAJA_INLINE_REGEX =
    /^(?:fixture\s+)?(?:your\s+)?(?:available\s+|total\s+|current\s+)?maharaja\s+points(?:\s+balance)?\s*[:\-]\s*([\d,]+)(?:\s*(?:maharaja\s+)?(?:points?|pts))?$/i;

  const EXCLUDED_CONTEXT_REGEX =
    /\b(tier\s*points?|tier\s*miles?|status\s*points?|qualifying|next\s*tier|needed|required|to\s*retain|to\s*upgrade|expir(?:e|es|ed|ing|y)|bonus|transfer|buy|purchase|calculator|earn\s*up\s*to|promo(?:tion)?|offer|missing\s*points|claim)\b/i;

  const BLOCKED_OFFICIAL_PATH_REGEX =
    /(?:^|\/)(?:book|booking|manage-booking|check-in|flight-status|search|payment|checkout|login|signin|sign-in|register|enrol|enroll|buy-points|transfer-points|calculator|faq|terms|privacy)(?:\/|\.html|$)/i;

  function normalizeText(value) {
    if (typeof value !== 'string') return '';
    return value.replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function classifyTargetOrigin(urlString) {
    if (typeof urlString !== 'string' || !urlString.trim()) {
      return { ok: false, reason: 'missing_url' };
    }

    let parsed;
    try {
      parsed = new URL(urlString);
    } catch {
      return { ok: false, reason: 'invalid_url' };
    }

    const hostname = parsed.hostname.toLowerCase();
    if (
      parsed.protocol === 'http:' &&
      ALLOWED_LOCAL_HOSTS.has(hostname) &&
      parsed.pathname.startsWith(SYNTHETIC_FIXTURE_PATH_PREFIX)
    ) {
      return {
        ok: true,
        mode: 'synthetic-fixture',
        host: hostname,
        experimental: false,
        url: parsed,
      };
    }

    if (parsed.protocol === 'https:' && hostname === OFFICIAL_AIRINDIA_HOST) {
      return {
        ok: true,
        mode: 'official-airindia-experimental',
        host: OFFICIAL_AIRINDIA_HOST,
        experimental: true,
        url: parsed,
      };
    }

    return { ok: false, reason: 'unsupported_origin' };
  }

  function getAttr(el, name) {
    if (!el || typeof el.getAttribute !== 'function') return null;
    return el.getAttribute(name);
  }

  function hasAttr(el, name) {
    if (!el) return false;
    if (typeof el.hasAttribute === 'function') return el.hasAttribute(name);
    return getAttr(el, name) !== null;
  }

  function isElementVisible(el, doc) {
    if (!el || el.nodeType !== 1) return false;
    const tag = String(el.tagName || '').toUpperCase();
    if (IGNORED_TAGS.has(tag)) return false;

    const view = doc && doc.defaultView ? doc.defaultView : null;
    const hasLayoutEngine = Boolean(
      doc &&
        doc.documentElement &&
        typeof doc.documentElement.getBoundingClientRect === 'function' &&
        (() => {
          const rootRect = doc.documentElement.getBoundingClientRect();
          return rootRect && (rootRect.width > 0 || rootRect.height > 0);
        })()
    );

    let current = el;
    while (current && current.nodeType === 1) {
      if (hasAttr(current, 'hidden')) return false;
      const ariaHidden = getAttr(current, 'aria-hidden');
      if (ariaHidden && ariaHidden.toLowerCase() === 'true') return false;

      if (current.style) {
        if (current.style.display === 'none') return false;
        if (current.style.visibility === 'hidden' || current.style.visibility === 'collapse') {
          return false;
        }
        if (current.style.opacity === '0') return false;
      }

      let computedDisplay = null;
      if (view && typeof view.getComputedStyle === 'function') {
        const style = view.getComputedStyle(current);
        if (style) {
          computedDisplay = style.display;
          if (style.display === 'none') return false;
          if (style.visibility === 'hidden' || style.visibility === 'collapse') return false;
          if (style.opacity !== '' && Number.parseFloat(style.opacity) === 0) return false;
        }
      }

      if (
        hasLayoutEngine &&
        current === el &&
        computedDisplay !== 'contents' &&
        typeof current.getBoundingClientRect === 'function'
      ) {
        const rect = current.getBoundingClientRect();
        if (!rect || (rect.width <= 0 && rect.height <= 0)) {
          return false;
        }
      }

      current = current.parentElement;
    }

    return true;
  }

  function collectElements(rootEl) {
    const out = [];
    if (!rootEl) return out;
    const stack = [rootEl];
    while (stack.length > 0) {
      const node = stack.shift();
      if (!node || node.nodeType !== 1) continue;
      const tag = String(node.tagName || '').toUpperCase();
      if (IGNORED_TAGS.has(tag)) continue;
      out.push(node);
      const children = node.children || [];
      for (let i = 0; i < children.length; i += 1) {
        stack.push(children[i]);
      }
    }
    return out;
  }

  function getVisibleText(el, doc) {
    if (!el) return '';
    if (el.nodeType === 3) {
      return el.nodeValue || '';
    }
    if (el.nodeType !== 1) return '';
    if (!isElementVisible(el, doc)) return '';

    const children = el.childNodes || [];
    const parts = [];
    for (let i = 0; i < children.length; i += 1) {
      const text = getVisibleText(children[i], doc);
      if (text) parts.push(text);
    }
    return normalizeText(parts.join(' '));
  }

  function hasVisibleAuthGate(doc) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return false;
    const inputs = doc.querySelectorAll('input');
    for (let i = 0; i < inputs.length; i += 1) {
      const input = inputs[i];
      const type = String(getAttr(input, 'type') || 'text').toLowerCase();
      if (type === 'hidden') continue;
      if (!isElementVisibleRaw(input, doc)) continue;

      const autocomplete = String(getAttr(input, 'autocomplete') || '').toLowerCase();
      const descriptor = [
        getAttr(input, 'name'),
        getAttr(input, 'id'),
        getAttr(input, 'aria-label'),
        getAttr(input, 'placeholder'),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      if (
        type === 'password' ||
        autocomplete === 'one-time-code' ||
        /\b(password|passcode|otp|verification\s*code)\b/i.test(descriptor)
      ) {
        return true;
      }
    }
    return false;
  }

  // Raw visibility check for <input> elements (IGNORED_TAGS normally skips inputs for text extraction).
  function isElementVisibleRaw(el, doc) {
    if (!el || el.nodeType !== 1) return false;
    const view = doc && doc.defaultView ? doc.defaultView : null;
    let current = el;
    while (current && current.nodeType === 1) {
      if (hasAttr(current, 'hidden')) return false;
      const ariaHidden = getAttr(current, 'aria-hidden');
      if (ariaHidden && ariaHidden.toLowerCase() === 'true') return false;
      if (current.style) {
        if (current.style.display === 'none' || current.style.visibility === 'hidden') return false;
        if (current.style.opacity === '0') return false;
      }
      if (view && typeof view.getComputedStyle === 'function') {
        const style = view.getComputedStyle(current);
        if (
          style &&
          (style.display === 'none' ||
            style.visibility === 'hidden' ||
            (style.opacity !== '' && Number.parseFloat(style.opacity) === 0))
        ) {
          return false;
        }
      }
      current = current.parentElement;
    }
    return true;
  }

  function isAccountSummaryView(doc, urlObj, mode) {
    if (!doc || !doc.documentElement) {
      return { ok: false, reason: 'missing_document' };
    }

    if (mode === 'synthetic-fixture') {
      const markerEl =
        typeof doc.querySelector === 'function'
          ? doc.querySelector(`[data-fixture-marker="${SYNTHETIC_FIXTURE_MARKER}"]`)
          : null;
      if (!markerEl || !isElementVisible(markerEl, doc)) {
        return { ok: false, reason: 'missing_fixture_marker' };
      }
      const authState = getAttr(markerEl, 'data-fixture-auth-state');
      if (authState !== 'signed-in') {
        return { ok: false, reason: 'not_signed_in_or_not_summary_view' };
      }
      const visibleText = getVisibleText(markerEl, doc);
      if (!/account\s+summary/i.test(visibleText)) {
        return { ok: false, reason: 'not_account_summary_view' };
      }
      return { ok: true };
    }

    if (mode === 'official-airindia-experimental') {
      if (hasVisibleAuthGate(doc)) {
        return { ok: false, reason: 'auth_gate_visible' };
      }

      const pathname = (urlObj && urlObj.pathname ? urlObj.pathname : '').toLowerCase();
      if (BLOCKED_OFFICIAL_PATH_REGEX.test(pathname)) {
        return { ok: false, reason: 'non_summary_route' };
      }

      const rootEl = doc.body || doc.documentElement;
      const elements = collectElements(rootEl);
      let hasAccountSummaryHeading = false;
      let hasMaharajaClubContext = false;

      for (let i = 0; i < elements.length; i += 1) {
        const el = elements[i];
        if (!isElementVisible(el, doc)) continue;
        const tag = String(el.tagName || '').toUpperCase();
        const role = String(getAttr(el, 'role') || '').toLowerCase();
        const isHeadingOrTab =
          tag === 'H1' ||
          tag === 'H2' ||
          tag === 'H3' ||
          tag === 'H4' ||
          role === 'heading' ||
          role === 'tab';

        if (!isHeadingOrTab) continue;
        const text = getVisibleText(el, doc);
        if (/account\s+summary|member\s+overview|my\s+account/i.test(text)) {
          hasAccountSummaryHeading = true;
        }
        if (/maharaja\s+club|maharaja\s+points/i.test(text)) {
          hasMaharajaClubContext = true;
        }
      }

      const urlLooksLikeMemberSummary =
        /maharaja|account-summary|my-account|loyalty|dashboard|profile/i.test(pathname);
      const bodyText = getVisibleText(rootEl, doc);
      const bodyHasSummaryAndProgram =
        /account\s+summary/i.test(bodyText) && /maharaja\s+club/i.test(bodyText);

      if (
        (hasAccountSummaryHeading && (hasMaharajaClubContext || urlLooksLikeMemberSummary)) ||
        (urlLooksLikeMemberSummary && bodyHasSummaryAndProgram)
      ) {
        return { ok: true };
      }

      return { ok: false, reason: 'not_account_summary_view' };
    }

    return { ok: false, reason: 'unsupported_mode' };
  }

  function parseStandalonePointsValue(rawText) {
    const text = normalizeText(rawText);
    if (!text) return null;
    if (/[.%₹$€£+\-–—/]|\b(?:inr|usd|eur|gbp)\b/i.test(text)) {
      return null;
    }
    const match = text.match(/^([\d,]+)(?:\s*(?:maharaja\s+)?(?:points?|pts))?$/i);
    if (!match) return null;

    const token = match[1];
    if (!/^(?:\d{1,3}(?:,\d{2,3})+|\d+)$/.test(token)) {
      return null;
    }

    const numeric = Number(token.replace(/,/g, ''));
    if (!Number.isSafeInteger(numeric)) return null;
    if (numeric < MIN_POINTS || numeric > MAX_POINTS) return null;
    return numeric;
  }

  function extractDistinctNumbersFromText(text) {
    const tokens = normalizeText(text).split(' ').filter(Boolean);
    const values = new Set();
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i];
      if (!/\d/.test(token)) continue;
      const parsed = parseStandalonePointsValue(token);
      if (parsed === null) return { valid: false, values: [] };
      values.add(parsed);
    }
    return { valid: true, values: [...values] };
  }

  function countMaharajaLabelsInSubtree(rootEl, doc) {
    const elements = collectElements(rootEl);
    let count = 0;
    for (let i = 0; i < elements.length; i += 1) {
      const el = elements[i];
      if (!isElementVisible(el, doc)) continue;
      if (el.children && el.children.length > 0) continue;
      const text = getVisibleText(el, doc);
      if (MAHARAJA_LABEL_REGEX.test(text) || MAHARAJA_INLINE_REGEX.test(text)) {
        count += 1;
      }
    }
    return count;
  }

  function findAdjacentOrScopedValue(labelEl, doc) {
    const siblingCandidates = [labelEl.nextElementSibling, labelEl.previousElementSibling];
    for (let i = 0; i < siblingCandidates.length; i += 1) {
      const sibling = siblingCandidates[i];
      if (!sibling || !isElementVisible(sibling, doc)) continue;
      const siblingText = getVisibleText(sibling, doc);
      if (!siblingText || EXCLUDED_CONTEXT_REGEX.test(siblingText)) continue;
      const parsed = parseStandalonePointsValue(siblingText);
      if (parsed !== null) {
        return { ok: true, value: parsed };
      }
    }

    let container = labelEl.parentElement;
    for (let depth = 0; depth < 2 && container; depth += 1) {
      if (!isElementVisible(container, doc)) return { ok: false, reason: 'hidden_container' };
      const containerText = getVisibleText(container, doc);
      if (EXCLUDED_CONTEXT_REGEX.test(containerText)) {
        return { ok: false, reason: 'excluded_context_in_container' };
      }
      if (countMaharajaLabelsInSubtree(container, doc) > 1) {
        return { ok: false, reason: 'multiple_labels_in_container' };
      }

      // Strip the label phrase itself and inspect remaining standalone numeric tokens.
      const labelText = getVisibleText(labelEl, doc);
      const remainder = normalizeText(containerText.replace(labelText, ' '));
      const withoutUnit = normalizeText(
        remainder.replace(/\b(?:redeemable\s+reward\s+points\s*\(fixture\)|maharaja\s+points?|points?|pts)\b/gi, ' ')
      );
      const extracted = extractDistinctNumbersFromText(withoutUnit);
      if (!extracted.valid) {
        return { ok: false, reason: 'invalid_number_format_in_container' };
      }
      if (extracted.values.length > 1) {
        return { ok: false, reason: 'ambiguous_numbers_in_container' };
      }
      if (extracted.values.length === 1) {
        return { ok: true, value: extracted.values[0] };
      }
      container = container.parentElement;
    }

    return { ok: false, reason: 'no_nearby_value' };
  }

  function extractMaharajaPointsFromDocument(doc, urlString) {
    const originInfo = classifyTargetOrigin(urlString);
    if (!originInfo.ok) {
      return { ok: false, reason: originInfo.reason };
    }

    const summaryGate = isAccountSummaryView(doc, originInfo.url, originInfo.mode);
    if (!summaryGate.ok) {
      return {
        ok: false,
        reason: summaryGate.reason,
        mode: originInfo.mode,
        experimental: originInfo.experimental,
      };
    }

    const rootEl = doc.body || doc.documentElement;
    const elements = collectElements(rootEl);
    const candidateValues = [];
    let sawExcludedOrAmbiguous = false;

    for (let i = 0; i < elements.length; i += 1) {
      const el = elements[i];
      if (!isElementVisible(el, doc)) continue;

      const hasChildElements = Boolean(el.children && el.children.length > 0);
      if (hasChildElements) continue;

      const text = getVisibleText(el, doc);
      if (!text) continue;
      if (EXCLUDED_CONTEXT_REGEX.test(text)) continue;

      const inlineMatch = text.match(MAHARAJA_INLINE_REGEX);
      if (inlineMatch) {
        const parsed = parseStandalonePointsValue(inlineMatch[1]);
        if (parsed !== null) {
          candidateValues.push(parsed);
        } else {
          sawExcludedOrAmbiguous = true;
        }
        continue;
      }

      if (MAHARAJA_LABEL_REGEX.test(text)) {
        const resolved = findAdjacentOrScopedValue(el, doc);
        if (resolved.ok) {
          candidateValues.push(resolved.value);
        } else if (
          resolved.reason === 'ambiguous_numbers_in_container' ||
          resolved.reason === 'invalid_number_format_in_container'
        ) {
          sawExcludedOrAmbiguous = true;
        }
      }
    }

    const uniqueValues = [...new Set(candidateValues)];
    if (uniqueValues.length > 1) {
      return {
        ok: false,
        reason: 'ambiguous_maharaja_points',
        values: uniqueValues,
        mode: originInfo.mode,
        experimental: originInfo.experimental,
      };
    }

    if (uniqueValues.length === 0) {
      return {
        ok: false,
        reason: sawExcludedOrAmbiguous
          ? 'ambiguous_maharaja_points'
          : 'no_maharaja_points_found',
        mode: originInfo.mode,
        experimental: originInfo.experimental,
      };
    }

    const balance = uniqueValues[0];
    return {
      ok: true,
      payload: {
        providerId: 'air-india',
        programName: 'Air India Maharaja Club',
        balance,
        unit: 'points',
        sourceMode: originInfo.mode,
        sourceHost: originInfo.host,
        experimental: originInfo.experimental,
        adapterStatus: originInfo.experimental
          ? 'experimental-unverified-live'
          : 'verified-local-fixture',
        capturedAt: new Date().toISOString(),
      },
    };
  }

  function validateIncomingPayload(rawPayload) {
    if (!rawPayload || typeof rawPayload !== 'object') {
      return { ok: false, reason: 'invalid_payload_object' };
    }
    if (rawPayload.providerId !== 'air-india') {
      return { ok: false, reason: 'invalid_provider' };
    }
    if (rawPayload.programName !== 'Air India Maharaja Club') {
      return { ok: false, reason: 'invalid_program_name' };
    }
    if (rawPayload.unit !== 'points') {
      return { ok: false, reason: 'invalid_unit' };
    }
    if (
      typeof rawPayload.balance !== 'number' ||
      !Number.isSafeInteger(rawPayload.balance) ||
      rawPayload.balance < MIN_POINTS ||
      rawPayload.balance > MAX_POINTS
    ) {
      return { ok: false, reason: 'invalid_balance_bounds' };
    }

    const mode = rawPayload.sourceMode;
    const host = rawPayload.sourceHost;
    if (mode === 'synthetic-fixture') {
      if (!ALLOWED_LOCAL_HOSTS.has(host) || rawPayload.experimental !== false) {
        return { ok: false, reason: 'mismatched_fixture_metadata' };
      }
    } else if (mode === 'official-airindia-experimental') {
      if (host !== OFFICIAL_AIRINDIA_HOST || rawPayload.experimental !== true) {
        return { ok: false, reason: 'mismatched_official_metadata' };
      }
    } else {
      return { ok: false, reason: 'invalid_source_mode' };
    }

    return {
      ok: true,
      payload: {
        providerId: 'air-india',
        programName: 'Air India Maharaja Club',
        balance: rawPayload.balance,
        unit: 'points',
        sourceMode: mode,
        sourceHost: host,
        experimental: rawPayload.experimental,
        adapterStatus:
          mode === 'official-airindia-experimental'
            ? 'experimental-unverified-live'
            : 'verified-local-fixture',
        capturedAt:
          typeof rawPayload.capturedAt === 'string' && rawPayload.capturedAt.trim()
            ? rawPayload.capturedAt
            : new Date().toISOString(),
      },
    };
  }

  return {
    MIN_POINTS,
    MAX_POINTS,
    SYNTHETIC_FIXTURE_MARKER,
    SYNTHETIC_FIXTURE_PATH_PREFIX,
    OFFICIAL_AIRINDIA_HOST,
    classifyTargetOrigin,
    isElementVisible,
    hasVisibleAuthGate,
    isAccountSummaryView,
    parseStandalonePointsValue,
    extractMaharajaPointsFromDocument,
    validateIncomingPayload,
  };
});
