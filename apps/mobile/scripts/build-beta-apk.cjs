// Owner-run only. Never installs to a device, changes a tag, uploads assets or deploys.
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { resolveDevicePublicEnv } = require('./public-env.cjs');
const { buildEnv } = require('./run-android.cjs');
const {
  parseVersion,
  stampVersion,
  unsignedReleaseGradle,
  fingerprint,
  verifyIdentity,
} = require('./prepare-android-release.cjs');

const mobile = path.resolve(__dirname, '..');
const root = path.resolve(mobile, '../..');
const capture = (bin, args, options) =>
  execFileSync(bin, args, { encoding: 'utf8', ...options }).trim();
const git = (...args) => capture('git', args, { cwd: root });
const run = (bin, args, cwd, env) =>
  execFileSync(bin, args, { cwd, env, stdio: 'inherit' });

function expectedProject(profile, env) {
  const stage = env.ANDROID_STAGING_PROJECT_REF;
  const prod = env.ANDROID_PRODUCTION_PROJECT_REF;
  if (
    ![stage, prod].every((ref) => /^[a-z0-9]{20}$/.test(ref || '')) ||
    stage === prod
  )
    throw new Error(
      'Set distinct independently approved staging and production project references.',
    );
  if (!['staging', 'production'].includes(profile))
    throw new Error('RELEASE_PROFILE must be staging or production.');
  return profile === 'staging' ? stage : prod;
}

function releaseConfig(file, projectRef) {
  const { values } = resolveDevicePublicEnv(
    path.dirname(file),
    path.basename(file),
  );
  if (
    values.EXPO_PUBLIC_SUPABASE_URL !==
    'https://' + projectRef + '.supabase.co'
  )
    throw new Error(
      'Configuration does not match the expected hosted project.',
    );
  for (const [k, v] of Object.entries(values)) {
    if (
      [
        'EXPO_PUBLIC_SUPABASE_URL',
        'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
      ].includes(k)
    )
      continue;
    if (k === 'EXPO_PUBLIC_SENTRY_DSN') {
      if (!v) continue;
      const dsn = URL.canParse(v) ? new URL(v) : null;
      if (
        !dsn ||
        dsn.protocol !== 'https:' ||
        !dsn.username ||
        dsn.password ||
        dsn.search ||
        dsn.hash ||
        dsn.pathname === '/'
      )
        throw new Error(
          'Provide only the public HTTPS client error-reporting DSN.',
        );
      continue;
    }
    if (
      ['EXPO_PUBLIC_ENABLE_LOCAL_DEV_AUTH', 'EXPO_PUBLIC_DEBUG_MODE'].includes(
        k,
      ) &&
      v === 'false'
    )
      continue;
    throw new Error('Unapproved public variable or development setting: ' + k);
  }
  return values;
}

async function main(env = process.env) {
  const {
    RELEASE_TAG: tag,
    RELEASE_COMMIT: sha,
    RELEASE_PROFILE: profile,
  } = env;
  parseVersion(tag);
  const projectRef = expectedProject(profile, env);
  if (
    !/^[0-9a-f]{40}$/.test(sha || '') ||
    git('rev-parse', 'HEAD') !== sha ||
    git('rev-parse', '--verify', 'refs/tags/' + tag + '^{commit}') !== sha
  )
    throw new Error(
      'Use the exact tag checkout and full SHA from the passed release smoke.',
    );
  git('merge-base', '--is-ancestor', sha, 'refs/remotes/origin/main');
  if (git('status', '--porcelain'))
    throw new Error('Use a clean release checkout.');

  for (const key of [
    'RELEASE_ENV_FILE',
    'ANDROID_RELEASE_KEYSTORE',
    'APK_OUTPUT_DIR',
    'ANDROID_BUILD_TOOLS',
  ])
    if (!path.isAbsolute(env[key] || ''))
      throw new Error('Provide an absolute path for ' + key);
  const expected = fingerprint(env.ANDROID_RELEASE_CERT_SHA256);
  if (
    !env.ANDROID_KEY_ALIAS ||
    !fs.statSync(env.ANDROID_RELEASE_KEYSTORE).isFile()
  )
    throw new Error('A real signing key and alias are required.');
  for (const file of [env.ANDROID_RELEASE_KEYSTORE, env.RELEASE_ENV_FILE]) {
    const resolved = fs.realpathSync(file);
    if (resolved.startsWith(root + path.sep))
      throw new Error(
        'Keep signing material and release configuration outside the checkout.',
      );
  }
  const values = releaseConfig(env.RELEASE_ENV_FILE, projectRef);
  const output = fs.realpathSync(env.APK_OUTPUT_DIR);
  if (output === root || output.startsWith(root + path.sep))
    throw new Error('Keep release outputs outside the repository.');
  const stem = 'libremiles-' + tag + (profile === 'staging' ? '-staging' : '');
  const destination = path.join(output, stem);
  if (fs.existsSync(destination))
    throw new Error(
      'Candidate already exists; never overwrite a tested artifact.',
    );
  const tool = (name) => path.join(env.ANDROID_BUILD_TOOLS, name);
  for (const name of ['aapt', 'apksigner'])
    fs.accessSync(tool(name), fs.constants.X_OK);
  const sdkEnv = buildEnv(env, {});
  const build = { ...sdkEnv, ...values, CI: '1' };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'libremiles-beta-build-'));
  let created = false;
  try {
    // Export only committed mobile sources from the smoke SHA; no local dotenv, generated APK or fixtures substitute for the app.
    const archive = path.join(tmp, 'source.tar');
    run(
      'git',
      ['archive', '--format=tar', '--output=' + archive, sha, 'apps/mobile'],
      root,
      sdkEnv,
    );
    run('tar', ['-xf', archive, '-C', tmp], root, sdkEnv);
    const project = path.join(tmp, 'apps/mobile');
    stampVersion(
      tag,
      path.join(project, 'app.json'),
      path.join(project, 'package.json'),
    );
    run('npm', ['ci', '--no-audit', '--no-fund'], project, build);
    run(
      './node_modules/.bin/expo',
      ['prebuild', '--platform', 'android', '--no-install'],
      project,
      build,
    );
    const android = path.join(project, 'android');
    const gradle = path.join(android, 'app/build.gradle');
    fs.writeFileSync(
      gradle,
      unsignedReleaseGradle(fs.readFileSync(gradle, 'utf8')),
    );
    run(
      './gradlew',
      [
        '--no-daemon',
        '--max-workers=2',
        '-PreactNativeArchitectures=armeabi-v7a,arm64-v8a,x86,x86_64',
        ':app:assembleRelease',
      ],
      android,
      { ...build, NODE_ENV: 'production' },
    );
    const apk = path.join(tmp, stem + '.apk');
    const unsigned = path.join(
      android,
      'app/build/outputs/apk/release/app-release-unsigned.apk',
    );
    run(
      tool('apksigner'),
      [
        'sign',
        '--ks',
        env.ANDROID_RELEASE_KEYSTORE,
        '--ks-key-alias',
        env.ANDROID_KEY_ALIAS,
        '--out',
        apk,
        unsigned,
      ],
      tmp,
      sdkEnv,
    );
    const facts = verifyIdentity(
      tag,
      capture(tool('aapt'), ['dump', 'badging', apk], { env: sdkEnv }),
      capture(
        tool('apksigner'),
        ['verify', '--verbose', '--print-certs', apk],
        { env: sdkEnv },
      ),
      capture('unzip', ['-Z1', apk], { env: sdkEnv }),
      expected,
    );
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(apk)) hash.update(chunk);
    const sha256 = hash.digest('hex');
    fs.mkdirSync(destination, { mode: 0o700 });
    created = true;
    fs.copyFileSync(
      apk,
      path.join(destination, stem + '.apk'),
      fs.constants.COPYFILE_EXCL,
    );
    fs.writeFileSync(
      path.join(destination, stem + '.apk.sha256'),
      sha256 + '  ' + stem + '.apk\n',
      { flag: 'wx' },
    );
    fs.writeFileSync(
      path.join(destination, 'evidence.json'),
      JSON.stringify(
        {
          tag,
          commit: sha,
          profile,
          backendHost: new URL(values.EXPO_PUBLIC_SUPABASE_URL).host,
          ...facts,
          apk: stem + '.apk',
          sha256,
          tools: {
            node: process.version,
            aapt: capture(tool('aapt'), ['version'], { env: sdkEnv }),
            apksigner: capture(tool('apksigner'), ['version'], { env: sdkEnv }),
          },
        },
        null,
        2,
      ) + '\n',
      { flag: 'wx' },
    );
    console.log('Verified candidate:', destination, '(not uploaded)');
  } catch (err) {
    if (created) fs.rmSync(destination, { recursive: true, force: true });
    throw err;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (require.main === module)
  main().catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
module.exports = { expectedProject, releaseConfig };
