import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { admissionFixture } from './admissions-fixture.mjs';

// Run against a production build compiled with NEXT_PUBLIC_API_BASE_URL=/api/v1.
const artifacts = resolve(process.env.BL053_ARTIFACT_DIR ?? 'test-results/bl-053');
await mkdir(artifacts, { recursive: true });
const probe = createServer().listen(0, '127.0.0.1');
await once(probe, 'listening');
const port = probe.address().port;
await new Promise(done => probe.close(done));
const origin = 'http://127.0.0.1:' + port;
const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', String(port)],
  { stdio: ['ignore','pipe','pipe'], windowsHide: true });
let log = '', browser, context, page, delayedWrite;
server.stdout.on('data', chunk => { log += chunk; });
server.stderr.on('data', chunk => { log += chunk; });
const { state, handle } = admissionFixture();
const errors = [], steps = [];
const mark = label => { assert.deepEqual(errors, []); steps.push(label); console.log('PASS', label); };

try {
  for (let i = 0; i < 150 && !/ready in/i.test(log); i++) {
    assert.equal(server.exitCode, null, log); await delay(100);
  }
  assert.match(log, /ready in/i);
  browser = await chromium.launch({ headless: true, slowMo: 35 });
  context = await browser.newContext({ viewport: { width: 1250, height: 900 }, serviceWorkers: 'block',
    storageState: { cookies: [], origins: [{ origin, localStorage: [{ name: 'cafeinn.staff.login', value: crypto.randomUUID() }] }] },
    recordVideo: { dir: artifacts, size: { width: 1152, height: 830 } } });
  await context.addCookies([{ name: 'cafeinn-locale', value: 'en', url: origin }, { name: 'staff-fixture', value: 'check-in', url: origin }]);
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    try {
      assert.equal(url.origin, origin);
      if (!url.pathname.startsWith('/api/v1/')) { assert.equal(request.method(), 'GET'); return await route.continue(); }
      assert.match(request.headers().cookie ?? '', /staff-fixture=check-in/);
      const response = handle(url, request.method(), request.postDataJSON());
      if (delayedWrite && response.status === 201 && url.pathname.includes('/admissions/')) {
        await delayedWrite.promise;
      }
      return await route.fulfill(response);
    } catch (error) { errors.push(String(error)); await route.abort().catch(() => {}); }
  });
  page = await context.newPage();
  page.setDefaultTimeout(7500);
  page.on('pageerror', error => errors.push(String(error)));
  await page.clock.install({ time: new Date(state.start) });
  const button = (name, root = page) => root.getByRole('button', { name, exact: true });
  const click = (name, root = page) => button(name, root).click();
  const dialog = () => page.getByRole('dialog');
  const seen = value => page.getByText(value, { exact: true }).first().waitFor();
  const change = () => click('Change event');
  const open = async (name = 'Acoustic Friday', denied = false) => {
    const row = page.getByText(name, { exact: true }).locator('../..');
    await click('Open reception', row);
    if (denied) await seen('You do not have event reception access.');
    else await page.getByRole('heading', { name, exact: true }).waitFor();
  };
  const lookup = async (code = state.booking.bookingCode) => {
    await page.getByRole('tab', { name: 'Booking lookup' }).click();
    await page.getByRole('textbox', { name: 'Booking code', exact: true }).fill(code);
    await click('Find booking'); await seen(code);
  };
  const confirm = async count => {
    await dialog().getByLabel('Guests arriving now').fill(String(count));
    await dialog().getByRole('checkbox', { name: /guests are present/ }).check();
    await click('Record check-in', dialog());
    await dialog().waitFor({ state: 'hidden' });
  };
  const booked = async (count, contact, representative) => {
    await click('Check in booked guests');
    if (contact.includes('@')) await dialog().getByLabel('Verify registered contact by').selectOption('EMAIL');
    await dialog().getByLabel('Registered contact supplied by the guest').fill(contact);
    if (representative) await dialog().getByLabel('Representative name (optional)').fill(representative);
    await confirm(count);
  };
  const direct = async (phone, isNew = false) => {
    await click('Admit direct guests');
    await dialog().getByLabel('Contact name').fill('Mai Tran');
    await dialog().getByLabel('Phone number').fill(phone);
    await dialog().getByLabel('Arrival type').selectOption('ALREADY_SEATED');
    if (isNew) await dialog().getByRole('checkbox', { name: /verified these are new/ }).check();
  };
  const retryRead = () => click('Try again');
  const href = origin + '/portal/event-check-in';
  await page.goto(href);
  await open();
  await seen('The event is closed for check-in.');
  assert.ok(await button('Admit direct guests').isDisabled());
  state.reason = null;
  await page.clock.fastForward(300_100);
  await seen('Admission open');
  await lookup();
  await booked(2, '0900000000');
  await seen('The contact does not match this booking.');
  await direct(state.booking.phone);
  assert.equal(await dialog().getByLabel('Table (optional)').count(), 0);
  await confirm(1);
  await seen('This phone has an active hold. Look up the booking first.');
  await click('Check in booked guests');
  await dialog().getByLabel('Guests arriving now').fill('6');
  await dialog().getByRole('checkbox', { name: /guests are present/ }).check();
  assert.ok(await button('Record check-in', dialog()).isDisabled());
  await page.keyboard.press('Escape');
  mark('Opening window, exact lookup, contact mismatch, hold limits and active-hold conflict');

  await direct('0902222444');
  const beforePreflight = state.writes.length;
  const heldSession = Promise.withResolvers(), sessionRequested = Promise.withResolvers();
  await page.route('**/auth/session', async route => {
    sessionRequested.resolve();
    await heldSession.promise;
    await route.fulfill(handle(new URL(route.request().url()), 'GET'));
  }, { times: 1 });
  try {
    await confirm(1); await sessionRequested.promise;
    await page.clock.fastForward(30_100);
    await seen('Could not verify your staff session. Check your account and try again.');
  } finally { heldSession.resolve(); }
  assert.equal(state.writes.length, beforePreflight);
  mark('A stalled session check expires before dispatch');

  state.loseReceipt = true;
  await booked(2, state.booking.email, 'Minh Le');
  await button('Retry the same batch').waitFor();
  assert.equal(state.booking.arrivedGuestCount, 2);
  const original = state.writes.at(-1);
  state.failContext = false;
  for (const status of [401, 403]) {
    state.readDenial = status;
    await page.clock.fastForward(31_000);
    await seen('You do not have event reception access.');
    assert.equal(await button('Retry the same batch').count(), 0);
    await change(); await open('Winter archive'); await change(); await open('Acoustic Friday', true);
    state.readDenial = null;
    await retryRead(); await button('Retry the same batch').waitFor();
  }
  await change(); await open();
  await button('Retry the same batch').waitFor();
  await click('Retry the same batch');
  await seen('Original check-in receipt retrieved');
  assert.deepEqual(state.writes.at(-1), original);
  assert.equal(state.rows[0].checkIns.length, 1);
  await seen('Admission open');
  await lookup(); state.rejectNext = 'BOOKING_ARRIVALS_CHANGED';
  await booked(3, state.booking.phone); await seen('Arrivals changed. Review the updated booking.');
  await booked(3, state.booking.phone);
  await seen('Check-in recorded');
  assert.deepEqual(state.rows[0].checkIns.map(batch => batch.guestCount), [2,3]);
  assert.equal(state.booking.heldGuestCount, 0);
  mark('Lost receipt survives navigation and replays once; two plus three consumes one group hold');

  // Collections are gross successful allocations in the read contract, including after a refund.
  Object.assign(state.rows[0].checkIns[0].surcharge, { collectedAmount: 75000, remainingAmount: 25000, orderId: 17 });
  await click('View attendance', page.getByRole('status').filter({ hasText:'Check-in recorded' }));
  await dialog().getByText(/Minh Le/).waitFor();
  await dialog().getByText(/Order #17/).waitFor();
  const money = amount => new Intl.NumberFormat('en-US',{style:'currency',currency:'VND',maximumFractionDigits:0}).format(amount);
  await dialog().getByText('Charged ' + money(250000) + ' · Collected ' + money(75000) + ' · Due ' + money(175000)).waitFor();
  assert.equal(await button('Add arrivals to this attendance', dialog()).count(), 0);
  await page.keyboard.press('Escape');
  mark('Ordered batch history, representative, employee, partial collection and attendance totals');

  await direct(state.booking.phone); await confirm(1);
  await seen('This phone matches an earlier record. Verify these are new guests before confirming again.');
  await direct(state.booking.phone, true);
  state.price = 0; await confirm(1);
  await seen('The surcharge changed. Review the new price and confirm again.');
  state.permissions.push('tables.manage');
  await page.reload(); await open(); await direct(state.booking.phone, true);
  await dialog().getByLabel('Table (optional)').click();
  await page.getByRole('option', { name: 'A15' }).click();
  assert.ok(await button('Record check-in', dialog()).isDisabled());
  await confirm(2); await seen('Check-in recorded');
  const walkIn = state.rows.find(row => row.bookingCode === null);
  assert.equal(walkIn.checkIns[0].metadata.diningTableId, 15);
  assert.equal(walkIn.checkIns[0].metadata.source, 'ALREADY_SEATED');
  assert.equal(walkIn.checkIns[0].surcharge.amount, 0);
  assert.ok(state.tableReads > 0);
  const viewDirect = async () => {
    const item = page.getByText('Mai Tran', { exact:true }).locator('../../..');
    await click('View attendance', item); await click('Add arrivals to this attendance', dialog());
  };
  await viewDirect(); state.rejectNext = 'EVENT_ATTENDANCE_ARRIVALS_CHANGED'; await confirm(1);
  await seen('Arrivals changed. Review the attendance before adding another batch.');
  await viewDirect(); await confirm(1); await seen('Check-in recorded');
  assert.deepEqual(walkIn.checkIns.map(batch => batch.guestCount), [2,1]);
  assert.equal(state.rows.length, 2);
  mark('New-guest confirmation, changed price, optional area table, free surcharge and later direct batch');

  state.price = 4294967295;
  await page.clock.fastForward(31_000); await seen('Surcharge per guest · ' + money(state.price));
  await direct('0902222333'); await dialog().getByLabel('Guests arriving now').fill('2');
  await seen('The batch surcharge exceeds the supported amount.');
  assert.ok(await button('Record check-in', dialog()).isDisabled()); await page.keyboard.press('Escape');
  state.price = 60000; state.capacity = 9;
  await page.clock.fastForward(31_000); await seen('Surcharge per guest · ' + money(state.price));
  await direct('0902222333'); state.capacity = 8; await confirm(1);
  await seen('Fewer places are available. Review your guest count.');
  state.capacity = 12; await page.clock.fastForward(31_000);
  await direct('0902222333'); await dialog().getByLabel('Table (optional)').click();
  await page.getByRole('option', { name: 'A15' }).click(); state.rejectNext = 'EVENT_ADMISSION_TABLE_OUTSIDE_AREA';
  await confirm(1); await seen('The table is outside the event area.');
  state.denyTable = true;
  await direct('0902222333'); await seen('Table lookup is unavailable for this account. You can continue without a table.');
  state.rejectNext = 'ADMISSION_OPERATION_CONFLICT'; await confirm(1);
  assert.equal(Object.hasOwn(state.writes.at(-1), 'diningTableId'), false);
  state.denyTable = false;
  await seen('This operation conflicts with a previous check-in. Reconcile attendance history before starting a new batch.');
  assert.equal(state.rows.length, 2);
  mark('Surcharge storage limit, last-place capacity conflict, rejected table and conflicting operation');

  await direct('0905555555');
  await dialog().getByLabel('Contact name').fill('Late receipt group');
  delayedWrite = Promise.withResolvers();
  const lateRequest = page.waitForRequest(request => request.url().endsWith('/admissions/walk-ins'));
  await confirm(1); await lateRequest;
  assert.ok(await button('Admit direct guests').isDisabled());
  await change(); await open('Winter archive');
  await page.clock.fastForward(30_100);
  assert.equal(await page.getByText('Check-in recorded', { exact: true }).count(), 0);
  await change(); await open(); await click('Retry the same batch'); await seen('Original check-in receipt retrieved');
  assert.deepEqual(state.writes.at(-1), state.writes.at(-2));
  delayedWrite.resolve(); delayedWrite = undefined;
  await seen('Late receipt group'); await seen('Original check-in receipt retrieved');
  mark('A dispatched timeout recovers the same batch and a late completion leaves its recovered receipt intact');
  await change(); await open('Winter archive');
  await seen('The event is closed for check-in.');
  await page.getByRole('button', { name: /next page/i }).click();
  await seen('Archive guest 10');
  await click('View attendance'); await seen('Surcharge record unavailable.');
  await seen('Batch details unavailable.'); await page.keyboard.press('Escape');
  await page.getByLabel('Booking code, name or phone').fill('Archive guest 2'); await click('Search');
  await seen('Archive guest 2');
  await change(); await open();
  await direct('0902222333');
  const writesBeforeSwitch = state.writes.length;
  state.staffId = 9;
  state.sessionId = crypto.randomUUID();
  await page.evaluate(() => localStorage.setItem('cafeinn.staff.login', crypto.randomUUID()));
  await confirm(1);
  await page.getByRole('heading', { name: 'Select a special event' }).waitFor();
  assert.equal(state.writes.length, writesBeforeSwitch);
  mark('Historical reads, pagination, nullable batch evidence, search and account switch before dispatch');

  await open();
  const expiry = await page.evaluate(() => Date.now() + 5000);
  state.extraBooking = { ...state.booking, bookingId: 43, bookingCode: 'SK-000043', guestCount: 2, arrivedGuestCount: 1,
    heldGuestCount: 1, status: 'PARTIALLY_ARRIVED', holdUntil: new Date(expiry).toISOString() };
  state.rows.unshift({ attendanceId: 90, contactName: 'Earlier arrival', phone: state.booking.phone, bookingCode: 'SK-000043',
    arrivedGuestCount: 1, createdAt: state.opensAt, checkIns: [{ id: 90, guestCount: 1, createdAt: state.opensAt, metadata: null, surcharge: null }] });
  await lookup('SK-000043'); await click('Check in booked guests');
  await dialog().getByLabel('Registered contact supplied by the guest').fill(state.booking.phone);
  await dialog().getByRole('checkbox', { name: /guests are present/ }).check();
  assert.ok(await button('Record check-in', dialog()).isEnabled());
  state.extraBooking.heldGuestCount = 0; await page.clock.fastForward(5100);
  assert.ok(await button('Record check-in', dialog()).isDisabled()); await page.keyboard.press('Escape');
  await page.getByRole('tab', {name:'Attendance history'}).click();
  await seen('Earlier arrival'); assert.equal(state.writes.length, writesBeforeSwitch);
  mark('Hold cutoff disables an open booking form and preserves the earlier arrival');
  state.loseReceipt = true;
  await direct('0908888777'); await confirm(1);
  await button('Retry the same batch').waitFor();
  const writesBeforeNewLogin = state.writes.length;
  state.sessionId = crypto.randomUUID();
  state.failContext = false;
  await click('Retry the same batch');
  await page.getByRole('heading', { name: 'Select a special event' }).waitFor();
  await open(); await seen('Admission open');
  assert.equal(await button('Retry the same batch').count(), 0);
  assert.equal(state.writes.length, writesBeforeNewLogin);
  mark('A replacement login for the same employee cannot see or resend the previous unresolved batch');
  state.reason = 'EVENT_ADMISSION_UPDATING'; await page.clock.fastForward(31_000);
  await seen('Check-in is paused during a schedule update.');
  assert.ok(await button('Admit direct guests').isDisabled());
  state.reason = 'EVENT_ADMISSION_CLOSED'; await page.clock.fastForward(4_800_000);
  await seen('The event is closed for check-in.');
  assert.equal(state.writes.length, writesBeforeNewLogin);
  state.deny = true; await page.clock.fastForward(31_000);
  await seen('You do not have event reception access.');
  assert.equal(await page.getByText('Mai Tran', { exact:true }).count(), 0);
  mark('Disruption, end of admission and permission denial clear private reception data');

  state.deny = false;
  await context.addCookies([{ name:'cafeinn-locale',value:'vi',url:origin }]);
  await page.evaluate(() => localStorage.setItem('mantine-color-scheme-value', 'dark'));
  await page.setViewportSize({ width:390, height:844 }); await page.goto(href);
  await page.getByRole('heading', {name:'Tiếp nhận sự kiện'}).waitFor();
  await button('Mở tiếp nhận').first().click(); await seen('Lịch sử tiếp nhận');
  assert.equal(await page.locator('html').getAttribute('data-mantine-color-scheme'), 'dark');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  mark('Vietnamese mobile reception in dark mode and English desktop keyboard navigation');
  const video = page.video();
  await context.close(); context = undefined;
  await video.saveAs(join(artifacts, 'BL-053-e2e.webm')); await video.delete();
  await writeFile(join(artifacts, 'BL-053-smoke.json'), JSON.stringify({
    passed: true, browser: browser.version(), environment: 'Production Next.js with isolated HTTP fixtures',
    checks: steps, submittedOperations: new Set(state.writes.map(body => body.operationId)).size,
  }, null, 2) + '\n');
} catch (error) {
  console.error(log.slice(-1500), errors, await page?.locator('body').innerText({ timeout: 1000 }).catch(() => ''));
  throw error;
} finally {
  delayedWrite?.resolve();
  await context?.close(); await browser?.close(); server.kill();
}
