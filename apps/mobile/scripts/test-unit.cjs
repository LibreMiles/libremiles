const { execFileSync } = require('node:child_process');
const { rmSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..');
rmSync(join(root, '.expo/test-dist'), { recursive: true, force: true });

function run(...args) {
  execFileSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
}

run(require.resolve('typescript/bin/tsc'), '-p', 'tsconfig.unit.json');
run(
  '--test',
  '.expo/test-dist/**/__tests__/**/*.test.js',
  'scripts/**/*.test.cjs',
);
