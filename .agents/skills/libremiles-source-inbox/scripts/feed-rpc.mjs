function jwtRole(value) {
  try {
    return JSON.parse(Buffer.from(value.split('.')[1], 'base64url').toString('utf8')).role;
  } catch {
    return undefined;
  }
}

export async function feedRpc(name, args = {}) {
  const base = process.env.LIBREMILES_FEED_SUBMIT_URL;
  const key = process.env.LIBREMILES_FEED_PUBLISHABLE_KEY;
  const token = process.env.LIBREMILES_FEED_AGENT_ACCESS_TOKEN;
  let origin;
  try {
    origin = new URL(base);
  } catch {
    throw new Error('Set LIBREMILES_FEED_SUBMIT_URL to the intended Supabase API origin.');
  }
  if ((base !== origin.origin && base !== origin.origin + '/') ||
      (origin.protocol !== 'https:' && !(origin.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)))) {
    throw new Error('Use an explicit HTTPS API origin or local loopback HTTP.');
  }
  if ((!key?.startsWith('sb_publishable_') && jwtRole(key) !== 'anon') || jwtRole(token) !== 'authenticated') {
    throw new Error('Use a publishable key and the dedicated account’s access token.');
  }

  let response;
  try {
    response = await fetch(origin.origin + '/rest/v1/rpc/' + name, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
      headers: { apikey: key, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    });
  } catch {
    throw new Error('No receipt received. Repeat the same command to recover its receipt.');
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const descriptions = {
      '42501': 'The account lacks permission for this operation.',
      '23505': 'A draft already uses this story key. Record the conflict for the editor.',
      '23514': 'A value failed Feed validation.',
      '22023': 'A value failed Feed validation.',
      P0001: 'The claim expired or the source already has a different outcome.',
    };
    throw new Error(descriptions[body?.code] ||
      'Feed request failed (HTTP ' + response.status + ').');
  }
  if (!Array.isArray(body)) throw new Error('Unexpected receipt. Repeat the same command to check the outcome.');
  return body;
}

export const publicHttps = value =>
  typeof value === 'string' && value.length <= 2048 && !/[\x00-\x1f\x7f]/.test(value) &&
  /^https:\/\/(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}(?:[/?#][^\s\\]*)?$/.test(value);
