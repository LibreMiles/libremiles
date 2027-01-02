/**
 * Read-only WebView observer script for the local iOS IndiGo BluChip pilot.
 *
 * Security invariants:
 * - Strict exact HTTPS first-party origin check (https://www.goindigo.in, top frame only)
 * - Profile or BluChip dashboard route + explicit summary heading gate
 * - Zero automatic clicks, zero form submissions, zero DOM mutation
 * - Never reads cookies, localStorage, sessionStorage, tokens, or network responses
 * - Fails closed when auth/OTP inputs are visible or when member ID / balance is ambiguous
 */
export function buildIndiGoPilotScript(
  allowedOrigin = 'https://www.goindigo.in',
): string {
  const originLiteral = JSON.stringify(allowedOrigin);
  return String.raw`
(function () {
  if (location.origin !== ${originLiteral} || window.top !== window) return;
  if (window.libreMilesIndiGoPilot && window.libreMilesIndiGoPilot.active) return;

  let sent = false;
  let lastStage;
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

  const SUMMARY_PATH_RE = /^\/(?:account\/my-profile|loyalty\/dashboard)\.html$/i;
  const SUMMARY_HEADING_RE = /^(?:My Account|My Profile|IndiGo BluChip|Account Summary|Dashboard|BluChip Dashboard|IndiGo BluChip Dashboard)$/i;
  const MEMBER_LABEL_RE = /^(?:IndiGo BluChip (?:ID|Membership No\.)|IndiGo Membership (?:Number|ID)|Membership (?:Number|ID)|BluChip (?:Number|ID))\s*:?\s*(\d{9})?$/i;
  const BALANCE_INLINE_RE = /^(?:(?:Available|Total|Current|My)\s+(?:IndiGo\s+)?BluChips?(?:\s+Balance)?\s*:?\s*)?(\d+|\d{1,3}(?:,\d{2,3})+)\s*(?:IndiGo\s+)?BluChips?$/i;
  const BALANCE_VALUE_PREFIX_RE = /^(?:Available|Total|Current|My)\s+(?:IndiGo\s+)?BluChips?(?:\s+Balance)?\s*:?\s*(\d+|\d{1,3}(?:,\d{2,3})+)$/i;
  const BALANCE_LABEL_ONLY_RE = /^(?:Available|Total|Current|My)?\s*(?:IndiGo\s+)?BluChips?(?:\s+Balance)?\s*:?$/i;
  const NUMBER_ONLY_RE = /^(\d+|\d{1,3}(?:,\d{2,3})+)$/;
  const UPGRADE_OR_PROMO_RE = /\b(next\s*tier|upgrade|target|reach|unlock|qualify|retain|maintain|needed|required|away\s+from|to\s+become|to\s+achieve|benefit|benefits|compare|higher\s+tier|eligible\s+for|earn\s+up\s+to|per\s*₹|retro\s*claim)\b/i;
  const TIER_INLINE_RE = /^(?:Membership Tier|Current Tier|Your Current Tier|Tier Status|Your Tier|Current Status|IndiGo BluChip Tier|BluChip Tier)\s*:?\s*(?:IndiGo\s+)?Blu\s*([123])(?:\s+(?:Tier|Member|Status))?$/i;
  const TIER_LABEL_ONLY_RE = /^(?:Membership Tier|Current Tier|Your Current Tier|Tier Status|Your Tier|Current Status|IndiGo BluChip Tier|BluChip Tier)\s*:?$/i;
  const TIER_VALUE_RE = /^(?:IndiGo\s+)?Blu\s*([123])(?:\s+(?:Tier|Member|Status))?$/i;
  const DASHBOARD_TIER_RE = /^IndiGo BluChip Blu\s*([123]) Member$/i;
  const DASHBOARD_BALANCE_RE = /^IndiGo BluChips Balance$/i;
  const EXPIRY_CONTEXT_RE = /\b(expir(?:y|es|ing|ation)|valid\s+(?:till|until)|lifetime\s+validity)\b/i;
  const EXPIRY_AMOUNT_RE = /^(\d+|\d{1,3}(?:,\d{2,3})+)\s*(?:IndiGo\s+)?BluChips?$/i;
  const EXPIRY_MONTH_YEAR_RE = /^(?:in|on|by)?\s*(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(20\d{2})$/i;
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
    const cleaned = String(raw || '').replace(/,/g, '');
    if (!/^\d+$/.test(cleaned)) return null;
    const num = Number(cleaned);
    return Number.isSafeInteger(num) && num >= 0 && num <= 50000000 ? num : null;
  }

  function isVisibleAuthPresent() {
    return [...document.querySelectorAll(
      'input[type="password"], input[autocomplete="one-time-code"], input[autocomplete="username"], input[type="email"], input[type="tel"]'
    )].some(visible);
  }

  function isVisibleLoginFrame() {
    return [...document.querySelectorAll('iframe')].some((frame) => {
      if (!visible(frame)) return false;
      const src = frame.getAttribute ? frame.getAttribute('src') : frame.src;
      if (!src) return false;
      try {
        const target = new URL(src, location.href);
        return target.origin === 'https://myaccount.goindigo.in' && !target.username && !target.password;
      } catch {
        return false;
      }
    });
  }

  function publish(memberId, balance, tier, pointsExpiry) {
    sent = true;
    clearInterval(timer);
    window.ReactNativeWebView.postMessage(JSON.stringify({
      type: 'indigo-summary',
      memberId,
      balance,
      tier,
      pointsExpiry,
    }));
  }

  function inspect() {
    if (window.libreMilesPartnerHandoff === 'paused') return;
    if (sent || !document.body) return;

    if (isVisibleAuthPresent() || isVisibleLoginFrame()) {
      window.libreMilesPartnerHandoff = 'paused';
      progress('indigo-verification');
      return;
    }

    if (!SUMMARY_PATH_RE.test(location.pathname || '')) {
      const lines = String(document.body.innerText || '').split(/\n/).map(normalize).filter(Boolean);
      const hasMember = lines.some((line, i) => {
        const match = line.match(MEMBER_LABEL_RE);
        return match && /^\d{9}$/.test(match[1] || lines[i + 1] || '');
      });
      if (hasMember && lines.some((line) => /^(?:log\s*out|sign\s*out)$/i.test(line))) {
        progress('indigo-signed-in');
        return;
      }
      window.libreMilesPartnerHandoff = 'paused';
      progress('indigo-verification');
      return;
    }

    const lines = String(document.body.innerText || '').split(/\n/).map(normalize).filter(Boolean);
    if (
      lines.some((line) => /^undefined:?$/i.test(line)) ||
      lines.some((line) => /^Login as:?$/i.test(line)) ||
      lines.some((line) => /\blog in to save\b/i.test(line))
    ) {
      window.libreMilesPartnerHandoff = 'paused';
      progress('indigo-verification');
      return;
    }
    const hasHeading = lines.some((line) => SUMMARY_HEADING_RE.test(line));
    const hasDashboardIdentity = location.pathname.toLowerCase() === '/loyalty/dashboard.html' &&
      lines.some((line) => MEMBER_LABEL_RE.test(line));
    if (!hasHeading && !hasDashboardIdentity) {
      progress('indigo-checking');
      return;
    }

    progress('indigo-checking');

    const memberIds = new Set();
    const balances = new Set();
    const tiers = new Set();
    const expiries = [];

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const prev = lines[i - 1] || '';
      const next = lines[i + 1] || '';

      const memberMatch = line.match(MEMBER_LABEL_RE);
      if (memberMatch) {
        const candidate = memberMatch[1] || next;
        if (/^\d{9}$/.test(candidate)) memberIds.add(candidate);
      }

      if (!UPGRADE_OR_PROMO_RE.test(line)) {
        const inlineTier = line.match(TIER_INLINE_RE) || line.match(DASHBOARD_TIER_RE);
        if (inlineTier) tiers.add('Blu ' + inlineTier[1]);
        else if (TIER_LABEL_ONLY_RE.test(line) && next && !UPGRADE_OR_PROMO_RE.test(next)) {
          const nextTier = next.match(TIER_VALUE_RE);
          if (nextTier) tiers.add('Blu ' + nextTier[1]);
        }
      }

      const isExpiryContext = EXPIRY_CONTEXT_RE.test(line) || EXPIRY_CONTEXT_RE.test(prev);
      const isEarnPromo = UPGRADE_OR_PROMO_RE.test(line);

      if (!isExpiryContext && !isEarnPromo) {
        if (DASHBOARD_BALANCE_RE.test(line) && NUMBER_ONLY_RE.test(prev)) {
          const amount = parseSafeAmount(prev);
          if (amount !== null) balances.add(amount);
        }
        const inlineBalance = line.match(BALANCE_INLINE_RE);
        const prefixBalance = line.match(BALANCE_VALUE_PREFIX_RE);
        if (inlineBalance && inlineBalance[1]) {
          const amount = parseSafeAmount(inlineBalance[1]);
          if (amount !== null) balances.add(amount);
        } else if (prefixBalance && prefixBalance[1]) {
          const amount = parseSafeAmount(prefixBalance[1]);
          if (amount !== null) balances.add(amount);
        } else if (BALANCE_LABEL_ONLY_RE.test(line) && NUMBER_ONLY_RE.test(next)) {
          if (!EXPIRY_CONTEXT_RE.test(next) && !EXPIRY_MONTH_YEAR_RE.test(lines[i + 2] || '')) {
            const amount = parseSafeAmount(next);
            if (amount !== null) balances.add(amount);
          }
        }
      }

      if (/^BluChips?\s+expir/i.test(line) || /^Points?\s+expir/i.test(line)) {
        const windowLines = lines.slice(i + 1, i + 4);
        let amount = null;
        let date = null;
        for (const candidate of windowLines) {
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
      progress('indigo-checking');
      return;
    }

    const uniqueExpiries = [...new Map(expiries.map((e) => [e.amount + '-' + e.year + '-' + e.month, e])).values()];
    publish(
      [...memberIds][0],
      [...balances][0],
      tiers.size === 1 ? [...tiers][0] : undefined,
      uniqueExpiries.length === 1 ? uniqueExpiries[0] : undefined
    );
  }

  const timer = setInterval(inspect, 250);
  window.libreMilesIndiGoPilot = {
    active: true,
    stop: () => clearInterval(timer),
  };
  window.addEventListener('pagehide', () => clearInterval(timer), { once: true });
  inspect();
})();
true;
`;
}

export const INDIGO_SUMMARY_SCRIPT = buildIndiGoPilotScript();
