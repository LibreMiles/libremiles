/**
 * Read-only WebView observer script for the local iOS Marriott Bonvoy pilot.
 *
 * Security invariants:
 * - Strict exact HTTPS first-party origin check (https://www.marriott.com, top frame only)
 * - Loyalty account summary route + explicit heading or member-identity gate
 * - Zero automatic clicks, zero form submissions, zero DOM mutation
 * - Never reads cookies, localStorage, sessionStorage, tokens, iframe documents, or network responses
 * - Pauses on visible auth/OTP inputs, on /sign-in.mi, and when a summary route
 *   stays empty past a 6-second skeleton grace
 * - Redeemable Points stay separate from Elite Night Credits, nights, spend, stays, and promos
 */
export function buildMarriottPilotScript(
  allowedOrigin = 'https://www.marriott.com',
): string {
  const originLiteral = JSON.stringify(allowedOrigin);
  return String.raw`
(function () {
  if (location.origin !== ${originLiteral} || window.top !== window) return;
  if (window.libreMilesMarriottPilot && window.libreMilesMarriottPilot.active) return;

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

  const SUMMARY_PATH_RE = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?loyalty\/myAccount(?:\/|$|\.)/i;
  const SIGN_IN_PATH_RE = /\/sign-in\.mi(?:\/|$)/i;
  const SUMMARY_HEADING_RE = /^(?:My Account|Account Summary|Account Overview|Account|Marriott Bonvoy|My Marriott Bonvoy|Overview|Activity)$/i;
  const MEMBER_ID_RE = /^\d{9}$/;
  const MEMBER_LABEL_ONLY_RE = /^(?:(?:Marriott\s+Bonvoy|Bonvoy)\s+)?(?:Membership|Member)\s+(?:Number|No\.?|ID|#)\s*:?$/i;
  const MEMBER_INLINE_RE = /^(?:(?:Marriott\s+Bonvoy|Bonvoy)\s+)?(?:Membership|Member)\s+(?:Number|No\.?|ID|#)\s*:?\s*(\d[\d\s-]*\d)$/i;
  const POINTS_LABEL_RE = /^(?:(?:Available|My|Total|Current)\s+)?(?:Marriott\s+Bonvoy\s+)?Points(?:\s+Balance)?\s*:?$/i;
  const POINTS_INLINE_RE = /^(?:(?:Available|My|Total|Current)\s+)?(?:Marriott\s+Bonvoy\s+)?Points(?:\s+Balance)?\s*:?\s*(\d{1,3}(?:[\s.,]\d{3})+|\d+)$/i;
  const POINTS_SUFFIX_RE = /^(\d{1,3}(?:[\s.,]\d{3})+|\d+)\s+(?:Marriott\s+Bonvoy\s+)?Points(?:\s+Balance)?$/i;
  const NUMBER_ONLY_RE = /^(\d{1,3}(?:[\s.,]\d{3})+|\d+)$/;
  const REJECT_RE = /\b(?:elite\s+night\s+credits?|nights?\s+this\s+year|annual\s+qualifying\s+spend|lifetime\s+nights?|stays?|bonus|next\s+tier|to\s+reach|needed|required|away\s+from|earn\s+up\s+to|per\s+night|per\s+dollar|qualify|spend)\b/i;
  const TIER_LABEL_RE = /^(?:Membership tier|Current tier|Your current tier|Your tier|Tier status|Your status|Current status|Elite status|Elite level)\s*:?\s*(.*)$/i;
  const LOGIN_WALL_RE = /^(?:Sign in|Log in|Login|Create an account)$/i;
  const LOGOUT_RE = /^(?:log\s*out|sign\s*out|logout)$/i;
  const EXPIRY_POINTS_RE = /^points?\s+expir(?:e|es|ing|y|ation)\b/i;
  const EXPIRY_AMOUNT_RE = /^(\d{1,3}(?:[\s.,]\d{3})+|\d+)(?:\s+(?:Marriott\s+Bonvoy\s+)?Points?)?$/i;
  const EXPIRY_INLINE_RE = /^(\d{1,3}(?:[\s.,]\d{3})+|\d+)\s+(?:Marriott\s+Bonvoy\s+)?Points?\s+(?:will\s+)?expir(?:e|es|ing|y|ation)?(?:\s+(?:in|on|by))?(?:\s+\d{1,2})?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(20\d{2})$/i;
  const EXPIRY_MONTH_YEAR_RE = /^(?:in|on|by)?\s*(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(20\d{2})$/i;
  const EXPIRES_DATE_LINE_RE = /^expires\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2},?\s+(20\d{2})$/i;
  const STANDALONE_MEMBER_CONTEXT_RE = /^(?:hi,|marriott\s+bonvoy|overview$)/i;
  const MONTH_MAP = {
    jan: 1, january: 1,
    feb: 2, february: 2,
    mar: 3, march: 3,
    apr: 4, april: 4,
    may: 5,
    jun: 6, june: 6,
    jul: 7, july: 7,
    aug: 8, august: 8,
    sep: 9, sept: 9, september: 9,
    oct: 10, october: 10,
    nov: 11, november: 11,
    dec: 12, december: 12,
  };

  function parseSafeAmount(raw) {
    const compact = String(raw || '').replace(/\s/g, '');
    let digits = compact;
    if (/^\d{1,3}(?:[.,]\d{3})+$/.test(compact)) digits = compact.replace(/[.,]/g, '');
    if (!/^\d+$/.test(digits)) return null;
    const num = Number(digits);
    return Number.isSafeInteger(num) && num >= 0 && num <= 50000000 ? num : null;
  }

  function normalizeMemberId(raw) {
    const digits = String(raw || '').replace(/[\s-]/g, '');
    return MEMBER_ID_RE.test(digits) ? digits : null;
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
    if (MEMBER_ID_RE.test(line) && prev && (canonicalTier(prev) || STANDALONE_MEMBER_CONTEXT_RE.test(prev))) {
      return line;
    }
    return null;
  }

  function canonicalTier(raw) {
    let normalized = String(raw || '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (!normalized) return '';
    let stripped = true;
    while (stripped) {
      stripped = false;
      const withoutPrefix = normalized.replace(/^(?:marriott bonvoy|lifetime)\s+/, '');
      if (withoutPrefix !== normalized) {
        normalized = withoutPrefix;
        stripped = true;
      }
    }
    normalized = normalized.replace(/\s+(?:member|status|tier)$/, '');
    if (normalized === 'member') return 'Member';
    if (normalized === 'silver' || normalized === 'silver elite') return 'Silver Elite';
    if (normalized === 'gold' || normalized === 'gold elite') return 'Gold Elite';
    if (normalized === 'platinum' || normalized === 'platinum elite') return 'Platinum Elite';
    if (normalized === 'titanium' || normalized === 'titanium elite') return 'Titanium Elite';
    if (normalized === 'ambassador' || normalized === 'ambassador elite') return 'Ambassador Elite';
    return '';
  }

  function isSummaryPath() {
    return SUMMARY_PATH_RE.test(location.pathname || '');
  }

  function isSignInPath() {
    return SIGN_IN_PATH_RE.test(location.pathname || '');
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
      type: 'marriott-summary',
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
      progress('marriott-verification');
      return;
    }

    const lines = String(document.body.innerText || '').split(/\n/).map(normalize).filter(Boolean);

    if (isSignInPath()) {
      window.libreMilesPartnerHandoff = 'paused';
      progress('marriott-verification');
      return;
    }

    if (!isSummaryPath()) {
      let hasMember = false;
      for (let i = 0; i < lines.length; i += 1) {
        if (memberIdFromLine(lines[i], lines[i + 1] || '', lines[i - 1] || '')) hasMember = true;
      }
      if (hasMember && lines.some((line) => LOGOUT_RE.test(line))) {
        progress('marriott-signed-in');
        return;
      }
      window.libreMilesPartnerHandoff = 'paused';
      progress('marriott-verification');
      return;
    }

    let hasIdentity = false;
    for (let i = 0; i < lines.length; i += 1) {
      if (memberIdFromLine(lines[i], lines[i + 1] || '', lines[i - 1] || '')) hasIdentity = true;
    }
    if (lines.some((line) => LOGIN_WALL_RE.test(line)) && !hasIdentity) {
      window.libreMilesPartnerHandoff = 'paused';
      progress('marriott-verification');
      return;
    }

    const hasHeading = lines.some((line) => SUMMARY_HEADING_RE.test(line));
    if (!hasHeading && !hasIdentity) {
      if (Date.now() - startedAt > 6000) {
        window.libreMilesPartnerHandoff = 'paused';
        progress('marriott-verification');
        return;
      }
      progress('marriott-checking');
      return;
    }

    progress('marriott-checking');

    const memberIds = new Set();
    const memberCardTiers = new Set();
    const balances = new Set();
    const tiers = new Set();
    const expiries = [];

    function addBalance(raw) {
      if (normalizeMemberId(raw)) return;
      const amount = parseSafeAmount(raw);
      if (amount !== null) balances.add(amount);
    }

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const prev = lines[i - 1] || '';
      const next = lines[i + 1] || '';

      const memberId = memberIdFromLine(line, next, prev);
      if (memberId) {
        memberIds.add(memberId);
        const cardTier = canonicalTier(prev);
        if (cardTier) memberCardTiers.add(cardTier);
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

      if (NUMBER_ONLY_RE.test(line) && !normalizeMemberId(line)) {
        const prevIsPoints = POINTS_LABEL_RE.test(prev);
        const nextIsPoints = POINTS_LABEL_RE.test(next);
        const prevExpiresMatch = prev.match(EXPIRES_DATE_LINE_RE);
        const prevPrevIsPoints = POINTS_LABEL_RE.test(lines[i - 2] || '');
        if (prevPrevIsPoints && prevExpiresMatch && prevExpiresMatch[1] && prevExpiresMatch[2]) {
          const amount = parseSafeAmount(line);
          const month = MONTH_MAP[prevExpiresMatch[1].toLowerCase()];
          const year = Number(prevExpiresMatch[2]);
          if (amount !== null) {
            balances.add(amount);
            if (month && Number.isInteger(year) && year >= 2000 && year <= 2100) {
              expiries.push({ amount, month, year });
            }
          }
        } else if (REJECT_RE.test(prev) || EXPIRY_POINTS_RE.test(prev)) {
          // Nights, spend, bonus, and expiry amounts are never redeemable Points.
        } else if (prevIsPoints) {
          if (REJECT_RE.test(next) || EXPIRY_POINTS_RE.test(next)) {
            const following = lines[i + 2] || '';
            if (NUMBER_ONLY_RE.test(following) && !normalizeMemberId(following)) addBalance(line);
          } else {
            addBalance(line);
          }
        } else if (nextIsPoints && !REJECT_RE.test(next)) {
          addBalance(line);
        }
      }

      const inlineExpiry = line.match(EXPIRY_INLINE_RE);
      if (inlineExpiry && inlineExpiry[1] && inlineExpiry[2] && inlineExpiry[3]) {
        const amount = parseSafeAmount(inlineExpiry[1]);
        const month = MONTH_MAP[inlineExpiry[2].toLowerCase()];
        const year = Number(inlineExpiry[3]);
        if (amount !== null && month && Number.isInteger(year) && year >= 2000 && year <= 2100) {
          expiries.push({ amount, month, year });
        }
      }

      const expiryHeading = EXPIRY_POINTS_RE.test(line) && !REJECT_RE.test(line) && !REJECT_RE.test(prev);
      if (expiryHeading) {
        const windowLines = lines.slice(i + 1, i + 4);
        let amount = null;
        let date = null;
        for (let n = 0; n < windowLines.length; n += 1) {
          const candidate = windowLines[n];
          if (REJECT_RE.test(candidate)) break;
          if (amount === null) {
            const amtMatch = candidate.match(EXPIRY_AMOUNT_RE);
            if (amtMatch && amtMatch[1]) amount = parseSafeAmount(amtMatch[1]);
          }
          if (date === null) {
            const dateMatch = candidate.match(EXPIRY_MONTH_YEAR_RE);
            if (dateMatch && dateMatch[1] && dateMatch[2]) {
              const month = MONTH_MAP[dateMatch[1].toLowerCase()];
              const year = Number(dateMatch[2]);
              if (month && Number.isInteger(year) && year >= 2000 && year <= 2100) {
                date = { month, year };
              }
            }
          }
        }
        if (amount !== null && date !== null) {
          expiries.push({ amount, month: date.month, year: date.year });
        }
      }
    }

    if (memberIds.size !== 1 || balances.size !== 1) {
      progress('marriott-checking');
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

    // Marriott briefly renders "0" and then animates the points counter up to the real balance.
    // Wait until the exact balance/tier/memberId holds steady for 1.25s before publishing.
    const candidateKey = candidateMemberId + '|' + capturedBalance + '|' + (resolvedTier || '');
    if (candidateKey !== lastCandidateKey) {
      lastCandidateKey = candidateKey;
      candidateSince = now;
      progress('marriott-checking');
      return;
    }
    const minSettleMs = capturedBalance === 0 ? 3000 : 1250;
    if (now - candidateSince < minSettleMs) {
      progress('marriott-checking');
      return;
    }

    const uniqueExpiries = [...new Map(expiries.map((entry) => [entry.amount + '-' + entry.year + '-' + entry.month, entry])).values()];
    publish(
      candidateMemberId,
      capturedBalance,
      resolvedTier,
      uniqueExpiries.length === 1 ? uniqueExpiries[0] : undefined
    );
  }

  const timer = setInterval(inspect, 250);
  window.libreMilesMarriottPilot = {
    active: true,
    stop: () => clearInterval(timer),
  };
  window.addEventListener('pagehide', () => clearInterval(timer), { once: true });
  inspect();
})();
true;
`;
}

export const MARRIOTT_SUMMARY_SCRIPT = buildMarriottPilotScript();
