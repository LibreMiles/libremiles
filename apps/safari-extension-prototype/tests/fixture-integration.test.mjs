import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createFixtureServerHandler } from '../fixture/server.mjs';

const require = createRequire(import.meta.url);
const parser = require('../extension/integrations/air-india/parser.js');
const { createContentScanner } = require('../extension/content.js');
const { createBackgroundHandler, STORAGE_KEY } = require('../extension/background.js');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROTOTYPE_ROOT = path.resolve(__dirname, '..');

function extractTextBetween(html, id) {
  const regex = new RegExp(`id="${id}"[^>]*>([^<]+)<`, 'i');
  const match = html.match(regex);
  return match ? match[1].trim() : '';
}

function buildSyntheticFixtureDocFromHtml(html, signedIn) {
  const maharajaValue = extractTextBetween(html, 'fixture-maharaja-points');
  const tierValue = extractTextBetween(html, 'fixture-tier-points');

  function makeNode(tagName, text, children = [], attrs = {}) {
    const node = {
      nodeType: 1,
      tagName,
      attributes: attrs,
      style: {},
      children,
      childNodes: text ? [{ nodeType: 3, nodeValue: text }, ...children] : [...children],
      parentElement: null,
      nextElementSibling: null,
      previousElementSibling: null,
      getAttribute(name) {
        return Object.prototype.hasOwnProperty.call(this.attributes, name)
          ? this.attributes[name]
          : null;
      },
      hasAttribute(name) {
        return Object.prototype.hasOwnProperty.call(this.attributes, name);
      },
    };
    for (let i = 0; i < children.length; i += 1) {
      children[i].parentElement = node;
      children[i].previousElementSibling = i > 0 ? children[i - 1] : null;
      children[i].nextElementSibling = i + 1 < children.length ? children[i + 1] : null;
    }
    return node;
  }

  const signedOutSection = makeNode(
    'SECTION',
    '',
    [makeNode('H1', 'Sign in to Synthetic Fixture')],
    signedIn ? { hidden: '' } : {}
  );

  const summarySection = makeNode(
    'SECTION',
    '',
    [
      makeNode('DIV', 'Maharaja Club · Account Summary'),
      makeNode('DIV', '', [
        makeNode('ARTICLE', '', [
          makeNode('SPAN', 'Fixture Maharaja Points'),
          makeNode('STRONG', maharajaValue),
        ]),
        makeNode('ARTICLE', '', [
          makeNode('SPAN', 'Fixture Tier Points'),
          makeNode('STRONG', tierValue),
        ]),
      ]),
    ],
    signedIn ? {} : { hidden: '' }
  );

  const main = makeNode(
    'MAIN',
    '',
    [signedOutSection, summarySection],
    {
      'data-fixture-marker': parser.SYNTHETIC_FIXTURE_MARKER,
      'data-fixture-auth-state': signedIn ? 'signed-in' : 'signed-out',
    }
  );
  const body = makeNode('BODY', '', [main]);
  const root = makeNode('HTML', '', [body]);

  return {
    documentElement: root,
    body,
    querySelectorAll() {
      return [];
    },
    querySelector(selector) {
      if (selector === `[data-fixture-marker="${parser.SYNTHETIC_FIXTURE_MARKER}"]`) {
        return main;
      }
      return null;
    },
  };
}

async function invokeFixtureHandler(handler, method, reqPath) {
  let statusCode = 0;
  let headers = {};
  let body = '';
  const req = { method, url: reqPath };
  const res = {
    writeHead(code, hdrs) {
      statusCode = code;
      headers = hdrs || {};
    },
    end(chunk) {
      if (chunk) body += String(chunk);
    },
  };
  await handler(req, res);
  return { statusCode, headers, body };
}

test('manifest loads Air India parser.js before background.js, disables all_frames, and restricts hosts', async () => {
  const manifestRaw = await fs.readFile(path.join(PROTOTYPE_ROOT, 'extension/manifest.json'), 'utf8');
  const manifest = JSON.parse(manifestRaw);

  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.background, {
    scripts: ['integrations/air-india/parser.js', 'background.js'],
    persistent: false,
  });
  assert.deepEqual(manifest.host_permissions, [
    'http://localhost/*',
    'http://127.0.0.1/*',
    'https://www.airindia.com/*',
  ]);
  assert.equal(manifest.content_scripts.length, 1);
  assert.equal(manifest.content_scripts[0].all_frames, false);
  assert.deepEqual(manifest.content_scripts[0].matches, [
    'http://localhost/maharaja-club-fixture*',
    'http://127.0.0.1/maharaja-club-fixture*',
    'https://www.airindia.com/*',
  ]);
  assert.deepEqual(manifest.content_scripts[0].js, [
    'integrations/air-india/parser.js',
    'content.js',
  ]);
  assert.deepEqual(manifest.permissions, ['nativeMessaging', 'storage']);
});

test('extension scripts and fixture contain zero credential, cookie, token, or hidden fetch handling', async () => {
  const files = [
    'extension/integrations/air-india/parser.js',
    'extension/content.js',
    'extension/background.js',
    'extension/popup.js',
    'fixture/maharaja-club-fixture.html',
  ];

  for (const rel of files) {
    const content = await fs.readFile(path.join(PROTOTYPE_ROOT, rel), 'utf8');
    assert.equal(/\bdocument\.cookie\b/.test(content), false, `${rel} must not read document.cookie`);
    assert.equal(/\bXMLHttpRequest\b/.test(content), false, `${rel} must not use XHR`);
    assert.equal(/\bfetch\s*\(/.test(content), false, `${rel} must not issue hidden fetch calls`);
    assert.equal(/\blocalStorage\b|\bsessionStorage\b/.test(content), false, `${rel} must not read page storage`);
  }
});

test('fixture handler serves synthetic Maharaja Club page and parser extracts balance after fake sign-in', async () => {
  const handler = createFixtureServerHandler();

  const rootRedirect = await invokeFixtureHandler(handler, 'GET', '/');
  assert.equal(rootRedirect.statusCode, 302);
  assert.equal(rootRedirect.headers.Location, '/maharaja-club-fixture');

  const healthRes = await invokeFixtureHandler(handler, 'GET', '/health');
  assert.equal(healthRes.statusCode, 200);
  const health = JSON.parse(healthRes.body);
  assert.equal(health.ok, true);

  const htmlRes = await invokeFixtureHandler(handler, 'GET', '/maharaja-club-fixture');
  assert.equal(htmlRes.statusCode, 200);
  const html = htmlRes.body;

  assert.match(html, /SYNTHETIC LOCALHOST FIXTURE/);
  assert.match(html, /id="fake-signin-btn"/);
  assert.match(html, /Fixture Maharaja Points/);
  assert.match(html, /Fixture Tier Points/);
  assert.equal(/type=["']password["']/i.test(html), false);

  const fixtureUrl = 'http://127.0.0.1:4173/maharaja-club-fixture';
  const signedOutDoc = buildSyntheticFixtureDocFromHtml(html, false);
  assert.equal(parser.extractMaharajaPointsFromDocument(signedOutDoc, fixtureUrl).ok, false);

  const signedInDoc = buildSyntheticFixtureDocFromHtml(html, true);
  const afterLogin = parser.extractMaharajaPointsFromDocument(signedInDoc, fixtureUrl);
  assert.equal(afterLogin.ok, true);
  assert.equal(afterLogin.payload.balance, 42850);
  assert.equal(afterLogin.payload.sourceMode, 'synthetic-fixture');
  assert.equal(afterLogin.payload.experimental, false);
});

test('background rejects non-top-level frames and negative native ack allows clean retry on next scan', async () => {
  const html = await fs.readFile(path.join(PROTOTYPE_ROOT, 'fixture/maharaja-club-fixture.html'), 'utf8');
  const signedInDoc = buildSyntheticFixtureDocFromHtml(html, true);
  const fixtureUrl = 'http://localhost:4173/maharaja-club-fixture';

  const store = {};
  let nativeShouldSucceed = false;
  let nativeCalls = 0;

  const mockExt = {
    storage: {
      local: {
        async get(key) {
          return { [key]: store[key] };
        },
        async set(obj) {
          Object.assign(store, obj);
        },
      },
    },
    runtime: {
      async sendNativeMessage(_appId, _msg) {
        nativeCalls += 1;
        if (!nativeShouldSucceed) {
          return { ok: false, error: 'App Group temporarily locked' };
        }
        return { ok: true, deliveredAt: '2026-12-18T05:30:00Z' };
      },
    },
  };

  const bg = createBackgroundHandler({ ext: mockExt, parser });

  // Non-top-level iframe sender must be rejected
  const iframeRes = await bg.handleBalanceCandidate(
    {
      type: 'MAHARAJA_BALANCE_CANDIDATE',
      payload: {
        providerId: 'air-india',
        programName: 'Air India Maharaja Club',
        balance: 42850,
        unit: 'points',
        sourceMode: 'synthetic-fixture',
        sourceHost: 'localhost',
        experimental: false,
      },
    },
    { frameId: 2, url: fixtureUrl, tab: { url: fixtureUrl } }
  );
  assert.equal(iframeRes.ok, false);
  assert.equal(nativeCalls, 0);

  // Content scanner wired to background handler: negative native ack does NOT mark delivered
  const selfWin = { location: { href: fixtureUrl } };
  selfWin.top = selfWin;
  selfWin.self = selfWin;

  const scanner = createContentScanner({
    parser,
    doc: signedInDoc,
    win: selfWin,
    runtime: {
      sendMessage(msg) {
        return bg.handleBalanceCandidate(msg, {
          frameId: 0,
          url: fixtureUrl,
          tab: { url: fixtureUrl },
        });
      },
    },
  });

  const firstAttempt = await scanner.scanAndSend();
  assert.equal(firstAttempt.ok, false);
  assert.equal(scanner.getLastDeliveredKey(), null);
  assert.equal(nativeCalls, 1);
  assert.equal(store[STORAGE_KEY].ok, false);

  // Next mutation/reload retries and succeeds once native ack returns ok: true
  nativeShouldSucceed = true;
  const secondAttempt = await scanner.scanAndSend();
  assert.equal(secondAttempt.ok, true);
  assert.equal(secondAttempt.delivered, true);
  assert.equal(scanner.getLastDeliveredKey(), 'synthetic-fixture:42850');
  assert.equal(nativeCalls, 2);
  assert.equal(store[STORAGE_KEY].ok, true);

  // Subsequent scan with same balance is deduped without hitting native again
  const thirdAttempt = await scanner.scanAndSend();
  assert.equal(thirdAttempt.ok, true);
  assert.equal(thirdAttempt.skipped, true);
  assert.equal(nativeCalls, 2);
});
