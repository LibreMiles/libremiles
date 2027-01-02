import { frameProbe } from './frameProbe';

/** Networkless synthetic pages. The existing observers calculate every summary from DOM. */
function page(
  program: string,
  login: string,
  summary: string,
  refresh = false,
  signedInDestination?: string,
  initializeLogin = '',
): string {
  return `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Synthetic ${program} fixture</title>
<main id="fixture"></main>
<script>
  const root = document.getElementById('fixture');
  const key = 'libremiles-fixture-session-v1';
  let visits = Number(localStorage.getItem(key) || '0');
  const show = () => {
    const balance = 11200 + Math.max(0, visits - 2) * 100;
    root.innerHTML = ${JSON.stringify(summary)}.replaceAll('__BALANCE__', String(balance));
  };
  if (${refresh} && visits >= 3) {
    localStorage.removeItem(key);
    visits = 0;
  }
  if (visits) {
    const next = ${JSON.stringify(signedInDestination ?? '')};
    if (next) location.replace(next);
    if (${refresh}) localStorage.setItem(key, String(++visits));
    show();
  } else {
    root.innerHTML = ${JSON.stringify(login)};
    ${initializeLogin}
    root.querySelector('button').addEventListener('click', () => {
      localStorage.setItem(key, '1');
      visits = 1;
      show();
    });
  }
</script>`;
}

const button =
  '<button type="button" aria-label="Start synthetic sign-in">Start synthetic sign-in</button>';
const airLoginWithKeyboard = `
  <style>
    #loginModal {
      position: fixed;
      inset: auto 0 0;
      box-sizing: border-box;
      max-height: 100%;
      overflow: auto;
      padding: 16px;
      background: white;
      color: black;
    }
    #loginModal p { min-height: 112px; }
    #loginModal input { display: block; margin: 8px 0; min-height: 44px; }
  </style>
  <div id="loginModal" class="show">
    <h1>Sign In</h1>
    <p>Synthetic Air India test</p>
    <label for="air-india-email">Email / Mobile</label>
    <input id="air-india-email" type="email" autocomplete="off" aria-label="Email / Mobile">
    <div id="air-india-keyboard-status" role="status"></div>
    ${button}
  </div>`;
const observeAirIndiaKeyboard = `
  const field = document.getElementById('air-india-email');
  const status = document.getElementById('air-india-keyboard-status');
  let fullHeight = window.innerHeight;
  function reportKeyboardLayout() {
    const rect = field.getBoundingClientRect();
    const visible = document.activeElement === field && rect.top >= 0 && rect.bottom <= window.innerHeight;
    const heightDifference = fullHeight - window.innerHeight;
    let message = '';
    if (visible && heightDifference > 100) message = 'Focused field above keyboard';
    if (visible && Math.abs(heightDifference) <= 1) message = 'Focused field at full height';
    if (status.textContent !== message) status.textContent = message;
  }
  field.addEventListener('focus', () => {
    fullHeight = window.innerHeight;
    reportKeyboardLayout();
  });
  field.addEventListener('blur', reportKeyboardLayout);
  window.addEventListener('resize', reportKeyboardLayout);
`;
const airSummary =
  '<h1>Account Summary</h1><p>Maharaja Club ID: 000000101</p><p>Current Tier: Gold</p><p>__BALANCE__ Maharaja Points</p>';
const airExpiry = `${airSummary}<div id="points-cards"><div class="pointsExpiry"><span class="expiry">Points expiry</span><div class="pointsExpiry-inner"><div>400 Points</div><div>in November 2030</div></div></div></div>`;
const indiFrame = frameProbe(
  'myaccount.goindigo.in',
  'https://www.goindigo.in',
);
const indiLogin = `<p>Synthetic IndiGo test</p><p>Login as:</p>${button}${indiFrame.controls}`;
const indiSummary =
  '<h1>IndiGo BluChip Dashboard</h1><p>BluChip ID: 000000102</p><p>Current Tier: Blu 2</p><p>__BALANCE__ BluChips</p><p>BluChips expiring</p><p>400 BluChips</p><p>In November 2030</p>';
const accorLogin = `<p>Synthetic ALL Accor test</p><p>Sign in</p>${button}`;
const accorSummary =
  '<h1>My information</h1><p class="member-number-field__number">0000000000000103</p><p class="user-card-b2c__tier-value">Gold</p><div data-testid="reward-card"><div class="reward-card-block__title">Reward points</div><strong>__BALANCE__</strong><em>Valid until 07/11/2030</em></div>';

function airIndiaPages(
  keyboardFixture: boolean,
): Readonly<Record<string, string>> {
  const airLogin = keyboardFixture
    ? airLoginWithKeyboard
    : `<p>Synthetic Air India test</p><div id="loginModal" class="show">${button}</div>`;
  const initializeLogin = keyboardFixture ? observeAirIndiaKeyboard : undefined;
  return {
    'https://www.airindia.com/in/en/maharaja-club.html': page(
      'Air India',
      airLogin,
      airSummary,
      false,
      'https://www.airindia.com/in/en/maharaja-club/account-summary.html',
      initializeLogin,
    ),
    'https://www.airindia.com/in/en.html': page(
      'Air India',
      airLogin,
      airSummary,
      false,
      undefined,
      initializeLogin,
    ),
    'https://www.airindia.com/in/en/maharaja-club/account-summary.html': page(
      'Air India',
      airLogin,
      airSummary,
      true,
    ),
    'https://www.airindia.com/in/en/maharaja-club/points.html': page(
      'Air India',
      airLogin,
      airExpiry,
    ),
    'https://www.airindia.com/in/en/maharaja-club/tier-status.html': page(
      'Air India',
      airLogin,
      airSummary,
    ),
  };
}

export const iosAirIndiaFixtures = airIndiaPages(false);
export const indiaAccorFixtures = {
  'air-india': airIndiaPages(true),
  indigo: {
    [indiFrame.path]: indiFrame.child,
    'https://www.goindigo.in/loyalty/dashboard.html': page(
      'IndiGo',
      indiLogin,
      indiSummary,
      true,
      undefined,
      indiFrame.connect,
    ),
    'https://www.goindigo.in/account/my-profile.html': page(
      'IndiGo',
      indiLogin,
      indiSummary,
      false,
      undefined,
      indiFrame.connect,
    ),
    'https://www.goindigo.in/': page(
      'IndiGo',
      indiLogin,
      indiSummary,
      false,
      undefined,
      indiFrame.connect,
    ),
  },
  accor: {
    'https://all.accor.com/account/en/my-information': page(
      'ALL Accor',
      accorLogin,
      accorSummary,
      true,
    ),
    'https://all.accor.com/account/en/my-loyalty-program': page(
      'ALL Accor',
      accorLogin,
      accorSummary,
    ),
    'https://all.accor.com/': page('ALL Accor', accorLogin, accorSummary),
  },
} as const;
