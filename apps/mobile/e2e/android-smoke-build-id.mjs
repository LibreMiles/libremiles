import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';

/** Guest and manual Wallet lanes use the same APK and disposable fixture. */
export function buildVariant(scenario) {
  switch (scenario) {
    case 'all':
    case 'guest-light':
    case 'guest-dark':
    case 'wallet':
    case 'wallet-add':
    case 'wallet-restore':
      return 'stock';
    case 'partner-synthetic':
    case 'partner-matrix':
      return 'partner-fixtures';
    default:
      throw new Error('Unknown native smoke scenario');
  }
}

export async function apkBuildId({ abi, variant, project, api, key, apkPath }) {
  const digest = createHash('sha256').update(JSON.stringify([abi, variant, project, api, key]));
  for await (const bytes of createReadStream(apkPath)) digest.update(bytes);
  return digest.digest('hex');
}

if (process.argv[2] === 'variant') {
  process.stdout.write(buildVariant(process.argv[3]));
} else if (process.argv[2] === 'fingerprint') {
  const { DB_TEST_PROJECT, DISPOSABLE_SUPABASE_URL, DISPOSABLE_SUPABASE_PUBLISHABLE_KEY } = process.env;
  process.stdout.write(await apkBuildId({
    abi: process.argv[3],
    variant: process.argv[4],
    project: DB_TEST_PROJECT,
    api: DISPOSABLE_SUPABASE_URL,
    key: DISPOSABLE_SUPABASE_PUBLISHABLE_KEY,
    apkPath: process.argv[5],
  }));
}
