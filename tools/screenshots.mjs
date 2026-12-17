// Use the actual app and the browser clock so every capture has the same workload.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const frames = process.argv.includes('--frames');
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
try {
  const w = frames ? 1280 : 1440,
    h = frames ? 756 : 858;
  const p = await browser.newPage({ viewport: { width: w, height: h } });
  p.on('pageerror', (err) => {
    throw err;
  });
  const now = new Date('2026-01-01T00:00:00Z');
  await p.clock.install({ time: now });
  await p.clock.pauseAt(new Date(+now + 1500));
  await p.goto(pathToFileURL(resolve('index.html')).href);
  await p.evaluate(() => document.fonts.ready);
  const click = (id) => p.evaluate((id) => document.getElementById(id).click(), id);
  const advance = async (seconds) => {
    for (let i = 0; i < seconds; i++) await p.clock.fastForward(1024);
  };
  const shot = async (name) => {
    await p.waitForTimeout(440);
    await p.screenshot({ path: 'media/' + name + '.png' });
    console.log(name, await p.locator('#timer').textContent(), await p.locator('#health').textContent());
  };
  if (frames) {
    mkdirSync('frames', { recursive: true });
    await click('speed');
    await click('speed');
    for (let i = 0; i < 112; i++) {
      if (i === 10) await click('primaryFault');
      if (i === 36) await click('rescue');
      if (i === 59) {
        await click('primaryFault');
        await click('promote');
      }
      if (i === 73) await click('compare');
      if (i === 97) await p.locator('#autopause').selectOption('2');
      await p.clock.runFor(100);
      await p.screenshot({ path: 'frames/' + String(i).padStart(3, '0') + '.png' });
    }
  } else {
    mkdirSync('media', { recursive: true });
    await advance(12);
    await click('apiFault');
    await advance(10);
    await click('apiFault');
    await advance(14);
    await click('primaryFault');
    await advance(11);
    await shot('outage');
    await click('rescue');
    await advance(9);
    await click('primaryFault');
    await click('promote');
    await advance(5);
    await click('spike');
    await advance(8);
    await click('spike');
    await advance(10);
    await shot('workbench');
    await click('compare');
    await shot('recovery');
    await click('dismiss');
    await click('theme');
    await click('scenarios');
    await click('choose-stream');
    await advance(14);
    await click('auto');
    await click('primaryFault');
    await advance(13);
    await shot('light');
    await p.setViewportSize({ width: 390, height: 844 });
    await p.clock.runFor(150);
    await shot('mobile');
  }
} finally {
  await browser.close();
}
