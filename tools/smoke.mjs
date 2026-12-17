import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
try {
  const p = await browser.newPage({ viewport: { width: 1400, height: 820 }, acceptDownloads: true });
  const errors = [];
  p.on('pageerror', (e) => {
    errors.push(e);
    console.error(e.message);
  });
  p.setDefaultTimeout(6500);
  const get = (s) => p.locator(s),
    click = (s) => get(s).click(),
    txt = (s) => get(s).textContent();
  const node = (id) => '.node[data-id="' + id + '"]';
  const url = process.env.TEST_URL || pathToFileURL(resolve('index.html')).href;
  const resp = await p.goto(url);
  assert.equal(resp.status(), 200);
  if (process.env.TEST_URL) assert.equal(Buffer.compare(await resp.body(), readFileSync('index.html')), 0);
  await get(node('in')).waitFor();
  assert.equal(await txt('#health'), 'Healthy');
  assert.equal(await get('.node').count(), 6);
  await click('#pause');
  await click('#primaryFault');
  assert.equal(await txt('#health'), 'Outage');
  assert.equal(await txt('.metric:nth-child(2) strong'), '0%');
  await click('#rescue');
  assert.equal(await txt('#health'), 'On backup');
  await click('#primaryFault');
  await click('#promote');
  assert.equal(await txt('#health'), 'Healthy');
  await click('#lag');
  assert.equal(await txt('#health'), 'Slow');
  await click('#lag');
  await click('#spike');
  assert.equal(await txt('#health'), 'Degraded');
  await click('#spike');
  await click('#apiFault');
  assert.equal(await txt('#health'), 'Degraded');
  await click('#apiFault');
  await click('#compare');
  assert.match(await txt('#saved'), /26,342/);
  await get('#manual').selectOption('5');
  await get('#autopause').selectOption('8');
  assert.match(await txt('#saved'), /more failures/);
  await click('#dismiss');
  console.log('Fault controls and policy comparison passed');
  await click('#auto');
  await get('#delay').selectOption('1');
  await click('#primaryFault');
  assert.equal(await txt('#waiting'), 'Auto-failover in 1s');
  await click('#pause');
  await p.waitForFunction(() => document.getElementById('health').textContent === 'On backup');
  await click('#pause');
  await click('#reset');
  await click('#pause');
  await click('#auto');
  await click(node('a'));
  await get('#cap').fill('33');
  await click('#update');
  assert.equal(await txt('#health'), 'Degraded');
  await get('#seek').evaluate((el) => {
    el.value = '83';
    el.dispatchEvent(new Event('input'));
  });
  assert.equal(await txt('#health'), 'Healthy');
  await click('#branch');
  assert.equal(await txt('#running'), 'Paused');
  await click('#add');
  await get('#nodeName').fill('Checkout C');
  await get('#from').selectOption('in');
  await get('#to').selectOption('router');
  await click('#makeNode');
  assert.equal(await get('.node').count(), 7);
  const item = get(node('n1')),
    box = await item.boundingBox();
  await p.mouse.move(box.x + 37, box.y + 23);
  await p.mouse.down();
  await p.mouse.move(box.x + 78, box.y + 48, { steps: 5 });
  await p.mouse.up();
  assert.ok((await item.boundingBox()).x > box.x + 30);
  await click('#share');
  const link = await get('#url').inputValue();
  assert.match(link, /#lab=/);
  const download = async (id) => {
    const dl = p.waitForEvent('download');
    await click(id);
    return readFileSync(await (await dl).path(), 'utf8');
  };
  const json = await download('#json');
  assert.equal(JSON.parse(json).nodes.length, 7);
  assert.equal((await download('#csv')).split('\n').length, 91);
  assert.match(await download('#incident'), /simulation report/);
  await click('#dismiss');
  await click('#scenarios');
  await click('#choose-stream');
  assert.equal(await txt('#project'), 'Media pipeline');
  await click('#scenarios');
  await get('#importFile').setInputFiles({
    name: 'lab.json',
    mimeType: 'application/json',
    buffer: Buffer.from(json),
  });
  await get('#modal').waitFor({ state: 'hidden' });
  assert.equal(await get('.node').count(), 7);
  await click(node('n1'));
  await click('#delete');
  await click('#delete');
  assert.equal(await get('.node').count(), 6);
  await p.goto(url + new URL(link).hash);
  await p.reload();
  assert.equal(await get('.node').count(), 7);
  console.log('Time travel, editor, export, import and share passed');
  await click('#drill');
  await click('#startDrill');
  await click('#promote');
  await click('#nextStage');
  await click(node('a'));
  await get('#cap').fill('1200');
  await click('#update');
  await click('#nextStage');
  await click(node('backup'));
  await get('#cap').fill('2000');
  await click('#update');
  await click('#promote');
  await get('#quit').waitFor();
  assert.equal(await txt('#heading'), 'All incidents resolved');
  await click('#quit');
  assert.equal(await get('.node').count(), 7);
  console.log('All three on-call drills and restoration passed');
  await click('#scenarios');
  await click('#choose-checkout');
  await p.setViewportSize({ width: 390, height: 844 });
  await click('#theme');
  await click('#controls');
  await click('#primaryFault');
  assert.equal(await txt('#health'), 'Outage');
  await click('#controls');
  await click('#promote');
  assert.equal(await txt('#health'), 'On backup');
  for (const [width, height] of [
    [320, 680],
    [390, 844],
    [768, 1024],
    [920, 720],
    [1366, 680],
    [1920, 1080],
  ]) {
    await p.setViewportSize({ width, height });
    await p.waitForTimeout(90);
    const check = await p.evaluate(() => {
      const rect = (e) => e.getBoundingClientRect();
      const area = rect(document.querySelector('#canvas'));
      const outside = Array.from(document.querySelectorAll('.node')).filter((n) => {
        const r = rect(n);
        return (
          r.left < area.left - 1 || r.right > area.right + 1 || r.top < area.top || r.bottom > area.bottom + 1
        );
      });
      return {
        outside: outside.length,
        horizontal: document.documentElement.scrollWidth > window.innerWidth,
      };
    });
    assert.deepEqual(check, { outside: 0, horizontal: false }, width + 'px');
  }
  await click('#scenarios');
  await click('#new');
  assert.equal(await get('.node').count(), 1);
  assert.equal(await get('#compare').isDisabled(), true);
  assert.equal(await get('#rescue').isHidden(), true);
  await click('#scenarios');
  await click('#choose-checkout');
  await p.goto(url + '?view=drill');
  assert.equal(await txt('#heading'), 'On-call drill');
  await p.goto(url + '?view=compare');
  assert.equal(await txt('#heading'), 'Compare recovery');
  assert.equal(errors.length, 0);
  console.log('Mobile and desktop checks passed');
} finally {
  await browser.close();
}
