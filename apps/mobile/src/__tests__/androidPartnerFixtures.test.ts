import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { fixturePagesFor } from '../loyalty-accounts/android-smoke/fixtures';
import type { ProviderId } from '../types/wallet';

const partners: ProviderId[] = [
  'air-india',
  'indigo',
  'accor',
  'marriott',
  'singapore-airlines',
  'qatar-airways',
  'virgin-atlantic',
  'emirates',
  'british-airways',
];

const expectedAccount: Partial<
  Record<
    ProviderId,
    {
      initial: string;
      refreshed: string;
      tier: string;
      expiry?: string;
    }
  >
> = {
  'air-india': {
    initial: '11200',
    refreshed: '11300',
    tier: 'Gold',
    expiry: 'November 2030',
  },
  indigo: {
    initial: '11200',
    refreshed: '11300',
    tier: 'Blu 2',
    expiry: 'November 2030',
  },
  accor: {
    initial: '11200',
    refreshed: '11300',
    tier: 'Gold',
    expiry: '07/11/2030',
  },
  marriott: {
    initial: '21400',
    refreshed: '21500',
    tier: 'Gold Elite',
    expiry: 'November 2030',
  },
  'singapore-airlines': {
    initial: '31400',
    refreshed: '31500',
    tier: 'Elite Silver',
    expiry: 'November 2030',
  },
  'qatar-airways': {
    initial: '13400',
    refreshed: '13500',
    tier: 'Gold',
    expiry: '7 November 2030',
  },
  'virgin-atlantic': { initial: '41400', refreshed: '41500', tier: 'Gold' },
  emirates: { initial: '12340', refreshed: '12440', tier: 'Gold' },
  'british-airways': {
    initial: '14500',
    refreshed: '14600',
    tier: 'Silver',
    expiry: '7 November 2030',
  },
};

type Store = Map<string, string>;

class FakeNode {
  tag: string;
  id = '';
  hidden = false;
  innerHTML = '';
  textContent = '';
  listeners: Record<string, () => void> = {};
  children: FakeNode[] = [];

  constructor(tag: string) {
    this.tag = tag;
  }

  addEventListener(type: string, listener: () => void) {
    this.listeners[type] = listener;
  }
  click() {
    this.listeners.click?.();
  }
  replaceWith(node: FakeNode) {
    this.hidden = true;
    this.textContent = node.textContent;
    this.innerHTML = node.textContent;
  }
  querySelector(selector: string) {
    if (selector !== 'button') return null;
    if (this.tag === 'button' || /<button\b/i.test(this.innerHTML)) {
      const button =
        this.children.find((child) => child.tag === 'button') ??
        new FakeNode('button');
      if (!this.children.includes(button)) this.children.push(button);
      return button;
    }
    return null;
  }
}

class FixtureBrowser {
  readonly localStorage: Store;
  sessionStorage: Store = new Map();
  cookie = '';
  url = '';
  text = '';
  signedIn = false;
  needsSignIn = false;
  private redirect: string | null = null;
  private clickSignIn: () => void = () => {
    throw new Error('No synthetic sign-in control');
  };

  constructor(
    private readonly pages: Readonly<Record<string, string>>,
    localStorage: Store = new Map(),
  ) {
    this.localStorage = localStorage;
  }

  startNewWebView() {
    this.sessionStorage = new Map();
  }

  open(url: string) {
    this.load(url);
    for (let hop = 0; hop < 5 && this.redirect; hop += 1)
      this.load(this.redirect);
  }

  signIn() {
    assert.equal(
      this.needsSignIn,
      true,
      `${this.url} should wait for synthetic sign-in`,
    );
    this.clickSignIn();
    if (this.redirect) this.open(this.redirect);
  }

  private load(url: string) {
    const parsed = new URL(url);
    const key = `${parsed.origin}${parsed.pathname === '' ? '/' : parsed.pathname}`;
    const html =
      this.pages[key] ??
      this.pages[`${parsed.origin}/`] ??
      this.pages[key.replace(/\/$/, '')];
    assert.ok(html, `missing fixture for ${key}`);
    this.url = url;
    this.redirect = null;
    this.signedIn = false;
    this.needsSignIn = false;
    this.clickSignIn = () => {
      throw new Error(`No synthetic sign-in control on ${key}`);
    };

    const nodes = new Map<string, FakeNode>();
    const ensure = (id: string) => {
      if (!nodes.has(id)) {
        const node = new FakeNode('div');
        node.id = id;
        nodes.set(id, node);
      }
      return nodes.get(id)!;
    };
    const document = {
      cookie: this.cookie,
      getElementById: (id: string) => ensure(id),
      createElement: (tag: string) => new FakeNode(tag),
      querySelector: (selector: string) =>
        ensure('fixture').querySelector(selector) ??
        [...nodes.values()]
          .map((node) => node.querySelector(selector))
          .find(Boolean) ??
        null,
    };
    const location = {
      get search() {
        return parsed.search;
      },
      replace: (next: string) => {
        this.redirect = new URL(next, url).href;
      },
      assign: (next: string) => {
        this.redirect = new URL(next, url).href;
      },
    };
    const storage = (store: Store) => ({
      getItem: (name: string) => store.get(name) ?? null,
      setItem: (name: string, value: string) => {
        store.set(name, String(value));
      },
      removeItem: (name: string) => {
        store.delete(name);
      },
    });

    for (const match of html.matchAll(/<script>([\s\S]*?)<\/script>/gi)) {
      vm.runInNewContext(match[1]!, {
        document,
        window: { innerHeight: 800, addEventListener() {} },
        location,
        localStorage: storage(this.localStorage),
        sessionStorage: storage(this.sessionStorage),
        URLSearchParams,
        URL,
      });
    }
    this.cookie = document.cookie;

    const fixture = nodes.get('fixture');
    const markup = html.replace(/<script>[\s\S]*?<\/script>/gi, '');
    const visible = [
      fixture?.innerHTML || markup,
      ...[...nodes.values()].map(
        (node) =>
          `${node.hidden ? '' : node.innerHTML} ${node.hidden ? '' : node.textContent}`,
      ),
    ].join('\n');
    this.text = visible;
    this.needsSignIn =
      !this.redirect &&
      /Start synthetic sign-in/.test(visible) &&
      nodes.get('login')?.hidden !== true &&
      nodes.get('summary')?.hidden !== false;
    this.signedIn =
      !this.needsSignIn &&
      !this.redirect &&
      (/Account Summary|BluChip Dashboard|My information|My Account|KrisFlyer|Privilege Club|Flying Club|Skywards Miles|British Airways Club|Maharaja Club/.test(
        visible,
      ) ||
        Boolean(nodes.get('balance')?.textContent) ||
        Boolean(nodes.get('session')?.innerHTML));

    const button =
      fixture?.querySelector('button') ??
      nodes.get('sign-in') ??
      nodes.get('start') ??
      document.querySelector('button');
    if (button) this.clickSignIn = () => button.click();
  }
}

function pagesFor(provider: ProviderId) {
  const pages = fixturePagesFor(provider);
  assert.ok(pages, provider);
  return pages;
}

function entryUrl(
  pages: Readonly<Record<string, string>>,
  kind: 'login' | 'account',
) {
  const urls = Object.keys(pages).filter(
    (url) => !url.endsWith('/__libremiles-synthetic-frame'),
  );
  if (kind === 'login') {
    return (
      urls.find((url) =>
        /login|accounts\.emirates|maharaja-club\.html$|dashboard\.html$|my-information$|myAccount|account-summary|overview/.test(
          url,
        ),
      ) ?? urls[0]!
    );
  }
  return (
    urls.find((url) =>
      /account-summary|dashboard\.html$|my-information$|myAccount|account-summary\/elite|avios-balance|overview|personal-details|your-account/.test(
        url,
      ),
    ) ?? urls[urls.length - 1]!
  );
}

function syncNowUrl(
  pages: Readonly<Record<string, string>>,
  provider: ProviderId,
) {
  if (provider === 'qatar-airways') {
    return (
      Object.keys(pages).find((url) =>
        url.includes('dashboardqrpcuser.html'),
      ) ?? entryUrl(pages, 'account')
    );
  }
  return entryUrl(pages, 'account');
}

function observeAccount(
  browser: FixtureBrowser,
  pages: Readonly<Record<string, string>>,
  provider: ProviderId,
) {
  if (provider === 'qatar-airways') {
    browser.open(syncNowUrl(pages, provider));
    const tierText = browser.text;
    browser.open(entryUrl(pages, 'account'));
    return `${tierText}\n${browser.text}`;
  }
  browser.open(entryUrl(pages, 'account'));
  let text = browser.text;
  if (provider === 'air-india') {
    const expiry = Object.keys(pages).find((url) =>
      url.endsWith('/points.html'),
    );
    if (expiry) {
      browser.open(expiry);
      text = `${text}\n${browser.text}`;
    }
  }
  return text;
}

function assertAccountFields(
  provider: ProviderId,
  text: string,
  balance: string,
) {
  const expected = expectedAccount[provider];
  assert.ok(expected, provider);
  assert.match(
    text,
    new RegExp(balance),
    `${provider} should show balance ${balance}`,
  );
  assert.match(
    text,
    new RegExp(expected.tier),
    `${provider} should show tier ${expected.tier}`,
  );
  if (expected.expiry) {
    assert.match(
      text,
      new RegExp(expected.expiry),
      `${provider} should show expiry ${expected.expiry}`,
    );
  }
}

function syncNow(
  browser: FixtureBrowser,
  pages: Readonly<Record<string, string>>,
  provider: ProviderId,
) {
  browser.startNewWebView();
  return observeAccount(browser, pages, provider);
}

test('saved fixture sessions refresh once, then require interactive sign-in', () => {
  for (const provider of partners) {
    const pages = pagesFor(provider);
    const browser = new FixtureBrowser(pages);
    const expected = expectedAccount[provider];
    assert.ok(expected, provider);
    browser.open(entryUrl(pages, 'login'));
    browser.signIn();
    const connected = observeAccount(browser, pages, provider);
    assert.equal(
      browser.signedIn,
      true,
      `${provider} should save the first synthetic session`,
    );
    assertAccountFields(provider, connected, expected.initial);

    const refreshed = syncNow(browser, pages, provider);
    assert.equal(
      browser.signedIn,
      true,
      `${provider} should reuse the saved synthetic session`,
    );
    assert.equal(
      browser.needsSignIn,
      false,
      `${provider} refresh must not ask for sign-in`,
    );
    assertAccountFields(provider, refreshed, expected.refreshed);

    browser.startNewWebView();
    browser.open(syncNowUrl(pages, provider));
    assert.equal(
      browser.needsSignIn,
      true,
      `${provider} expired account page must ask for sign-in`,
    );
    assert.equal(
      browser.signedIn,
      false,
      `${provider} expired session must not keep showing the account`,
    );

    browser.signIn();
    const resumed = observeAccount(browser, pages, provider);
    assert.equal(
      browser.signedIn,
      true,
      `${provider} should resume after interactive fallback`,
    );
    assertAccountFields(provider, resumed, expected.initial);
  }
});

test('British Airways fixtures can present a different membership and a side-specific balance', () => {
  const pages = pagesFor('british-airways');
  const login =
    pages[Object.keys(pages).find((url) => url.includes('/login'))!]!;
  const account =
    pages[Object.keys(pages).find((url) => url.includes('your-account'))!]!;
  assert.match(login, /Start synthetic alternate membership/);
  assert.match(account, /00000001/);
  assert.match(account, /Clear synthetic sign-in/);
  assert.match(account, /14500/);
});

test('separate fixture stores do not share a synthetic partner session', () => {
  for (const provider of partners) {
    const pages = pagesFor(provider);
    const first = new FixtureBrowser(pages);
    first.open(entryUrl(pages, 'login'));
    first.signIn();
    first.open(entryUrl(pages, 'account'));
    assert.equal(first.signedIn, true, provider);

    const second = new FixtureBrowser(pages, new Map());
    second.open(syncNowUrl(pages, provider));
    assert.equal(
      second.needsSignIn,
      true,
      `${provider} must not reuse another store`,
    );
    assert.equal(
      second.signedIn,
      false,
      `${provider} isolated store started signed in`,
    );
  }
});
