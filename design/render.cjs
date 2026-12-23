// Render the gallery inputs using the same viewport as the mobile designs.
const { chromium } = require('playwright');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

async function render() {
  const source = join(__dirname, 'stitch');
  const index = readFileSync(join(__dirname, 'screens.js'), 'utf8');
  const screens = JSON.parse(index.slice(index.indexOf(' = ') + 3).trim().replace(/;$/, ''));
  // Native screenshots come from the app. Never overwrite them with a browser render.
  const captures = new Set(screens.filter(view => view.source === 'ios-guest-capture')
    .flatMap(({key}) => ['light','dark'].map(theme => `${theme}-mobile-${key}.html`)));
  const files = readdirSync(source).filter(f => f.endsWith('.html') && !captures.has(f));
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' });
  try {
    const context = await browser.newContext({ viewport:{width:390,height:844} });
    await Promise.all(Array.from({length:4}, async () => {
      const page = await context.newPage();
      // The progress state must remain visible while a screenshot is captured.
      await page.route('**/demo.js', route => route.fulfill({contentType:'text/javascript',body:''}));
      while (files.length) {
        const file = files.shift();
        await page.goto(pathToFileURL(join(source,file)).href);
        await page.evaluate(async () => {
          await document.fonts.ready;
          await Promise.all(Array.from(document.images, img => img.decode()));
          if (document.body.scrollWidth > innerWidth) throw Error('Horizontal overflow in ' + location.pathname);
        });
        if (!page.url().endsWith(file)) throw Error('Unexpected redirect from ' + file);
        await page.screenshot({ path:join(__dirname,'screenshots',file.replace('.html','.png')) });
      }
    }));

    const overview = await browser.newPage({viewport:{width:1692,height:954}});
    const samples = [
      ['light-mobile-signin','Sign in'],
      ['dark-mobile-portfolio','Wallet'],
      ['light-mobile-accounts','Accounts'],
      ['dark-mobile-notification-expiry','Expiry reminder']
    ];
    await overview.goto(pathToFileURL(join(__dirname,'review.html')).href);
    await overview.setContent(`<style>
      body { margin:30px; display:flex; gap:24px; background:#eaf1f4; color:#112b40; font:600 20px system-ui }
      img { display:block; width:390px; margin-top:15px; border-radius:24px; box-shadow:0 7px 18px #09284212 }
    </style>` + samples.map(([file,label]) =>
      `<section>${label}<img alt="${label}" src="screenshots/${file}.png"></section>`).join(''));
    await overview.evaluate(() => Promise.all(Array.from(document.images, img => img.decode())));
    await overview.screenshot({path:join(__dirname,'screenshots','overview.png')});
  } finally {
    await browser.close();
  }
}
render().catch(error => { console.error(error); process.exitCode=1; });
