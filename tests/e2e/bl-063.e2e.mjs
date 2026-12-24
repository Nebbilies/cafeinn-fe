import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as pause } from 'node:timers/promises';
import { chromium } from 'playwright-core';

const enabled = process.argv.includes('--live');
const liveOrders = enabled || process.argv.includes('--live-orders');
const reserve = createServer().listen(0, '127.0.0.1');
await once(reserve, 'listening');
const { port } = reserve.address();
await new Promise(resolve => reserve.close(resolve));
const origin = 'http://127.0.0.1:' + port;
const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--hostname', '127.0.0.1', '--port', String(port)],
  { windowsHide: true, stdio: 'inherit', env: {
    ...process.env, NEXT_PUBLIC_API_BASE_URL: '/api/v1',
    NEXT_PUBLIC_LIVE_SHIFTS: String(enabled), NEXT_PUBLIC_LIVE_ORDERS: String(liveOrders),
    NEXT_PUBLIC_LIVE_PREPARATION: String(liveOrders), NEXT_PUBLIC_LIVE_ROOMS: 'false',
  } });

const now = '2026-12-24T03:00:00Z';
const empty = { count: 0, total: 0 };
const work = {
  orders: [{ id: 80, serviceType: 'TAKEAWAY', status: 'OPEN', remainingPrepUnits: 1,
    totalAmount: 50000, collectedAmount: 0, remainingAmount: 50000, createdAt: now }],
  roomRentals: [{ id: 81, roomId: 3, roomBookingId: null, contactName: null, checkedInAt: now,
    expectedCheckoutAt: now, totalAmount: 50000, collectedAmount: 20000, remainingAmount: 30000 }],
  refundRequests: [], reconciliationTransactions: [], pendingQrTransactions: [],
};
const cash = {
  cashCollections: empty, cashRefunds: empty, bankTransferCollections: empty, bankTransferRefunds: empty,
  cashIn: empty, cashOut: empty, cashReconciliationRequired: empty, movements: [],
};
function shift(id, openingBalance = 0, closed = false) {
  return { id, employeeId: 31, previousShiftId: id > 1 ? id - 1 : null, openedAt: now,
    closedAt: closed ? now : null, openingCashAdjustment: 0, countedCash: closed ? openingBalance : null, openingBalance };
}
const revision = n => String(n).repeat(64);
let current = null;
let previous = null;
let version = 1;
let acceptedId = 0;
let failClose = false;
let changeCloseRevision = false;
let loseClose = false;
let loseOpen = false;
let raceOpen = false;
let drawerMode = null;
let allowed = true;
let snapshotMode = 'matching';
let movements = new Map();
const calls = [];
const drop = new Set();
let browser;
try {
  for (let tries = 0; ; tries++) {
    try { await fetch(origin + '/portal/shifts'); break; }
    catch (error) { if (tries >= 120 || server.exitCode !== null) throw error; await pause(250); }
  }
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addCookies([{ name: 'cafeinn-locale', value: 'en', url: origin }]);
  const currentDto = () => ({ shift: current, revision: revision(version), expectedCash: current.openingBalance + version - 1,
    cash, pendingHandover: work });
  const preview = () => ({
    revision: current ? null : revision(version), shiftOpen: !!current, currentShift: current,
    previousClosedShift: previous?.shift ?? null, previousCountedCash: previous?.countedCash ?? 0,
    previousReconciliation: snapshotMode === 'missing' ? null : snapshotMode === 'different' && previous
      ? { ...previous, shift: { ...previous.shift, id: 44 } } : previous, pendingHandover: work, preservedHandover: previous?.handover ?? null,
    acceptedHandover: current ? { sourceShiftId: previous?.shift.id ?? null, receivingShiftId: acceptedId, work } : null,
  });
  await context.route('**/api/v1/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace('/api/v1', '');
    if (path === '/auth/session') {
      return route.fulfill({ json: { id: 99, sessionId: '68e8905f-768c-4f09-bbc0-4be44bd0d6ca', fullName: 'Current viewer', roles: ['CASHIER'], permissions: allowed ? ['sales.manage'] : [] } });
    }
    const body = req.postDataJSON();
    calls.push({ path, body, method: req.method() });
    const error = (code, details, status = 409) => route.fulfill({ status, json: { error: { code, details } } });
    if (path === '/shifts/current') return current ? route.fulfill({ json: currentDto() }) : error('SHIFT_NOT_OPEN');
    if (path === '/shifts/handover-preview') return route.fulfill({ json: preview() });
    if (path === '/shifts/open') {
      if (raceOpen) { raceOpen = false; current = shift(2); return error('SHIFT_ALREADY_OPEN'); }
      if (current) return error('SHIFT_ALREADY_OPEN');
      assert.deepEqual(Object.keys(body).sort(), ['openingCashAdjustment', 'revision']);
      current = shift((previous?.shift.id ?? 0) + 1, (previous?.countedCash ?? 0) + body.openingCashAdjustment);
      if (loseOpen) { loseOpen = false; return route.abort(); }
      return route.fulfill({ status: 201, json: current });
    }
    if (/^\/shifts\/\d+\/close$/.test(path)) {
      assert.equal(Number(path.split('/')[2]), current.id);
      if (changeCloseRevision) { changeCloseRevision = false; version = 3; }
      if (body.revision !== revision(version)) return error('SHIFT_PREVIEW_CHANGED', { operation: 'CLOSE', preview: currentDto() });
      if (failClose) { failClose = false; return error('SHIFT_WRITE_CONFLICT'); }
      const expected = currentDto().expectedCash;
      const result = { shift: { ...current, closedAt: now, countedCash: body.countedCash }, countedCash: body.countedCash,
        expectedCash: expected, difference: body.countedCash - expected, explanation: body.explanation ?? null, handover: work };
      previous = { ...result, employee: { id: 31, fullName: 'Opening cashier' }, closedByEmployeeId: 32,
        closedByEmployee: { id: 32, fullName: 'Closing cashier' }, cash };
      current = null;
      if (loseClose) { loseClose = false; return route.abort(); }
      return route.fulfill({ json: result });
    }
    if (path === '/shifts/current/cash-movements') {
      const existing = movements.get(body.requestId);
      if (existing) { assert.deepEqual(body, existing.input); return route.fulfill({ json: existing.result }); }
      if (!current) return error('SHIFT_NOT_OPEN');
      if (body.shiftId !== current.id) return error('SHIFT_TARGET_CHANGED');
      const result = { ...body, id: movements.size + 1, employeeId: 99, createdAt: now };
      if (drawerMode !== 'uncommitted') movements.set(body.requestId, { input: body, result });
      if (drawerMode) { drop.add(body.requestId); return route.abort(); }
      return route.fulfill({ json: result });
    }
    return route.abort();
  });

  if (!enabled) await context.addInitScript(() => sessionStorage.setItem('cafeinn.fixture.shift', 'none'));
  const page = await context.newPage();
  await page.goto(origin + '/portal/sales');
  const shiftLink = page.getByRole('link', { name: 'Open shift', exact: true });
  async function followShiftLink() {
    await shiftLink.waitFor();
    const target = new URL(await shiftLink.getAttribute('href'), origin);
    assert.equal(target.pathname, '/portal/shifts');
    assert.equal(target.searchParams.get('source'), enabled ? 'live' : 'fixture');
    assert.equal(target.searchParams.get('returnTo'), enabled ? '/portal/sales' : null);
    await shiftLink.click();
    await page.waitForURL(/[/]portal[/]shifts[?]source=/);
  }
  if (!enabled && liveOrders) {
    await page.getByText('Shifts are opened on the system (connected in BL-063).', { exact: true }).waitFor();
    assert.equal(await shiftLink.count(), 0);
    assert.ok(calls.some(call => call.path === '/shifts/current' && call.method === 'GET'));
    assert.ok(calls.every(call => !call.path.startsWith('/shifts') || call.method === 'GET'));
    console.log('PASS management flag off with live POS: backend shift read, no fixture link or shift write');
  } else if (!enabled) {
    await followShiftLink();
    await page.getByRole('button', { name: 'Open shift', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Open shift', exact: true }).click();
    await page.getByRole('button', { name: 'Confirm and open' }).click();
    await page.getByLabel('Counted cash (VND)').fill('0');
    const reviewed = page.getByRole('checkbox', { name: 'I reviewed the handover' });
    if (await reviewed.count()) await reviewed.check();
    await page.getByRole('button', { name: 'Confirm and close' }).click();
    await page.getByRole('heading', { name: 'Closed shift' }).waitFor();
    assert.equal(calls.length, 0);
    console.log('PASS flag off: fixture open, close and saved result without backend shift requests');
  } else {
    await followShiftLink();
    const button = name => page.getByRole('button', { name, exact: true });
    const count = () => page.getByLabel('Counted cash');
    const fact = label => page.locator('dl > div:visible').filter({ has: page.locator('dt').getByText(label, { exact: true }) }).first();
    const summary = name => page.locator('summary:visible').filter({ hasText: name }).first();
    async function checkHandover(orderLabel, rentalLabel, collectedLabel, dueLabel, prepLabel) {
      await summary(orderLabel).click();
      const order = page.getByRole('listitem').filter({ has: page.getByText('#80', { exact: true }) }).first();
      await order.getByText(prepLabel, { exact: true }).waitFor();
      await order.getByText(collectedLabel, { exact: true }).waitFor();
      await summary(rentalLabel).click();
      const rental = page.getByRole('listitem').filter({ has: page.getByText('#81', { exact: true }) }).first();
      await rental.getByText(dueLabel, { exact: true }).waitFor();
    }
    await button('Open shift').waitFor();
    const openPosts = () => calls.filter(call => call.method === 'POST' && call.path === '/shifts/open');
    const topUp = page.getByLabel('Opening cash adjustment');
    await topUp.fill('25');
    assert.match(await fact('Opening balance').innerText(), /25/);
    version = 2;
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    await page.getByText('Handover data changed. Review the updated handover before opening.').waitFor();
    assert.equal(await topUp.inputValue(), '25');
    assert.equal(await button('Open shift').isDisabled(), true);
    assert.equal(openPosts().length, 0);
    await button('Confirm updated handover').click();
    await context.setOffline(true);
    await button('Open shift').click();
    await page.getByText('You are offline. Reconnect and confirm the action again.').waitFor();
    await context.setOffline(false);
    assert.equal(openPosts().length, 0);
    loseOpen = true;
    await button('Open shift').click();
    await page.getByText('The backend reports an open shift.').waitFor();
    assert.equal(await page.getByRole('link', { name: 'Back to sales' }).getAttribute('href'), '/portal/sales');
    assert.equal(openPosts().length, 1);
    assert.deepEqual(openPosts()[0].body, { revision: revision(2), openingCashAdjustment: 25 });
    assert.equal(await page.getByText('Accepted handover', { exact: true }).count(), 0);
    acceptedId = 1;
    await page.reload();
    await page.getByText('Accepted handover', { exact: true }).waitFor();

    const closePosts = () => calls.filter(call => call.method === 'POST' && call.path.endsWith('/close'));
    const drawerPosts = () => calls.filter(call => call.method === 'POST' && call.path.endsWith('/cash-movements'));
    await count().fill('26');
    await page.getByRole('checkbox', { name: 'I reviewed the handover' }).check();
    await context.setOffline(true);
    await button('Close shift').click();
    await page.getByText('You are offline. Reconnect and confirm the action again.').waitFor();
    await context.setOffline(false);
    assert.equal(closePosts().length, 0);
    changeCloseRevision = true;
    await button('Close shift').click();
    await button('Confirm updated close').waitFor();
    assert.equal(await count().inputValue(), '26');
    assert.equal(await button('Confirm updated close').isDisabled(), true);
    assert.match(await fact('Difference').innerText(), /−[^\d]*1\b/);
    assert.equal(await page.getByLabel('Explanation').getAttribute('required'), '');
    await page.getByLabel('Explanation').fill('Confirmed count');
    await page.getByRole('checkbox', { name: 'I reviewed the handover' }).check();
    failClose = true;
    await button('Confirm updated close').click();
    await page.getByText('The shift operation was rejected. Review the updated data.').waitFor();
    assert.equal(await page.getByLabel('Explanation').inputValue(), 'Confirmed count');
    loseClose = true;
    await button('Confirm updated close').click();
    await page.getByRole('heading', { name: 'Closed shift #1' }).waitFor();

    current = shift(2);
    const closePostCount = () => calls.filter(call => call.method === 'POST' && call.path.endsWith('/close')).length;
    const postsBeforeReload = closePostCount();
    for (const mode of ['matching', 'different', 'missing']) {
      snapshotMode = mode;
      await page.reload();
      await page.getByRole('heading', { name: 'Close shift #2' }).waitFor();
      if (mode === 'matching') {
        await summary('Closed shift #1').click();
        assert.match(await fact('Shift keeper').innerText(), /Opening cashier/);
        assert.match(await fact('Closed by').innerText(), /Closing cashier/);
        await fact('Cash collections').waitFor();
        await fact('Bank collections').waitFor();
      } else {
        await page.getByText('The closing result for shift #1 is unverified.', { exact: true }).waitFor();
        assert.equal(await page.getByRole('heading', { name: /^Closed shift #/ }).count(), 0);
      }
      assert.equal(closePostCount(), postsBeforeReload);
    }
    snapshotMode = 'matching';
    previous.closedByEmployee = null;
    await page.reload();
    await summary('Closed shift #1').click();
    assert.match(await fact('Closed by').innerText(), /#32/);
    previous.closedByEmployeeId = null;
    await page.reload();
    await summary('Closed shift #1').click();
    assert.match(await fact('Closed by').innerText(), /Unknown/);
    current = null;
    await page.reload();
    await topUp.fill('75');
    previous = { ...previous, shift: { ...previous.shift, id: 6 } };
    version = 4;
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    await page.waitForFunction(() => [...document.querySelectorAll('input')].some(input => input.value === '0'));
    assert.equal(await topUp.inputValue(), '0');
    await topUp.fill('45');
    await button('Open shift').click();
    await page.getByText('Shift opened.', { exact: true }).waitFor();
    assert.deepEqual(openPosts().at(-1).body, { revision: revision(4), openingCashAdjustment: 45 });
    await page.getByRole('heading', { name: 'Close shift #7' }).waitFor();
    current = null;
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    await topUp.waitFor();
    assert.equal(await topUp.inputValue(), '0');

    raceOpen = true;
    await button('Open shift').click();
    await page.getByText('The backend reports an open shift.').waitFor();
    assert.deepEqual(openPosts().at(-1).body, { revision: revision(4), openingCashAdjustment: 0 });
    await page.getByRole('heading', { name: 'Close shift #2' }).waitFor();

    for (const [mode, next, result] of [
      ['committed', shift(3), 'Movement confirmed.'],
      ['uncommitted', shift(4), 'The movement was rejected.'],
      ['uncommitted', null, 'The movement was rejected.'],
    ]) {
      const old = current.id;
      drawerMode = mode;
      await page.getByLabel('Amount').fill('2000');
      await page.getByLabel('Reason').fill('QA cash');
      await button('Record movement').click();
      await button('Verify movement for shift #' + old).waitFor();
      current = next;
      drawerMode = null;
      await page.reload();
      await page.getByText('QA cash', { exact: true }).waitFor();
      await button('Verify movement for shift #' + old).click();
      await page.getByText(result, { exact: true }).waitFor();
    }
    assert.equal(movements.size, 1);
    for (const id of drop) {
      const requests = calls.filter(call => call.body?.requestId === id);
      assert.equal(requests.length, 2);
      assert.deepEqual(requests[0].body, requests[1].body);
    }
    current = shift(5);
    await page.reload();
    const beforeOfflineDrawer = drawerPosts().length;
    await page.getByLabel('Amount', { exact: false }).fill('1500');
    await page.getByLabel('Reason', { exact: false }).fill('Offline cash');
    await context.setOffline(true);
    await button('Record movement').click();
    await page.getByText('You are offline. Reconnect and confirm the action again.').waitFor();
    const retainedDrawer = await page.evaluate(() => JSON.parse(sessionStorage.getItem('cafeinn:drawer-attempt:99')).input);
    await context.setOffline(false);
    assert.equal(drawerPosts().length, beforeOfflineDrawer);
    await button('Verify movement for shift #5').click();
    await page.getByText('Movement confirmed.', { exact: true }).waitFor();
    assert.equal(drawerPosts().length, beforeOfflineDrawer + 1);
    assert.deepEqual(drawerPosts().at(-1).body, retainedDrawer);
    await count().fill(String(version - 1));
    await page.getByRole('checkbox', { name: 'I reviewed the handover' }).check();
    await button('Close shift').click();
    await page.getByRole('heading', { name: 'Closed shift #5' }).waitFor();
    await checkHandover('Orders', 'Rentals', 'Received', 'Due', 'Items to prepare');
    await context.addCookies([{ name: 'cafeinn-locale', value: 'vi', url: origin }]);
    await page.reload();
    await page.getByRole('button', { name: 'Mở ca', exact: true }).waitFor();
    await page.getByLabel('Tiền bổ sung đầu ca').waitFor();
    await summary('Ca đã chốt #5').click();
    await checkHandover('Đơn hàng', 'Lượt thuê', 'Đã nhận', 'Phải thu', 'Món còn chế biến');
    assert.match(await fact('Người giữ ca').innerText(), /Opening cashier/);
    allowed = false;
    await page.reload();
    await page.getByRole('button', { name: 'Mở ca', exact: true }).waitFor({ state: 'hidden' });
    console.log('PASS flag on: open/readback, receiving ID, concurrent-open conflict, stale close draft, close conflict/lost reply, drawer recovery after shift change, no offline POST, vi/en handover text and access');
  }
} finally {
  await browser?.close();
  const exited = server.exitCode === null ? once(server, 'exit') : Promise.resolve();
  server.kill();
  await exited;
}
