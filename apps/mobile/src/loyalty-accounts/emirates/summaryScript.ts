import { EMIRATES_ORIGIN, EMIRATES_PROFILE_PATH } from './index';

export type EmiratesTier = 'Blue' | 'Silver' | 'Gold' | 'Platinum';

export interface EmiratesSummary {
  memberId: string;
  balance: number;
  tier?: EmiratesTier;
}

export const EMIRATES_MAX_BALANCE = 50_000_000;

export function isEmiratesMemberId(value: unknown): value is string {
  return typeof value === 'string' && /^\d{10}$/.test(value);
}

export function isEmiratesBalance(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= EMIRATES_MAX_BALANCE
  );
}

function readTier(value: unknown): EmiratesTier | undefined {
  switch (value) {
    case 'Blue':
    case 'Silver':
    case 'Gold':
    case 'Platinum':
      return value;
    default:
      return undefined;
  }
}

/** Serialized into the WebView. Return only explicitly labeled Skywards wallet fields. */
const EXTRACT_EMIRATES_SUMMARY = String.raw`function extractEmiratesSummary(document) {
  const card = document.querySelector('.skywards-info');
  if (!card) return null;
  const memberText = card.querySelector('.skywards-info__skywardsNumber')?.innerText?.trim() || '';
  const memberId = memberText.replace(/\s+/g, '');
  if (!/^\d{10}$/.test(memberId)) return null;

  const balanceCards = [...card.querySelectorAll('.mile-detail')].filter((detail) =>
    /^Skywards Miles$/i.test(detail.querySelector('.mile-detail__header')?.innerText?.trim() || '')
  );
  if (balanceCards.length !== 1) return null;
  const amount = balanceCards[0].querySelector('.mile-detail__mile')?.innerText?.trim() || '';
  if (!/^(?:\d+|\d{1,3}(?:[,\s]\d{3})+)$/.test(amount)) return null;
  const balance = Number(amount.replace(/[,\s]/g, ''));
  if (!Number.isSafeInteger(balance) || balance > 50000000) return null;

  const label = card.querySelector('.skywards-info__coin .screen-readers-only')?.textContent?.trim() || '';
  const tier = label.match(/^(Blue|Silver|Gold|Platinum) Membership tier$/)?.[1];
  return { memberId, balance, tier };
}`;

export function readEmiratesSummary(data: string): EmiratesSummary | null {
  if (data.length > 512) return null;
  try {
    const value = JSON.parse(data);
    if (
      value?.type !== 'emirates-summary' ||
      !isEmiratesMemberId(value.memberId) ||
      !isEmiratesBalance(value.balance)
    )
      return null;
    return {
      memberId: value.memberId,
      balance: value.balance,
      tier: readTier(value.tier),
    };
  } catch {
    return null;
  }
}

export function buildEmiratesObserver(): string {
  return `
(function () {
  const path = location.pathname.replace(/\\/?$/, '/');
  if (window.top !== window || location.origin !== ${JSON.stringify(EMIRATES_ORIGIN)} ||
    path !== ${JSON.stringify(EMIRATES_PROFILE_PATH)} || window.libreMilesEmiratesObserver) return;
  window.libreMilesEmiratesObserver = true;
  const extract = ${EXTRACT_EMIRATES_SUMMARY};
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
    // The collapsed mobile card omits the membership number. Expand it using
    // Emirates' own control, then let the existing summary checks read the card.
    if (!summary && !window.libreMilesEmiratesCardExpanded) {
      const mobileCard = document.querySelector('.skywards-info-mobile');
      if (mobileCard?.getClientRects().length) {
        const toggle = mobileCard.parentElement?.querySelector('.skywards-info__nav');
        if (typeof toggle?.click === 'function') {
          window.libreMilesEmiratesCardExpanded = true;
          toggle.click();
        }
      }
    }
    const candidate = summary ? JSON.stringify({ type: 'emirates-summary', ...summary }) : '';
    if (candidate !== previous) {
      previous = candidate;
      since = Date.now();
      return;
    }
    if (!candidate || Date.now() - since < (summary.balance === 0 ? 3000 : 1000)) return;
    clearInterval(poll);
    window.ReactNativeWebView.postMessage(candidate);
  }, 250);
})();
true;`;
}
