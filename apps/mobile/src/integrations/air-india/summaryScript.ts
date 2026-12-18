/** Only fixed progress events and the summary fields cross the WebView bridge. */
export const AIR_INDIA_SUMMARY_SCRIPT = String.raw`
(function () {
  if (location.origin !== 'https://www.airindia.com' || window.top !== window) return;
  if (window.libreMilesAirIndiaPilot) return;
  window.libreMilesAirIndiaPilot = true;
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
  function openVisibleControl(pattern) {
    const controls = [...document.querySelectorAll('a, button, [role="tab"], [role="button"]')]
      .filter((el) => visible(el) && pattern.test(normalize(el.getAttribute('aria-label') || el.innerText || '')));
    if (controls.length !== 1 || clicked.has(controls[0])) return;
    clicked.add(controls[0]);
    controls[0].click();
  }
  function publish(memberId, balance, tier) {
    sent = true;
    clearInterval(timer);
    window.ReactNativeWebView.postMessage(JSON.stringify({
      type: 'air-india-summary', memberId, balance, tier
    }));
  }
  function readMenu(account) {
    const menu = account.closest?.('#signOut-mob');
    if (!menu) return false;
    // The signed-in menu has a labelled membership ID and a standalone points total.
    const labels = [...menu.querySelectorAll('div, span, p, strong, b, li, button')]
      .map(el => normalize(el.textContent || ''));
    const ids = new Set();
    const totals = new Set();
    const tiers = new Set();
    for (const label of labels) {
      const id = label.match(/^(?:membership id|maharaja club id)\s*:?\s*(\d{9})$/i);
      if (id) ids.add(id[1]);
      // The mobile menu groups the ID with other profile text. Require a
      // separate matching nine-digit child before accepting the grouped label.
      const grouped = label.match(/^(?:membership id|maharaja club id)\s*:?\s*(\d{9})\s/i);
      if (grouped && labels.includes(grouped[1])) ids.add(grouped[1]);
      const amount = label.match(/^(\d+|\d{1,3}(?:,\d{2,3})+)\s*(?:maharaja\s*)?points$/i);
      if (amount) totals.add(Number(amount[1].replace(/,/g, '')));
      if (/^(red|silver|gold|platinum)$/i.test(label)) tiers.add(label[0].toUpperCase() + label.slice(1).toLowerCase());
    }
    const balance = [...totals][0];
    if (ids.size !== 1 || totals.size !== 1 || !Number.isSafeInteger(balance) || balance < 1) return false;
    publish([...ids][0], balance, tiers.size === 1 ? [...tiers][0] : undefined);
    return true;
  }
  let signedOutChecks = 0;
  let menuChecks = 0;
  function openClubAccount() {
    if (openedSignIn || ++signedOutChecks < 5) return;
    // In WKWebView the mobile header can be collapsed. Its icon-only link
    // still opens Air India's own sign-in sheet and has no text content.
    const [signIn] = document.querySelectorAll('a#signIn-mob');
    if (signIn && /^sign in$/i.test(normalize(signIn.getAttribute('aria-label') || ''))) {
      openedSignIn = true;
      signIn.click();
      return;
    }
    openVisibleControl(/^(?:sign in|log in|login|my account)$/i);
  }
  function simplifySignIn() {
    // Limit changes to the provider's login sheet. Leave all form fields intact.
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
  function inspect() {
    if (sent || !document.body) return;
    simplifySignIn();
    const [account] = document.querySelectorAll('#signOut-mob:not(.d-none) .myAccbtn');
    if (account && readMenu(account)) return;
    const visibleAuth = [...document.querySelectorAll(
      'input[type="password"], input[autocomplete="one-time-code"], input[autocomplete="username"], input[type="email"], input[type="tel"], #loginModal.show'
    )].some(visible);
    if (visibleAuth) {
      openedSignIn = true;
      progress('air-india-verification');
      return;
    }

    if (lastStage === 'air-india-verification') progress('air-india-checking');
    const lines = document.body.innerText.split(/\n/).map(normalize).filter(Boolean);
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
    const tiers = new Set();
    const recordTier = (tier) => tiers.add(tier[0].toUpperCase() + tier.slice(1).toLowerCase());
    for (let i = 0; i < lines.length; i += 1) {
      const member = lines[i].match(/^(?:Maharaja Club (?:ID|Number)|Membership (?:ID|Number))\s*:?\s*(\d{9})?$/i);
      if (member) {
        const number = member[1] || lines[i + 1] || '';
        if (/^\d{9}$/.test(number)) memberIds.add(number);
      }
      const tier = lines[i].match(/^(?:Membership Tier|Current Tier|Tier Status)\s*:?\s*(Red|Silver|Gold|Platinum)$/i);
      if (tier) recordTier(tier[1]);
      // The digital membership card may display the number and tier without labels.
      if (/^Download Card$/i.test(lines[i])) {
        const cardLines = lines.slice(Math.max(0, i - 8), i);
        const cardIds = cardLines.filter((line) => /^\d{9}$/.test(line));
        const cardTiers = cardLines.filter((line) => /^(Red|Silver|Gold|Platinum)$/i.test(line));
        if (cardIds.length === 1 && cardTiers.length === 1) {
          memberIds.add(cardIds[0]);
          recordTier(cardTiers[0]);
        }
      }
      const match = lines[i].match(/^((?:\d+|\d{1,3}(?:,\d{2,3})+)) Maharaja Points$/i);
      const previous = lines[i - 1] || '';
      const amount = match?.[1] || (/^Maharaja Points$/i.test(lines[i]) &&
        /^(?:\d+|\d{1,3}(?:,\d{2,3})+)$/.test(previous) ? previous : '');
      if (amount) {
        const balance = Number(amount.replace(/,/g, ''));
        if (Number.isSafeInteger(balance)) balances.add(balance);
      }
    }
    if (memberIds.size !== 1 || balances.size !== 1) {
      openVisibleControl(/^Account Summary$/i);
      return;
    }
    publish([...memberIds][0], [...balances][0], tiers.size === 1 ? [...tiers][0] : undefined);
  }
  const timer = setInterval(inspect, 750);
  window.addEventListener('pagehide', () => clearInterval(timer), { once: true });
  inspect();
})();
true;
`;
