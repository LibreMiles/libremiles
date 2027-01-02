/**
 * Selects Remember Me on the official KrisFlyer login form before the member signs in.
 *
 * Security invariants:
 * - Strict exact HTTPS first-party origin check (https://www.singaporeair.com, top frame only)
 * - Runs only when a visible password field and Remember Me checkbox are both present
 * - Selects Remember Me, retries briefly if the login page resets it during load, then stops so the member can clear it
 * - Never reads username, password, cookies, storage, tokens, or network responses
 * - Never submits the login form or clicks LOG IN
 */
export function buildKrisFlyerRememberMeScript(
  allowedOrigin = 'https://www.singaporeair.com',
): string {
  const originLiteral = JSON.stringify(allowedOrigin);
  return String.raw`
(function () {
  if (location.origin !== ${originLiteral} || window.top !== window) return;
  if (window.libreMilesKrisFlyerRememberMe && window.libreMilesKrisFlyerRememberMe.active) return;

  const startedAt = Date.now();
  const REMEMBER_RE = /^remember\s*me$/i;
  const SETTLE_MS = 1500;
  let done = false;
  let checkedSince = 0;
  let attempts = 0;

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

  function isCheckbox(el) {
    return !!(el && typeof el.matches === 'function' && el.matches('input[type="checkbox"]'));
  }

  function findRememberControl() {
    const byId = document.getElementById('rememberme');
    if (isCheckbox(byId) && (visible(byId) || visible(document.querySelector('label[for="rememberme"]')))) {
      return byId;
    }

    const labels = [...document.querySelectorAll('label')].filter((label) => REMEMBER_RE.test(normalize(label.textContent)));
    if (labels.length !== 1) return null;
    const label = labels[0];
    const forId = label.getAttribute && label.getAttribute('for');
    const fromFor = forId ? document.getElementById(forId) : null;
    const nested = label.querySelector ? label.querySelector('input[type="checkbox"]') : null;
    const input = isCheckbox(fromFor) ? fromFor : nested;
    if (isCheckbox(input) && (visible(input) || visible(label))) return input;
    return null;
  }

  function onMemberChange(event) {
    if (event.isTrusted && event.target === findRememberControl()) {
      done = true;
      stop();
    }
  }

  function stop() {
    document.removeEventListener?.('change', onMemberChange, true);
    clearInterval(timer);
    if (window.libreMilesKrisFlyerRememberMe) window.libreMilesKrisFlyerRememberMe.active = false;
  }

  function selectRememberMe() {
    if (done || !document.body) return;
    if (!document.querySelector('input[type="password"]')) {
      if (Date.now() - startedAt > 15000) stop();
      return;
    }

    const input = findRememberControl();
    if (!input) {
      if (Date.now() - startedAt > 15000) stop();
      return;
    }

    if (!input.checked) {
      checkedSince = 0;
      if (attempts >= 8 || Date.now() - startedAt > 15000) {
        done = true;
        stop();
        return;
      }
      attempts += 1;
      input.click();
      return;
    }

    if (!checkedSince) checkedSince = Date.now();
    if (Date.now() - checkedSince >= SETTLE_MS) {
      done = true;
      stop();
    }
  }

  document.addEventListener?.('change', onMemberChange, true);
  const timer = setInterval(selectRememberMe, 250);
  window.libreMilesKrisFlyerRememberMe = {
    active: true,
    stop,
  };
  window.addEventListener('pagehide', stop, { once: true });
  selectRememberMe();
})();
true;
`;
}

export const KRISFLYER_REMEMBER_ME_SCRIPT = buildKrisFlyerRememberMeScript();
