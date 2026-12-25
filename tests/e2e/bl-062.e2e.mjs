import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { setTimeout as pause } from 'node:timers/promises';
import { chromium } from 'playwright-core';

const time = '2026-12-25T00:00:00.000Z';
const fixture = process.env.NEXT_PUBLIC_LIVE_REFUNDS !== 'true';
const row = {
  id: 17, allocationId: 13, amount: 12_000, reason: 'Demo refund request',
  status: 'APPROVED', returnedItems: null,
  targetSource: { kind: 'ORDER_ITEMS', orderId: 3, orderCode: 'QA3', eventSurchargeId: null, roomRentalId: null },
  originalCollection: { transactionId: 15, method: 'CASH', kind: 'COLLECTION', status: 'SUCCEEDED',
    transactionAmount: 12_000, allocationAmount: 12_000, bankReference: null, collectedAt: time },
  balance: { allocationAmount: 12_000, completedRefundAmount: 0, reservedRefundAmount: 12_000, refundableAmount: 0 },
  requestedBy: { id: 1, fullName: 'Demo requester' }, reviewer: { id: 2, fullName: 'Demo reviewer' },
  approvalBasis: 'Demo evidence', approvedAt: time, refundTransactionId: null, createdAt: time, updatedAt: time,
};
const pageOf = (items) => ({ items, pagination: { page: 1, pageSize: 10, totalItems: items.length, totalPages: 1 } });

let browser;
let server;
try {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(port)],
    { stdio: 'ignore', windowsHide: true });
  for (let tries = 0; ; tries++) {
    try { await fetch(origin); break; } catch (error) {
      if (tries >= 80) throw error;
      await pause(150);
    }
  }
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const verify = async (permissions, check, cancellationMode) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await context.addCookies([{ name: 'cafeinn-locale', value: 'en', url: origin }]);
    const calls = [];
    let cancelled = false;
    let cancelPosts = 0;
    let orderReadAvailable = false;
    const order = (id = 30) => ({
      id, code: `QA${id}`, serviceType: 'TAKEAWAY',
      status: cancelPosts && cancellationMode === 'committed' && id === 30 ? 'CANCELLED' : 'OPEN',
      diningTableId: null, roomRentalId: null, createdInShiftId: 1, createdAt: time, updatedAt: time,
      itemsAmount: 0, surchargeAmount: 0, roomCharge: 0, totalAmount: 0, paidAmount: cancelPosts && cancellationMode === 'blocked' ? 100 : 0, refundedAmount: 0,
      dueAmount: 0, surcharges: [], roomCharges: [], items: [],
    });
    let cancellationBody;
    const prep = () => ({
      orderId: 3, code: 'QA3', serviceType: 'TAKEAWAY', status: 'OPEN', location: null,
      pendingUnits: cancelled ? 1 : 2, preparedUnits: 0, oldestPendingAt: time, deadlineAt: null,
    });
    let adjustment = { id: 21, source: 'ROOM_RENTAL', roomRentalId: 31, eventSurchargeId: null,
      orderId: 3, orderCode: 'QA3', status: 'PENDING_APPROVAL', amount: 30_000, collectedAmount: 0,
      reductionAmount: 5_000, reason: 'Room reduction evidence', requestedById: 2, requestedByName: 'Requester',
      reviewerId: null, reviewerName: null, approvalBasis: null, reviewedAt: null, createdAt: time, updatedAt: time };
    await context.route('**/api/v1/**', async (route) => {
      const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
      if (path === '/auth/session') return route.fulfill({ json: {
        id: 1, sessionId: 'd7cba15a-a1ef-4655-8e9d-4b33b118bcff', fullName: 'Demo cashier', roles: ['CASHIER'], permissions,
      } });
      calls.push([path, route.request().method()]);
      if (path === '/orders/30/cancel') {
        assert.deepEqual(route.request().postDataJSON(), { reason: 'Customer changed their mind' });
        cancelPosts++;
        return route.abort();
      }
      if (path === '/orders/30') {
        if (cancelPosts && cancellationMode === 'read-fails' && !orderReadAvailable) {
          return route.fulfill({ status: 503, json: { error: { code: 'HTTP_ERROR' } } });
        }
        return route.fulfill({ json: order() });
      }
      if (path === '/orders/31') return route.fulfill({ json: order(31) });
      if (path === '/public/menu/categories') return route.fulfill({ json: [] });
      if (path === '/public/menu/items') return route.fulfill({ json: pageOf([]) });
      if (path === '/shifts/current') return route.fulfill({ json: { shift: { id: 1, openedAt: time, openingBalance: 0 } } });
      if (path === '/preparation-queue') return route.fulfill({ json: {
        ...pageOf([prep()]), counts: { pending: 1, prepared: 0 }, serverTime: time,
      } });
      if (path === '/preparation-queue/3') return route.fulfill({ json: {
        ...prep(), createdAt: time, serverTime: time, waitThresholdMinutes: 15, items: [{
          id: 4, menuItem: { id: 5, name: 'Demo item' }, quantity: 2, preparedQuantity: 0,
          cancelledQuantity: cancelled ? 1 : 0, remainingQuantity: cancelled ? 1 : 2,
          minQuantity: cancelled ? 1 : 0, unitPrice: 12_000, amount: cancelled ? 12_000 : 24_000,
          status: 'PENDING', notes: null, createdAt: time,
        }],
      } });
      if (path === '/orders/3/items/4/cancellations') {
        const body = route.request().postDataJSON();
        if (!cancelled) { cancelled = true; cancellationBody = body; return route.abort(); }
        assert.deepEqual(body, cancellationBody);
        return route.fulfill({ json: {
          cancellation: { id: 25, orderId: 3, orderItemId: 4, employeeId: 1, quantity: 1, reason: body.reason, createdAt: time },
          item: { id: 4, orderId: 3, menuItemId: 5, quantity: 2, preparedQuantity: 0, cancelledQuantity: 1,
            remainingQuantity: 1, unitPrice: 12_000, lineTotal: 12_000 },
          order: { orderId: 3, status: 'OPEN', itemsAmount: 12_000, surchargeAmount: 0, roomCharge: 0, totalAmount: 12_000,
            paidAmount: 0, refundedAmount: 0, dueAmount: 12_000 }, refundRequests: [], replayed: true,
        } });
      }
      if (path === '/refunds') return route.fulfill({ json: pageOf([row]) });
      if (path === '/refunds/18') return route.fulfill({ json: { ...row, id: 18, status: 'PENDING_APPROVAL', reviewer: null, approvedAt: null, approvalBasis: null } });
      if (path === '/refunds/17') return route.fulfill({ json: row });
      if (path === '/charge-adjustments') return route.fulfill({ json: pageOf([adjustment]) });
      if (path === '/charge-adjustments/21/approve') {
        adjustment = { ...adjustment, status: 'APPROVED', reviewerId: 1, reviewerName: 'Reviewer',
          approvalBasis: route.request().postDataJSON().approvalBasis, reviewedAt: time };
        return route.fulfill({ json: adjustment });
      }
      return route.abort();
    });
    try { await check(await context.newPage(), calls, () => { orderReadAvailable = true; }); } finally { await context.close(); }
  };
  const path = '/portal/sales/refunds';
  if (fixture) {
    await verify(['sales.manage'], async (page, calls) => {
      await page.goto(origin + path);
      await page.getByRole('tab', { name: /requests/i }).waitFor();
      assert.ok(!calls.some(([name]) => name === '/refunds'));
    });
    console.log('PASS fixture refund route and no live refund query');
  } else {
    await verify(['refunds.request'], async (page, calls) => {
      await page.goto(origin + path);
      await page.getByRole('button', { name: '#17' }).click();
      await page.getByText(/Cash execution is disabled/).waitFor();
      if (process.env.BL062_SCREENSHOT_DIRECTORY) await page.screenshot({ path: join(process.env.BL062_SCREENSHOT_DIRECTORY, 'refund-detail.png') });
      assert.ok(calls.some(([name, method]) => name === '/refunds/17' && method === 'GET'));
      assert.ok(!calls.some(([, method]) => method === 'POST'));
      await page.goto(origin + '/portal/sales/payment?order=3&source=fixture');
      await page.waitForURL(origin + path);
      assert.ok(!calls.some(([name]) => name.includes('payment-sources')));
      for (const suffix of ['&request=17', '&request=17&tab=unresolved']) {
        const before = calls.length;
        await page.goto(origin + path + '?source=fixture' + suffix);
        await page.getByRole('alert').filter({ hasText: 'You do not have access to live refunds.' }).waitFor();
        assert.equal(await page.getByRole('button', { name: '#17' }).count(), 0);
        assert.equal(await page.getByRole('dialog').count(), 0);
        assert.deepEqual(calls.slice(before).filter(([name]) => /^\/(refunds|charge-adjustments)(\/|$)/.test(name)), []);
      }
    });
    await verify(['sales.manage'], async (page, calls) => {
      await page.goto(origin + path);
      await page.getByRole('link', { name: 'Fixture workflow' }).click();
      await page.getByRole('tab', { name: /requests/i }).waitFor();
      assert.ok(!calls.some(([name]) => name === '/refunds'));
    });
    await verify(['refunds.approve'], async (page) => {
      await page.goto(origin + '/portal/adjustments?request=17');
      await page.getByText(/Cash execution is disabled/).waitFor();
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: /#21.*QA3/ }).click();
      await page.getByText('Room reduction evidence').waitFor();
      await page.getByLabel('Reason or decision basis').fill('Verified unpaid room charge');
      await page.getByRole('button', { name: 'Approve', exact: true }).click();
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      await page.getByText(/5[,.]000.*Approved/).waitFor();
      await page.goto(origin + '/portal/adjustments?request=18');
      const dialog = page.getByRole('dialog');
      await dialog.getByText('You cannot decide your own request.').waitFor();
      assert.equal(await dialog.getByRole('button', { name: /^(Approve|Reject)$/ }).count(), 0);
    });
    if (process.env.NEXT_PUBLIC_LIVE_PREPARATION === 'true') {
      await verify(['sales.manage', 'refunds.request'], async (page, calls) => {
        await page.goto(origin + '/portal/preparation?order=3');
        await page.getByRole('button', { name: 'Cancel item quantity' }).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel('Reason or decision basis').fill('Wrong item');
        await dialog.getByRole('button', { name: 'Cancel item quantity' }).dblclick();
        await dialog.getByText(/result is unknown/).waitFor();
        assert.equal(calls.filter(([name]) => name.endsWith('/cancellations')).length, 1);
        await dialog.getByRole('button', { name: 'Recover the same operation' }).click();
        await dialog.getByText('Saved.', { exact: true }).waitFor();
        if (process.env.BL062_SCREENSHOT_DIRECTORY) await page.screenshot({ path: join(process.env.BL062_SCREENSHOT_DIRECTORY, 'preparation-cancellation.png') });
        assert.equal(calls.filter(([name]) => name.endsWith('/cancellations')).length, 2);
      });
      console.log('PASS preparation cancellation readback and same-key recovery after response loss');
    }
    if (process.env.NEXT_PUBLIC_LIVE_ORDERS === 'true') {
      for (const mode of ['committed', 'still-open', 'blocked', 'read-fails']) {
        await verify(['sales.manage'], async (page, calls, restoreOrderRead) => {
          const url = origin + '/portal/sales?order=30';
          const openCancel = () => page.getByRole('button', { name: 'Cancel order', exact: true }).click();
          const dialog = page.getByRole('dialog');
          const posts = () => calls.filter(([name, method]) => name === '/orders/30/cancel' && method === 'POST').length;
          await page.goto(url);
          await openCancel();
          await dialog.getByLabel('Reason or decision basis').fill('Customer changed their mind');
          const before = calls.length;
          await dialog.getByRole('button', { name: 'Cancel order', exact: true }).click();
          if (mode === 'committed') {
            await dialog.getByText('Order is cancelled.').waitFor();
            assert.equal(await dialog.getByRole('button', { name: 'Cancel order', exact: true }).count(), 0);
            assert.equal(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('cafeinn.live-order-cancel.')).length), 0);
          } else if (mode === 'still-open') {
            await dialog.getByText(/still open and eligible/).waitFor();
            assert.equal(await dialog.getByRole('button', { name: 'Cancel order', exact: true }).isEnabled(), true);
          } else if (mode === 'blocked') {
            await dialog.getByText('This order has a confirmed collection.').waitFor();
            assert.equal(await dialog.getByRole('button', { name: 'Cancel order', exact: true }).count(), 0);
          } else {
            const check = dialog.getByRole('button', { name: 'Check order status' });
            await check.and(page.locator(':enabled')).waitFor();
            await dialog.getByText(/Cancellation unconfirmed/).waitFor();
            assert.equal(await dialog.getByRole('button', { name: 'Cancel order', exact: true }).count(), 0);
            await page.goto(origin + '/portal/sales?order=31');
            await openCancel();
            await page.getByRole('heading', { name: 'Cancel order #31' }).waitFor();
            await page.goto(url);
            await openCancel();
            await check.and(page.locator(':enabled')).waitFor();
            await dialog.getByText(/Cancellation unconfirmed/).waitFor();
            assert.equal(await dialog.getByRole('button', { name: 'Cancel order', exact: true }).count(), 0);
            restoreOrderRead();
            await check.click();
            await dialog.getByText(/still open and eligible/).waitFor();
          }
          const writesAndReads = calls.slice(before);
          const postIndex = writesAndReads.findIndex(([name, method]) => name === '/orders/30/cancel' && method === 'POST');
          assert.ok(postIndex >= 0 && writesAndReads.slice(postIndex + 1).some(([name, method]) => name === '/orders/30' && method === 'GET'));
          assert.equal(posts(), 1);
        }, mode);
      }
      console.log('PASS whole-order cancellation readback after lost response, eligible reopen and failed-read recovery');
    }
    console.log('PASS live refund list/detail, standalone access, fixture isolation and closed cash gate');
  }
} finally {
  await browser?.close();
  server?.kill();
}
