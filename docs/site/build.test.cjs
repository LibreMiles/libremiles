const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');

const build = join(__dirname, 'build');
const handbookRoutes = [
  '/',
  '/local-testing/',
  '/environment/',
  '/mobile/',
  '/native-release-testing/',
  '/architecture/',
  '/identity-and-settings/',
  '/wallet-sync/',
  '/partner-integrations/',
  '/partner-sync-status/',
  '/expiries/',
  '/feed/',
  '/feed-agent-drafts/',
  '/feed-publish-backend/',
  '/feed-search-and-illustrations/',
  '/operations/',
  '/android-release/',
  '/android-beta-checklist/',
  '/documentation-site/',
  '/design/',
  '/design-icons/',
  '/safari-extension-prototype/',
  '/website/',
];

test('the handbook and search pages are generated', () => {
  for (const route of handbookRoutes) {
    const html = readFileSync(join(build, route.slice(1), 'index.html'), 'utf8');
    assert.ok(html.includes('<main'), `Missing page content: ${route}`);
  }
  const searchPage = readFileSync(join(build, 'search', 'index.html'), 'utf8');
  assert.match(searchPage, /<title[^>]*>Search the documentation<\/title>/);
});

test('key handbook pages appear in the generated search index', () => {
  const indexName = readdirSync(build).find((name) => /^search-index(?:-[^.]+)?\.json$/.test(name));
  assert.ok(indexName, 'Missing search index');
  const sections = JSON.parse(readFileSync(join(build, indexName), 'utf8'));
  const indexedRoutes = new Set(sections.flatMap(({ documents }) => documents.map(({ u }) => u)));
  for (const route of handbookRoutes) {
    assert.ok(indexedRoutes.has(route), `Missing from the search index: ${route}`);
  }
});

function gitOk(args) {
  try {
    execFileSync('git', args, { cwd: join(__dirname, '../..'), stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function pathOnMain(repoPath) {
  for (const ref of ['origin/main', 'main']) {
    if (gitOk(['rev-parse', '--verify', `${ref}^{commit}`])) {
      return gitOk(['cat-file', '-e', `${ref}:${repoPath}`]);
    }
  }
  return false;
}

function git(args) {
  try {
    return execFileSync('git', args, { cwd: join(__dirname, '../..'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

function previewBranch() {
  return process.env.GITHUB_HEAD_REF || git(['rev-parse', '--abbrev-ref', 'HEAD']);
}

function pathOnRemoteBranch(repoPath) {
  const branch = previewBranch();
  return Boolean(branch) && branch !== 'HEAD' && gitOk(['cat-file', '-e', `origin/${branch}:${repoPath}`]);
}

function unpublishedHeadSha() {
  const head = git(['rev-parse', 'HEAD']);
  if (!head) return '';
  return git(['branch', '-r', '--contains', head]) ? '' : head;
}

test('source links use a remote ref GitHub can serve', () => {
  const partnerHtml = readFileSync(join(build, 'partner-sync-status', 'index.html'), 'utf8');
  const unpublished = unpublishedHeadSha();
  if (unpublished) {
    assert.doesNotMatch(partnerHtml, new RegExp(unpublished));
  }
  const unreleased = [
    'apps/mobile/src/components/PartnerSyncStatusLine.tsx',
    'apps/mobile/src/observability/syncStatusEmit.ts',
    'apps/mobile/src/observability/syncStatusPayload.ts',
    'apps/mobile/src/observability/partnerSyncStatus.ts',
    'supabase/migrations/20261222220000_partner_sync_status.sql',
    'supabase/tests/partner-sync-status.sql',
  ];
  for (const repoPath of unreleased) {
    if (pathOnMain(repoPath)) {
      assert.match(partnerHtml, new RegExp(`/blob/main/${repoPath.replaceAll('.', '\\.')}`));
    } else {
      assert.doesNotMatch(partnerHtml, new RegExp(`/blob/main/${repoPath.replaceAll('.', '\\.')}`));
      const branch = previewBranch();
      assert.ok(pathOnRemoteBranch(repoPath), `${repoPath} is not on the pushed branch`);
      assert.match(partnerHtml, new RegExp(`/blob/${branch}/${repoPath.replaceAll('.', '\\.')}`));
    }
  }
  if (!pathOnMain('docs/partner-sync-status.md')) {
    assert.doesNotMatch(partnerHtml, /\/edit\/main\/docs\/partner-sync-status\.md/);
    const branch = previewBranch();
    assert.match(partnerHtml, new RegExp(`/edit/${branch}/docs/partner-sync-status\\.md`));
  }

  const walletHtml = readFileSync(join(build, 'wallet-sync', 'index.html'), 'utf8');
  assert.match(walletHtml, /\/blob\/main\/apps\/mobile\/src\/state\/WalletContext\.tsx/);

  for (const docPath of ['environment.md', 'partner-integrations.md', 'design.md', 'design-icons.md', 'safari-extension-prototype.md', 'website.md']) {
    if (!pathOnMain(`docs/${docPath}`) && !pathOnRemoteBranch(`docs/${docPath}`)) {
      const html = readFileSync(join(build, docPath.replace(/\.md$/, ''), 'index.html'), 'utf8');
      assert.doesNotMatch(html, new RegExp(`/edit/.+/docs/${docPath.replace('.', '\\.')}`));
    }
  }
});

test('public privacy policy publishes the optional reporting choice', () => {
  const html = readFileSync(join(build, 'privacy', 'index.html'), 'utf8');
  assert.match(html, /Community sync reports are off until you enable them/);
  assert.match(html, /pseudonymous/);
});

test('published privacy policy distinguishes retained drafts from deleted editorial access', () => {
  const html = readFileSync(join(build, 'privacy', 'index.html'), 'utf8');
  assert.match(html, /Unpublished drafts and submissions may remain in the private editorial queue/);
  assert.match(html, /removes your editorial permissions and your account link from audit events/);
});
