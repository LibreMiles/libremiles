export type AirIndiaPilotPhase = 'primary' | 'points' | 'tier';

/** Only fixed progress events and scoped rendered summary fields cross the WebView bridge. */
export function buildAirIndiaPilotScript(
  phase: AirIndiaPilotPhase = 'primary',
  allowedOrigin = 'https://www.airindia.com',
): string {
  const phaseLiteral = JSON.stringify(phase);
  const originLiteral = JSON.stringify(allowedOrigin);
  return String.raw`
(function () {
  if (location.origin !== ${originLiteral} || window.top !== window) return;
  const PHASE = ${phaseLiteral};
  if (window.libreMilesAirIndiaPilot && window.libreMilesAirIndiaPilot.phase === PHASE) return;
  if (window.libreMilesAirIndiaPilot && typeof window.libreMilesAirIndiaPilot.stop === 'function') {
    window.libreMilesAirIndiaPilot.stop();
  }
  let sent = false;
  let openedSignIn = false;
  let lastStage;
  function progress(stage) {
    if (stage === lastStage) return;
    lastStage = stage;
    window.ReactNativeWebView.postMessage(stage);
  }
  const clicked = new WeakSet();
  const normalize = (value) => value.replace(/\s+/g, ' ').trim();
  const visible = (el) => el.getClientRects().length > 0 &&
    !el.closest('[hidden], [aria-hidden="true"]') &&
    getComputedStyle(el).visibility === 'visible';
  const notHidden = (el) => {
    if (!el) return false;
    if (el.closest && el.closest('[hidden], [aria-hidden="true"]')) return false;
    if (el.style && (el.style.display === 'none' || el.style.visibility === 'hidden')) return false;
    if (typeof getComputedStyle === 'function') {
      const cs = getComputedStyle(el);
      if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return false;
    }
    if (typeof el.getClientRects === 'function' && el.getClientRects().length === 0) return false;
    return true;
  };
  function openVisibleControl(pattern) {
    const controls = [...document.querySelectorAll('a, button, [role="tab"], [role="button"]')]
      .filter((el) => visible(el) && pattern.test(normalize(el.getAttribute('aria-label') || el.innerText || '')));
    if (controls.length !== 1 || clicked.has(controls[0])) return false;
    clicked.add(controls[0]);
    controls[0].click();
    return true;
  }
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
  const UPGRADE_TARGET_RE = /\b(next\s*tier|upgrade|target|reach|unlock|qualify|retain|maintain|needed|required|away\s+from|to\s+become|to\s+achieve|benefit|benefits|compare|tier\s+points?\s+to|points?\s+to|miles?\s+to|higher\s+tier|eligible\s+for)\b/i;
  const TIER_VALUE_RE = /^(?:Maharaja\s+)?(Red|Silver|Gold|Platinum)(?:\s+(?:Tier|Member|Status))?$/i;
  const TIER_LABEL_INLINE_RE = /^(?:Membership Tier|Current Tier|Your Current Tier|Tier Status|Your Tier|Current Status|Maharaja Club Tier)\s*:?\s*(?:Maharaja\s+)?(Red|Silver|Gold|Platinum)(?:\s+(?:Tier|Member|Status))?$/i;
  const TIER_LABEL_ONLY_RE = /^(?:Membership Tier|Current Tier|Your Current Tier|Tier Status|Your Tier|Current Status|Maharaja Club Tier)\s*:?$/i;
  const TIER_PROSE_RE = /\b(?:you are(?: currently)?(?: a| an)?|your current tier is)\s+(?:Maharaja\s+)?(Red|Silver|Gold|Platinum)(?:\s+(?:tier|member))?\b/i;

  function toCanonicalTier(raw) {
    return raw[0].toUpperCase() + raw.slice(1).toLowerCase();
  }
  function parseExpiryAmount(raw) {
    const text = normalize(raw || '');
    const m = text.match(/^(\d+|\d{1,3}(?:,\d{2,3})+)\s*(?:maharaja\s*)?(?:points?|pts)$/i);
    if (!m) return null;
    const amount = Number(m[1].replace(/,/g, ''));
    return Number.isSafeInteger(amount) && amount >= 0 && amount <= 50000000 ? amount : null;
  }
  function parseExpiryMonthYear(raw) {
    const text = normalize(raw || '');
    const m = text.match(/^in\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(20\d{2})$/i);
    if (!m) return null;
    const month = MONTH_MAP[m[1].toLowerCase()];
    const year = Number(m[2]);
    if (!month || !Number.isInteger(year) || year < 2000 || year > 2100) return null;
    return { month, year };
  }
  function readPointsExpiry() {
    if (!/\/maharaja-club\/points(?:\.html)?$/i.test(location.pathname || '')) return undefined;
    const primaryCards = [...document.querySelectorAll('#points-cards .pointsExpiry')];
    const fallbackCards = primaryCards.length > 0 ? primaryCards : [...document.querySelectorAll('.pointsExpiry')];
    const cards = fallbackCards
      .filter((el, idx, arr) => arr.indexOf(el) === idx)
      .filter((el) => !el.closest || !el.closest('.rewardPoints, .tierPoints'))
      .filter(notHidden);
    if (cards.length === 0) return undefined;
    const parsed = [];
    for (const card of cards) {
      const header = card.querySelector ? (card.querySelector('span.expiry') || card.querySelector('.expiry')) : null;
      if (header && !/points?\s*expir/i.test(normalize(header.textContent || ''))) continue;
      const inner = (card.querySelector && card.querySelector('.pointsExpiry-inner')) || card;
      const rawChildren = inner.children && inner.children.length > 0
        ? [...inner.children]
        : [...(inner.querySelectorAll ? inner.querySelectorAll('div') : [])];
      const divChildren = rawChildren.filter((el) => !el.tagName || el.tagName.toUpperCase() === 'DIV');
      const amounts = [];
      const dates = [];
      for (const child of divChildren) {
        if (!notHidden(child)) continue;
        if (child.closest && child.closest('.rewardPoints, .tierPoints')) continue;
        const text = normalize(child.textContent || '');
        if (!text) continue;
        const amt = parseExpiryAmount(text);
        if (amt !== null) amounts.push(amt);
        const my = parseExpiryMonthYear(text);
        if (my) dates.push(my);
      }
      const uniqueAmounts = [...new Set(amounts)];
      const uniqueDates = [...new Map(dates.map((d) => [d.year + '-' + d.month, d])).values()];
      if (uniqueAmounts.length === 1 && uniqueDates.length === 1) {
        parsed.push({ amount: uniqueAmounts[0], month: uniqueDates[0].month, year: uniqueDates[0].year });
      }
    }
    if (parsed.length !== 1) return undefined;
    return parsed[0];
  }
  function extractExplicitTiers(lines) {
    const tiers = new Set();
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (!UPGRADE_TARGET_RE.test(line)) {
        const inline = line.match(TIER_LABEL_INLINE_RE);
        if (inline) tiers.add(toCanonicalTier(inline[1]));
        if (TIER_LABEL_ONLY_RE.test(line) && lines[i + 1] && !UPGRADE_TARGET_RE.test(lines[i + 1])) {
          const next = lines[i + 1].match(TIER_VALUE_RE);
          if (next) tiers.add(toCanonicalTier(next[1]));
        }
        const prose = line.match(TIER_PROSE_RE);
        if (prose) tiers.add(toCanonicalTier(prose[1]));
      }
      if (/^Download Card$/i.test(line)) {
        const cardLines = lines.slice(Math.max(0, i - 8), i).filter((l) => !UPGRADE_TARGET_RE.test(l));
        const cardIds = cardLines.filter((l) => /^\d{9}$/.test(l));
        const cardTiers = cardLines.filter((l) => /^(Red|Silver|Gold|Platinum)$/i.test(l));
        if (cardIds.length === 1 && cardTiers.length === 1) {
          tiers.add(toCanonicalTier(cardTiers[0]));
        }
      }
    }
    return tiers;
  }
  function extractMenuInfo(account) {
    const menu = account && account.closest ? account.closest('#signOut-mob') : null;
    if (!menu) return null;
    const labels = [...menu.querySelectorAll('div, span, p, strong, b, li, button')]
      .map(el => normalize(el.textContent || ''));
    const ids = new Set();
    const totals = new Set();
    const tiers = new Set();
    for (const label of labels) {
      const id = label.match(/^(?:membership id|maharaja club id)\s*:?\s*(\d{9})$/i);
      if (id) ids.add(id[1]);
      const grouped = label.match(/^(?:membership id|maharaja club id)\s*:?\s*(\d{9})\s/i);
      if (grouped && labels.includes(grouped[1])) ids.add(grouped[1]);
      const amount = label.match(/^(\d+|\d{1,3}(?:,\d{2,3})+)\s*(?:maharaja\s*)?points$/i);
      if (amount) totals.add(Number(amount[1].replace(/,/g, '')));
      if (!UPGRADE_TARGET_RE.test(label) && /^(red|silver|gold|platinum)$/i.test(label)) {
        tiers.add(toCanonicalTier(label));
      }
    }
    return { ids, totals, tiers };
  }
  function extractPageMemberId(account, lines) {
    const ids = new Set();
    const menuInfo = extractMenuInfo(account);
    if (menuInfo) {
      for (const id of menuInfo.ids) ids.add(id);
    }
    for (let i = 0; i < lines.length; i += 1) {
      const member = lines[i].match(/^(?:Maharaja Club (?:ID|Number)|Membership (?:ID|Number))\s*:?\s*(\d{9})?$/i);
      if (member) {
        const number = member[1] || lines[i + 1] || '';
        if (/^\d{9}$/.test(number)) ids.add(number);
      }
      if (/^Download Card$/i.test(lines[i])) {
        const cardLines = lines.slice(Math.max(0, i - 8), i);
        const cardIds = cardLines.filter((line) => /^\d{9}$/.test(line));
        if (cardIds.length === 1) ids.add(cardIds[0]);
      }
    }
    return ids.size === 1 ? [...ids][0] : undefined;
  }
  function publish(memberId, balance, tier, pointsExpiry) {
    sent = true;
    clearInterval(timer);
    window.ReactNativeWebView.postMessage(JSON.stringify({
      type: 'air-india-summary', memberId, balance, tier, pointsExpiry
    }));
  }
  function publishEnrichment(page, memberId, tier, pointsExpiry, done) {
    sent = true;
    clearInterval(timer);
    window.ReactNativeWebView.postMessage(JSON.stringify({
      type: 'air-india-enrichment', page, memberId, tier, pointsExpiry, done
    }));
  }
  function readMenu(account) {
    const info = extractMenuInfo(account);
    if (!info) return false;
    const balance = [...info.totals][0];
    if (info.ids.size !== 1 || info.totals.size !== 1 || !Number.isSafeInteger(balance) || balance < 1) return false;
    publish([...info.ids][0], balance, info.tiers.size === 1 ? [...info.tiers][0] : undefined, readPointsExpiry());
    return true;
  }
  let signedOutChecks = 0;
  let menuChecks = 0;
  let phaseChecks = 0;
  function openClubAccount() {
    if (openedSignIn || ++signedOutChecks < 5) return;
    const [signIn] = document.querySelectorAll('a#signIn-mob');
    if (signIn && /^sign in$/i.test(normalize(signIn.getAttribute('aria-label') || ''))) {
      openedSignIn = true;
      signIn.click();
      return;
    }
    openVisibleControl(/^(?:sign in|log in|login|my account)$/i);
  }
  function simplifySignIn() {
    const [sheet] = document.querySelectorAll('#loginModal');
    if (!sheet) return;
    const elements = [...sheet.querySelectorAll('button, a, [role="button"], div, span, p')];
    const social = elements.filter(el =>
      /^sign in with (google|apple)$/i.test(normalize(el.textContent || '')));
    if (!social.length) return;
    for (const el of elements) {
      if ((social.includes(el) || /^or$/i.test(normalize(el.textContent || ''))) &&
          !el.querySelector('input, select, textarea') && el.style.display !== 'none') {
        el.style.setProperty('display', 'none', 'important');
      }
    }
  }
  function isVisibleAuthPresent() {
    return [...document.querySelectorAll(
      'input[type="password"], input[autocomplete="one-time-code"], input[autocomplete="username"], input[type="email"], input[type="tel"], #loginModal.show'
    )].some(visible);
  }
  function inspectPointsPhase(account, lines) {
    phaseChecks += 1;
    const pointsExpiry = readPointsExpiry();
    const memberId = extractPageMemberId(account, lines);
    const tiers = extractExplicitTiers(lines);
    const tier = tiers.size === 1 ? [...tiers][0] : undefined;
    if (pointsExpiry) {
      publishEnrichment('points', memberId, tier, pointsExpiry, true);
      return;
    }
    const noExpiryExplicit = lines.some((line) => /\bno\s+points?\s+expir/i.test(line));
    if (noExpiryExplicit) {
      publishEnrichment('points', memberId, tier, undefined, true);
    }
  }
  function inspectTierPhase(account, lines) {
    phaseChecks += 1;
    const memberId = extractPageMemberId(account, lines);
    const tiers = extractExplicitTiers(lines);
    if (tiers.size === 1) {
      publishEnrichment('tier', memberId, [...tiers][0], undefined, true);
      return;
    }
    const onTierOrSummary = lines.some((line) => /^(?:Account Summary|Tier Status|My Tier)$/i.test(line)) ||
      /\/maharaja-club\/(?:account-summary|tier(?:-status)?)\.html$/i.test(location.pathname || '');
    if (!onTierOrSummary) {
      if (!openVisibleControl(/^(?:Tier Status|My Tier|Account Summary)$/i) && account && !clicked.has(account)) {
        clicked.add(account);
        account.click();
      }
      return;
    }
    if (phaseChecks >= 3 && /\/maharaja-club\/account-summary\.html$/i.test(location.pathname || '')) {
      openVisibleControl(/^(?:Tier Status|My Tier)$/i);
    }
  }
  function inspect() {
    if (window.libreMilesPartnerHandoff === 'paused') return;
    if (sent || !document.body) return;
    const [account] = document.querySelectorAll('#signOut-mob:not(.d-none) .myAccbtn');
    if (isVisibleAuthPresent()) {
      openedSignIn = true;
      window.libreMilesPartnerHandoff = 'paused';
      progress('air-india-verification');
      return;
    }
    simplifySignIn();

    const lines = document.body.innerText.split(/\n/).map(normalize).filter(Boolean);

    if (PHASE === 'points') {
      progress('air-india-checking');
      inspectPointsPhase(account, lines);
      return;
    }
    if (PHASE === 'tier') {
      progress('air-india-checking');
      inspectTierPhase(account, lines);
      return;
    }

    if (account && readMenu(account)) return;

    if (lastStage === 'air-india-verification') progress('air-india-checking');
    if (!lines.some((line) => /^Account Summary$/i.test(line))) {
      if (account) {
        progress('air-india-checking');
        if (++menuChecks >= 6 && !clicked.has(account)) {
          clicked.add(account);
          account.click();
        }
      } else if (/\/(?:maharaja-club|en)\.html$/i.test(location.pathname)) {
        openClubAccount();
      } else {
        openVisibleControl(/^Account Summary$/i);
      }
      return;
    }

    progress('air-india-checking');
    const memberIds = new Set();
    const balances = new Set();
    const tiers = extractExplicitTiers(lines);
    for (let i = 0; i < lines.length; i += 1) {
      const member = lines[i].match(/^(?:Maharaja Club (?:ID|Number)|Membership (?:ID|Number))\s*:?\s*(\d{9})?$/i);
      if (member) {
        const number = member[1] || lines[i + 1] || '';
        if (/^\d{9}$/.test(number)) memberIds.add(number);
      }
      if (/^Download Card$/i.test(lines[i])) {
        const cardLines = lines.slice(Math.max(0, i - 8), i);
        const cardIds = cardLines.filter((line) => /^\d{9}$/.test(line));
        if (cardIds.length === 1) memberIds.add(cardIds[0]);
      }
      const prevLine = lines[i - 1] || '';
      const prev2Line = lines[i - 2] || '';
      const nextLine = lines[i + 1] || '';
      const nearExpiryContext = /expir/i.test(prevLine) || /expir/i.test(prev2Line) ||
        /^in\s+[a-z]+\s+20\d{2}$/i.test(nextLine) || /expir/i.test(lines[i]);
      if (!nearExpiryContext) {
        const match = lines[i].match(/^((?:\d+|\d{1,3}(?:,\d{2,3})+)) Maharaja Points$/i);
        const amount = match?.[1] || (/^Maharaja Points$/i.test(lines[i]) &&
          /^(?:\d+|\d{1,3}(?:,\d{2,3})+)$/.test(prevLine) ? prevLine : '');
        if (amount) {
          const balance = Number(amount.replace(/,/g, ''));
          if (Number.isSafeInteger(balance)) balances.add(balance);
        }
      }
    }
    if (memberIds.size !== 1 || balances.size !== 1) {
      openVisibleControl(/^Account Summary$/i);
      return;
    }
    publish([...memberIds][0], [...balances][0], tiers.size === 1 ? [...tiers][0] : undefined, readPointsExpiry());
  }
  const timer = setInterval(inspect, 250);
  window.libreMilesAirIndiaPilot = {
    phase: PHASE,
    stop: () => clearInterval(timer),
  };
  window.addEventListener('pagehide', () => clearInterval(timer), { once: true });
  inspect();
})();
true;
`;
}

export const AIR_INDIA_SUMMARY_SCRIPT = buildAirIndiaPilotScript('primary');
