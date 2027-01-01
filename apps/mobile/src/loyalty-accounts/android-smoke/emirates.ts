import { EMIRATES_PROFILE_URL, EMIRATES_SIGN_IN_ORIGIN } from '../emirates';

const header = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
<title>LibreMiles synthetic Emirates fixture</title>
<style>body{font:18px system-ui;padding:20px;color:#11263c;background:#fff}button{font:inherit;padding:12px}</style>
<h1>Synthetic Emirates test</h1>`;

export const emiratesFixtures = {
  emirates: {
    [`${EMIRATES_SIGN_IN_ORIGIN}/`]: `${header}
<button id="sign-in" aria-label="Start synthetic sign-in">Start synthetic sign-in</button>
<script>
  document.getElementById('sign-in').addEventListener('click', () => {
    location.assign(${JSON.stringify(`${EMIRATES_PROFILE_URL}?synthetic-sign-in=1`)});
  });
</script>`,
    [EMIRATES_PROFILE_URL]: `${header}
<main id="session"></main>
<script>
  const returning = new URLSearchParams(location.search).has('synthetic-sign-in');
  if (returning) {
    localStorage.setItem('synthetic-emirates-balance', '12340');
    document.cookie = 'libremilesSynthetic=present; Secure; SameSite=Strict; Path=/; Max-Age=3600';
  }
  const previous = Number(localStorage.getItem('synthetic-emirates-balance'));
  if (!returning && previous >= 12440) {
    localStorage.removeItem('synthetic-emirates-balance');
    document.cookie = 'libremilesSynthetic=; Secure; SameSite=Strict; Path=/; Max-Age=0';
  }
  if (!previous || !document.cookie.includes('libremilesSynthetic=present') || (!returning && previous >= 12440)) {
    location.replace(${JSON.stringify(`${EMIRATES_SIGN_IN_ORIGIN}/`)});
  } else {
    const balance = previous + (sessionStorage.getItem('synthetic-emirates-visited') || returning ? 0 : 100);
    localStorage.setItem('synthetic-emirates-balance', String(balance));
    sessionStorage.setItem('synthetic-emirates-visited', 'true');
    document.getElementById('session').innerHTML =
      '<section class="skywards-info"><p class="skywards-info__skywardsNumber">0000000001</p>' +
      '<div class="skywards-info__coin"><p class="screen-readers-only">Gold Membership tier</p></div>' +
      '<div class="mile-detail"><p class="mile-detail__header">Skywards Miles</p>' +
      '<p class="mile-detail__mile">' + balance + '</p></div></section>';
  }
</script>`,
  },
} as const;
