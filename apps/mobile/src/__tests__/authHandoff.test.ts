import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import {
  createPartnerAuthHandoff,
  PARTNER_SIGN_IN_CONTINUE_LABEL,
  partnerContinueLoadScript,
  partnerHandoffDocumentScript,
  partnerMayFinishWithFallback,
  partnerMaySaveSummary,
  partnerResumeAssignment,
  partnerUserHasControl,
  readPartnerPilotEnvelope,
  readPartnerPilotSignal,
  reducePartnerAuthHandoff,
} from '../loyalty-accounts/authHandoff';
import {
  airIndiaAccountSummaryUrl,
  airIndiaDestination,
  airIndiaHandoffResumeUrl,
  airIndiaPointsUrl,
  airIndiaTierStatusUrl,
  isAirIndiaAccountSummaryUrl,
  isAirIndiaHandoffResumeUrl,
} from '../loyalty-accounts/air-india';
import { buildAirIndiaPilotScript } from '../loyalty-accounts/air-india/summaryScript';
import {
  applyAirIndiaSync,
  readAirIndiaEnrichment,
  readAirIndiaSummary,
} from '../loyalty-accounts/air-india/sync';
import {
  INDIGO_DASHBOARD_URL,
  INDIGO_OFFICIAL_ORIGIN,
  indigoDestination,
} from '../loyalty-accounts/indigo';
import { buildIndiGoPilotScript } from '../loyalty-accounts/indigo/summaryScript';
import {
  applyIndiGoSync,
  readIndiGoSummary,
} from '../loyalty-accounts/indigo/sync';
import { applyAccorSync } from '../loyalty-accounts/accor/sync';
import { applyMarriottSync } from '../loyalty-accounts/marriott/sync';
import { applyQatarSync } from '../loyalty-accounts/qatar-airways/sync';
import { applyKrisFlyerSync } from '../loyalty-accounts/singapore-airlines/sync';
import { applyVirginAtlanticSync } from '../loyalty-accounts/virgin-atlantic/sync';
import {
  createDefaultUserWalletState,
  deletePersonalAccount,
} from '../data/walletStore';
import {
  partnerSummaryFields,
  partnerSyncExtraFields,
  partnerSyncFailureResult,
  partnerSyncFieldValue,
  partnerSyncSuccessResult,
  splitPartnerBalanceValue,
} from '../loyalty-accounts/partnerSyncResult';

const indigoOptions = {
  accountUrl: INDIGO_DASHBOARD_URL,
  allowAccountUrl: indigoDestination(INDIGO_DASHBOARD_URL) === 'indigo',
  ownerMatches: true,
  accountPage: true,
};

const airIndiaOptions = {
  accountUrl: airIndiaAccountSummaryUrl,
  allowAccountUrl:
    airIndiaDestination(airIndiaAccountSummaryUrl) === 'air-india',
  ownerMatches: true,
  accountPage: true,
};

const resumeToken = 'resume-doc-1';

function continueOptions<T extends object>(options: T, token = resumeToken) {
  return { ...options, resumeDocument: token };
}

function resumeMessage<T extends object>(
  options: T,
  token = resumeToken,
  messageDocument: string | null = token,
) {
  return { ...options, resumeDocument: token, messageDocument };
}

test('partner handoff pauses automation and ignores later page events', () => {
  assert.equal(PARTNER_SIGN_IN_CONTINUE_LABEL, "I've signed in — continue");
  assert.equal(readPartnerPilotSignal('indigo-verification'), 'verification');
  assert.equal(
    readPartnerPilotSignal('air-india-verification'),
    'verification',
  );
  assert.equal(
    readPartnerPilotSignal(
      JSON.stringify({
        type: 'indigo-summary',
        memberId: '123456789',
        balance: 10,
      }),
    ),
    'summary',
  );
  assert.equal(
    readPartnerPilotSignal(
      JSON.stringify({
        type: 'air-india-enrichment',
        page: 'points',
        done: true,
      }),
    ),
    'enrichment',
  );

  for (const options of [indigoOptions, airIndiaOptions]) {
    let state = createPartnerAuthHandoff(4);
    const paused = reducePartnerAuthHandoff(state, 'verification', options);
    assert.equal(paused.state.status, 'paused');
    assert.equal(paused.apply, false);
    assert.equal(paused.navigateTo, null);
    assert.equal(paused.state.sessionId, 4);
    state = paused.state;

    for (const signal of [
      'summary',
      'enrichment',
      'signed-in',
      'checking',
      'unavailable',
      'verification',
    ] as const) {
      const ignored = reducePartnerAuthHandoff(state, signal, options);
      assert.equal(ignored.state.status, 'paused');
      assert.equal(ignored.apply, false);
      assert.equal(ignored.navigateTo, null);
      assert.equal(ignored.state.sessionId, 4);
      state = ignored.state;
    }
  }

  assert.equal(
    partnerHandoffDocumentScript('paused').includes('"paused"'),
    true,
  );
  assert.equal(
    partnerHandoffDocumentScript('resuming').includes('"active"'),
    true,
  );
  const continueLoad = partnerContinueLoadScript(
    'resume-1',
    'window.libreMilesObserverRestarted=true;',
  );
  assert.equal(continueLoad.includes('"active"'), true);
  assert.equal(continueLoad.includes('resume-1'), true);
  assert.equal(continueLoad.includes('libreMilesEmiratesObserver=false'), true);
  assert.equal(continueLoad.includes('libreMilesObserverRestarted=true'), true);
});

test('already signed-in partner sessions proceed without a handoff pause', () => {
  for (const options of [indigoOptions, airIndiaOptions]) {
    const state = createPartnerAuthHandoff(2);
    for (const signal of [
      'signed-in',
      'checking',
      'summary',
      'enrichment',
    ] as const) {
      const next = reducePartnerAuthHandoff(state, signal, options);
      assert.equal(next.state.status, 'automatic');
      assert.equal(next.apply, true);
      assert.equal(next.navigateTo, null);
      assert.equal(next.state.sessionId, 2);
    }
  }

  const indigoMessages: string[] = [];
  const indigoWindow = {
    top: undefined as unknown,
    addEventListener() {},
    ReactNativeWebView: {
      postMessage: (message: string) => indigoMessages.push(message),
    },
  };
  indigoWindow.top = indigoWindow;
  runInNewContext(buildIndiGoPilotScript(), {
    window: indigoWindow,
    location: {
      origin: INDIGO_OFFICIAL_ORIGIN,
      pathname: '/loyalty/dashboard.html',
    },
    document: {
      body: {
        innerText:
          'Dashboard\nIndiGo BluChip ID: 123456789\nAvailable BluChips: 500',
      },
      querySelectorAll: () => [],
    },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
    setInterval: () => 1,
    clearInterval() {},
  });
  assert.equal(indigoMessages[0], 'indigo-checking');
  assert.deepEqual(readIndiGoSummary(indigoMessages[1] ?? ''), {
    memberId: '123456789',
    balance: 500,
  });

  const airMessages: string[] = [];
  const airWindow = {
    top: undefined as unknown,
    addEventListener() {},
    ReactNativeWebView: {
      postMessage: (message: string) => airMessages.push(message),
    },
  };
  airWindow.top = airWindow;
  runInNewContext(buildAirIndiaPilotScript('primary'), {
    window: airWindow,
    location: new URL(airIndiaAccountSummaryUrl),
    document: {
      body: {
        innerText:
          'Account Summary\nMaharaja Club ID: 123456789\n5 Maharaja Points',
      },
      querySelectorAll: () => [],
    },
    getComputedStyle: () => ({ visibility: 'visible' }),
    setInterval: () => 1,
    clearInterval() {},
  });
  assert.deepEqual(readAirIndiaSummary(airMessages[1] ?? ''), {
    memberId: '123456789',
    balance: 5,
    tier: undefined,
  });
});

test('continue resumes the same WebView session and a later verification returns to handoff', () => {
  for (const [options, url] of [
    [indigoOptions, INDIGO_DASHBOARD_URL],
    [airIndiaOptions, airIndiaAccountSummaryUrl],
  ] as const) {
    let state = createPartnerAuthHandoff(7);
    state = reducePartnerAuthHandoff(state, 'verification', options).state;

    const resumed = reducePartnerAuthHandoff(
      state,
      'continue',
      continueOptions(options),
    );
    assert.equal(resumed.state.status, 'resuming');
    assert.equal(resumed.navigateTo, url);
    assert.equal(resumed.state.sessionId, 7);
    assert.equal(resumed.state.resumeDocument, resumeToken);
    assert.equal(resumed.remount, false);
    assert.equal(resumed.apply, false);

    const assignment = partnerResumeAssignment(url);
    assert.equal(
      assignment.includes(`location.assign(${JSON.stringify(url)})`),
      true,
    );
    assert.equal(
      assignment.includes("libreMilesPartnerHandoff='paused'"),
      true,
    );
    assert.equal(assignment.includes('document.cookie'), false);
    assert.equal(assignment.includes('localStorage'), false);

    const secondContinue = reducePartnerAuthHandoff(
      resumed.state,
      'continue',
      options,
    );
    assert.equal(secondContinue.navigateTo, null);
    assert.equal(secondContinue.state.status, 'resuming');
    assert.equal(secondContinue.state.sessionId, 7);

    const again = reducePartnerAuthHandoff(
      resumed.state,
      'verification',
      options,
    );
    assert.equal(again.state.status, 'paused');
    assert.equal(again.apply, false);
    assert.equal(again.navigateTo, null);
    assert.equal(again.state.sessionId, 7);

    const stillPaused = reducePartnerAuthHandoff(
      again.state,
      'summary',
      options,
    );
    assert.equal(stillPaused.apply, false);
    assert.equal(stillPaused.navigateTo, null);

    const retryContinue = reducePartnerAuthHandoff(
      again.state,
      'continue',
      continueOptions(options, 'resume-doc-2'),
    );
    assert.equal(retryContinue.navigateTo, url);
    assert.equal(retryContinue.state.sessionId, 7);
    assert.equal(retryContinue.remount, false);

    const stale = reducePartnerAuthHandoff(retryContinue.state, 'summary', {
      ...resumeMessage(options, 'resume-doc-2'),
      accountPage: false,
    });
    assert.equal(stale.state.status, 'resuming');
    assert.equal(stale.apply, false);
    assert.equal(
      partnerMaySaveSummary('resuming', false, 'resume-doc-2', 'resume-doc-2'),
      false,
    );

    const captured = reducePartnerAuthHandoff(
      retryContinue.state,
      'summary',
      resumeMessage(options, 'resume-doc-2'),
    );
    assert.equal(captured.state.status, 'automatic');
    assert.equal(captured.apply, true);
    assert.equal(captured.state.sessionId, 7);
    assert.equal(partnerMaySaveSummary('automatic', true), true);
  }

  const blocked = reducePartnerAuthHandoff(
    reducePartnerAuthHandoff(
      createPartnerAuthHandoff(),
      'verification',
      indigoOptions,
    ).state,
    'continue',
    continueOptions({ ...indigoOptions, allowAccountUrl: false }),
  );
  assert.equal(blocked.navigateTo, null);
  assert.equal(blocked.state.status, 'paused');

  const otherOwner = reducePartnerAuthHandoff(
    reducePartnerAuthHandoff(
      createPartnerAuthHandoff(),
      'verification',
      airIndiaOptions,
    ).state,
    'continue',
    continueOptions({ ...airIndiaOptions, ownerMatches: false }),
  );
  assert.equal(otherOwner.navigateTo, null);
  assert.equal(otherOwner.state.status, 'paused');
});

test('cancelling a partner handoff drops later continue, summary, and enrichment', () => {
  for (const options of [indigoOptions, airIndiaOptions]) {
    let state = reducePartnerAuthHandoff(
      createPartnerAuthHandoff(3),
      'verification',
      options,
    ).state;
    const cancelled = reducePartnerAuthHandoff(state, 'cancel', options);
    assert.equal(cancelled.state.status, 'cancelled');
    assert.equal(cancelled.apply, false);
    assert.equal(cancelled.navigateTo, null);
    assert.equal(cancelled.state.sessionId, 3);
    state = cancelled.state;

    for (const signal of [
      'continue',
      'summary',
      'enrichment',
      'signed-in',
      'verification',
    ] as const) {
      const ignored = reducePartnerAuthHandoff(state, signal, options);
      assert.equal(ignored.state.status, 'cancelled');
      assert.equal(ignored.apply, false);
      assert.equal(ignored.navigateTo, null);
    }
  }
});

test('paused partner scripts do not capture a summary or start Air India enrichment', () => {
  let indigoInspect = () => {};
  const indigoMessages: string[] = [];
  const indigoBody = { innerText: 'Login' };
  const indigoWindow = {
    top: undefined as unknown,
    libreMilesPartnerHandoff: 'active',
    addEventListener() {},
    ReactNativeWebView: {
      postMessage: (message: string) => indigoMessages.push(message),
    },
  };
  indigoWindow.top = indigoWindow;
  const authInput = {
    closest: () => null,
    getClientRects: () => [{}],
  };
  let authVisible = true;
  runInNewContext(buildIndiGoPilotScript(), {
    window: indigoWindow,
    location: {
      origin: INDIGO_OFFICIAL_ORIGIN,
      pathname: '/account/my-profile.html',
    },
    document: {
      body: indigoBody,
      querySelectorAll: () => (authVisible ? [authInput] : []),
    },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
    setInterval: (callback: () => void) => {
      indigoInspect = callback;
      return 1;
    },
    clearInterval() {},
  });
  assert.deepEqual(indigoMessages, ['indigo-verification']);
  assert.equal(indigoWindow.libreMilesPartnerHandoff, 'paused');

  authVisible = false;
  indigoBody.innerText =
    'My Profile\nIndiGo BluChip ID: 123456789\nAvailable BluChips: 500';
  indigoInspect();
  assert.deepEqual(indigoMessages, ['indigo-verification']);

  let airInspect = () => {};
  const airMessages: string[] = [];
  const airActions: string[] = [];
  const airWindow = {
    top: undefined as unknown,
    libreMilesPartnerHandoff: 'active',
    addEventListener() {},
    ReactNativeWebView: {
      postMessage: (message: string) => airMessages.push(message),
    },
  };
  airWindow.top = airWindow;
  let phase = 'login';
  const account = { click: () => airActions.push('my account') };
  runInNewContext(buildAirIndiaPilotScript('primary'), {
    window: airWindow,
    location: new URL('https://www.airindia.com/in/en/maharaja-club.html'),
    document: {
      body: { innerText: 'MAHARAJA CLUB' },
      querySelectorAll(selector: string) {
        if (phase === 'login' && selector.includes('#loginModal.show')) {
          return [{ getClientRects: () => [1], closest: () => null }];
        }
        if (
          phase === 'signed in' &&
          selector === '#signOut-mob:not(.d-none) .myAccbtn'
        )
          return [account];
        return [];
      },
    },
    getComputedStyle: () => ({ visibility: 'visible' }),
    setInterval: (callback: () => void) => {
      airInspect = callback;
      return 1;
    },
    clearInterval() {},
  });
  assert.deepEqual(airMessages, ['air-india-verification']);
  assert.equal(airWindow.libreMilesPartnerHandoff, 'paused');
  phase = 'signed in';
  for (let i = 0; i < 7; i++) airInspect();
  assert.deepEqual(airActions, []);
  assert.deepEqual(airMessages, ['air-india-verification']);

  const pausedEnrichment: string[] = [];
  const pausedWindow = {
    top: undefined as unknown,
    libreMilesPartnerHandoff: 'paused',
    addEventListener() {},
    ReactNativeWebView: {
      postMessage: (message: string) => pausedEnrichment.push(message),
    },
  };
  pausedWindow.top = pausedWindow;
  runInNewContext(buildAirIndiaPilotScript('points'), {
    window: pausedWindow,
    location: new URL(airIndiaPointsUrl),
    document: {
      body: { innerText: 'Points Expiry\n4,500 POINTS\nIn Nov 2028' },
      querySelectorAll: (selector: string) => {
        if (selector === '#points-cards .pointsExpiry') {
          return [
            {
              tagName: 'DIV',
              getClientRects: () => [1],
              querySelector: (sel: string) => {
                if (sel === 'span.expiry' || sel === '.expiry')
                  return { textContent: 'Points Expiry' };
                if (sel === '.pointsExpiry-inner') {
                  return {
                    children: [
                      {
                        tagName: 'DIV',
                        textContent: '4,500 POINTS',
                        getClientRects: () => [1],
                      },
                      {
                        tagName: 'DIV',
                        textContent: 'In Nov 2028',
                        getClientRects: () => [1],
                      },
                    ],
                  };
                }
                return null;
              },
            },
          ];
        }
        return [];
      },
    },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
    setInterval: () => 1,
    clearInterval() {},
  });
  assert.deepEqual(pausedEnrichment, []);
  assert.equal(readAirIndiaEnrichment(pausedEnrichment[0] ?? ''), null);
});

test('verification gating survives a partner page reload and blocks saves while the user has control', () => {
  assert.equal(partnerUserHasControl('paused'), true);
  assert.equal(partnerMaySaveSummary('paused', true), false);
  assert.equal(partnerMaySaveSummary('cancelled', true), false);
  assert.equal(isAirIndiaAccountSummaryUrl(airIndiaAccountSummaryUrl), true);
  assert.equal(
    isAirIndiaAccountSummaryUrl(
      'https://www.airindia.com/in/en/maharaja-club.html',
    ),
    false,
  );
  assert.equal(
    isAirIndiaAccountSummaryUrl(
      'https://evil.example/in/en/maharaja-club/account-summary.html',
    ),
    false,
  );

  const paused = reducePartnerAuthHandoff(
    createPartnerAuthHandoff(),
    'verification',
    indigoOptions,
  ).state;
  const reloadedSummary = reducePartnerAuthHandoff(
    paused,
    'summary',
    indigoOptions,
  );
  assert.equal(reloadedSummary.apply, false);
  assert.equal(reloadedSummary.state.status, 'paused');
  assert.equal(
    partnerMaySaveSummary(reloadedSummary.state.status, true),
    false,
  );

  const reloadMessages: string[] = [];
  const reloadWindow = {
    top: undefined as unknown,
    addEventListener() {},
    ReactNativeWebView: {
      postMessage: (message: string) => reloadMessages.push(message),
    },
  };
  reloadWindow.top = reloadWindow;
  runInNewContext(partnerHandoffDocumentScript('paused'), {
    window: reloadWindow,
  });
  runInNewContext(buildIndiGoPilotScript(), {
    window: reloadWindow,
    location: {
      origin: INDIGO_OFFICIAL_ORIGIN,
      pathname: '/loyalty/dashboard.html',
    },
    document: {
      body: {
        innerText:
          'Dashboard\nIndiGo BluChip ID: 123456789\nAvailable BluChips: 500',
      },
      querySelectorAll: () => [],
    },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
    setInterval: () => 1,
    clearInterval() {},
  });
  assert.deepEqual(reloadMessages, []);

  const airReload: string[] = [];
  const airReloadWindow = {
    top: undefined as unknown,
    addEventListener() {},
    ReactNativeWebView: {
      postMessage: (message: string) => airReload.push(message),
    },
  };
  airReloadWindow.top = airReloadWindow;
  runInNewContext(partnerHandoffDocumentScript('paused'), {
    window: airReloadWindow,
  });
  runInNewContext(buildAirIndiaPilotScript('primary'), {
    window: airReloadWindow,
    location: new URL(airIndiaAccountSummaryUrl),
    document: {
      body: {
        innerText:
          'Account Summary\nMaharaja Club ID: 123456789\n5 Maharaja Points',
      },
      querySelectorAll: () => [],
    },
    getComputedStyle: () => ({ visibility: 'visible' }),
    setInterval: () => 1,
    clearInterval() {},
  });
  assert.deepEqual(airReload, []);
  assert.equal(readAirIndiaSummary(airReload[0] ?? ''), null);
});

test('Air India enrichment verification pauses and resumes the same phase without dropping the base summary', () => {
  const baseSummary = {
    memberId: '123456789',
    balance: 42850,
    tier: undefined as string | undefined,
  };
  assert.equal(airIndiaHandoffResumeUrl('points'), airIndiaPointsUrl);
  assert.equal(airIndiaHandoffResumeUrl('tier'), airIndiaTierStatusUrl);
  assert.equal(isAirIndiaHandoffResumeUrl(airIndiaPointsUrl, 'points'), true);
  assert.equal(
    isAirIndiaHandoffResumeUrl(airIndiaAccountSummaryUrl, 'points'),
    false,
  );

  const pointsOptions = {
    ...airIndiaOptions,
    accountUrl: airIndiaHandoffResumeUrl('points'),
    allowAccountUrl: airIndiaDestination(airIndiaPointsUrl) === 'air-india',
    accountPage: true,
  };

  let state = createPartnerAuthHandoff(5);
  const paused = reducePartnerAuthHandoff(state, 'verification', pointsOptions);
  assert.equal(paused.state.status, 'paused');
  assert.equal(paused.apply, false);
  assert.equal(paused.navigateTo, null);
  state = paused.state;

  const ignoredEnrichment = reducePartnerAuthHandoff(
    state,
    'enrichment',
    pointsOptions,
  );
  assert.equal(ignoredEnrichment.apply, false);
  assert.equal(ignoredEnrichment.state.status, 'paused');
  assert.deepEqual(baseSummary, {
    memberId: '123456789',
    balance: 42850,
    tier: undefined,
  });

  const resumed = reducePartnerAuthHandoff(
    state,
    'continue',
    continueOptions(pointsOptions),
  );
  assert.equal(resumed.state.status, 'resuming');
  assert.equal(resumed.navigateTo, airIndiaPointsUrl);
  assert.equal(resumed.state.sessionId, 5);
  assert.equal(resumed.remount, false);
  assert.equal(
    partnerResumeAssignment(airIndiaPointsUrl).includes(
      JSON.stringify(airIndiaPointsUrl),
    ),
    true,
  );

  const stale = reducePartnerAuthHandoff(resumed.state, 'enrichment', {
    ...resumeMessage(pointsOptions),
    accountPage: false,
  });
  assert.equal(stale.apply, false);
  assert.equal(stale.state.status, 'resuming');

  const enriched = reducePartnerAuthHandoff(
    resumed.state,
    'enrichment',
    resumeMessage(pointsOptions),
  );
  assert.equal(enriched.apply, true);
  assert.equal(enriched.state.status, 'automatic');
  assert.equal(enriched.state.sessionId, 5);
  assert.equal(baseSummary.balance, 42850);

  const tierOptions = {
    ...airIndiaOptions,
    accountUrl: airIndiaHandoffResumeUrl('tier'),
    allowAccountUrl: airIndiaDestination(airIndiaTierStatusUrl) === 'air-india',
  };
  const tierPaused = reducePartnerAuthHandoff(
    createPartnerAuthHandoff(5),
    'verification',
    tierOptions,
  );
  const tierResumed = reducePartnerAuthHandoff(
    tierPaused.state,
    'continue',
    continueOptions(tierOptions),
  );
  assert.equal(tierResumed.navigateTo, airIndiaTierStatusUrl);
  assert.equal(tierResumed.state.sessionId, 5);
  assert.equal(tierResumed.remount, false);
});

test('IndiGo login iframe is an auth handoff and a loading dashboard stays in checking', () => {
  const run = (options: {
    pathname: string;
    innerText: string;
    iframeSrc?: string;
    iframeHidden?: boolean;
  }) => {
    const messages: string[] = [];
    const window = {
      top: undefined as unknown,
      libreMilesPartnerHandoff: undefined as string | undefined,
      addEventListener() {},
      ReactNativeWebView: {
        postMessage: (message: string) => messages.push(message),
      },
    };
    window.top = window;
    const iframe = options.iframeSrc
      ? {
          src: options.iframeSrc,
          getAttribute: (name: string) =>
            name === 'src' ? options.iframeSrc : null,
          closest: () => null,
          getClientRects: () => (options.iframeHidden ? [] : [{}]),
        }
      : null;
    runInNewContext(buildIndiGoPilotScript(), {
      window,
      location: {
        origin: INDIGO_OFFICIAL_ORIGIN,
        pathname: options.pathname,
        href: `${INDIGO_OFFICIAL_ORIGIN}${options.pathname}`,
      },
      document: {
        body: { innerText: options.innerText },
        querySelectorAll: (selector: string) =>
          selector === 'iframe' && iframe ? [iframe] : [],
      },
      getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
      setInterval: () => 1,
      clearInterval() {},
      URL,
    });
    return { messages, handoff: window.libreMilesPartnerHandoff };
  };

  const loading = run({
    pathname: '/loyalty/dashboard.html',
    innerText: 'Loading',
  });
  assert.deepEqual(loading.messages, ['indigo-checking']);
  assert.equal(loading.handoff, undefined);

  const iframeLogin = run({
    pathname: '/loyalty/dashboard.html',
    innerText: 'Loading',
    iframeSrc: 'https://myaccount.goindigo.in/login',
  });
  assert.deepEqual(iframeLogin.messages, ['indigo-verification']);
  assert.equal(iframeLogin.handoff, 'paused');
  assert.equal(iframeLogin.messages.includes('indigo-checking'), false);

  const hiddenFrame = run({
    pathname: '/loyalty/dashboard.html',
    innerText: 'Loading',
    iframeSrc: 'https://myaccount.goindigo.in/login',
    iframeHidden: true,
  });
  assert.deepEqual(hiddenFrame.messages, ['indigo-checking']);

  const otherFrame = run({
    pathname: '/loyalty/dashboard.html',
    innerText: 'Loading',
    iframeSrc: 'https://auth.third-party.example/login',
  });
  assert.deepEqual(otherFrame.messages, ['indigo-checking']);

  const paused = reducePartnerAuthHandoff(
    createPartnerAuthHandoff(),
    'verification',
    indigoOptions,
  );
  assert.equal(paused.state.status, 'paused');
  assert.equal(
    reducePartnerAuthHandoff(paused.state, 'checking', indigoOptions).apply,
    false,
  );
});

test('Air India does not simplify a visible auth challenge', () => {
  const hidden: string[] = [];
  const messages: string[] = [];
  const window = {
    top: undefined as unknown,
    libreMilesPartnerHandoff: undefined as string | undefined,
    addEventListener() {},
    ReactNativeWebView: {
      postMessage: (message: string) => messages.push(message),
    },
  };
  window.top = window;
  const sheet = {
    querySelectorAll: () =>
      ['Sign In With Google', 'Sign In With Apple', 'OR'].map(
        (textContent) => ({
          textContent,
          querySelector: () => null,
          style: {
            setProperty: (name: string, value: string) => {
              if (name === 'display' && value === 'none')
                hidden.push(textContent);
            },
          },
        }),
      ),
  };
  runInNewContext(buildAirIndiaPilotScript('points'), {
    window,
    location: new URL(airIndiaPointsUrl),
    document: {
      body: { innerText: 'Points Expiry' },
      querySelectorAll: (selector: string) => {
        if (selector === '#loginModal') return [sheet];
        if (selector.includes('#loginModal.show')) {
          return [{ getClientRects: () => [1], closest: () => null }];
        }
        return [];
      },
    },
    getComputedStyle: () => ({ visibility: 'visible' }),
    setInterval: () => 1,
    clearInterval() {},
  });
  assert.deepEqual(messages, ['air-india-verification']);
  assert.deepEqual(hidden, []);
  assert.equal(window.libreMilesPartnerHandoff, 'paused');
});

test('iframe login dashboard URL rejects a stale same-URL summary after continue', () => {
  const paused = reducePartnerAuthHandoff(
    createPartnerAuthHandoff(9),
    'verification',
    indigoOptions,
  );
  assert.equal(paused.state.status, 'paused');

  const resumed = reducePartnerAuthHandoff(
    paused.state,
    'continue',
    continueOptions(indigoOptions),
  );
  assert.equal(resumed.state.status, 'resuming');
  assert.equal(resumed.navigateTo, INDIGO_DASHBOARD_URL);

  const staleSameUrl = reducePartnerAuthHandoff(resumed.state, 'summary', {
    ...indigoOptions,
    accountPage: true,
    messageDocument: null,
  });
  assert.equal(staleSameUrl.state.status, 'resuming');
  assert.equal(staleSameUrl.apply, false);
  assert.equal(
    partnerMaySaveSummary('resuming', true, resumeToken, null),
    false,
  );

  const checkingFromNewDocument = reducePartnerAuthHandoff(
    resumed.state,
    'checking',
    resumeMessage(indigoOptions),
  );
  assert.equal(checkingFromNewDocument.apply, true);
  assert.equal(checkingFromNewDocument.state.status, 'resuming');

  const staleAfterChecking = reducePartnerAuthHandoff(
    checkingFromNewDocument.state,
    'summary',
    {
      ...indigoOptions,
      accountPage: true,
      messageDocument: null,
    },
  );
  assert.equal(staleAfterChecking.apply, false);
  assert.equal(staleAfterChecking.state.status, 'resuming');

  const captured = reducePartnerAuthHandoff(
    checkingFromNewDocument.state,
    'summary',
    resumeMessage(indigoOptions),
  );
  assert.equal(captured.apply, true);
  assert.equal(captured.state.status, 'automatic');
  assert.equal(
    partnerMaySaveSummary('resuming', true, resumeToken, resumeToken),
    true,
  );

  const messages: string[] = [];
  const resumeWindow = {
    top: undefined as unknown,
    libreMilesPartnerHandoff: undefined as string | undefined,
    libreMilesPartnerDocument: undefined as string | undefined,
    addEventListener() {},
    ReactNativeWebView: {
      postMessage: (message: string) => messages.push(message),
      __libreMilesWrapped: false,
    },
  };
  resumeWindow.top = resumeWindow;
  runInNewContext(partnerHandoffDocumentScript('resuming', resumeToken), {
    window: resumeWindow,
    setInterval: () => 1,
    clearInterval() {},
  });
  runInNewContext(buildIndiGoPilotScript(), {
    window: resumeWindow,
    location: {
      origin: INDIGO_OFFICIAL_ORIGIN,
      pathname: '/loyalty/dashboard.html',
    },
    document: {
      body: {
        innerText:
          'Dashboard\nIndiGo BluChip ID: 123456789\nAvailable BluChips: 500',
      },
      querySelectorAll: () => [],
    },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
    setInterval: () => 1,
    clearInterval() {},
  });
  const envelope = readPartnerPilotEnvelope(messages[1] ?? '');
  assert.equal(envelope.document, resumeToken);
  assert.deepEqual(readIndiGoSummary(envelope.payload), {
    memberId: '123456789',
    balance: 500,
  });
});

test('blocked navigation during paused enrichment cannot finish with fallback', () => {
  assert.equal(partnerMayFinishWithFallback('paused'), false);
  assert.equal(partnerMayFinishWithFallback('resuming'), false);
  assert.equal(partnerMayFinishWithFallback('cancelled'), false);
  assert.equal(partnerMayFinishWithFallback('automatic'), true);

  const pointsOptions = {
    ...airIndiaOptions,
    accountUrl: airIndiaHandoffResumeUrl('points'),
    allowAccountUrl: airIndiaDestination(airIndiaPointsUrl) === 'air-india',
    accountPage: true,
  };
  const paused = reducePartnerAuthHandoff(
    createPartnerAuthHandoff(6),
    'verification',
    pointsOptions,
  );
  assert.equal(paused.state.status, 'paused');
  assert.equal(partnerMayFinishWithFallback(paused.state.status), false);

  const resumed = reducePartnerAuthHandoff(
    paused.state,
    'continue',
    continueOptions(pointsOptions),
  );
  assert.equal(resumed.state.status, 'resuming');
  assert.equal(partnerMayFinishWithFallback(resumed.state.status), false);
});

test('rapid double continue keeps the first resume token and rejects stale prior tokens', () => {
  for (const [options, url] of [
    [indigoOptions, INDIGO_DASHBOARD_URL],
    [airIndiaOptions, airIndiaAccountSummaryUrl],
  ] as const) {
    const paused = reducePartnerAuthHandoff(
      createPartnerAuthHandoff(11),
      'verification',
      options,
    );
    const first = reducePartnerAuthHandoff(
      paused.state,
      'continue',
      continueOptions(options, 'doc-1'),
    );
    const second = reducePartnerAuthHandoff(
      first.state,
      'continue',
      continueOptions(options, 'doc-2'),
    );

    assert.equal(first.state.status, 'resuming');
    assert.equal(first.navigateTo, url);
    assert.equal(first.state.resumeDocument, 'doc-1');

    assert.equal(second.state.status, 'resuming');
    assert.equal(second.navigateTo, null);
    assert.equal(second.state.resumeDocument, 'doc-1');

    // A stale message carrying an older document token must not apply
    const staleOldToken = reducePartnerAuthHandoff(first.state, 'summary', {
      ...options,
      accountPage: true,
      resumeDocument: 'doc-1',
      messageDocument: 'doc-0',
    });
    assert.equal(staleOldToken.apply, false);
    assert.equal(staleOldToken.state.status, 'resuming');
    assert.equal(
      partnerMaySaveSummary('resuming', true, 'doc-1', 'doc-0'),
      false,
    );
  }
});

test('every sync partner requires removing the linked membership before syncing another', () => {
  const partners = {
    Accor: applyAccorSync,
    'Air India': applyAirIndiaSync,
    IndiGo: applyIndiGoSync,
    Marriott: applyMarriottSync,
    Qatar: applyQatarSync,
    KrisFlyer: applyKrisFlyerSync,
    'Virgin Atlantic': applyVirginAtlanticSync,
  };
  const linkedKey = 'a'.repeat(64);
  const replacementKey = 'b'.repeat(64);

  for (const [name, applySync] of Object.entries(partners)) {
    const linked = applySync(
      createDefaultUserWalletState('owner-handoff'),
      linkedKey,
      { balance: 100 },
    );
    assert.ok(linked, name);
    const snapshot = structuredClone(linked.state);
    assert.equal(
      applySync(linked.state, replacementKey, { balance: 200 }),
      null,
      name,
    );
    assert.equal(
      applySync(
        linked.state,
        replacementKey,
        { balance: 200 },
        linked.account.id,
      ),
      null,
      name,
    );
    assert.deepEqual(linked.state, snapshot, name);

    const refreshed = applySync(
      linked.state,
      linkedKey,
      { balance: 110 },
      linked.account.id,
    );
    assert.ok(refreshed, name);
    assert.equal(refreshed.account.id, linked.account.id, name);

    const unlinked = {
      ...refreshed.state,
      personalAccounts: deletePersonalAccount(
        refreshed.state.personalAccounts,
        refreshed.account.id,
      ),
    };
    const replacement = applySync(unlinked, replacementKey, { balance: 200 });
    assert.ok(replacement, name);
    assert.equal(replacement.account.syncMemberKey, replacementKey, name);
    assert.notEqual(replacement.account.id, linked.account.id, name);
    assert.deepEqual(
      replacement.state.personalAccounts,
      [replacement.account],
      name,
    );
    assert.deepEqual(replacement.account.history, [200], name);
  }
});

test('failed or mismatched sync preserves prior balance, tier, expiry precision, and timestamp', () => {
  const ownerId = 'owner-handoff';
  const priorTime = '2026-12-01T10:30:00.000Z';

  // IndiGo
  const indigoGood = applyIndiGoSync(
    createDefaultUserWalletState(ownerId),
    'a'.repeat(64),
    {
      balance: 12500,
      tier: 'Blu 2',
      pointsExpiry: { amount: 1500, month: 8, year: 2028 },
    },
    undefined,
    priorTime,
  );
  assert.ok(indigoGood);
  const indigoMismatch = applyIndiGoSync(
    indigoGood.state,
    'b'.repeat(64),
    { balance: 999, tier: 'Blu 3' },
    indigoGood.account.id,
    '2026-12-19T01:00:00.000Z',
  );
  assert.equal(indigoMismatch, null);
  assert.equal(indigoGood.account.balance, 12500);
  assert.equal(indigoGood.account.membershipTier, 'Blu 2');
  assert.deepEqual(indigoGood.account.pointsExpiry, {
    amount: 1500,
    month: 8,
    year: 2028,
  });
  assert.equal(indigoGood.account.lastSyncedAt, priorTime);

  // Air India
  const airGood = applyAirIndiaSync(
    createDefaultUserWalletState(ownerId),
    'c'.repeat(64),
    {
      balance: 42850,
      tier: 'Gold',
      pointsExpiry: { amount: 4500, month: 11, year: 2028 },
    },
    undefined,
    priorTime,
  );
  assert.ok(airGood);
  const airMismatch = applyAirIndiaSync(
    airGood.state,
    'd'.repeat(64),
    { balance: 9, tier: 'Red' },
    airGood.account.id,
    '2026-12-19T01:00:00.000Z',
  );
  assert.equal(airMismatch, null);
  assert.equal(airGood.account.balance, 42850);
  assert.equal(airGood.account.membershipTier, 'Gold');
  assert.deepEqual(airGood.account.pointsExpiry, {
    amount: 4500,
    month: 11,
    year: 2028,
  });
  assert.equal(airGood.account.lastSyncedAt, priorTime);

  // Early primary write remains intact if optional enrichment is partial, paused, or cancelled
  const airPartial = applyAirIndiaSync(
    airGood.state,
    'c'.repeat(64),
    { balance: 42850 },
    airGood.account.id,
    '2026-12-19T02:00:00.000Z',
    { preserveSyncTimestamp: true, expectedLastSyncedAt: priorTime },
  );
  assert.ok(airPartial);
  assert.equal(airPartial.account.balance, 42850);
  assert.equal(airPartial.account.membershipTier, 'Gold');
  assert.deepEqual(airPartial.account.pointsExpiry, {
    amount: 4500,
    month: 11,
    year: 2028,
  });
  assert.equal(airPartial.account.lastSyncedAt, priorTime);
});

test('formats captured partner fields for the sync result popup', () => {
  assert.deepEqual(
    partnerSummaryFields({
      balance: 12345,
      unit: 'Skywards Miles',
      tier: 'Silver',
      pointsExpiry: { amount: 1500, month: 8, year: 2028 },
    }),
    [
      { label: 'Balance', value: '12,345 Skywards Miles' },
      { label: 'Tier', value: 'Silver' },
      { label: 'Expiry', value: '1,500 in Aug 2028' },
    ],
  );
  assert.deepEqual(
    partnerSyncSuccessResult('Emirates Skywards', [
      { label: 'Balance', value: '12,345 Skywards Miles' },
    ]),
    {
      ok: true,
      programName: 'Emirates Skywards',
      title: 'Balance updated',
      message: 'Emirates Skywards is saved in your wallet.',
      fields: [{ label: 'Balance', value: '12,345 Skywards Miles' }],
    },
  );
  assert.deepEqual(
    partnerSyncFailureResult(
      'Emirates Skywards',
      'Emirates couldn’t load. Try again.',
    ),
    {
      ok: false,
      programName: 'Emirates Skywards',
      title: 'Couldn’t refresh balance',
      message: 'Emirates couldn’t load. Try again.',
      fields: [],
    },
  );
  const captured = partnerSummaryFields({
    balance: 12345,
    unit: 'Skywards Miles',
    tier: 'Silver',
    pointsExpiry: { amount: 1500, month: 8, year: 2028 },
  });
  assert.equal(
    partnerSyncFieldValue(captured, 'Balance'),
    '12,345 Skywards Miles',
  );
  assert.equal(partnerSyncFieldValue(captured, 'Tier'), 'Silver');
  assert.equal(partnerSyncFieldValue(captured, 'Expiry'), '1,500 in Aug 2028');
  assert.deepEqual(
    partnerSyncExtraFields([...captured, { label: 'Note', value: 'Kept' }]),
    [{ label: 'Note', value: 'Kept' }],
  );
  assert.deepEqual(splitPartnerBalanceValue('12,345 Skywards Miles'), {
    amount: '12,345',
    unit: 'Skywards Miles',
  });
  assert.deepEqual(splitPartnerBalanceValue('Unavailable'), {
    amount: 'Unavailable',
    unit: null,
  });
});
