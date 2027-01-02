import type { QatarBalanceIdentity } from './sync';

/**
 * Read-only WebView observer script for the local iOS Qatar Privilege Club pilot.
 *
 * Security invariants:
 * - Strict exact HTTPS first-party origin check (https://www.qatarairways.com, top frame only)
 * - Privilege Club post-login dashboard route + explicit heading or member-identity gate
 * - Zero automatic clicks, zero form submissions, zero DOM mutation
 * - Never reads cookies, localStorage, sessionStorage, tokens, iframe documents, or network responses
 * - Pauses on visible auth/OTP inputs and on login routes
 * - Reports an unavailable balance when a dashboard stays incomplete
 * - Redeemable Avios stay separate from Qpoints, Qcredits, oneworld progress, and promos
 * - Publishes only after memberId|balance|tier stays unchanged for 1.25s (3s when the balance is 0)
 */
export function buildQatarPilotScript(
  allowedOrigin = 'https://www.qatarairways.com',
  balancePage?: QatarBalanceIdentity & { path: string },
): string {
  const originLiteral = JSON.stringify(allowedOrigin);
  return String.raw`
(function () {
  if (location.origin !== ${originLiteral} || window.top !== window) return;
  if (window.libreMilesQatarPilot && window.libreMilesQatarPilot.active) return;
  window.libreMilesQatarPilot?.stop?.();
  const balancePage = ${JSON.stringify(balancePage ?? null)};

  let sent = false;
  let lastStage;
  let lastCandidateKey = '';
  let candidateSince = 0;
  const startedAt = Date.now();
  function progress(stage) {
    if (stage === lastStage) return;
    lastStage = stage;
    window.ReactNativeWebView.postMessage(stage);
  }

  const normalize = (value) => String(value || '').replace(/\s+/g, ' ').trim();
  const visible = (el) => {
    if (!el) return false;
    if (el.closest && el.closest('[hidden], [aria-hidden="true"]')) return false;
    if (typeof el.getClientRects === 'function' && el.getClientRects().length === 0) return false;
    if (typeof getComputedStyle === 'function') {
      const cs = getComputedStyle(el);
      if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return false;
    }
    return true;
  };

  const SUMMARY_PATH_RE = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?privilege-club\/postlogin(?:\/|$|\.)/i;
  const LOGIN_PATH_RE = /(?:^|\/)(?:login(?:page)?(?:\.mobile)?(?:\.html)?|sign-in|signin)(?:\/|$|\.)/i;
  const SUMMARY_HEADING_RE = /^(?:My dashboard|Dashboard|Privilege Club|Qatar Privilege Club|Account Summary|My Account|Account)$/i;
  const MEMBER_ID_RE = /^\d{9,11}$/;
  const MEMBER_LABEL_ONLY_RE = /^(?:Privilege Club\s+(?:membership\s+)?(?:number|no\.?|id|#)|(?:Qatar(?:\s+Airways)?\s+)?(?:membership|member)\s+(?:number|no\.?|id|#))\s*:?$/i;
  const MEMBER_INLINE_RE = /^(?:(?:Privilege Club|Qatar(?:\s+Airways)?)\s+)?(?:(?:membership|member)\s+)?(?:number|no\.?|id|#)\s*:?\s*#?(\d[\d\s-]*\d)$/i;
  const AVIOS_LABEL_RE = /^(?:Total\s+Avios(?:\s+balance)?|Avios(?:\s+balance)?|Available\s+Avios|My\s+Avios)\s*:?$/i;
  const AVIOS_INLINE_RE = /^(?:Total\s+Avios(?:\s+balance)?|Avios(?:\s+balance)?|Available\s+Avios|My\s+Avios)\s*:?\s*(\d{1,3}(?:[\s.,]\d{3})+|\d+)$/i;
  const AVIOS_SUFFIX_RE = /^(\d{1,3}(?:[\s.,]\d{3})+|\d+)\s+(?:Total\s+)?(?:Available\s+|My\s+)?Avios(?:\s+balance)?$/i;
  const NUMBER_ONLY_RE = /^#?(\d{1,3}(?:[\s.,]\d{3})+|\d+)$/;
  const REJECT_RE = /\b(?:qpoints|qcredits|oneworld|earn|bonus|upgrade|qualify|needed|required|away\s+from|to\s+reach)\b/i;
  const TIER_LABEL_RE = /^(?:Membership tier|Current tier|Current Privilege Club tier|Your current tier|Your tier|Tier status|Your status|Current status)\s*:?\s*(.*)$/i;
  const LOGIN_WALL_RE = /^(?:Sign in|Log in|Login|Create an account)$/i;
  const LOGOUT_RE = /^(?:log\s*out|sign\s*out|logout)$/i;
  const STANDALONE_MEMBER_CONTEXT_RE = /^(?:hi,|hello,|qatar(?:\s+airways)?|privilege\s+club|your\s+digital\s+card|my\s+dashboard|burgundy|silver|gold|platinum)$/i;

  function parseSafeAmount(raw) {
    const compact = String(raw || '').replace(/\s/g, '');
    let digits = compact;
    if (/^\d{1,3}(?:[.,]\d{3})+$/.test(compact)) digits = compact.replace(/[.,]/g, '');
    if (!/^\d+$/.test(digits)) return null;
    const num = Number(digits);
    return Number.isSafeInteger(num) && num >= 0 && num <= 50000000 ? num : null;
  }

  function normalizeMemberId(raw) {
    const digits = String(raw || '').replace(/[#\s-]/g, '');
    return MEMBER_ID_RE.test(digits) ? digits : null;
  }

  function canonicalTier(raw) {
    let normalized = String(raw || '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (!normalized) return '';
    let stripped = true;
    while (stripped) {
      stripped = false;
      const withoutSuffix = normalized.replace(/\s+(?:member|status|tier)$/, '');
      if (withoutSuffix !== normalized) {
        normalized = withoutSuffix;
        stripped = true;
      }
    }
    if (normalized.startsWith('privilege club ')) {
      normalized = normalized.slice('privilege club '.length).trim();
    }
    if (normalized.startsWith('qatar ')) {
      normalized = normalized.slice('qatar '.length).trim();
    }
    if (normalized === 'burgundy') return 'Burgundy';
    if (normalized === 'silver') return 'Silver';
    if (normalized === 'gold') return 'Gold';
    if (normalized === 'platinum') return 'Platinum';
    return '';
  }

  function memberIdFromLine(line, next, prev) {
    const inline = line.match(MEMBER_INLINE_RE);
    if (inline && inline[1]) {
      const fromInline = normalizeMemberId(inline[1]);
      if (fromInline) return fromInline;
    }
    if (MEMBER_LABEL_ONLY_RE.test(line)) {
      const fromNext = normalizeMemberId(next || '');
      if (fromNext) return fromNext;
    }
    if (/^#?[\d\s-]+$/.test(line) && prev && (canonicalTier(prev) || STANDALONE_MEMBER_CONTEXT_RE.test(prev))) {
      const standalone = normalizeMemberId(line);
      if (standalone) return standalone;
    }
    return null;
  }

  function isSummaryPath() {
    const path = location.pathname || '';
    if (LOGIN_PATH_RE.test(path)) return false;
    return SUMMARY_PATH_RE.test(path);
  }

  function isLoginPath() {
    return LOGIN_PATH_RE.test(location.pathname || '');
  }

  function isVisibleAuthPresent(includeContactFields) {
    return [...document.querySelectorAll(
      includeContactFields
        ? 'input[type="email"], input[type="tel"]'
        : 'input[type="password"], input[autocomplete="one-time-code"], input[autocomplete="username"]'
    )].some(visible);
  }

  function publish(memberId, balance, tier, metadata) {
    sent = true;
    clearInterval(timer);
    window.ReactNativeWebView.postMessage(JSON.stringify({
      type: 'qatar-summary',
      memberId,
      balance,
      tier,
      ...metadata,
    }));
  }

  function inspect() {
    if (window.libreMilesPartnerHandoff === 'paused') return;
    if (sent || !document.body) return;

    if (isVisibleAuthPresent(false)) {
      window.libreMilesPartnerHandoff = 'paused';
      progress('qatar-verification');
      return;
    }

    const lines = String(document.body.innerText || '').split(/\n/).map(normalize).filter(Boolean);

    if (isLoginPath()) {
      window.libreMilesPartnerHandoff = 'paused';
      progress('qatar-verification');
      return;
    }

    if (balancePage && location.pathname === balancePage.path) {
      const amounts = [...document.querySelectorAll('.privilege_details > .balance')].filter(visible);
      const balance = amounts.length === 1 ? parseSafeAmount(amounts[0].innerText.trim()) : null;
      const validity = document.querySelector('.privilege_details .privilege-valid-date-field');
      const validUntil = visible(validity) ? validity.innerText.trim().slice(0, 40) : undefined;
      settle(balancePage.memberId, balance, balancePage.tier, { validUntil });
      return;
    }

    if (!isSummaryPath()) {
      let hasMember = false;
      for (let i = 0; i < lines.length; i += 1) {
        if (memberIdFromLine(lines[i], lines[i + 1] || '', lines[i - 1] || '')) hasMember = true;
      }
      if (hasMember && lines.some((line) => LOGOUT_RE.test(line))) {
        progress('qatar-signed-in');
        return;
      }
      window.libreMilesPartnerHandoff = 'paused';
      progress('qatar-verification');
      return;
    }

    let hasIdentity = false;
    for (let i = 0; i < lines.length; i += 1) {
      if (memberIdFromLine(lines[i], lines[i + 1] || '', lines[i - 1] || '')) hasIdentity = true;
    }
    // Contact fields can also appear on an authenticated dashboard.
    if (!hasIdentity && isVisibleAuthPresent(true) && lines.some((line) => LOGIN_WALL_RE.test(line))) {
      window.libreMilesPartnerHandoff = 'paused';
      progress('qatar-verification');
      return;
    }

    const hasHeading = lines.some((line) => SUMMARY_HEADING_RE.test(line));
    if (!hasHeading && !hasIdentity) {
      progress(Date.now() - startedAt > 10000 ? 'qatar-summary-unavailable' : 'qatar-checking');
      return;
    }

    const memberIds = new Set();
    const memberCardTiers = new Set();
    const balances = new Set();
    const tiers = new Set();

    function addBalance(raw) {
      if (normalizeMemberId(raw)) return;
      const amount = parseSafeAmount(raw);
      if (amount !== null) balances.add(amount);
    }

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const prev = lines[i - 1] || '';
      const next = lines[i + 1] || '';
      const afterNext = lines[i + 2] || '';

      const memberId = memberIdFromLine(line, next, prev);
      if (memberId) {
        memberIds.add(memberId);
        const prevTier = canonicalTier(prev);
        const nextTier = canonicalTier(next);
        const afterTier = canonicalTier(afterNext);
        if (prevTier) memberCardTiers.add(prevTier);
        if (MEMBER_LABEL_ONLY_RE.test(line)) {
          if (afterTier) memberCardTiers.add(afterTier);
        } else if (nextTier) {
          memberCardTiers.add(nextTier);
        }
      }

      if (REJECT_RE.test(line)) continue;

      const labeledTier = line.match(TIER_LABEL_RE);
      if (labeledTier && normalize(labeledTier[1])) {
        const tierName = canonicalTier(labeledTier[1]);
        if (tierName) tiers.add(tierName);
      } else if (labeledTier && next && !REJECT_RE.test(next)) {
        const tierName = canonicalTier(next);
        if (tierName) tiers.add(tierName);
      } else if (!labeledTier) {
        const tierName = canonicalTier(line);
        if (tierName) tiers.add(tierName);
      }

      const inlineBalance = line.match(AVIOS_INLINE_RE);
      if (inlineBalance && inlineBalance[1]) addBalance(inlineBalance[1]);
      const suffixBalance = line.match(AVIOS_SUFFIX_RE);
      if (suffixBalance && suffixBalance[1]) addBalance(suffixBalance[1]);

      if (NUMBER_ONLY_RE.test(line) && !normalizeMemberId(line)) {
        const prevIsAvios = AVIOS_LABEL_RE.test(prev);
        const nextIsAvios = AVIOS_LABEL_RE.test(next);
        if (REJECT_RE.test(prev)) {
          // Qpoints, Qcredits, and promo amounts are never redeemable Avios.
        } else if (prevIsAvios) {
          addBalance(line);
        } else if (nextIsAvios && !REJECT_RE.test(next)) {
          addBalance(line);
        }
      }
    }

    const resolvedTier =
      memberCardTiers.size === 1
        ? [...memberCardTiers][0]
        : tiers.size === 1
          ? [...tiers][0]
          : undefined;
    if (memberIds.size === 1 &&
        /^\/[a-z]{2}(?:-[a-z]{2})?\/privilege-club\/postlogin\/dashboardqrpcuser\.html$/i.test(location.pathname)) {
      sent = true;
      clearInterval(timer);
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'qatar-balance-identity', memberId: [...memberIds][0], tier: resolvedTier,
      }));
      return;
    }
    settle(
      memberIds.size === 1 ? [...memberIds][0] : null,
      balances.size === 1 ? [...balances][0] : null,
      resolvedTier
    );
  }

  function settle(candidateMemberId, capturedBalance, resolvedTier, metadata) {
    const now = Date.now();
    if (!candidateMemberId || capturedBalance === null) {
      lastCandidateKey = '';
      progress(now - startedAt > 10000 ? 'qatar-summary-unavailable' : 'qatar-checking');
      return;
    }

    const candidateKey = JSON.stringify([candidateMemberId, capturedBalance, resolvedTier, metadata]);
    if (candidateKey !== lastCandidateKey) {
      lastCandidateKey = candidateKey;
      candidateSince = now;
      progress('qatar-checking');
      return;
    }
    const minSettleMs = metadata || capturedBalance === 0 ? 3000 : 1250;
    if (now - candidateSince < minSettleMs) {
      progress('qatar-checking');
      return;
    }

    publish(candidateMemberId, capturedBalance, resolvedTier, metadata);
  }

  const timer = setInterval(inspect, 250);
  window.libreMilesQatarPilot = {
    active: true,
    stop: () => clearInterval(timer),
  };
  window.addEventListener('pagehide', () => clearInterval(timer), { once: true });
  inspect();
})();
true;
`;
}

export const QATAR_SUMMARY_SCRIPT = buildQatarPilotScript();
