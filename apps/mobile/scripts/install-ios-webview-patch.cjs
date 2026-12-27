// Keep the navigation policy, delegate and JS bridge in the pinned upstream version.
// Only its iOS WKWebView construction/teardown and cookie boundary are changed.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const cwd = path.dirname(require.resolve('react-native-webview/package.json'));
if (JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'))).version !== '14.0.1') {
  throw new Error('Review the partner store patch before upgrading react-native-webview');
}
const patch = path.resolve(__dirname, '../patches/react-native-webview-14.0.1-ios.patch');
function apply(...args) {
  return spawnSync('git', ['apply', '--whitespace=nowarn', ...args, patch], {
    cwd, encoding: 'utf8', env: { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(cwd) },
  });
}
if (apply('--reverse', '--check').status !== 0) {
  const result = apply('--check');
  if (result.status !== 0) throw new Error(result.stderr || 'Cannot verify iOS WebView patch');
  const write = apply();
  if (write.status !== 0) throw new Error(write.stderr || 'Cannot install iOS WebView patch');
}
