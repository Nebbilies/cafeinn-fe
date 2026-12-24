import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as pause } from 'node:timers/promises';
import { chromium } from 'playwright-core';

// Run against a production build with the default flags.
let server;
let browser;
try {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const origin = 'http://127.0.0.1:' + port;
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(port)],
    { stdio: 'ignore', windowsHide: true });
  for (let tries = 0; ; tries++) {
    try { await fetch(origin); break; } catch (error) {
      if (tries >= 80) throw error;
      await pause(150);
    }
  }
  browser = await chromium.launch({ channel: process.env.BL060_BROWSER_CHANNEL ?? 'msedge', headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addCookies([{ name: 'cafeinn-locale', value: 'en', url: origin }]);
  const requestedPayments = [];
  await context.route('**/api/v1/**', (route) => {
    if (route.request().url().endsWith('/auth/session')) {
      return route.fulfill({ json: { id: 99, fullName: 'Payment QA', roles: ['CASHIER'], permissions: ['sales.manage'] } });
    }
    requestedPayments.push(route.request().url());
    return route.abort();
  });
  const page = await context.newPage();
  for (const slug of ['payment', 'live-payment']) {
    await page.goto(origin + `/portal/sales/${slug}?order=3&from=pos&source=live`);
    await page.getByRole('link', { name: 'Back to order entry' }).waitFor();
    assert.equal(await page.getByRole('region', { name: /bank simulation/i }).count(), 0);
  }
  await page.goto(origin + '/portal/sales/payment?order=3&source=fixture');
  await page.getByRole('region', { name: /bank simulation/i }).waitFor();
  assert.deepEqual(requestedPayments, []);
  console.log('PASS flags off: both live link formats refuse a colliding fixture ID; fixture entry still works');
} finally {
  await browser?.close();
  server?.kill();
}
