// Only replace a running Metro from this exact mobile checkout, never kill by port alone.
const { execFileSync } = require('node:child_process');
const { realpathSync } = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

function canBind(port, host) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', (error) => {
      if (error.code === 'EADDRINUSE') resolve(false);
      else if (
        host.includes(':') &&
        ['EAFNOSUPPORT', 'EADDRNOTAVAIL'].includes(error.code)
      )
        resolve(true);
      else reject(error);
    });
    server.listen({ port, host, ipv6Only: host.includes(':') }, () =>
      server.close(() => resolve(true)),
    );
  });
}

async function canListen(port) {
  // Darwin can bind a wildcard socket while a specific address is listening.
  for (const host of ['127.0.0.1', '::1', '0.0.0.0', '::']) {
    if (!(await canBind(port, host))) return false;
  }
  return true;
}

function ownedListener(port, mobile) {
  const lsof = (args) =>
    execFileSync('lsof', ['-nP', ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 2000,
    }).split('\n');
  try {
    const listener = lsof([`-iTCP:${port}`, '-sTCP:LISTEN', '-Fpc']);
    const pids = listener.filter((line) => /^p\d+$/.test(line));
    if (pids.length !== 1) return null;
    const pid = Number(pids[0].slice(1));
    // Linux lsof may report Node's thread name (MainThread), not its executable.
    // Compare the kernel's executable identity rather than trusting that label.
    const isNode =
      process.platform === 'linux'
        ? realpathSync(`/proc/${pid}/exe`) === realpathSync(process.execPath)
        : listener.includes('cnode');
    if (!isNode) return null;
    const cwd = lsof(['-a', '-p', String(pid), '-d', 'cwd', '-Fn']).find(
      (line) => line.startsWith('n'),
    );
    return cwd && realpathSync(cwd.slice(1)) === mobile ? pid : null;
  } catch {
    return null;
  }
}

async function restartMetro(portText) {
  const port = Number(portText);
  if (
    !/^\d+$/.test(portText) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  )
    throw new Error('Invalid Metro port.');
  if (await canListen(port)) return;

  const mobile = realpathSync(path.resolve(__dirname, '..'));
  const pid = ownedListener(port, mobile);
  let metro = false;
  if (pid) {
    for (const host of ['127.0.0.1', '[::1]']) {
      metro = await fetch(`http://${host}:${port}/status`, {
        signal: AbortSignal.timeout(1000),
        redirect: 'error',
      })
        .then(
          async (res) =>
            res.ok && (await res.text()).trim() === 'packager-status:running',
        )
        .catch(() => false);
      if (metro) break;
    }
  }
  if (!metro || ownedListener(port, mobile) !== pid)
    throw new Error(
      `Port ${port} is busy and its listener is not verified as Metro from this worktree. No process was stopped. Choose an unused MOBILE_PORT.`,
    );

  console.log(`Stopping this worktree's Metro (PID ${pid}) on port ${port}.`);
  process.kill(pid, 'SIGTERM');
  for (let i = 0; i < 30; i++) {
    if (await canListen(port)) return;
    await delay(100);
  }
  throw new Error(
    `Port ${port} is still busy after requesting Metro to stop. No process was force-killed.`,
  );
}

if (require.main === module) {
  restartMetro(process.argv[2]).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
