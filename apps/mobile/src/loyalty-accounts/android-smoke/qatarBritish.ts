import { frameProbe } from './frameProbe';
import {
  BRITISH_AIRWAYS_ACCOUNT_URL,
  BRITISH_AIRWAYS_ORIGIN,
} from '../british-airways';
import {
  QATAR_ACCOUNT_URL,
  QATAR_BALANCE_URL,
  QATAR_LOGIN_URL,
} from '../qatar-airways';

const britishLoginUrl = `${BRITISH_AIRWAYS_ORIGIN}/nx/b/account/login`;
const qatarFrame = frameProbe(
  'www.recaptcha.net',
  'https://www.qatarairways.com',
);
const sessionKey = 'libremiles-synthetic-sign-in';

function page(title: string, body: string, script: string): string {
  return `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} | LibreMiles synthetic fixture</title>
<style>body{font:18px system-ui;padding:20px;color:#11263c;background:#fff}button{font:inherit;padding:12px}</style>
<h1>${title}</h1>
<p>LibreMiles synthetic fixture. No credentials required.</p>
${body}
<script>${script}</script>`;
}

// Stay on the recognised login route until the native Continue button
// navigates to the dashboard. No inputs, forms, or bridge calls in these pages.
function signIn(
  title: string,
  probe?: ReturnType<typeof frameProbe>,
  extraButtons = '',
): string {
  return page(
    title,
    `<button id="sign-in" aria-label="Start synthetic sign-in">Start synthetic sign-in</button>${extraButtons}${probe?.controls ?? ''}`,
    `
    ${probe?.connect ?? ''}
    const finish = (member) => {
      localStorage.setItem(${JSON.stringify(sessionKey)}, 'yes');
      if (member) localStorage.setItem('libremiles-synthetic-member', member);
      const ready = document.createElement('p');
      ready.textContent = 'Synthetic sign-in complete. Continue in LibreMiles.';
      document.getElementById('sign-in')?.replaceWith(ready);
      const alternate = document.getElementById('sign-in-alt');
      if (alternate) alternate.hidden = true;
    };
    document.getElementById('sign-in').addEventListener('click', () => finish());
    document.getElementById('sign-in-alt')?.addEventListener('click', () => finish('00000002'));
  `,
  );
}

function showSignedIn(loginUrl: string, populate = ''): string {
  return `
    const observed = Number(localStorage.getItem('libremiles-synthetic-observation') || '0');
    if (observed >= 2) {
      localStorage.removeItem(${JSON.stringify(sessionKey)});
      localStorage.removeItem('libremiles-synthetic-observation');
    }
    if (localStorage.getItem(${JSON.stringify(sessionKey)}) !== 'yes') {
      location.replace(${JSON.stringify(loginUrl)});
    } else {
      document.getElementById('account').hidden = false;
      ${populate}
    }
  `;
}

function countBalance(
  initial: number,
  increment: number,
  before = '',
  after = '',
): string {
  return `
    const counter = 'libremiles-synthetic-observation';
    const count = Number(localStorage.getItem(counter) || '0');
    localStorage.setItem(counter, String(count + 1));
    document.getElementById('balance').textContent =
      ${JSON.stringify(before)} + String(${initial} + count * ${increment}) + ${JSON.stringify(after)};
  `;
}

function britishAirwaysBalance(): number {
  const parsed = Number(
    process.env.EXPO_PUBLIC_SYNTHETIC_BA_BALANCE ?? '14500',
  );
  return Number.isSafeInteger(parsed) && parsed >= 0 && parsed <= 50_000_000
    ? parsed
    : 14500;
}

export function britishAirwaysFixturePages(
  balance = britishAirwaysBalance(),
): Readonly<Record<string, string>> {
  return {
    [britishLoginUrl]: signIn(
      'Synthetic British Airways sign-in',
      undefined,
      '<button id="sign-in-alt" aria-label="Start synthetic alternate membership">Start synthetic alternate membership</button>',
    ),
    [BRITISH_AIRWAYS_ACCOUNT_URL]: page(
      'British Airways Club',
      `
      <main id="account" hidden>
        <p id="member">Membership number: 00000001</p>
        <p id="balance"></p>
        <p>Current tier: Silver</p>
        <p>Avios expire: 7 November 2030</p>
        <button id="clear-session" aria-label="Clear synthetic sign-in">Clear synthetic sign-in</button>
      </main>`,
      `${showSignedIn(
        britishLoginUrl,
        `
        document.getElementById('member').textContent =
          'Membership number: ' + (localStorage.getItem('libremiles-synthetic-member') || '00000001');
        ${countBalance(balance, 100, 'Avios balance: ')}
      `,
      )}
      document.getElementById('clear-session')?.addEventListener('click', () => {
        localStorage.removeItem(${JSON.stringify(sessionKey)});
        localStorage.removeItem('libremiles-synthetic-member');
        localStorage.removeItem('libremiles-synthetic-observation');
        location.replace(${JSON.stringify(britishLoginUrl)});
      });
    `,
    ),
  };
}

export const qatarBritishFixtures = {
  'qatar-airways': {
    [qatarFrame.path]: qatarFrame.child,
    [QATAR_LOGIN_URL]: signIn('Synthetic Qatar sign-in', qatarFrame),
    [QATAR_ACCOUNT_URL]: page(
      'Privilege Club',
      `
      <main id="account" hidden>
        <p>Membership number: 0000000001</p>
        <p>Current tier: Gold</p>
      </main>`,
      showSignedIn(QATAR_LOGIN_URL),
    ),
    [QATAR_BALANCE_URL]: page(
      'Synthetic Qatar Avios',
      `
      <main id="account" hidden>
        <div class="privilege_details">
          <p id="balance" class="balance"></p>
          <p class="privilege-valid-date-field">7 November 2030</p>
        </div>
      </main>`,
      showSignedIn(QATAR_LOGIN_URL, countBalance(13400, 100)),
    ),
  },
  'british-airways': britishAirwaysFixturePages(14500),
} as const;
