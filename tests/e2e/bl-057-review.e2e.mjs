import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as pause } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import locale from '../../src/shared/i18n/locales/en/common.json' with { type: 'json' };

// Run after a production build with the default feature flags.
let app;
let browser;
try {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const origin = 'http://127.0.0.1:' + port;
  app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(port)], { stdio: 'ignore', windowsHide: true });
  for (let attempts = 0; ; attempts++) {
    try {
      await fetch(origin);
      break;
    } catch (error) {
      if (attempts === 50) throw error;
    }
    await pause(150);
  }
  browser = await chromium.launch({ channel: process.env.BL057_BROWSER_CHANNEL ?? 'msedge', headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, timezoneId: 'Asia/Ho_Chi_Minh' });
  await context.addCookies([{ name: 'cafeinn-locale', value: 'en', url: origin }]);
  await context.route('**/api/v1/**', route => route.abort());
  await context.route('**/api/v1/auth/session', route => route.fulfill({
    json: { id: 901, fullName: 'Review fixture staff', roles: ['CASHIER'], permissions: ['sales.manage', 'rooms.manage'] },
  }));
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  await page.clock.setFixedTime(new Date('2026-12-22T03:10:00.000Z'));
  const button = (scope, name) => scope.getByRole('button', { name, exact: true });
  const dialog = () => page.getByRole('dialog');
  const schedule = '/portal/study-room-bookings';
  const armDelay = () => page.evaluate(() => {
    window.heldFixtureWrite = false;
    window.holdFixtureWrite = true;
    if (window.delayHookInstalled) return;
    window.delayHookInstalled = true;
    const schedule = window.setTimeout.bind(window);
    window.setTimeout = (callback, delay, ...args) => {
      if (delay !== 250 || !window.holdFixtureWrite) return schedule(callback, delay, ...args);
      window.holdFixtureWrite = false;
      window.heldFixtureWrite = true;
      const timer = schedule(callback, 30_000, ...args);
      window.releaseFixtureWrite = () => {
        window.clearTimeout(timer);
        callback(...args);
      };
      return timer;
    };
  });
  const releaseWrite = () => page.evaluate(() => window.releaseFixtureWrite());
  const waitLoading = async (submit) => {
    await submit.and(page.locator('[data-loading]')).waitFor();
    assert.equal(await submit.isDisabled(), true);
  };
  const fillContact = async () => {
    await dialog().getByLabel(locale.roomBookings.form.name, { exact: false }).fill('Review Guest');
    await dialog().getByLabel(locale.roomBookings.form.phone, { exact: false }).fill('0912345678');
  };
  await page.goto(origin + schedule);
  const currentCell = page.getByRole('button', { name: /^P09, 10:00/ });
  await currentCell.click();
  await page.getByRole('button', { name: /^P09, 10:30/ }).click();
  await button(page, 'Check in').press('Enter');
  await fillContact();
  const walkSubmit = button(dialog(), 'Check in');
  await armDelay();
  await walkSubmit.click();
  await waitLoading(walkSubmit);
  await button(dialog(), 'Close').first().click();
  await button(page, 'Check in').press('Enter');
  await waitLoading(walkSubmit);
  assert.equal(await page.evaluate(() => window.heldFixtureWrite), true);
  await releaseWrite();
  await walkSubmit.and(page.locator('[data-loading]')).waitFor({ state: 'hidden', timeout: 9000 });
  assert.equal(await walkSubmit.isEnabled(), true);
  await button(dialog(), 'Close').first().click();
  console.log('PASS walk-in submit stays busy after reset and clears on settlement');

  const futureCell = page.getByRole('button', { name: /^P11, 13:00/ });
  await futureCell.click();
  await page.getByRole('button', { name: /^P11, 13:30/ }).click();
  await button(page, 'Book for guest').and(page.locator(':enabled')).waitFor();
  await button(page, 'Book for guest').press('Enter');
  await fillContact();
  const staffSubmit = button(dialog(), 'Confirm booking');
  await armDelay();
  await staffSubmit.click();
  await waitLoading(staffSubmit);
  await button(dialog(), 'Close').first().click();
  await button(page, 'Book for guest').and(page.locator(':enabled')).waitFor();
  await button(page, 'Book for guest').press('Enter');
  await waitLoading(staffSubmit);
  assert.equal(await page.evaluate(() => window.heldFixtureWrite), true);
  await releaseWrite();
  await staffSubmit.and(page.locator('[data-loading]')).waitFor({ state: 'hidden', timeout: 9000 });
  await dialog().waitFor({ state: 'hidden' });
  console.log('PASS assisted booking submit stays busy after reset and clears on settlement');

  await page.goto(origin + schedule + '?rental=3');
  const ready = button(dialog(), 'Confirm room ready');
  await ready.waitFor();
  await armDelay();
  await ready.click();
  await waitLoading(ready);
  await button(dialog(), 'Close').first().click();
  await page.getByRole('button', { name: /^Awaiting ready, .+Minh/ }).press('Enter');
  await waitLoading(ready);
  assert.equal(await page.evaluate(() => window.heldFixtureWrite), true);
  await releaseWrite();
  await ready.and(page.locator('[data-loading]')).waitFor({ state: 'hidden', timeout: 9000 });
  assert.equal(await page.getByRole('dialog').count(), 1);
  console.log('PASS BH10 ready stays busy after close and reopen without replaying the dialog callback');

  await page.goto(origin + '/portal/sales?rental=1');
  const back = button(page, 'Back to the rental');
  await back.click();
  await dialog().getByText('Rental details', { exact: true }).waitFor();
  await page.goto(origin + '/portal/sales?rental=1');
  await page.getByRole('button', { name: /^Add .+, .+$/ }).first().click();
  await back.click();
  await dialog().getByText('1 unsent item left', { exact: true }).waitFor();
  await button(dialog(), 'Stay').click();
  await back.click();
  await button(dialog(), 'Discard items and continue').click();
  await dialog().getByText('Rental details', { exact: true }).waitFor();
  console.log('PASS POS Back to rental navigates with an empty draft and prompts for discard otherwise');

  await page.goto(origin + '/portal/sales?rental=1');
  await page.getByRole('button', { name: /^Add .+, .+$/ }).first().click();
  const confirm = button(page, 'Confirm items');
  await armDelay();
  await confirm.click();
  await waitLoading(confirm);
  assert.equal(await back.isDisabled(), true);
  await releaseWrite();
  await back.and(page.locator(':enabled')).waitFor();
  console.log('PASS POS Back to rental is disabled while the draft is being submitted');
} finally {
  await browser?.close();
  app?.kill();
}
