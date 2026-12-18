import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const parser = require('../extension/integrations/air-india/parser.js');

function createMockElement({
  tagName = 'DIV',
  attrs = {},
  style = {},
  text = '',
  children = [],
  computedStyle = null,
} = {}) {
  const el = {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    attributes: { ...attrs },
    style: { ...style },
    children: [],
    childNodes: [],
    parentElement: null,
    nextElementSibling: null,
    previousElementSibling: null,
    _computedStyle: computedStyle,
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attributes, name)
        ? this.attributes[name]
        : null;
    },
    hasAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attributes, name);
    },
    setAttribute(name, val) {
      this.attributes[name] = String(val);
    },
  };

  if (text) {
    el.childNodes.push({ nodeType: 3, nodeValue: text, parentElement: el });
  }

  for (let i = 0; i < children.length; i += 1) {
    const child = children[i];
    child.parentElement = el;
    el.children.push(child);
    el.childNodes.push(child);
  }

  for (let i = 0; i < el.children.length; i += 1) {
    el.children[i].previousElementSibling = i > 0 ? el.children[i - 1] : null;
    el.children[i].nextElementSibling = i + 1 < el.children.length ? el.children[i + 1] : null;
  }

  return el;
}

function createMockDocument(bodyChildren, rootAttrs = {}) {
  const body = createMockElement({ tagName: 'BODY', children: bodyChildren });
  const root = createMockElement({
    tagName: 'HTML',
    attrs: rootAttrs,
    children: [body],
  });

  function findAll(predicate) {
    const results = [];
    const stack = [root];
    while (stack.length > 0) {
      const node = stack.shift();
      if (predicate(node)) results.push(node);
      for (const child of node.children || []) {
        stack.push(child);
      }
    }
    return results;
  }

  return {
    documentElement: root,
    body,
    defaultView: {
      getComputedStyle(node) {
        return node._computedStyle || { display: 'block', visibility: 'visible', opacity: '1' };
      },
    },
    querySelectorAll(selector) {
      if (selector === 'input') {
        return findAll((n) => n.tagName === 'INPUT');
      }
      return [];
    },
    querySelector(selector) {
      const markerMatch = selector.match(/^\[data-fixture-marker="([^"]+)"\]$/);
      if (markerMatch) {
        return (
          findAll((n) => n.getAttribute('data-fixture-marker') === markerMatch[1])[0] || null
        );
      }
      return null;
    },
  };
}

test('classifyTargetOrigin allows only local mock fixture and https://www.airindia.com', () => {
  assert.equal(
    parser.classifyTargetOrigin('http://localhost:4173/maharaja-club-fixture').mode,
    'synthetic-fixture'
  );
  assert.equal(
    parser.classifyTargetOrigin('http://127.0.0.1:4173/maharaja-club-fixture.html').mode,
    'synthetic-fixture'
  );
  const official = parser.classifyTargetOrigin(
    'https://www.airindia.com/in/en/maharaja-club.html'
  );
  assert.equal(official.ok, true);
  assert.equal(official.mode, 'official-airindia-experimental');
  assert.equal(official.experimental, true);

  assert.equal(parser.classifyTargetOrigin('http://www.airindia.com/in/en/maharaja-club.html').ok, false);
  assert.equal(parser.classifyTargetOrigin('https://airindia.com/in/en/maharaja-club.html').ok, false);
  assert.equal(parser.classifyTargetOrigin('https://login.airindia.com/').ok, false);
  assert.equal(parser.classifyTargetOrigin('https://www.airindia.com.evil.example/').ok, false);
  assert.equal(parser.classifyTargetOrigin('http://localhost:4173/other-page').ok, false);
  assert.equal(parser.classifyTargetOrigin('https://example.com/').ok, false);
});

test('synthetic fixture rejects signed-out view and extracts only Maharaja Points when signed in', () => {
  const signedOutRoot = createMockElement({
    tagName: 'MAIN',
    attrs: {
      'data-fixture-marker': parser.SYNTHETIC_FIXTURE_MARKER,
      'data-fixture-auth-state': 'signed-out',
    },
    children: [
      createMockElement({ tagName: 'H1', text: 'Sign in to Synthetic Fixture' }),
    ],
  });
  const docSignedOut = createMockDocument([signedOutRoot]);
  const outRes = parser.extractMaharajaPointsFromDocument(
    docSignedOut,
    'http://127.0.0.1:4173/maharaja-club-fixture'
  );
  assert.equal(outRes.ok, false);
  assert.equal(outRes.reason, 'not_signed_in_or_not_summary_view');

  const signedInRoot = createMockElement({
    tagName: 'MAIN',
    attrs: {
      'data-fixture-marker': parser.SYNTHETIC_FIXTURE_MARKER,
      'data-fixture-auth-state': 'signed-in',
    },
    children: [
      createMockElement({ tagName: 'DIV', text: 'Maharaja Club · Account Summary' }),
      createMockElement({
        tagName: 'DIV',
        children: [
          createMockElement({
            tagName: 'ARTICLE',
            children: [
              createMockElement({ tagName: 'SPAN', text: 'Fixture Maharaja Points' }),
              createMockElement({ tagName: 'STRONG', text: '42,850' }),
            ],
          }),
          createMockElement({
            tagName: 'ARTICLE',
            children: [
              createMockElement({ tagName: 'SPAN', text: 'Fixture Tier Points' }),
              createMockElement({ tagName: 'STRONG', text: '6,400' }),
            ],
          }),
        ],
      }),
    ],
  });
  const docSignedIn = createMockDocument([signedInRoot]);
  const inRes = parser.extractMaharajaPointsFromDocument(
    docSignedIn,
    'http://localhost:4173/maharaja-club-fixture'
  );
  assert.equal(inRes.ok, true);
  assert.equal(inRes.payload.balance, 42850);
  assert.equal(inRes.payload.unit, 'points');
  assert.equal(inRes.payload.sourceMode, 'synthetic-fixture');
  assert.equal(inRes.payload.experimental, false);
  assert.equal(Object.prototype.hasOwnProperty.call(inRes.payload, 'tierPoints'), false);
});

test('official airindia experimental adapter requires Account Summary view without visible auth gates', () => {
  const withPasswordInput = createMockDocument([
    createMockElement({ tagName: 'H1', text: 'Maharaja Club Account Summary' }),
    createMockElement({ tagName: 'INPUT', attrs: { type: 'password' } }),
    createMockElement({
      tagName: 'DIV',
      children: [
        createMockElement({ tagName: 'SPAN', text: 'Maharaja Points' }),
        createMockElement({ tagName: 'STRONG', text: '18,450' }),
      ],
    }),
  ]);
  const authBlocked = parser.extractMaharajaPointsFromDocument(
    withPasswordInput,
    'https://www.airindia.com/in/en/maharaja-club/account-summary.html'
  );
  assert.equal(authBlocked.ok, false);
  assert.equal(authBlocked.reason, 'auth_gate_visible');

  const bookingRoute = createMockDocument([
    createMockElement({ tagName: 'H1', text: 'Account Summary' }),
    createMockElement({ tagName: 'H2', text: 'Maharaja Club' }),
    createMockElement({
      tagName: 'DIV',
      children: [
        createMockElement({ tagName: 'SPAN', text: 'Maharaja Points' }),
        createMockElement({ tagName: 'STRONG', text: '18,450' }),
      ],
    }),
  ]);
  const blockedRoute = parser.extractMaharajaPointsFromDocument(
    bookingRoute,
    'https://www.airindia.com/in/en/book/checkout'
  );
  assert.equal(blockedRoute.ok, false);
  assert.equal(blockedRoute.reason, 'non_summary_route');

  const validSummary = createMockDocument([
    createMockElement({ tagName: 'H1', text: 'Maharaja Club' }),
    createMockElement({ tagName: 'H2', text: 'Account Summary' }),
    createMockElement({
      tagName: 'SECTION',
      children: [
        createMockElement({
          tagName: 'DIV',
          children: [
            createMockElement({ tagName: 'SPAN', text: 'Available Maharaja Points' }),
            createMockElement({ tagName: 'STRONG', text: '18,450' }),
          ],
        }),
        createMockElement({
          tagName: 'DIV',
          children: [
            createMockElement({ tagName: 'SPAN', text: 'Tier Points' }),
            createMockElement({ tagName: 'STRONG', text: '2,100' }),
          ],
        }),
      ],
    }),
  ]);
  const okRes = parser.extractMaharajaPointsFromDocument(
    validSummary,
    'https://www.airindia.com/in/en/maharaja-club/account-summary.html'
  );
  assert.equal(okRes.ok, true);
  assert.equal(okRes.payload.balance, 18450);
  assert.equal(okRes.payload.sourceMode, 'official-airindia-experimental');
  assert.equal(okRes.payload.sourceHost, 'www.airindia.com');
  assert.equal(okRes.payload.experimental, true);
  assert.equal(okRes.payload.adapterStatus, 'experimental-unverified-live');
});

test('parser ignores hidden DOM, rejects Tier Points only, and fails closed on ambiguity or invalid numbers', () => {
  const onlyTierAndHidden = createMockDocument([
    createMockElement({ tagName: 'H1', text: 'Maharaja Club' }),
    createMockElement({ tagName: 'H2', text: 'Account Summary' }),
    createMockElement({
      tagName: 'DIV',
      attrs: { 'aria-hidden': 'true' },
      children: [
        createMockElement({ tagName: 'SPAN', text: 'Maharaja Points' }),
        createMockElement({ tagName: 'STRONG', text: '99,999' }),
      ],
    }),
    createMockElement({
      tagName: 'DIV',
      children: [
        createMockElement({ tagName: 'SPAN', text: 'Tier Points' }),
        createMockElement({ tagName: 'STRONG', text: '7,200' }),
      ],
    }),
  ]);
  const tierOnlyRes = parser.extractMaharajaPointsFromDocument(
    onlyTierAndHidden,
    'https://www.airindia.com/in/en/maharaja-club/summary'
  );
  assert.equal(tierOnlyRes.ok, false);
  assert.equal(tierOnlyRes.reason, 'no_maharaja_points_found');

  const ambiguousDoc = createMockDocument([
    createMockElement({ tagName: 'H1', text: 'Maharaja Club' }),
    createMockElement({ tagName: 'H2', text: 'Account Summary' }),
    createMockElement({
      tagName: 'DIV',
      children: [
        createMockElement({ tagName: 'SPAN', text: 'Maharaja Points' }),
        createMockElement({ tagName: 'STRONG', text: '18,450' }),
      ],
    }),
    createMockElement({
      tagName: 'DIV',
      children: [
        createMockElement({ tagName: 'SPAN', text: 'Total Maharaja Points' }),
        createMockElement({ tagName: 'STRONG', text: '21,000' }),
      ],
    }),
  ]);
  const ambRes = parser.extractMaharajaPointsFromDocument(
    ambiguousDoc,
    'https://www.airindia.com/in/en/maharaja-club/summary'
  );
  assert.equal(ambRes.ok, false);
  assert.equal(ambRes.reason, 'ambiguous_maharaja_points');

  const decimalOrCurrency = createMockDocument([
    createMockElement({ tagName: 'H1', text: 'Maharaja Club' }),
    createMockElement({ tagName: 'H2', text: 'Account Summary' }),
    createMockElement({
      tagName: 'DIV',
      children: [
        createMockElement({ tagName: 'SPAN', text: 'Maharaja Points' }),
        createMockElement({ tagName: 'STRONG', text: '₹18,450.50' }),
      ],
    }),
  ]);
  assert.equal(
    parser.extractMaharajaPointsFromDocument(
      decimalOrCurrency,
      'https://www.airindia.com/in/en/maharaja-club/summary'
    ).ok,
    false
  );

  assert.equal(parser.parseStandalonePointsValue('50,000,001'), null);
  assert.equal(parser.parseStandalonePointsValue('-100'), null);
  assert.equal(parser.parseStandalonePointsValue('1,42,850'), 142850);
  assert.equal(parser.parseStandalonePointsValue('0'), 0);
});

test('validateIncomingPayload enforces strict bounds and matching mode/host metadata', () => {
  const valid = parser.validateIncomingPayload({
    providerId: 'air-india',
    programName: 'Air India Maharaja Club',
    balance: 42850,
    unit: 'points',
    sourceMode: 'synthetic-fixture',
    sourceHost: 'localhost',
    experimental: false,
  });
  assert.equal(valid.ok, true);

  const spoofedHost = parser.validateIncomingPayload({
    providerId: 'air-india',
    programName: 'Air India Maharaja Club',
    balance: 42850,
    unit: 'points',
    sourceMode: 'official-airindia-experimental',
    sourceHost: 'evil.example.com',
    experimental: true,
  });
  assert.equal(spoofedHost.ok, false);

  const floatBalance = parser.validateIncomingPayload({
    providerId: 'air-india',
    programName: 'Air India Maharaja Club',
    balance: 42.5,
    unit: 'points',
    sourceMode: 'synthetic-fixture',
    sourceHost: '127.0.0.1',
    experimental: false,
  });
  assert.equal(floatBalance.ok, false);
});
