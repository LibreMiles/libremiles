const fs = require('node:fs');
const path = require('node:path');

const PUBLIC_SUPABASE_ENV_KEYS = Object.freeze([
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
]);

const OPTIONAL_FEED_FLAGS = ['EXPO_PUBLIC_CURATED_FEED', 'EXPO_PUBLIC_FEED_EDITOR'];
const SAFE_PUBLIC_KEYS = [...PUBLIC_SUPABASE_ENV_KEYS, ...OPTIONAL_FEED_FLAGS];
const EXPO_PUBLIC_KEY_RE = /^EXPO_PUBLIC_[A-Z0-9_]+$/;
const SECRET_NAME_RE = /(?:^|_)(?:SECRET|PASSWORD|PRIVATE_KEY|SERVICE_ROLE)(?:_|$)/;

const LOCAL_SUPABASE_HOST_RE =
  /^(?:localhost|127\.0\.0\.1|10\.0\.2\.2|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$/i;

function stripInlineComment(raw) {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === '#' && (i === 0 || /\s/.test(raw[i - 1]))) {
      break;
    }
    out += ch;
  }
  return out.trim();
}

function parseDotEnvContent(content) {
  const result = {};
  if (!content) return result;

  for (const rawLine of String(content).split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const line = trimmed.startsWith('export ') ? trimmed.slice(7).trimStart() : trimmed;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }

    const key = line.slice(0, eqIndex).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      continue;
    }

    let rawValue = line.slice(eqIndex + 1).trim();
    if (
      (rawValue.startsWith('"') && rawValue.endsWith('"') && rawValue.length >= 2) ||
      (rawValue.startsWith("'") && rawValue.endsWith("'") && rawValue.length >= 2)
    ) {
      rawValue = rawValue.slice(1, -1);
    } else {
      rawValue = stripInlineComment(rawValue);
    }

    result[key] = rawValue;
  }

  return result;
}

function inspectJwtRole(token) {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) {
    return null;
  }
  try {
    const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    const parsed = JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
    return parsed && typeof parsed.role === 'string' ? parsed.role : null;
  } catch {
    return null;
  }
}

function assertSafePublicEnvValue(key, value) {
  if (/[\r\n\0]/.test(value)) {
    throw new Error(`${key} contains unsupported control or newline characters.`);
  }

  if (OPTIONAL_FEED_FLAGS.includes(key)) return value === 'true' ? 'true' : 'false';

  if (key === 'EXPO_PUBLIC_SUPABASE_URL') {
    const match = /^(https?):\/\/([a-z0-9.-]+)(?::\d+)?(?:\/.*)?$/i.exec(value);
    if (!match || (match[1].toLowerCase() !== 'https' && !LOCAL_SUPABASE_HOST_RE.test(match[2]))) {
      throw new Error(
        'EXPO_PUBLIC_SUPABASE_URL must be an https:// URL (or http:// for a local dev host).'
      );
    }
    return value.replace(/\/+$/, '');
  }

  if (key === 'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY') {
    if (value.startsWith('sb_secret_')) {
      throw new Error('Refusing to bundle a Supabase secret key into the iOS app.');
    }
    if (value.startsWith('GOCSPX-')) {
      throw new Error('Refusing to bundle a Google OAuth client secret into the iOS app.');
    }
    const role = inspectJwtRole(value);
    if (role && role !== 'anon') {
      throw new Error(`Refusing to bundle non-public Supabase key role "${role}" into the iOS app.`);
    }
  }

  return value;
}

function formatDotEnvLine(key, value) {
  if (/[\s#"'$`\\]/.test(value)) {
    const escaped = value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    return `${key}="${escaped}"`;
  }
  return `${key}=${value}`;
}

function resolveSanitizedPublicSupabaseEnv({ sourceDir, env = process.env }) {
  const fromFiles = {};
  for (const filename of ['.env', '.env.local']) {
    const filePath = path.join(sourceDir, filename);
    if (!fs.existsSync(filePath)) continue;
    const parsed = parseDotEnvContent(fs.readFileSync(filePath, 'utf8'));
    for (const key of SAFE_PUBLIC_KEYS) {
      if (typeof parsed[key] === 'string' && parsed[key].trim()) {
        fromFiles[key] = parsed[key].trim();
      }
    }
  }

  return resolvePublicEnvValues((key) => (typeof env?.[key] === 'string' && env[key].trim()) || fromFiles[key]);
}

function resolvePublicEnvValues(getValue) {
  const values = {};
  const presentKeys = [];
  const missingKeys = [];

  for (const key of SAFE_PUBLIC_KEYS) {
    const raw = getValue(key) || '';
    if (!raw) {
      if (!OPTIONAL_FEED_FLAGS.includes(key)) missingKeys.push(key);
      continue;
    }
    values[key] = assertSafePublicEnvValue(key, raw);
    presentKeys.push(key);
  }

  return { values, presentKeys, missingKeys };
}

function resolveIPhonePublicEnv(sourceDir) {
  const filename = '.env.iphone';
  let parsed;
  try {
    parsed = parseDotEnvContent(fs.readFileSync(path.join(sourceDir, filename), 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    throw new Error('Create apps/mobile/.env.iphone from apps/mobile/.env.example for USB installs. See ENV.md.');
  }
  const missingKeys = PUBLIC_SUPABASE_ENV_KEYS.filter((key) => !parsed[key]?.trim());
  if (missingKeys.length) {
    throw new Error(`${filename} is missing: ${missingKeys.join(', ')}.`);
  }
  const values = {};
  for (const [key, raw] of Object.entries(parsed)) {
    if (!EXPO_PUBLIC_KEY_RE.test(key)) continue;
    const role = inspectJwtRole(raw.trim());
    if (SECRET_NAME_RE.test(key) || /^\s*(?:sb_secret_|GOCSPX-|-----BEGIN [A-Z ]*PRIVATE KEY-----)/.test(raw) ||
        (role && role !== 'anon')) {
      throw new Error(`Refusing to bundle a secret or non-public credential from ${key} into the iOS app.`);
    }
    if (/[\r\n\0]/.test(raw)) {
      throw new Error(`${key} contains unsupported control or newline characters.`);
    }
    values[key] = PUBLIC_SUPABASE_ENV_KEYS.includes(key)
      ? assertSafePublicEnvValue(key, raw.trim())
      : raw;
  }
  const [urlKey, keyKey] = PUBLIC_SUPABASE_ENV_KEYS;
  const url = new URL(values[urlKey]);
  if (url.protocol !== 'https:' || LOCAL_SUPABASE_HOST_RE.test(url.hostname) ||
      url.hostname.endsWith('.invalid') || url.hostname.endsWith('.localhost')) {
    throw new Error(`${filename} must contain the hosted HTTPS Supabase URL, not a local URL or placeholder.`);
  }
  const key = values[keyKey];
  if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key) && inspectJwtRole(key) !== 'anon') {
    throw new Error(`${filename} must contain a Supabase publishable key or legacy anon key.`);
  }
  return { values, presentKeys: Object.keys(values), missingKeys };
}

function buildSanitizedXcodeEnv(baseEnv, publicValues) {
  const cleanEnv = {};
  for (const [key, value] of Object.entries(baseEnv || {})) {
    if (key.startsWith('EXPO_PUBLIC_') || key.startsWith('SUPABASE_')) {
      continue;
    }
    if (typeof value === 'string') {
      cleanEnv[key] = value;
    }
  }
  for (const [key, value] of Object.entries(publicValues)) {
    if (EXPO_PUBLIC_KEY_RE.test(key) && typeof value === 'string') {
      cleanEnv[key] = value;
    }
  }
  return cleanEnv;
}

function stageSanitizedPublicEnv({ sourceDir, targetDir, env = process.env }) {
  return stageResolvedPublicEnv({
    targetDir,
    env,
    resolved: resolveSanitizedPublicSupabaseEnv({ sourceDir, env }),
  });
}

function stageResolvedPublicEnv({ targetDir, env = process.env, resolved }) {
  const { values, presentKeys, missingKeys } = resolved;
  if (fs.existsSync(targetDir)) {
    for (const entry of fs.readdirSync(targetDir)) {
      if (/^\.env(\.|$)/.test(entry)) {
        fs.rmSync(path.join(targetDir, entry), { force: true });
      }
    }
  } else {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const envFilePath = path.join(targetDir, '.env.local');
  if (presentKeys.length > 0) {
    const lines = presentKeys.map((key) => formatDotEnvLine(key, values[key]));
    fs.writeFileSync(envFilePath, `${lines.join('\n')}\n`, { encoding: 'utf8', mode: 0o600 });
  }

  return {
    envFilePath: presentKeys.length > 0 ? envFilePath : null,
    presentKeys,
    missingKeys,
    xcodeEnv: buildSanitizedXcodeEnv(env, values),
  };
}

module.exports = {
  PUBLIC_SUPABASE_ENV_KEYS,
  assertSafePublicEnvValue,
  buildSanitizedXcodeEnv,
  parseDotEnvContent,
  resolveSanitizedPublicSupabaseEnv,
  resolveIPhonePublicEnv,
  stageResolvedPublicEnv,
  stageSanitizedPublicEnv,
};
