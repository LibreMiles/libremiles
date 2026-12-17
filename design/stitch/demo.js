// Local-only navigation. The standalone Stitch export omits this script.
const [, theme, view] = location.pathname.match(/\/(light|dark)-mobile-([a-z0-9-]+)\.html$/);
const url = key => theme + '-mobile-' + key + '.html';
const go = key => location.assign(url(key));

function link(element, key) {
  if (!element || !key) return;
  if (element.tagName === 'A') {
    element.href = url(key);
    return;
  }
  if (element.tagName !== 'BUTTON') {
    element.setAttribute('role', 'link');
    element.tabIndex = 0;
    element.addEventListener('keydown', e => {
      if (e.key === 'Enter') element.click();
    });
  }
  element.style.cursor = 'pointer';
  element.addEventListener('click', () => go(key));
}

const tabs = { Wallet:'portfolio', Accounts:'accounts', Feed:'feed-latest', Expiries:'expiries', Settings:'settings' };
for (const button of document.querySelectorAll('nav button')) link(button, tabs[button.ariaLabel]);
link(document.querySelector('header .add'), 'add');
for (const button of document.querySelectorAll('[data-screen], [data-back]')) {
  const key = button.dataset.screen || button.dataset.back;
  link(button, ({wallet:'first-run', 'sign-in':'login'})[key] || key);
}
const destinations = {
  welcome:['signin','portfolio'], install:['providers'], add:['manual'],
  consent:['login','providers'], login:['progress','providers'], progress:['consent'],
  enabled:[null,'provider-settings'], success:['accounts','providers'],
  mismatch:['login','providers'], failure:['enabled','providers'], sync:['reconnect','providers'],
  'provider-settings':['providers'], unsupported:['manual','providers']
};
if (destinations[view]) {
  document.querySelectorAll('.action').forEach((button, i) => link(button, destinations[view][i]));
}
if (view === 'signin') {
  const google = document.querySelector('.google');
  google.onclick = () => {
    google.disabled = true;
    google.textContent = 'Opening demo wallet…';
    setTimeout(() => go('portfolio'), 750);
  };
  link(document.querySelector('.auth button:not(.google)'), 'portfolio');
}
if (view === 'providers' || view === 'add') link(document.querySelector('.item[role=link]'), 'consent');
if (view === 'login') link(document.querySelector('main a'), 'consent');
if (view === 'sync') link(document.querySelector('a.item'), 'enabled');
if (view === 'accounts') {
  link(document.querySelector('.mark0')?.closest('.item'), 'enabled');
  link(document.querySelector('.mark3')?.closest('.item'), 'details');
}
if (view === 'progress') {
  const timer = setTimeout(() => location.replace(url('success')), 2400);
  window.addEventListener('pagehide', () => clearTimeout(timer));
}
if (view === 'enabled') {
  const sync = document.querySelector('#sync');
  const result = document.querySelector('#result');
  sync.onclick = () => {
    sync.disabled = true;
    sync.querySelector('span').textContent = 'Syncing…';
    result.textContent = 'Checking your balance…';
    setTimeout(() => {
      result.textContent = 'Updated just now';
      sync.querySelector('span').textContent = 'Sync again';
      sync.disabled = false;
    }, 1800);
  };
}
if (view === 'manual') {
  document.querySelector('#manual-form').onsubmit = event => {
    event.preventDefault();
    const data = new FormData(event.target);
    const program = data.get('program').trim();
    document.querySelector('#manual-status').textContent = program
      ? ['Saved in preview', program, Number(data.get('balance')).toLocaleString('en-IN') + ' ' + data.get('unit'), data.get('expiry')].filter(Boolean).join(' · ')
      : 'Enter a program name.';
  };
}
if (view.startsWith('feed-')) {
  link(document.querySelector('.backlink'), 'feed-latest');
  for (const [name, key] of Object.entries({search:'search',save:'saved',bell:'notifications'})) {
    link(document.querySelector('header button[aria-label="'+name+'"]'), 'feed-' + key);
  }
  for (const tab of document.querySelectorAll('.tabs span:not(.active)')) {
    link(tab, tab.textContent.trim() === 'Latest' ? 'feed-latest' : 'feed-for-you');
  }
}
