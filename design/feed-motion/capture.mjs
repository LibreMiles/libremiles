import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const [before, after, output] = process.argv.slice(2);
assert(before && after && output, 'Usage: node capture.mjs BEFORE_EXPORT AFTER_EXPORT OUTPUT_DIR');
const { chromium } = await (process.env.LIBREMILES_PLAYWRIGHT_PATH
  ? import(pathToFileURL(process.env.LIBREMILES_PLAYWRIGHT_PATH))
  : import('playwright'));
const types = { '.js': 'application/javascript', '.html': 'text/html', '.png': 'image/png', '.jpg': 'image/jpeg', '.ttf': 'font/ttf' };
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const outputDir = resolve(output);
await mkdir(outputDir, { recursive: true });
const positions = {};

async function serve(root) {
  const folder = resolve(root);
  const server = createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
      const filename = resolve(folder, '.' + (pathname === '/' ? '/index.html' : pathname));
      if (!filename.startsWith(folder + sep)) throw new Error('Outside export');
      const contents = await readFile(filename);
      res.setHeader('Content-Type', types[extname(filename)] ?? 'application/octet-stream');
      res.end(contents);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { origin: 'http://127.0.0.1:' + server.address().port, close: () => server.close() };
}

function motionChart(samples) {
  const panels = [
    { title: 'Full transition', x: 70, y: 128, width: 295, height: 164, tMin: 0, tMax: 640, yMin: 96, yMax: 374, grid: [105, 200, 300, 374] },
    { title: 'Close-up at the raised stop', x: 444, y: 128, width: 295, height: 164, tMin: 256, tMax: 640, yMin: 98, yMax: 123, grid: [100, 105, 110, 120] },
  ];
  const plot = ({ title, x, y, width, height, tMin, tMax, yMin, yMax, grid }, index) => {
    const graphX = (t) => x + (t - tMin) / (tMax - tMin) * width;
    const graphY = (top) => y + (top - yMin) / (yMax - yMin) * height;
    const trace = (name, color, dash = '') => {
      const points = samples[name].filter(([time]) => time >= tMin && time <= tMax)
        .map(([time, top]) => `${graphX(time).toFixed(2)},${graphY(top).toFixed(2)}`).join(' ');
      return `<polyline points="${points}" fill="none" stroke="${color}" stroke-width="2.8" ${dash}/>`;
    };
    return `
      <text x="${x}" y="113" class="panel">${title}</text>
      <clipPath id="plot${index}"><rect x="${x}" y="${y-2}" width="${width}" height="${height+4}"/></clipPath>
      ${grid.map((top) => `<path d="M ${x} ${graphY(top)} h ${width}" stroke="${top === 105 ? '#77848c' : '#d4dce0'}"/>
      <text x="${x - 9}" y="${graphY(top) + 4}" text-anchor="end" class="tick">${top}</text>`).join('')}
      <g clip-path="url(#plot${index})">
        ${trace('before-light', '#a03c18', 'stroke-dasharray="6 3"')}
        ${trace('after-light', '#006557')}
      </g>
      <text x="${x}" y="315" class="tick">${tMin} ms</text>
      <text x="${x+width}" y="315" text-anchor="end" class="tick">${tMax} ms</text>`;
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 768 365" width="768" height="365" role="img" aria-labelledby="title desc">
    <title id="title">Feed sheet movement before and after</title>
    <desc id="desc">Original dashed line overshoots the 105 pixel stop; polished solid line approaches it without crossing.</desc>
    <rect width="768" height="365" rx="14" fill="#f7fafb"/>
    <style>text{font-family:system-ui,sans-serif;fill:#142837}.heading{font-size:22px;font-weight:700}.panel{font-size:15px;font-weight:600}.tick{font-size:12px}</style>
    <text x="32" y="39" class="heading">Feed sheet movement</text>
    <path d="M32 67h30" stroke="#a03c18" stroke-width="3" stroke-dasharray="6 3"/>
    <text x="70" y="72" class="tick">Before</text>
    <path d="M135 67h30" stroke="#006557" stroke-width="3"/>
    <text x="173" y="72" class="tick">After</text>
    ${panels.map(plot).join('')}
    <text x="32" y="345" class="tick">Position from top (CSS px) · Raised stop at 105 px · Expo web on a controlled clock</text>
  </svg>\n`.replace(/^[ \t]+$/gm, '');
}

try {
  for (const [stage, directory] of [['before', before], ['after', after]]) {
    const { origin, close } = await serve(directory);
    try {
      for (const [theme, reducedMotion] of [['light', 'no-preference'], ['dark', 'no-preference'], ['light', 'reduce']]) {
        const context = await browser.newContext({
          viewport: { width: 402, height: 874 }, deviceScaleFactor: 1, colorScheme: theme,
          locale: 'en-IN', timezoneId: 'Asia/Kolkata', reducedMotion,
        });
        try {
          await context.route('**/*', (route) => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
          const page = await context.newPage();
          page.setDefaultTimeout(5000);
          const errors = [];
          page.on('pageerror', (error) => errors.push(error.message));
          await page.clock.install({ time: new Date('2026-12-17T06:30:00Z') });
          await page.goto(origin);
          await page.getByRole('button', { name: 'Explore as guest' }).click();
          await page.getByRole('tab', { name: 'Feed', exact: true }).click();
          const raise = page.getByRole('button', { name: 'Raise feed sheet', exact: true });
          const lower = page.getByRole('button', { name: 'Lower feed sheet', exact: true });
          await raise.waitFor();
          await page.evaluate(async () => {
            await document.fonts.ready;
            await Promise.all([...document.images].map((img) => img.decode()));
          });
          const reduced = reducedMotion === 'reduce';
          const tag = reduced ? 'reduced' : theme;
          const shoot = (frame) => page.screenshot({ path: join(outputDir, `${stage}-${tag}-${frame}.png`) });
          const sheetTop = (label) => label.evaluate((element) => element.parentElement.getBoundingClientRect().top);
          if (!reduced) await shoot('lowered');
          const originTop = await sheetTop(raise);
          const now = await page.evaluate(() => Date.now());
          await page.clock.pauseAt(now + 150);
          // Dispatch synchronously so the animation clock doesn't elapse while
          // Playwright waits for an animated target to become stable.
          await raise.dispatchEvent('click');
          const samples = [];
          for (let elapsed = 0; elapsed <= 800; elapsed += 16) {
            if (elapsed > 0) await page.clock.runFor(16);
            samples.push([elapsed, await sheetTop(lower)]);
            if ((!reduced && theme === 'light' && [80, 160, 240, 320].includes(elapsed)) || (reduced && elapsed === 80)) {
              await shoot(elapsed + 'ms');
            }
          }
          await page.clock.runFor(1000);
          if (!reduced) await shoot('raised');
          const finalTop = await sheetTop(lower);
          assert.equal(originTop, 374);
          assert.equal(finalTop, 105);
          await lower.waitFor();
          assert.equal(await page.getByRole('textbox', { name: 'Search feed by title, summary, provider or tag' }).count(), 1);
          if (stage === 'after') {
            if (reduced) {
              assert(samples.every(([, top]) => top === finalTop), 'Reduced Motion should skip the animation');
            } else {
              assert(samples.slice(1).every(([, top], i) => top <= samples[i][1] + 0.01), 'Sheet should not bounce back');
              await lower.dispatchEvent('click');
              await page.clock.runFor(80);
              const movingTop = await sheetTop(raise);
              assert(movingTop > finalTop && movingTop < originTop, 'Must be mid-transition');
              await raise.dispatchEvent('click');
              assert(Math.abs((await sheetTop(lower)) - movingTop) < 1, 'An interrupted snap must not jump');
              await page.clock.runFor(800);
              assert.equal(await sheetTop(lower), finalTop, 'Latest requested stop wins');
              await lower.dispatchEvent('click');
              await page.clock.runFor(80);
              await page.emulateMedia({ reducedMotion: 'reduce' });
              // Let Chrome paint and deliver its media-change event. The
              // animation clock stays paused, so the spring cannot settle on its own.
              for (let retry = 0; retry < 10 && await sheetTop(raise) !== originTop; retry++) {
                await page.screenshot();
                await delay(25);
              }
              assert.equal(await sheetTop(raise), originTop, 'Turning on Reduced Motion mid-snap should finish the snap');
            }
            await page.clock.resume();
            await page.getByRole('button', { name: 'Search feed', exact: true }).click();
            const search = page.getByRole('textbox', { name: 'Search feed by title, summary, provider or tag' });
            await search.fill('no matching story zz');
            await page.getByText('No stories match. Try another search or clear the filters.', { exact: true }).waitFor();
            await lower.waitFor();
          }
          assert.deepEqual(errors, []);
          positions[`${stage}-${tag}`] = samples;
          console.log(stage, tag, 'endpoints', originTop, finalTop, 'smallest top', Math.min(...samples.map(([,y]) => y)));
        } finally {
          await context.close();
        }
      }
    } finally {
      close();
    }
  }
  await writeFile(join(outputDir, 'positions.json'), JSON.stringify(positions, null, 2) + '\n');
  await writeFile(join(outputDir, 'normal-motion.svg'), motionChart(positions));
} finally {
  await browser.close();
}
