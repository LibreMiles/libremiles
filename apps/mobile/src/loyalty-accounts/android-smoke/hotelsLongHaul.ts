import { MARRIOTT_ACCOUNT_URL } from '../marriott';
import { KRISFLYER_ACCOUNT_URL } from '../singapore-airlines';
import { VIRGIN_ATLANTIC_ACCOUNT_URL } from '../virgin-atlantic';

/** Inert synthetic partner pages: no forms, credentials, network calls or bridge messages. */
function accountFixture(
  program: string,
  heading: string,
  member: string,
  tier: string,
  balanceLabel: string,
  points: number,
  expiryLabel?: string,
): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Synthetic ${program} fixture</title></head>
<body><main>
<h1>Synthetic ${program} fixture</h1>
<section id="login">
<p>Sign in</p>
<button id="start" type="button" aria-label="Start synthetic sign-in">Start synthetic sign-in</button>
<p id="ready" hidden>Synthetic sign-in complete. Use Continue in LibreMiles.</p>
</section>
<section id="summary" hidden>
<h2>${heading}</h2>
<p>${member}</p>
<p>Current tier: ${tier}</p>
<p>${balanceLabel}: <span id="balance"></span></p>
${expiryLabel ? `<p>1,000 ${expiryLabel} expire in November 2030</p>` : ''}
<p>Sign out</p>
</section></main>
<script>
  const storageKey = 'libremiles-synthetic-account-visit';
  const visit = Number(localStorage.getItem(storageKey) || '0');
  if (visit > 0 && visit < 3) {
    localStorage.setItem(storageKey, String(visit + 1));
    document.getElementById('balance').textContent = String(${points} + (visit - 1) * 100);
    document.getElementById('login').hidden = true;
    document.getElementById('summary').hidden = false;
  } else {
    if (visit >= 3) localStorage.removeItem(storageKey);
    document.getElementById('start').addEventListener('click', () => {
      localStorage.setItem(storageKey, '1');
      document.getElementById('start').hidden = true;
      document.getElementById('ready').hidden = false;
    });
  }
</script></body></html>`;
}

export const hotelsLongHaulFixtures = {
  marriott: {
    [MARRIOTT_ACCOUNT_URL]: accountFixture(
      'Marriott Bonvoy',
      'My Account',
      'Member Number: 000000101',
      'Gold Elite',
      'Available Points',
      21400,
      'Points',
    ),
  },
  'singapore-airlines': {
    [KRISFLYER_ACCOUNT_URL]: accountFixture(
      'KrisFlyer',
      'Account Summary',
      'KrisFlyer Number: 0000000201',
      'Elite Silver',
      'KrisFlyer miles',
      31400,
      'KrisFlyer miles',
    ),
  },
  'virgin-atlantic': {
    [VIRGIN_ATLANTIC_ACCOUNT_URL]: accountFixture(
      'Virgin Atlantic Flying Club',
      'Flying Club',
      'Flying Club Number: 0000000301',
      'Gold',
      'Virgin Points',
      41400,
    ),
  },
} as const;
