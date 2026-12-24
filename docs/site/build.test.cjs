const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');

const build = join(__dirname, 'build');
const handbookRoutes = ['/', '/feed/', '/wallet-sync/', '/identity-and-settings/', '/expiries/', '/partner-sync-status/'];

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
