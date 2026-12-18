import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FIXTURE_HTML_PATH = path.join(__dirname, 'maharaja-club-fixture.html');

export function createFixtureServerHandler() {
  return async function handleRequest(req, res) {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = reqUrl.pathname;

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    if (pathname === '/') {
      res.writeHead(302, {
        Location: '/maharaja-club-fixture',
        'Cache-Control': 'no-store',
      });
      res.end();
      return;
    }

    if (pathname === '/health') {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(
        JSON.stringify({
          ok: true,
          fixture: 'libremiles-synthetic-maharaja-fixture-v1',
          path: '/maharaja-club-fixture',
        })
      );
      return;
    }

    if (
      pathname === '/maharaja-club-fixture' ||
      pathname === '/maharaja-club-fixture.html'
    ) {
      const html = await fs.readFile(FIXTURE_HTML_PATH, 'utf8');
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-LibreMiles-Fixture': 'synthetic-maharaja-club-v1',
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      res.end(html);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found — synthetic fixture is served at /maharaja-club-fixture');
  };
}

export async function startFixtureServer(options = {}) {
  const host = options.host || '127.0.0.1';
  const port = Number.isInteger(options.port) ? options.port : 4173;
  const server = http.createServer(createFixtureServerHandler());

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.removeListener('error', reject);
      resolve();
    });
  });

  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  return {
    server,
    host,
    port: actualPort,
    url: `http://${host}:${actualPort}/maharaja-club-fixture`,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  const requestedPort = Number.parseInt(process.env.PORT || '4173', 10);
  const port = Number.isFinite(requestedPort) ? requestedPort : 4173;
  const instance = await startFixtureServer({ host: '127.0.0.1', port });
  console.log(`LibreMiles synthetic Maharaja Club fixture running at ${instance.url}`);
  console.log(`Localhost alias also works at http://localhost:${instance.port}/maharaja-club-fixture`);
}
