/**
 * Read-only WebView observer script for the local iOS Virgin Atlantic Flying Club pilot.
 *
 * Security invariants:
 * - Strict exact HTTPS first-party origin check (https://www.virginatlantic.com, top frame only)
 * - Flying Club account overview route + explicit heading or member-identity gate
 * - Zero automatic clicks, zero form submissions, zero DOM mutation
 * - Never reads cookies, localStorage, sessionStorage, tokens, iframe documents, or network responses
 * - Pauses on visible auth/OTP inputs, on login routes, and when a summary route
 *   stays empty past a 6-second skeleton grace
 * - Redeemable Virgin Points stay separate from Tier Points, Companion Voucher, Upgrade Voucher, and promos
 * - Publishes only after memberId|balance|tier stays unchanged for 1.25s (3s when the balance is 0)
 */
export function buildVirginAtlanticPilotScript(
  allowedOrigin = 'https://www.virginatlantic.com',
): string {
  const originLiteral = JSON.stringify(allowedOrigin);
  return String.raw`
(function () {
  if (location.origin !== ${originLiteral} || window.top !== window) return;
  if (window.libreMilesVirginAtlanticPilot && window.libreMilesVirginAtlanticPilot.active) return;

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

  const SUMMARY_PATH_RE = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?flying-club\/account\/overview(?:\/|$)/i;
  const LOGIN_PATH_RE = /(?:^|\/)(?:login|sign-in|signin)(?:\/|$|\.)/i;
  const SUMMARY_HEADING_RE = /^(?:Flying Club|Virgin Atlantic Flying Club|My Account|Account|Profile|Dashboard|Overview)$/i;
  const MEMBER_ID_RE = /^\d{10}$/;
  const MEMBER_LABEL_ONLY_RE = /^(?:Flying Club\s+(?:membership\s+)?(?:number|no\.?|id|#)|(?:Virgin(?:\s+Atlantic)?\s+)?(?:membership|member)\s+(?:number|no\.?|id|#))\s*:?$/i;
  const MEMBER_INLINE_RE = /^(?:(?:Flying Club|Virgin(?:\s+Atlantic)?)\s+)?(?:(?:membership|member)\s+)?(?:number|no\.?|id|#)\s*:?\s*#?(\d[\d\s-]*\d)$/i;
  const POINTS_LABEL_RE = /^(?:Your\s+)?(?:Virgin\s+Points|Points\s+balance|Available\s+points)\s*:?$/i;
  const POINTS_INLINE_RE = /^(?:Your\s+)?(?:Virgin\s+Points|Points\s+balance|Available\s+points)\s*:?\s*(\d{1,3}(?:[\s.,]\d{3})+|\d+)(?:\s+points)?$/i;
  const POINTS_SUFFIX_RE = /^(\d{1,3}(?:[\s.,]\d{3})+|\d+)\s+(?:Virgin\s+Points|Points\s+balance|Available\s+points)$/i;
  const POINTS_AMOUNT_RE = /^(\d{1,3}(?:[\s.,]\d{3})+|\d+)\s+points$/i;
  const TIER_SCAN_STOP_RE = /^(?:Start your journey|You have|Virgin Points|Your Virgin Points)\b/i;
  const NUMBER_ONLY_RE = /^#?(\d{1,3}(?:[\s.,]\d{3})+|\d+)$/;
  const REJECT_RE = /\b(?:tier\s+points|companion\s+voucher|upgrade\s+voucher|earn|bonus|qualify|needed|required|away\s+from|to\s+reach)\b/i;
  const TIER_LABEL_RE = /^(?:Membership tier|Current tier|Current Flying Club tier|Your current tier|Your tier|Tier status|Your status|Current status)\s*:?\s*(.*)$/i;
  const LOGIN_WALL_RE = /^(?:Sign in|Log in|Login|Create an account)$/i;
  const LOGOUT_RE = /^(?:log\s*out|sign\s*out|logout)$/i;
  const STANDALONE_MEMBER_CONTEXT_RE = /^(?:hi,|hello,|virgin(?:\s+atlantic)?|flying\s+club|profile|red|silver|gold)$/i;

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
    if (normalized.startsWith('flying club ')) {
      normalized = normalized.slice('flying club '.length).trim();
    }
    if (normalized.startsWith('virgin ')) {
      normalized = normalized.slice('virgin '.length).trim();
    }
    if (normalized === 'red') return 'Red';
    if (normalized === 'silver') return 'Silver';
    if (normalized === 'gold') return 'Gold';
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

  function isVisibleAuthPresent() {
    return [...document.querySelectorAll(
      'input[type="password"], input[autocomplete="one-time-code"], input[autocomplete="username"], input[type="email"], input[type="tel"]'
    )].some(visible);
  }

  function publish(memberId, balance, tier, pointsExpiry) {
    sent = true;
    clearInterval(timer);
    window.ReactNativeWebView.postMessage(JSON.stringify({
      type: 'virgin-atlantic-summary',
      memberId,
      balance,
      tier,
      pointsExpiry,
    }));
  }

  function inspect() {
    if (window.libreMilesPartnerHandoff === 'paused') return;
    if (sent || !document.body) return;

    if (isVisibleAuthPresent()) {
      window.libreMilesPartnerHandoff = 'paused';
      progress('virgin-atlantic-verification');
      return;
    }

    const lines = String(document.body.innerText || '').split(/\n/).map(normalize).filter(Boolean);

    if (isLoginPath()) {
      window.libreMilesPartnerHandoff = 'paused';
      progress('virgin-atlantic-verification');
      return;
    }

    if (!isSummaryPath()) {
      let hasMember = false;
      for (let i = 0; i < lines.length; i += 1) {
        if (memberIdFromLine(lines[i], lines[i + 1] || '', lines[i - 1] || '')) hasMember = true;
      }
      if (hasMember && lines.some((line) => LOGOUT_RE.test(line))) {
        progress('virgin-atlantic-signed-in');
        return;
      }
      window.libreMilesPartnerHandoff = 'paused';
      progress('virgin-atlantic-verification');
      return;
    }

    let hasIdentity = false;
    for (let i = 0; i < lines.length; i += 1) {
      if (memberIdFromLine(lines[i], lines[i + 1] || '', lines[i - 1] || '')) hasIdentity = true;
    }
    if (lines.some((line) => LOGIN_WALL_RE.test(line)) && !hasIdentity) {
      window.libreMilesPartnerHandoff = 'paused';
      progress('virgin-atlantic-verification');
      return;
    }

    const hasHeading = lines.some((line) => SUMMARY_HEADING_RE.test(line));
    if (!hasHeading && !hasIdentity) {
      if (Date.now() - startedAt > 6000) {
        window.libreMilesPartnerHandoff = 'paused';
        progress('virgin-atlantic-verification');
        return;
      }
      progress('virgin-atlantic-checking');
      return;
    }

    progress('virgin-atlantic-checking');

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
        for (let j = i + 1; j < Math.min(lines.length, i + 8); j += 1) {
          if (TIER_SCAN_STOP_RE.test(lines[j])) break;
          const scanTier = canonicalTier(lines[j]);
          if (scanTier) {
            memberCardTiers.add(scanTier);
            break;
          }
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

      const inlineBalance = line.match(POINTS_INLINE_RE);
      if (inlineBalance && inlineBalance[1]) addBalance(inlineBalance[1]);
      const suffixBalance = line.match(POINTS_SUFFIX_RE);
      if (suffixBalance && suffixBalance[1]) addBalance(suffixBalance[1]);
      const amountBalance = line.match(POINTS_AMOUNT_RE);
      if (amountBalance && amountBalance[1] && !REJECT_RE.test(prev)) {
        if (POINTS_LABEL_RE.test(prev) || POINTS_LABEL_RE.test(next)) addBalance(amountBalance[1]);
      }

      if (NUMBER_ONLY_RE.test(line) && !normalizeMemberId(line)) {
        const prevIsPoints = POINTS_LABEL_RE.test(prev);
        const nextIsPoints = POINTS_LABEL_RE.test(next);
        if (REJECT_RE.test(prev)) {
          // Tier Points, vouchers, and promo amounts are never redeemable Virgin Points.
        } else if (prevIsPoints) {
          addBalance(line);
        } else if (nextIsPoints && !REJECT_RE.test(next)) {
          addBalance(line);
        }
      }
    }

    if (memberIds.size !== 1 || balances.size !== 1) {
      progress('virgin-atlantic-checking');
      return;
    }

    const capturedBalance = [...balances][0];
    const resolvedTier =
      memberCardTiers.size === 1
        ? [...memberCardTiers][0]
        : tiers.size === 1
          ? [...tiers][0]
          : undefined;
    const candidateMemberId = [...memberIds][0];
    const now = Date.now();

    const candidateKey = candidateMemberId + '|' + capturedBalance + '|' + (resolvedTier || '');
    if (candidateKey !== lastCandidateKey) {
      lastCandidateKey = candidateKey;
      candidateSince = now;
      progress('virgin-atlantic-checking');
      return;
    }
    const minSettleMs = capturedBalance === 0 ? 3000 : 1250;
    if (now - candidateSince < minSettleMs) {
      progress('virgin-atlantic-checking');
      return;
    }

    publish(candidateMemberId, capturedBalance, resolvedTier, undefined);
  }

  const timer = setInterval(inspect, 250);
  window.libreMilesVirginAtlanticPilot = {
    active: true,
    stop: () => clearInterval(timer),
  };
  window.addEventListener('pagehide', () => clearInterval(timer), { once: true });
  inspect();
})();
true;
`;
}

export const VIRGIN_ATLANTIC_SUMMARY_SCRIPT = buildVirginAtlanticPilotScript();
