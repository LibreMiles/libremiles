/** Credential-free synthetic DOM. Used only by the network-blocked org.libremiles.smoke WebView. */
export const EMIRATES_ANDROID_SMOKE_HTML = `<!doctype html>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<title>LibreMiles synthetic Emirates fixture</title>
<style>body{font:18px system-ui;padding:20px;color:#11263c;background:#fff}button{font:inherit;padding:12px}</style>
<h1>Synthetic Emirates test</h1>
<main id="session"></main>
<script>
  const root = document.getElementById('session');
  function show(balance) {
    root.innerHTML = '<section class="skywards-info"><p class="skywards-info__skywardsNumber">0000000001</p>' +
      '<div class="skywards-info__coin"><p class="screen-readers-only">Gold Membership tier</p></div>' +
      '<div class="mile-detail"><p class="mile-detail__header">Skywards Miles</p>' +
      '<p class="mile-detail__mile">' + balance + '</p></div></section>';
  }
  const previous = Number(localStorage.getItem('libremiles-synthetic-balance'));
  if (previous && document.cookie.includes('libremilesSynthetic=present')) {
    const next = previous + 100;
    localStorage.setItem('libremiles-synthetic-balance', String(next));
    show(next);
  } else {
    const start = document.createElement('button');
    start.textContent = 'Start synthetic sign-in';
    start.onclick = () => {
      localStorage.setItem('libremiles-synthetic-balance', '12340');
      document.cookie = 'libremilesSynthetic=present; Secure; SameSite=Strict; Path=/; Max-Age=3600';
      show(12340);
    };
    root.append(start);
    const waitForBridge = setInterval(() => {
      if (!window.ReactNativeWebView?.postMessage) return;
      clearInterval(waitForBridge);
      window.ReactNativeWebView.postMessage('libremiles-synthetic-signed-out');
    }, 250);
  }
</script>`;
