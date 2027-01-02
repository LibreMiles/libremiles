import { BRITISH_AIRWAYS_ACCOUNT_PATH, BRITISH_AIRWAYS_ORIGIN } from './index';

export type BritishAirwaysTier =
  'Blue' | 'Bronze' | 'Silver' | 'Gold' | 'Gold Guest List';

export interface BritishAirwaysSummary {
  memberId: string;
  balance: number;
  tier?: BritishAirwaysTier;
  expiryDate?: string;
}

export const BRITISH_AIRWAYS_MAX_BALANCE = 50_000_000;

export function isBritishAirwaysMemberId(value: unknown): value is string {
  return typeof value === 'string' && /^\d{8}$/.test(value);
}

export function isBritishAirwaysBalance(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= BRITISH_AIRWAYS_MAX_BALANCE
  );
}

export function normalizeBritishAirwaysTier(
  value: unknown,
): BritishAirwaysTier | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/\s+(?:member|status|tier)$/g, '')
    .replace(/^(?:british airways club|executive club|the club)\s+/, '');
  if (normalized === 'gold guest list' || normalized === 'ggl')
    return 'Gold Guest List';
  if (normalized === 'blue') return 'Blue';
  if (normalized === 'bronze') return 'Bronze';
  if (normalized === 'silver') return 'Silver';
  if (normalized === 'gold') return 'Gold';
  return undefined;
}

/** Serialized into the WebView. Return only explicitly labeled Club wallet fields. */
const EXTRACT_BRITISH_AIRWAYS_SUMMARY = String.raw`function extractBritishAirwaysSummary(document) {
  const normalize = (value) => String(value || '').replace(/\s+/g, ' ').trim();
  const lines = String(document.body && document.body.innerText || '').split(/\n/).map(normalize).filter(Boolean);
  // While the signed-in layout is unverified, decline pages which may show a pooled balance.
  if (lines.some((line) => /\b(?:household|combined|pooled)\b/i.test(line))) return null;
  const MEMBER_LABEL_RE = /^(?:membership(?:\s+number|\s+no\.?)?|club(?:\s+membership)?(?:\s+number|\s+no\.?)?|executive club(?:\s+number|\s+no\.?)?|british airways club(?:\s+number|\s+no\.?)?)\s*:?\s*$/i;
  const MEMBER_INLINE_RE = /^(?:membership(?:\s+number|\s+no\.?)?|club(?:\s+membership)?(?:\s+number|\s+no\.?)?|executive club(?:\s+number|\s+no\.?)?|british airways club(?:\s+number|\s+no\.?)?)\s*:?\s*#?(\d[\d\s-]*\d)$/i;
  const AVIOS_LABEL_RE = /^(?:your\s+)?(?:total\s+)?(?:available\s+)?avios(?:\s+balance)?\s*:?\s*$/i;
  const AVIOS_INLINE_RE = /^(?:your\s+)?(?:total\s+)?(?:available\s+)?avios(?:\s+balance)?\s*:?\s*(\d{1,3}(?:[,\s]\d{3})+|\d+)$/i;
  const AVIOS_SUFFIX_RE = /^(\d{1,3}(?:[,\s]\d{3})+|\d+)\s+(?:your\s+)?(?:total\s+)?(?:available\s+)?avios(?:\s+balance)?$/i;
  const NUMBER_ONLY_RE = /^#?(\d{1,3}(?:[,\s]\d{3})+|\d+)$/;
  const TIER_LABEL_RE = /^(?:membership tier|current tier|your tier|tier status|club tier)\s*:?\s*(.*)$/i;
  const EXPIRY_LABEL_RE = /^(?:avios expir(?:y|e|es)|expiry date|valid until)\s*:?\s*(.*)$/i;
  const DATE_RE = /^(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})$/i;
  const REJECT_RE = /\b(?:tier points?|pending|earn|bonus|needed|required|to reach)\b/i;

  const parseAmount = (raw) => {
    const compact = String(raw || '').replace(/\s/g, '');
    const digits = /^\d{1,3}(?:,\d{3})+$/.test(compact) ? compact.replace(/,/g, '') : compact;
    if (!/^\d+$/.test(digits)) return null;
    const amount = Number(digits);
    return Number.isSafeInteger(amount) && amount >= 0 && amount <= 50000000 ? amount : null;
  };
  const parseMemberId = (raw) => {
    const digits = String(raw || '').replace(/[#\s-]/g, '');
    return /^\d{8}$/.test(digits) ? digits : null;
  };
  const parseTier = (raw) => {
    const normalized = normalize(raw).toLowerCase()
      .replace(/\s+(?:member|status|tier)$/g, '')
      .replace(/^(?:british airways club|executive club|the club)\s+/, '');
    if (normalized === 'gold guest list' || normalized === 'ggl') return 'Gold Guest List';
    if (normalized === 'blue') return 'Blue';
    if (normalized === 'bronze') return 'Bronze';
    if (normalized === 'silver') return 'Silver';
    if (normalized === 'gold') return 'Gold';
    return '';
  };
  const parseDate = (raw) => DATE_RE.test(normalize(raw)) ? normalize(raw) : '';

  const memberIds = new Set();
  const balances = new Set();
  const tiers = new Set();
  const expiries = new Set();

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const next = lines[i + 1] || '';
    const prev = lines[i - 1] || '';
    const inlineMember = line.match(MEMBER_INLINE_RE);
    if (inlineMember && inlineMember[1]) {
      const memberId = parseMemberId(inlineMember[1]);
      if (memberId) memberIds.add(memberId);
    } else if (MEMBER_LABEL_RE.test(line)) {
      const memberId = parseMemberId(next);
      if (memberId) memberIds.add(memberId);
    }

    if (REJECT_RE.test(line)) continue;

    const inlineAvios = line.match(AVIOS_INLINE_RE);
    if (inlineAvios && inlineAvios[1]) {
      const amount = parseAmount(inlineAvios[1]);
      if (amount !== null) balances.add(amount);
    }
    const suffixAvios = line.match(AVIOS_SUFFIX_RE);
    if (suffixAvios && suffixAvios[1]) {
      const amount = parseAmount(suffixAvios[1]);
      if (amount !== null) balances.add(amount);
    }
    if (NUMBER_ONLY_RE.test(line) && !MEMBER_LABEL_RE.test(prev)) {
      if (AVIOS_LABEL_RE.test(prev) || AVIOS_LABEL_RE.test(next)) {
        const amount = parseAmount(line);
        if (amount !== null) balances.add(amount);
      }
    }

    const labeledTier = line.match(TIER_LABEL_RE);
    if (labeledTier) {
      const tier = parseTier(labeledTier[1] || next);
      if (tier) tiers.add(tier);
    } else {
      const tier = parseTier(line);
      if (tier) tiers.add(tier);
    }

    const labeledExpiry = line.match(EXPIRY_LABEL_RE);
    if (labeledExpiry) {
      const expiry = parseDate(labeledExpiry[1] || next);
      if (expiry) expiries.add(expiry);
    }
  }

  if (memberIds.size !== 1 || balances.size !== 1) return null;
  const summary = { memberId: [...memberIds][0], balance: [...balances][0] };
  if (tiers.size === 1) summary.tier = [...tiers][0];
  if (expiries.size === 1) summary.expiryDate = [...expiries][0];
  return summary;
}`;

export function readBritishAirwaysSummary(
  data: string,
): BritishAirwaysSummary | null {
  if (data.length > 512) return null;
  try {
    const value = JSON.parse(data);
    if (
      value?.type !== 'british-airways-summary' ||
      !isBritishAirwaysMemberId(value.memberId) ||
      !isBritishAirwaysBalance(value.balance)
    )
      return null;
    const summary: BritishAirwaysSummary = {
      memberId: value.memberId,
      balance: value.balance,
    };
    const tier = normalizeBritishAirwaysTier(value.tier);
    if (tier) summary.tier = tier;
    if (
      typeof value.expiryDate === 'string' &&
      /^\d{1,2}\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4}$/i.test(
        value.expiryDate.trim(),
      )
    ) {
      summary.expiryDate = value.expiryDate.trim();
    }
    return summary;
  } catch {
    return null;
  }
}

export function buildBritishAirwaysObserver(): string {
  return `
(function () {
  const path = location.pathname.replace(/\\/?$/, '/');
  if (window.top !== window || location.origin !== ${JSON.stringify(BRITISH_AIRWAYS_ORIGIN)} ||
    path !== ${JSON.stringify(BRITISH_AIRWAYS_ACCOUNT_PATH)} || window.libreMilesBritishAirwaysObserver) return;
  const extract = ${EXTRACT_BRITISH_AIRWAYS_SUMMARY};
  let previous = '';
  let since = 0;
  const deadline = Date.now() + 14000;
  const poll = setInterval(() => {
    if (Date.now() >= deadline) {
      clearInterval(poll);
      return;
    }
    if (window.libreMilesPartnerHandoff === 'paused') return;
    const summary = extract(document);
    const candidate = summary ? JSON.stringify({ type: 'british-airways-summary', ...summary }) : '';
    if (candidate !== previous) {
      previous = candidate;
      since = Date.now();
      return;
    }
    if (!candidate || Date.now() - since < (summary.balance === 0 ? 3000 : 1000)) return;
    clearInterval(poll);
    window.ReactNativeWebView.postMessage(candidate);
  }, 250);
  window.libreMilesBritishAirwaysObserver = { stop: () => clearInterval(poll) };
})();
true;`;
}
