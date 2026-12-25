// Bump the app version in apps/mobile/app.json (source of truth) and mirror
// it to apps/mobile/package.json. Usage: node bump-version.mjs <patch|minor|major>
// Prints the new version; also appends version=<x> to $GITHUB_OUTPUT if set.
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function nextVersion(current, bump) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(current);
  if (!m) throw new Error(`Unexpected version: ${current}`);
  const [major, minor, patch] = m.slice(1).map(Number);
  if (bump === 'major') return `${major + 1}.0.0`;
  if (bump === 'minor') return `${major}.${minor + 1}.0`;
  if (bump === 'patch') return `${major}.${minor}.${patch + 1}`;
  throw new Error(`Unknown bump type: ${bump} (expected patch|minor|major)`);
}

function main() {
  const bump = process.argv[2] ?? 'patch';
  const appPath = 'apps/mobile/app.json';
  const pkgPath = 'apps/mobile/package.json';
  const app = JSON.parse(readFileSync(appPath, 'utf8'));
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  const current = app.expo.version;
  const next = nextVersion(current, bump);
  app.expo.version = next;
  pkg.version = next;
  writeFileSync(appPath, JSON.stringify(app, null, 2) + '\n');
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `version=${next}\nprevious=${current}\n`);
  }
  console.log(`${current} -> ${next}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
