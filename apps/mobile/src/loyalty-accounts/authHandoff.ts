/**
 * Explicit sign-in handoff for the iOS partner WebView pilots.
 *
 * When a partner page requires authentication, automation pauses until the
 * user presses the continue action. Page events during that pause cannot
 * navigate, capture a summary, or start enrichment. Continue resumes in the
 * same WebView session and navigates to the partner account page once.
 * A verification page after that resume returns to handoff without navigating
 * again. Already authenticated sessions stay automatic.
 */

export const PARTNER_SIGN_IN_CONTINUE_LABEL = "I've signed in — continue";

export type PartnerAuthHandoffStatus =
  'automatic' | 'paused' | 'resuming' | 'cancelled';

export interface PartnerAuthHandoffState {
  status: PartnerAuthHandoffStatus;
  /** Stable for the mounted pilot. Continue must not change this. */
  sessionId: number;
  /** Document token issued for the Continue navigation. Null outside a resume. */
  resumeDocument: string | null;
}

export type PartnerHandoffSignal =
  | 'verification'
  | 'signed-in'
  | 'checking'
  | 'summary'
  | 'enrichment'
  | 'unavailable'
  | 'continue'
  | 'cancel';

export interface PartnerAuthHandoffOptions {
  accountUrl: string;
  allowAccountUrl: boolean;
  ownerMatches: boolean;
  /** True when the WebView message came from the known account or dashboard page. */
  accountPage: boolean;
  /** Token the next Continue navigation will stamp on the new document. */
  resumeDocument?: string | null;
  /** Token carried by the current WebView message, if the document was stamped. */
  messageDocument?: string | null;
}

export interface PartnerAuthHandoffDecision {
  state: PartnerAuthHandoffState;
  /** Whether the pilot may navigate, capture, or enrich for this signal. */
  apply: boolean;
  /** Same-session navigation target. Null means do not navigate. */
  navigateTo: string | null;
  /** Continue never remounts the WebView. */
  remount: false;
}

export function createPartnerAuthHandoff(
  sessionId = 1,
): PartnerAuthHandoffState {
  return { status: 'automatic', sessionId, resumeDocument: null };
}

function decision(
  state: PartnerAuthHandoffState,
  status: PartnerAuthHandoffStatus,
  apply: boolean,
  navigateTo: string | null = null,
  resumeDocument: string | null = state.resumeDocument,
): PartnerAuthHandoffDecision {
  return {
    state: { status, sessionId: state.sessionId, resumeDocument },
    apply,
    navigateTo,
    remount: false,
  };
}

export function reducePartnerAuthHandoff(
  state: PartnerAuthHandoffState,
  signal: PartnerHandoffSignal,
  options: PartnerAuthHandoffOptions,
): PartnerAuthHandoffDecision {
  if (state.status === 'cancelled') {
    return decision(state, 'cancelled', false);
  }

  if (signal === 'cancel') {
    return decision(state, 'cancelled', false);
  }

  if (signal === 'continue') {
    if (
      state.status !== 'paused' ||
      !options.ownerMatches ||
      !options.allowAccountUrl ||
      !options.accountUrl ||
      !options.resumeDocument
    ) {
      return decision(state, state.status, false);
    }
    return decision(
      state,
      'resuming',
      false,
      options.accountUrl,
      options.resumeDocument,
    );
  }

  if (state.status === 'paused') {
    return decision(state, 'paused', false);
  }

  if (signal === 'verification') {
    return decision(state, 'paused', false, null, null);
  }

  if (state.status === 'resuming') {
    // The old top page can keep the dashboard URL during iframe login.
    // A matching URL is not enough: the message must come from the document
    // created by this Continue navigation.
    if (
      !options.accountPage ||
      !state.resumeDocument ||
      options.messageDocument !== state.resumeDocument
    ) {
      return decision(state, 'resuming', false);
    }
    if (signal === 'summary' || signal === 'enrichment') {
      return decision(state, 'automatic', true, null, null);
    }
    return decision(state, 'resuming', true);
  }

  return decision(state, 'automatic', true);
}

/** The user is completing sign-in. Automation and saves stay off. */
export function partnerUserHasControl(
  status: PartnerAuthHandoffStatus,
): boolean {
  return status === 'paused' || status === 'cancelled';
}

export function partnerMaySaveSummary(
  status: PartnerAuthHandoffStatus,
  accountPage: boolean,
  resumeDocument: string | null = null,
  messageDocument: string | null = null,
): boolean {
  if (partnerUserHasControl(status)) return false;
  if (status === 'resuming') {
    return (
      accountPage &&
      Boolean(resumeDocument) &&
      messageDocument === resumeDocument
    );
  }
  return status === 'automatic';
}

/** Paused or resuming enrichment must not complete through a fallback. */
export function partnerMayFinishWithFallback(
  status: PartnerAuthHandoffStatus,
): boolean {
  return status === 'automatic';
}

export function readPartnerPilotEnvelope(data: string): {
  document: string | null;
  payload: string;
} {
  if (data.length > 2048) return { document: null, payload: data };
  try {
    const value = JSON.parse(data) as {
      handoffDocument?: unknown;
      payload?: unknown;
    };
    if (
      typeof value?.handoffDocument === 'string' &&
      typeof value.payload === 'string'
    ) {
      return { document: value.handoffDocument, payload: value.payload };
    }
  } catch {
    return { document: null, payload: data };
  }
  return { document: null, payload: data };
}

export function readPartnerPilotSignal(
  data: string,
): PartnerHandoffSignal | null {
  if (
    data === 'indigo-verification' ||
    data === 'air-india-verification' ||
    data === 'accor-verification' ||
    data === 'marriott-verification' ||
    data === 'krisflyer-verification' ||
    data === 'qatar-verification' ||
    data === 'virgin-atlantic-verification'
  ) {
    return 'verification';
  }
  if (
    data === 'indigo-signed-in' ||
    data === 'accor-signed-in' ||
    data === 'marriott-signed-in' ||
    data === 'krisflyer-signed-in' ||
    data === 'qatar-signed-in' ||
    data === 'virgin-atlantic-signed-in'
  ) {
    return 'signed-in';
  }
  if (
    data === 'indigo-checking' ||
    data === 'air-india-checking' ||
    data === 'accor-checking' ||
    data === 'marriott-checking' ||
    data === 'krisflyer-checking' ||
    data === 'qatar-checking' ||
    data === 'virgin-atlantic-checking'
  ) {
    return 'checking';
  }
  if (
    data === 'indigo-summary-unavailable' ||
    data === 'accor-summary-unavailable' ||
    data === 'marriott-summary-unavailable' ||
    data === 'krisflyer-summary-unavailable' ||
    data === 'qatar-summary-unavailable' ||
    data === 'virgin-atlantic-summary-unavailable'
  ) {
    return 'unavailable';
  }
  if (data.length > 512) return null;
  try {
    const value = JSON.parse(data) as { type?: unknown };
    if (
      value?.type === 'indigo-summary' ||
      value?.type === 'air-india-summary' ||
      value?.type === 'accor-summary' ||
      value?.type === 'marriott-summary' ||
      value?.type === 'krisflyer-summary' ||
      value?.type === 'qatar-summary' ||
      value?.type === 'virgin-atlantic-summary'
    ) {
      return 'summary';
    }
    if (
      value?.type === 'air-india-enrichment' ||
      value?.type === 'accor-enrichment'
    )
      return 'enrichment';
  } catch {
    return null;
  }
  return null;
}

/** Runs before the observer so a partner reload during handoff stays paused. */
export function partnerHandoffDocumentScript(
  status: PartnerAuthHandoffStatus,
  resumeDocument: string | null = null,
): string {
  const mode = partnerUserHasControl(status) ? 'paused' : 'active';
  const stamp =
    status === 'resuming' && resumeDocument
      ? `window.libreMilesPartnerDocument=${JSON.stringify(resumeDocument)};` +
        `(function(){function wrap(){if(!window.ReactNativeWebView||window.ReactNativeWebView.__libreMilesWrapped)return;` +
        `var post=window.ReactNativeWebView.postMessage.bind(window.ReactNativeWebView);` +
        `window.ReactNativeWebView.postMessage=function(data){post(JSON.stringify({handoffDocument:window.libreMilesPartnerDocument,payload:String(data)}));};` +
        `window.ReactNativeWebView.__libreMilesWrapped=true;}` +
        `wrap();if(!window.ReactNativeWebView){var n=0;var t=setInterval(function(){wrap();if(window.ReactNativeWebView||++n>40)clearInterval(t);},0);}})();`
      : '';
  return `window.libreMilesPartnerHandoff=${JSON.stringify(mode)};${stamp}true;`;
}

/**
 * Keep the current document paused, then load the account URL in this WebView.
 * The next document starts active because the pilot is resuming.
 */
export function partnerResumeAssignment(url: string): string {
  return `window.libreMilesPartnerHandoff='paused';window.location.assign(${JSON.stringify(url)});true;`;
}

/** Lets a Continue navigation restart observers that already ran on a paused document. */
export function partnerObserverResetScript(): string {
  return (
    `window.libreMilesEmiratesObserver=false;` +
    `window.libreMilesBritishAirwaysObserver?.stop?.();window.libreMilesBritishAirwaysObserver=null;` +
    `if(window.libreMilesAirIndiaPilot&&typeof window.libreMilesAirIndiaPilot.stop==='function'){window.libreMilesAirIndiaPilot.stop();}` +
    `window.libreMilesAirIndiaPilot=null;` +
    `['Qatar','Marriott','IndiGo','Accor','KrisFlyer','VirginAtlantic'].forEach(function(name){` +
    `var key='libreMiles'+name+'Pilot';if(window[key])window[key].active=false;});` +
    `if(window.libreMilesKrisFlyerRememberMe&&typeof window.libreMilesKrisFlyerRememberMe.stop==='function'){window.libreMilesKrisFlyerRememberMe.stop();}` +
    `window.libreMilesKrisFlyerRememberMe=null;` +
    `true;`
  );
}

/**
 * Continue can navigate before the WebView applies the resumed start script.
 * Re-stamp the loaded document and restart the observer so the first capture is kept.
 */
export function partnerContinueLoadScript(
  resumeDocument: string,
  observerScript: string,
): string {
  return (
    partnerHandoffDocumentScript('resuming', resumeDocument) +
    partnerObserverResetScript() +
    observerScript
  );
}
