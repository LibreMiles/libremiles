const { GlobExcludeDefault } = require('@docusaurus/utils');
const { execFileSync } = require('node:child_process');
const { statSync } = require('node:fs');
const { dirname, relative, resolve, sep } = require('node:path');

const repository = 'https://github.com/LibreMiles/libremiles';
const repositoryRoot = resolve(__dirname, '../..');
const docsPath = '..';
const docsRoot = resolve(__dirname, docsPath);

function git(args) {
  try {
    return execFileSync('git', args, {
      cwd: repositoryRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

function gitOk(args) {
  try {
    execFileSync('git', args, { cwd: repositoryRoot, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function mainTreeRef() {
  for (const ref of ['origin/main', 'main']) {
    if (gitOk(['rev-parse', '--verify', `${ref}^{commit}`])) return ref;
  }
  return '';
}

function checkoutIsMain() {
  if (process.env.GITHUB_REF === 'refs/heads/main') return true;
  return git(['rev-parse', '--abbrev-ref', 'HEAD']) === 'main';
}

function pathOnRef(ref, repoPath) {
  return Boolean(ref) && gitOk(['cat-file', '-e', `${ref}:${repoPath}`]);
}

function shaOnRemote(sha) {
  return Boolean(sha) && Boolean(git(['branch', '-r', '--contains', sha]));
}

function previewBranchName() {
  if (process.env.GITHUB_HEAD_REF) return process.env.GITHUB_HEAD_REF;
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  if (branch && branch !== 'HEAD' && branch !== 'main') return branch;
  return '';
}

// Only return a ref GitHub can serve. A local unpublished SHA 404s even when
// the path exists in this checkout.
function githubRefFor(repoPath) {
  const mainRef = mainTreeRef();
  if (mainRef && pathOnRef(mainRef, repoPath)) return 'main';
  if (!mainRef && checkoutIsMain()) return 'main';

  const branch = previewBranchName();
  if (branch && pathOnRef(`origin/${branch}`, repoPath)) return branch;

  const ciSha = process.env.GITHUB_SHA;
  if (process.env.GITHUB_ACTIONS === 'true' && pathOnRef(ciSha, repoPath)) return ciSha;

  const head = git(['rev-parse', 'HEAD']);
  if (shaOnRemote(head) && pathOnRef(head, repoPath)) return head;

  return '';
}

// Leave links between docs to Docusaurus. Resolve links to code and other repo
// files on GitHub so the same Markdown also works when read in the checkout.
function linkRepositoryFiles() {
  return (tree, file) => {
    function visit(node) {
      if ((node.type === 'link' || node.type === 'definition') && node.url.startsWith('../')) {
        const [path, fragment] = node.url.split('#', 2);
        const target = resolve(dirname(file.path), path);
        if (!target.startsWith(docsRoot + sep) && target.startsWith(repositoryRoot + sep)) {
          const parts = relative(repositoryRoot, target).split(sep);
          const fileInfo = statSync(target, { throwIfNoEntry: false });
          if (!fileInfo) throw new Error('Broken repository link in ' + file.path + ': ' + node.url);
          const route = fileInfo.isDirectory() ? 'tree' : 'blob';
          const repoPath = parts.join('/');
          const ref = githubRefFor(repoPath);
          if (ref) {
            const anchor = fragment === undefined ? '' : '#' + fragment;
            node.url = repository + '/' + route + '/' + ref + '/' + parts.map(encodeURIComponent).join('/') + anchor;
          }
        }
      }
      node.children?.forEach(visit);
    }
    visit(tree);
  };
}

module.exports = {
  title: 'LibreMiles Docs',
  url: 'https://docs.libremiles.com',
  baseUrl: '/',
  trailingSlash: true,
  favicon: 'favicon.svg',
  staticDirectories: ['../../design/brand/icons/web'],
  onBrokenLinks: 'throw',
  markdown: { format: 'detect', mermaid: true },
  themes: [
    '@docusaurus/theme-mermaid',
    [require.resolve('@easyops-cn/docusaurus-search-local'), {
      hashed: true,
      indexBlog: false,
      indexPages: false,
      docsDir: docsPath,
      docsRouteBasePath: '/',
    }],
  ],
  plugins: ['docusaurus-plugin-image-zoom'],
  presets: [
    ['classic', {
      docs: {
        path: docsPath,
        exclude: [...GlobExcludeDefault, 'site/**'],
        routeBasePath: '/',
        sidebarPath: require.resolve('./sidebars.js'),
        editUrl: ({ docPath }) => {
          const ref = githubRefFor('docs/' + docPath);
          return ref ? repository + '/edit/' + ref + '/docs/' + docPath : undefined;
        },
        beforeDefaultRemarkPlugins: [linkRepositoryFiles],
      },
      blog: false,
      theme: { customCss: require.resolve('./src/css/custom.css') },
    }],
  ],
  themeConfig: {
    zoom: { selector: '.markdown img', background: { light: 'rgba(255,255,255,0.95)', dark: 'rgba(9,27,38,0.95)' }, config: { margin: 24 } },
    navbar: {
      title: 'LibreMiles Docs',
      logo: { alt: 'LibreMiles', src: 'favicon.svg' },
      items: [
        { href: 'https://libremiles.com', label: 'LibreMiles', position: 'right' },
        { href: 'https://app.slack.com/t/libremiles/join/cFGQcsDxMSn', label: 'Slack', position: 'right' },
        { href: repository, label: 'GitHub', position: 'right' },
      ],
    },
    colorMode: { respectPrefersColorScheme: true },
    mermaid: { theme: { light: 'neutral', dark: 'dark' } },
  },
};
