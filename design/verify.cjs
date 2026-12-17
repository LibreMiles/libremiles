// Smoke tests for local demos only. No provider account or credentials required.
const assert = require('node:assert/strict');
const { existsSync } = require('node:fs');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

async function verify() {
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('requestfailed', req => {
      if (req.url().startsWith('file:') && !req.failure().errorText.includes('ABORTED')) errors.push(req.url());
    });
    await page.route('https://**/*', route => route.abort());
    const open = file => page.goto(pathToFileURL(join(__dirname,file)).href);
    for (const width of [1440,390]) {
      await page.setViewportSize({width,height:844});
      await open('review.html');
      const picker = page.getByRole('combobox');
      const keys = await picker.locator('option').evaluateAll(options => options.map(x => x.value));
      const links = new Set();
      for (const key of keys) {
        await picker.selectOption(key);
        const urls = await page.evaluate(async () => {
          await Promise.all(Array.from(document.images, img => img.decode()));
          if (document.body.scrollWidth > innerWidth) throw Error('Gallery overflow');
          return Array.from(document.querySelectorAll('main a'), a => a.href);
        });
        assert.equal(urls.length,4);
        for (const url of urls) {
          assert(existsSync(new URL(url)),url);
          links.add(url);
        }
      }
      assert.equal(links.size,4*keys.length);
      await page.locator('[data-surface=mobile]').click();
      for (const mode of ['light','dark']) {
        await page.locator('[data-theme='+mode+']').click();
        assert.equal(await page.locator('main img').count(),keys.length);
      }
      console.log(width+'px gallery passed with '+links.size+' links');
    }
    for (const theme of ['light','dark']) {
      const url = key => 'stitch/'+theme+'-mobile-'+key+'.html';
      const visit = key => open(url(key));
      const follow = async (selector,key) => {
        await page.locator(selector).first().click();
        await page.waitForURL('**/'+url(key));
      };
      await visit('welcome');
      await follow('.action','signin');
      await follow('.google','portfolio');
      await follow('nav [aria-label=Feed]','feed-latest');
      await visit('first-run');
      await follow('[data-screen=manual]','manual');
      await page.fill('[name=program]','Demo');
      await page.fill('[name=balance]','12345');
      await page.click('[type=submit]');
      assert.match(await page.textContent('#manual-status'),/12,345/);
      await visit('install');
      await follow('.action','providers');
      await follow('[role=link]','consent');
      await follow('.action','login');
      await follow('.action','progress');
      await page.waitForURL('**/'+url('success'));
      await follow('.action','accounts');
      await follow('.mark0','enabled');
      await page.click('#sync');
      await page.getByText('Updated just now').waitFor();
      for (const notification of ['expiry','reconnect','saved-offer']) {
        await visit('notification-'+notification);
        await page.click('.lm-notice');
        await page.locator('#notification-preview').waitFor({state:'hidden'});
        await page.locator(notification === 'expiry' ? '.lm-batch-focus .lm-return' : '.lm-destination-head button').first().click();
        await page.locator('.lm-notice').waitFor();
      }
      console.log(theme+' demo flows passed');
    }
    await open('wallet-flows.html');
    await page.click('#theme');
    await page.click('.demo-controls [data-screen=manual]');
    await page.locator('#manual-form').waitFor();
    assert.deepEqual(errors,[]);
  } finally {
    await browser.close();
  }
}
verify().catch(error => { console.error(error); process.exitCode=1; });
