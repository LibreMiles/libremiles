/**
 * Read-only WebView observer script for the local iOS ALL Accor pilot.
 *
 * Security invariants:
 * - Strict exact HTTPS first-party origin check (https://all.accor.com, top frame only)
 * - Account, profile, or loyalty summary route + explicit heading or member-identity gate
 * - Public marketing paths such as /loyalty-program never capture
 * - Zero automatic clicks, zero form submissions, zero DOM mutation
 * - Never reads cookies, localStorage, sessionStorage, tokens, iframe documents, or network responses
 * - Fails closed when auth/OTP inputs are visible, when a login.accor.com or api.accor.com
 *   frame is visible, or when member ID / Reward points balance is ambiguous
 * - Reward points are kept separate from Status points and Status nights
 */
export type AccorPilotPhase = 'primary' | 'loyalty';

export function buildAccorPilotScript(
  phase: AccorPilotPhase = 'primary',
  allowedOrigin = 'https://all.accor.com',
): string {
  const phaseLiteral = JSON.stringify(phase);
  const originLiteral = JSON.stringify(allowedOrigin);
  return String.raw`
(function () {
  if (location.origin !== ${originLiteral} || window.top !== window) return;
  const PHASE = ${phaseLiteral};
  if (window.libreMilesAccorPilot?.active && window.libreMilesAccorPilot.phase === PHASE) return;
  if (window.libreMilesAccorPilot && typeof window.libreMilesAccorPilot.stop === 'function') {
    window.libreMilesAccorPilot.stop();
  }

  let sent = false;
  let lastStage;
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

  const SUMMARY_PATH_RE = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:account|my-account|loyalty|profile)(?:\/|$|\.)/i;
  const MARKETING_PATH_RE = /\/loyalty-program(?:\/|$|\.|-)/i;
  const SUMMARY_HEADING_RE = /^(?:My Account|Account summary|Account|My ALL|ALL Account|Your loyalty account|Your rewards|Loyalty account|Contact details|Identity|Personal information|Profile|My profile|ALL - Accor Live Limitless|Accor Live Limitless)$/i;
  const MEMBER_LABEL_ONLY_RE = /^(?:(?:ALL|Accor)\s+)?(?:Membership|Member|Loyalty)(?:\s+card)?\s*(?:number|no\.?|id|#)\s*:?$/i;
  const MEMBER_INLINE_RE = /^(?:(?:ALL|Accor)\s+)?(?:Membership|Member|Loyalty)(?:\s+card)?\s*(?:number|no\.?|id|#)\s*:?\s*(\d[\d\s-]{8,22}\d)$/i;
  const CARD_LABEL_ONLY_RE = /^(?:(?:ALL|Accor)\s+)?(?:Loyalty\s+)?Card\s*(?:number|no\.?|id|#)\s*:?$/i;
  const CARD_INLINE_RE = /^(?:(?:ALL|Accor)\s+)?(?:Loyalty\s+)?Card\s*(?:number|no\.?|id|#)\s*:?\s*(\d[\d\s-]{8,22}\d)$/i;
  const STANDALONE_CARD_RE = /^\d{4}(?:[\s-]\d{4}){3}$/;
  const REWARD_LABEL_RE = /^(?:(?:Available|My|Total|Current)\s+)?Reward points(?:\s+balance)?\s*:?$/i;
  const POINTS_BALANCE_LABEL_RE = /^(?:(?:Available|My|Total|Current)\s+)?Points balance\s*:?$/i;
  const REWARD_INLINE_RE = /^(?:(?:Available|My|Total|Current)\s+)?Reward points(?:\s+balance)?\s*:?\s*(\d{1,3}(?:[\s.,]\d{3})+|\d+)$/i;
  const POINTS_BALANCE_INLINE_RE = /^(?:(?:Available|My|Total|Current)\s+)?Points balance\s*:?\s*(\d{1,3}(?:[\s.,]\d{3})+|\d+)$/i;
  const NUMBER_ONLY_RE = /^(\d{1,3}(?:[\s.,]\d{3})+|\d+)$/;
  const REJECT_RE = /\b(?:status\s+points?|status\s+nights?|next\s+tier|upgrade|target|unlock|qualify|retain|maintain|needed|required|away\s+from|to\s+reach|benefits?|earn\s+up\s+to|per\s*€|per\s*eur|retro)\b/i;
  const STATUS_LABEL_RE = /\bstatus\s+(?:points?|nights?)\b/i;
  const TIER_INLINE_RE = /^(?:Membership tier|Current tier|Your current tier|Your tier|ALL tier|Tier status|Your status|Current status)\s*:?\s*(?:ALL\s+)?(Classic|Silver|Gold|Platinum|Diamond|Limitless)(?:\s+(?:member|status|tier))?$/i;
  const TIER_SENTENCE_RE = /^You are an?\s+(Classic|Silver|Gold|Platinum|Diamond|Limitless)(?:\s+member)?$/i;
  const TIER_LABEL_ONLY_RE = /^(?:Membership tier|Current tier|Your current tier|Your tier|ALL tier|Tier status|Your status|Current status)\s*:?$/i;
  const TIER_VALUE_RE = /^(?:ALL\s+)?(Classic|Silver|Gold|Platinum|Diamond|Limitless)(?:\s+(?:member|status|tier))?$/i;
  const TIER_BADGE_RE = /^ALL\s+(Classic|Silver|Gold|Platinum|Diamond|Limitless)$/i;
  const LOGIN_WALL_RE = /^(?:Sign in|Log in|Login|Create an account)$/i;
  const LOGOUT_RE = /^(?:log\s*out|sign\s*out|logout)$/i;
  const EXPIRY_REWARD_RE = /^reward\s+points?\s+expir(?:e|es|ing|y|ation)\b/i;
  const EXPIRY_POINTS_RE = /^points?\s+expir(?:e|es|ing|y|ation)\b/i;
  const EXPIRY_AMOUNT_RE = /^(\d{1,3}(?:[\s.,]\d{3})+|\d+)(?:\s+reward\s+points?)?$/i;
  const EXPIRY_INLINE_RE = /^(\d{1,3}(?:[\s.,]\d{3})+|\d+)\s+reward\s+points?\s+(?:will\s+)?expir(?:e|es|ing|y|ation)?(?:\s+(?:in|on|by))?(?:\s+\d{1,2})?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(20\d{2})$/i;
  const EXPIRY_MONTH_YEAR_RE = /^(?:in|on|by)?\s*(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(20\d{2})$/i;
  const VALID_UNTIL_DMY_RE = /^Valid\s+(?:until|till)\s+(\d{1,2})\/(\d{1,2})\/(20\d{2})$/i;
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
    const cleaned = String(raw || '').replace(/[\s-]/g, '').toUpperCase();
    return /^[A-Z0-9]{10,16}$/.test(cleaned) ? cleaned : null;
  }

  function memberIdFromLine(line, next) {
    const inline = line.match(MEMBER_INLINE_RE) || line.match(CARD_INLINE_RE);
    if (inline && inline[1]) {
      const fromInline = normalizeMemberId(inline[1]);
      if (fromInline) return fromInline;
    }
    if (MEMBER_LABEL_ONLY_RE.test(line) || CARD_LABEL_ONLY_RE.test(line)) {
      const fromNext = normalizeMemberId(next || '');
      if (fromNext) return fromNext;
    }
    if (STANDALONE_CARD_RE.test(line)) return normalizeMemberId(line);
    return null;
  }

  function canonicalTier(raw) {
    const name = String(raw || '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (name === 'classic') return 'Classic';
    if (name === 'silver') return 'Silver';
    if (name === 'gold') return 'Gold';
    if (name === 'platinum') return 'Platinum';
    if (name === 'diamond') return 'Diamond';
    if (name === 'limitless') return 'Limitless';
    return '';
  }

  function isRewardLabel(line) {
    return REWARD_LABEL_RE.test(line) || POINTS_BALANCE_LABEL_RE.test(line);
  }

  function isSummaryPath() {
    const path = location.pathname || '';
    if (MARKETING_PATH_RE.test(path)) return false;
    return SUMMARY_PATH_RE.test(path);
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
        return (
          target.origin === 'https://login.accor.com' ||
          target.origin === 'https://authentication.accor.com' ||
          target.origin === 'https://permalink.accor.com' ||
          target.origin === 'https://api.accor.com'
        );
      } catch (err) {
        return false;
      }
    });
  }

  function publish(memberId, balance, tier, pointsExpiry) {
    sent = true;
    clearInterval(timer);
    window.ReactNativeWebView.postMessage(JSON.stringify({
      type: 'accor-summary',
      memberId,
      balance,
      tier,
      pointsExpiry,
    }));
  }

  function publishEnrichment(memberId, balance, tier, pointsExpiry) {
    sent = true;
    clearInterval(timer);
    window.ReactNativeWebView.postMessage(JSON.stringify({
      type: 'accor-enrichment',
      page: 'loyalty',
      memberId,
      balance,
      tier,
      pointsExpiry,
      done: true,
    }));
  }

  function inspect() {
    if (window.libreMilesPartnerHandoff === 'paused') return;
    if (sent || !document.body) return;

    if (isVisibleAuthPresent() || isVisibleLoginFrame()) {
      window.libreMilesPartnerHandoff = 'paused';
      progress('accor-verification');
      return;
    }

    const lines = String(document.body.innerText || '').split(/\n/).map(normalize).filter(Boolean);

    if (!isSummaryPath()) {
      let hasMember = false;
      for (let i = 0; i < lines.length; i += 1) {
        if (memberIdFromLine(lines[i], lines[i + 1] || '')) hasMember = true;
      }
      if (hasMember && lines.some((line) => LOGOUT_RE.test(line))) {
        progress('accor-signed-in');
        return;
      }
      window.libreMilesPartnerHandoff = 'paused';
      progress('accor-verification');
      return;
    }

    let hasIdentity = false;
    if (typeof document.querySelectorAll === 'function') {
      document.querySelectorAll('.member-number-field__number').forEach((el) => {
        if (normalizeMemberId(el.textContent)) hasIdentity = true;
      });
    }
    for (let i = 0; i < lines.length; i += 1) {
      if (memberIdFromLine(lines[i], lines[i + 1] || '')) hasIdentity = true;
    }
    if (lines.some((line) => LOGIN_WALL_RE.test(line)) && !hasIdentity) {
      window.libreMilesPartnerHandoff = 'paused';
      progress('accor-verification');
      return;
    }

    const hasHeading = lines.some((line) => SUMMARY_HEADING_RE.test(line));
    if (!hasHeading && !hasIdentity) {
      if (Date.now() - startedAt > 6000) {
        window.libreMilesPartnerHandoff = 'paused';
        progress('accor-verification');
        return;
      }
      progress('accor-checking');
      return;
    }

    progress('accor-checking');

    const memberIds = new Set();
    const balances = new Set();
    const tiers = new Set();
    const expiries = [];

    function addBalance(raw) {
      const amount = parseSafeAmount(raw);
      if (amount !== null) balances.add(amount);
    }

    if (typeof document.querySelectorAll === 'function') {
      // Exact member number on /account/en/my-information
      document.querySelectorAll('.member-number-field__number').forEach((el) => {
        const id = normalizeMemberId(el.textContent);
        if (id) memberIds.add(id);
      });

      // Exact Reward points & tier in the persistent .user-card sidebar (present on /account/en/* even on mobile)
      document.querySelectorAll('.user-card-b2c__stat').forEach((el) => {
        const text = normalize(el.textContent);
        if (STATUS_LABEL_RE.test(text) || !/\breward\s+points\b/i.test(text)) return;
        const valEl = el.querySelector && el.querySelector('.user-card-b2c__stat-value');
        if (valEl) addBalance(valEl.textContent);
      });
      document.querySelectorAll('.user-card-b2c__tier-value').forEach((el) => {
        const tierName = canonicalTier(el.textContent);
        if (tierName) tiers.add(tierName);
      });

      // Exact Reward points card on /account/en/my-loyalty-program
      document.querySelectorAll('[data-testid="reward-card"]').forEach((card) => {
        const titleEl = card.querySelector && card.querySelector('.reward-card-block__title');
        if (!titleEl || !/^reward\s+points$/i.test(normalize(titleEl.textContent))) return;
        const strongEl = card.querySelector && card.querySelector('strong');
        const amount = strongEl ? parseSafeAmount(strongEl.textContent) : null;
        if (amount !== null) balances.add(amount);
        const emEl = card.querySelector && card.querySelector('em');
        const validUntil = emEl ? normalize(emEl.textContent).match(VALID_UNTIL_DMY_RE) : null;
        if (amount !== null && validUntil && validUntil[1] && validUntil[2] && validUntil[3]) {
          const day = Number(validUntil[1]);
          const month = Number(validUntil[2]);
          const year = Number(validUntil[3]);
          if (
            Number.isInteger(day) && day >= 1 && day <= 31 &&
            Number.isInteger(month) && month >= 1 && month <= 12 &&
            Number.isInteger(year) && year >= 2000 && year <= 2100
          ) {
            expiries.push({ amount, month, year });
          }
        }
      });

      // Exact tier heading on /account/en/my-loyalty-program
      document.querySelectorAll('.status-block__content-heading').forEach((el) => {
        const m = normalize(el.textContent).match(TIER_SENTENCE_RE);
        if (m && m[1]) {
          const tierName = canonicalTier(m[1]);
          if (tierName) tiers.add(tierName);
        }
      });
    }

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const prev = lines[i - 1] || '';
      const next = lines[i + 1] || '';

      const memberId = memberIdFromLine(line, next);
      if (memberId) memberIds.add(memberId);

      if (REJECT_RE.test(line)) continue;

      const inlineTier = line.match(TIER_INLINE_RE) || line.match(TIER_SENTENCE_RE);
      if (inlineTier && inlineTier[1]) {
        const tierName = canonicalTier(inlineTier[1]);
        if (tierName) tiers.add(tierName);
      } else if (TIER_LABEL_ONLY_RE.test(line) && next && !REJECT_RE.test(next)) {
        const nextTier = next.match(TIER_VALUE_RE);
        if (nextTier && nextTier[1]) {
          const tierName = canonicalTier(nextTier[1]);
          if (tierName) tiers.add(tierName);
        }
      } else {
        const badge = line.match(TIER_BADGE_RE);
        if (badge && badge[1]) {
          const tierName = canonicalTier(badge[1]);
          if (tierName) tiers.add(tierName);
        }
      }

      const inlineBalance = line.match(REWARD_INLINE_RE) || line.match(POINTS_BALANCE_INLINE_RE);
      if (inlineBalance && inlineBalance[1]) addBalance(inlineBalance[1]);

      if (NUMBER_ONLY_RE.test(line)) {
        const prevIsReward = isRewardLabel(prev);
        const nextIsReward = isRewardLabel(next);
        let capturedRewardAmount = null;
        if (STATUS_LABEL_RE.test(prev)) {
          // Status points and Status nights are never Reward points.
        } else if (prevIsReward) {
          const nextIsStatus = STATUS_LABEL_RE.test(next);
          if (nextIsStatus || REJECT_RE.test(next)) {
            if (nextIsStatus) {
              const statusValue = lines[i + 2] || '';
              if (NUMBER_ONLY_RE.test(statusValue) && !REJECT_RE.test(statusValue)) {
                capturedRewardAmount = parseSafeAmount(line);
                if (capturedRewardAmount !== null) balances.add(capturedRewardAmount);
              }
            }
          } else {
            capturedRewardAmount = parseSafeAmount(line);
            if (capturedRewardAmount !== null) balances.add(capturedRewardAmount);
          }
        } else if (nextIsReward && !STATUS_LABEL_RE.test(prev)) {
          capturedRewardAmount = parseSafeAmount(line);
          if (capturedRewardAmount !== null) balances.add(capturedRewardAmount);
        }

        if (capturedRewardAmount !== null) {
          const expiryWindow = lines.slice(i + 1, i + 4);
          for (let n = 0; n < expiryWindow.length; n += 1) {
            const candidate = expiryWindow[n];
            if (STATUS_LABEL_RE.test(candidate)) break;
            const validUntil = candidate.match(VALID_UNTIL_DMY_RE);
            if (validUntil && validUntil[1] && validUntil[2] && validUntil[3]) {
              const day = Number(validUntil[1]);
              const month = Number(validUntil[2]);
              const year = Number(validUntil[3]);
              if (
                Number.isInteger(day) && day >= 1 && day <= 31 &&
                Number.isInteger(month) && month >= 1 && month <= 12 &&
                Number.isInteger(year) && year >= 2000 && year <= 2100
              ) {
                expiries.push({ amount: capturedRewardAmount, month, year });
                break;
              }
            }
          }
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

      const expiryHeading =
        (EXPIRY_REWARD_RE.test(line) || EXPIRY_POINTS_RE.test(line)) &&
        !STATUS_LABEL_RE.test(line) &&
        !STATUS_LABEL_RE.test(prev) &&
        !REJECT_RE.test(line);
      if (expiryHeading) {
        const windowLines = lines.slice(i + 1, i + 4);
        let amount = null;
        let date = null;
        for (let n = 0; n < windowLines.length; n += 1) {
          const candidate = windowLines[n];
          if (REJECT_RE.test(candidate) || STATUS_LABEL_RE.test(candidate)) break;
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

    const uniqueExpiries = [...new Map(expiries.map((entry) => [entry.amount + '-' + entry.year + '-' + entry.month, entry])).values()];

    if (PHASE === 'loyalty') {
      if (memberIds.size > 1 || balances.size > 1 || uniqueExpiries.length !== 1) {
        progress('accor-checking');
        return;
      }
      publishEnrichment(
        memberIds.size === 1 ? [...memberIds][0] : undefined,
        balances.size === 1 ? [...balances][0] : undefined,
        tiers.size === 1 ? [...tiers][0] : undefined,
        uniqueExpiries[0]
      );
      return;
    }

    if (memberIds.size !== 1 || balances.size !== 1) {
      progress('accor-checking');
      return;
    }

    publish(
      [...memberIds][0],
      [...balances][0],
      tiers.size === 1 ? [...tiers][0] : undefined,
      uniqueExpiries.length === 1 ? uniqueExpiries[0] : undefined
    );
  }

  const timer = setInterval(inspect, 250);
  window.libreMilesAccorPilot = {
    active: true,
    phase: PHASE,
    stop: () => clearInterval(timer),
  };
  window.addEventListener('pagehide', () => clearInterval(timer), { once: true });
  inspect();
})();
true;
`;
}

export const ACCOR_SUMMARY_SCRIPT = buildAccorPilotScript();
