/**
 * Allowlist scrubber for error events leaving the device (issue #34).
 *
 * Privacy rule (locked 21 Dec 2026): only allowlisted fields may leave the
 * device. Balances, member IDs, emails, tokens, cookies, URLs with query
 * strings and page content must never be sent. This module therefore builds
 * a brand-new event from an explicit allowlist instead of deleting known-bad
 * keys from the original (denylists miss new fields).
 *
 * Pure module with no Sentry import so it can be unit-tested directly.
 */

type JsonRecord = Record<string, unknown>;

const ALLOWED_TAG_KEYS = new Set([
  'service',
  'environment',
  'platform',
  'release',
  'error_code',
  'program',
  'sync_step',
]);

const ALLOWED_LEVELS = new Set(['fatal', 'error', 'warning', 'info', 'debug']);

/** Redact secrets / PII / balances from free text (error messages). */
export function redactObservabilityText(input: string): string {
  return (
    input
      // URLs: keep scheme+host+path only, drop query string and fragment.
      .replace(/https?:\/\/[^\s"'<>]+/gi, (url) => {
        try {
          const parsed = new URL(url);
          return `${parsed.origin}${parsed.pathname}`;
        } catch {
          return '[redacted-url]';
        }
      })
      // Emails.
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
      // JWTs and bearer/basic credentials.
      .replace(
        /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,
        '[redacted-token]',
      )
      .replace(
        /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi,
        '$1 [redacted-token]',
      )
      // key=value / key: value secrets.
      .replace(
        /\b(password|passwd|otp|token|secret|api[_-]?key|apikey|authorization|cookie|session|member[_-]?id|membership[_-]?id|account[_-]?id|balance|points)\b\s*[:=]\s*[^\s,;]+/gi,
        '$1=[redacted]',
      )
      // Long alphanumeric IDs (member IDs, account numbers).
      .replace(/\b[A-Za-z0-9]*\d[A-Za-z0-9]{7,}\b/g, '[redacted-id]')
      // Balances / large numbers, grouped or plain (4+ digits).
      .replace(/\b\d{1,3}(?:,\d{2,3})+(?:\.\d+)?\b/g, '[redacted-number]')
      .replace(/\b\d{4,}(?:\.\d+)?\b/g, '[redacted-number]')
      .slice(0, 500)
  );
}

function asRecord(value: unknown): JsonRecord | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as JsonRecord)
    : undefined;
}

function cleanString(value: unknown, max = 200): string | undefined {
  return typeof value === 'string' && value.length > 0
    ? redactObservabilityText(value).slice(0, max)
    : undefined;
}

/** Slug-like tag values only (service, program, error code, ...). */
function cleanTagValue(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return /^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/.test(trimmed)
    ? trimmed
    : undefined;
}

function scrubTags(value: unknown): JsonRecord | undefined {
  const tags = asRecord(value);
  if (!tags) return undefined;
  const out: JsonRecord = {};
  for (const [key, raw] of Object.entries(tags)) {
    if (!ALLOWED_TAG_KEYS.has(key)) continue;
    const cleaned = cleanTagValue(raw);
    if (cleaned) out[key] = cleaned;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function scrubFrames(value: unknown): JsonRecord[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const frames = value.slice(-50).map((raw) => {
    const frame = asRecord(raw) ?? {};
    const out: JsonRecord = {};
    // Basename only: absolute paths can contain usernames / device paths.
    const filename = cleanString(frame.filename);
    if (filename) out.filename = filename.split(/[\\/]/).pop();
    const fn = cleanString(frame.function);
    if (fn) out.function = fn;
    const mod = cleanString(frame.module);
    if (mod) out.module = mod;
    if (typeof frame.lineno === 'number') out.lineno = frame.lineno;
    if (typeof frame.colno === 'number') out.colno = frame.colno;
    if (typeof frame.in_app === 'boolean') out.in_app = frame.in_app;
    return out;
  });
  return frames.length > 0 ? frames : undefined;
}

function scrubException(value: unknown): JsonRecord | undefined {
  const exception = asRecord(value);
  const values = exception?.values;
  if (!Array.isArray(values)) return undefined;
  const scrubbed = values.slice(0, 5).map((raw) => {
    const entry = asRecord(raw) ?? {};
    const out: JsonRecord = {};
    const type = cleanString(entry.type, 100);
    if (type) out.type = type;
    const message = cleanString(entry.value, 500);
    if (message) out.value = message;
    const stacktrace = asRecord(entry.stacktrace);
    const frames = scrubFrames(stacktrace?.frames);
    if (frames) out.stacktrace = { frames };
    return out;
  });
  return scrubbed.length > 0 ? { values: scrubbed } : undefined;
}

function scrubContexts(value: unknown): JsonRecord | undefined {
  const contexts = asRecord(value);
  if (!contexts) return undefined;
  const out: JsonRecord = {};
  const os = asRecord(contexts.os);
  if (os) {
    const name = cleanString(os.name, 50);
    // OS major version only.
    const version =
      typeof os.version === 'string' ? os.version.split('.')[0] : undefined;
    if (name || version)
      out.os = { ...(name ? { name } : {}), ...(version ? { version } : {}) };
  }
  const runtime = asRecord(contexts.runtime);
  if (runtime) {
    const name = cleanString(runtime.name, 50);
    const version = cleanString(runtime.version, 50);
    if (name || version) {
      out.runtime = {
        ...(name ? { name } : {}),
        ...(version ? { version } : {}),
      };
    }
  }
  const app = asRecord(contexts.app);
  if (app) {
    const version = cleanString(app.app_version, 50);
    if (version) out.app = { app_version: version };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Build an allowlisted copy of a Sentry event. Everything not listed here —
 * user, request, breadcrumbs, extra, attachments, device identifiers, page
 * content — is dropped.
 */
export function scrubSentryEvent<T extends JsonRecord>(event: T): T {
  const source = event as JsonRecord;
  const out: JsonRecord = {};

  if (typeof source.type === 'string') out.type = source.type;
  const eventId = cleanString(source.event_id, 64);
  if (eventId) out.event_id = eventId;
  if (typeof source.timestamp === 'number') out.timestamp = source.timestamp;
  if (typeof source.level === 'string' && ALLOWED_LEVELS.has(source.level)) {
    out.level = source.level;
  }
  const platform = cleanTagValue(source.platform);
  if (platform) out.platform = platform;
  const environment = cleanTagValue(source.environment);
  if (environment) out.environment = environment;
  const release = cleanTagValue(source.release);
  if (release) out.release = release;
  const dist = cleanTagValue(source.dist);
  if (dist) out.dist = dist;

  const message = asRecord(source.message);
  const messageText = cleanString(message?.formatted ?? source.message, 500);
  if (messageText) out.message = { formatted: messageText };

  const exception = scrubException(source.exception);
  if (exception) out.exception = exception;

  const tags = scrubTags(source.tags);
  if (tags) out.tags = tags;

  const contexts = scrubContexts(source.contexts);
  if (contexts) out.contexts = contexts;

  if (Array.isArray(source.fingerprint)) {
    const fingerprint = source.fingerprint
      .map((part) => cleanString(part, 100))
      .filter((part): part is string => Boolean(part))
      .slice(0, 5);
    if (fingerprint.length > 0) out.fingerprint = fingerprint;
  }

  const sdk = asRecord(source.sdk);
  const sdkName = cleanString(sdk?.name, 50);
  const sdkVersion = cleanString(sdk?.version, 50);
  if (sdkName || sdkVersion) {
    out.sdk = {
      ...(sdkName ? { name: sdkName } : {}),
      ...(sdkVersion ? { version: sdkVersion } : {}),
    };
  }

  return out as T;
}
