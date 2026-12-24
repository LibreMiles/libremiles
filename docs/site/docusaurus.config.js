const { GlobExcludeDefault } = require('@docusaurus/utils');
const { statSync } = require('node:fs');
const { dirname, relative, resolve, sep } = require('node:path');

const repository = 'https://github.com/LibreMiles/libremiles';
const repositoryRoot = resolve(__dirname, '../..');
const docsPath = '..';
const docsRoot = resolve(__dirname, docsPath);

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
          const anchor = fragment === undefined ? '' : '#' + fragment;
          node.url = repository + '/' + route + '/main/' + parts.map(encodeURIComponent).join('/') + anchor;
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
        editUrl: ({ docPath }) => repository + '/edit/main/docs/' + docPath,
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
