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
    let rejectIdentity = false;
    let orderReadAvailable = false;
    const order = (id = 30) => ({
      id, code: `QA${id}`, serviceType: cancellationMode === 'next-order' ? 'DINE_IN' : 'TAKEAWAY',
      status: cancelPosts && id === 30
        ? cancellationMode === 'committed' ? 'CANCELLED' : cancellationMode === 'next-order' ? 'PAID' : 'OPEN' : 'OPEN',
      diningTableId: cancellationMode === 'next-order' ? 5 : null, roomRentalId: null, createdInShiftId: 1, createdAt: time, updatedAt: time,
      itemsAmount: 0, surchargeAmount: 0, roomCharge: 0, totalAmount: 0, paidAmount: cancelPosts && cancellationMode === 'blocked' ? 100 : 0, refundedAmount: 0,
      dueAmount: 0, surcharges: [], roomCharges: [], items: [],
    });
    let cancellationBody;
    let deferPreparation = false;
    let releasePreparation;
    const preparationGate = new Promise((resolve) => { releasePreparation = resolve; });
    let staged = false;
    let executionBody;
    const bankRow = (id, linked, returnedItems = [{ orderItemId: 4, quantity: 1 }]) => ({
      ...row, id, returnedItems, refundTransactionId: linked,
      originalCollection: { ...row.originalCollection, method: 'BANK_TRANSFER' },
    });
    const bankResult = (request, status, replayed = false) => ({
      ...request, status: status === 'SUCCEEDED' ? 'COMPLETED' : 'APPROVED', replayed,
      refundTransaction: { id: request.refundTransactionId, receivedInShiftId: 3, kind: 'REFUND',
        method: 'BANK_TRANSFER', amount: request.amount, status, cashTendered: null,
        bankReference: status === 'SUCCEEDED' ? 'DEMO-REF' : null, transferContent: null,
        targetOrderId: 3, reconciliationNote: null, createdAt: time, updatedAt: time },
    });
    let reconciled = false;
    const prep = () => ({
      orderId: 3, code: 'QA3', serviceType: 'TAKEAWAY', status: 'OPEN', location: null,
      pendingUnits: cancelled ? 0 : 1, preparedUnits: 0, oldestPendingAt: time, deadlineAt: null,
    });
    let adjustment = { id: 21, source: 'ROOM_RENTAL', roomRentalId: 31, eventSurchargeId: null,
      orderId: 3, orderCode: 'QA3', status: 'PENDING_APPROVAL', amount: 30_000, collectedAmount: 0,
      reductionAmount: 5_000, reason: 'Room reduction evidence', requestedById: 2, requestedByName: 'Requester',
      reviewerId: null, reviewerName: null, approvalBasis: null, reviewedAt: null, createdAt: time, updatedAt: time };
    await context.route('**/api/v1/**', async (route) => {
      const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
      if (path === '/auth/session' && rejectIdentity) {
        rejectIdentity = false;
        return route.fulfill({ status: 503, json: { error: { code: 'HTTP_ERROR' } } });
      }
      if (path === '/auth/session') return route.fulfill({ json: {
        id: 1, ...(cancellationMode === 'no-session-id' ? {} : { sessionId: 'd7cba15a-a1ef-4655-8e9d-4b33b118bcff' }), fullName: 'Demo cashier', roles: ['CASHIER'], permissions,
      } });
      calls.push([path, route.request().method()]);
      if (path === '/orders/open') return route.fulfill({ json: { order: order(cancelPosts ? 31 : 30) } });
      if (path === '/orders/31/cancel') {
        return route.fulfill({ json: { orderId: 31, status: 'CANCELLED', reason: 'Cancel current order', cancelledAt: time } });
      }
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
      if (path === '/preparation-queue/3') {
        if (deferPreparation) await preparationGate;
        return route.fulfill({ json: {
        ...prep(), createdAt: time, serverTime: time, waitThresholdMinutes: 15, items: [{
          id: 4, menuItem: { id: 5, name: 'Demo item' }, quantity: 1, preparedQuantity: 0,
          cancelledQuantity: cancelled ? 1 : 0, remainingQuantity: cancelled ? 0 : 1,
          minQuantity: cancelled ? 1 : 0, unitPrice: 12_000, amount: cancelled ? 0 : 12_000,
          status: cancelled ? 'CANCELLED' : 'PENDING', notes: null, createdAt: time,
        }],
        } });
      }
      if (path === '/orders/3/items/4/cancellations') {
        const body = route.request().postDataJSON();
        if (cancellationMode === 'cross-tab-form') {
          assert.deepEqual(body, { quantity: 3, reason: 'Other tab changed the pending attempt', requestKey: '20cba15a-a1ef-4655-8e9d-4b33b118bcff' });
          return route.fulfill({ status: 503, json: { error: { code: 'HTTP_ERROR' } } });
        }
        if (!cancelled) {
          assert.equal(body.reason, 'Corrected reason');
          cancelled = true;
          cancellationBody = body;
          return route.abort();
        }
        assert.deepEqual(body, cancellationBody);
        deferPreparation = true;
        return route.fulfill({ json: {
          cancellation: { id: 25, orderId: 3, orderItemId: 4, employeeId: 1, quantity: 1, reason: body.reason, createdAt: time },
          item: { id: 4, orderId: 3, menuItemId: 5, quantity: 1, preparedQuantity: 0, cancelledQuantity: 1,
            remainingQuantity: 0, unitPrice: 12_000, lineTotal: 0 },
          order: { orderId: 3, status: 'OPEN', itemsAmount: 12_000, surchargeAmount: 0, roomCharge: 0, totalAmount: 12_000,
            paidAmount: 0, refundedAmount: 0, dueAmount: 12_000 }, refundRequests: [], replayed: true,
        } });
      }
      if (path === '/refunds') return route.fulfill({ json: pageOf([row]) });
      if (path === '/refunds/18') return route.fulfill({ json: { ...row, id: 18, status: 'PENDING_APPROVAL', reviewer: null, approvedAt: null, approvalBasis: null } });
      if (path === '/refunds/19') return route.fulfill({ json: reconciled
        ? { ...bankRow(19, 29), status: 'COMPLETED' } : bankRow(19, 29) });
      if (path === '/refunds/20') return route.fulfill({ json: bankRow(20, null) });
      if (path === '/refunds/22') return route.fulfill({ json: bankRow(22, staged ? 32 : null, null) });
      if (path === '/refunds/19/reconcile') {
        assert.deepEqual(route.request().postDataJSON(), { outcome: 'SUCCEEDED', bankReference: 'DEMO-REF' });
        reconciled = true;
        return route.fulfill({ json: bankResult(bankRow(19, 29), 'SUCCEEDED') });
      }
      if (path === '/refunds/22/execute') {
        const body = route.request().postDataJSON();
        if (!staged) { staged = true; executionBody = body; return route.abort(); }
        assert.deepEqual(body, executionBody);
        return route.fulfill({ json: bankResult(bankRow(22, 32, null), 'PENDING', true) });
      }
      if (path === '/refunds/17') return route.fulfill({ json: row });
      if (path === '/charge-adjustments') return route.fulfill({ json: pageOf([adjustment]) });
      if (path === '/charge-adjustments/21' && route.request().method() === 'GET') return route.fulfill({ json: adjustment });
      if (path === '/charge-adjustments/21/approve') {
        adjustment = { ...adjustment, status: 'APPROVED', reviewerId: 1, reviewerName: 'Reviewer',
          approvalBasis: route.request().postDataJSON().approvalBasis, reviewedAt: time };
        return route.fulfill({ json: adjustment });
      }
      return route.abort();
    });
    try { await check(await context.newPage(), calls, () => { orderReadAvailable = true; }, () => { rejectIdentity = true; }); } finally { releasePreparation(); await context.close(); }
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
    await verify(['refunds.approve'], async (page, calls) => {
      await page.goto(origin + '/portal/adjustments?request=17');
      await page.getByText(/Cash execution is disabled/).waitFor();
      await page.keyboard.press('Escape');
      await page.getByRole('row').filter({ hasText: 'QA3' }).getByRole('button', { name: '#21', exact: true }).click();
      const adjustmentDialog = page.getByRole('dialog');
      await adjustmentDialog.getByText('Room reduction evidence').waitFor();
      await adjustmentDialog.getByLabel('Reason or decision basis').fill('Verified unpaid room charge');
      await adjustmentDialog.getByRole('button', { name: 'Approve', exact: true }).click();
      await adjustmentDialog.getByText('Approved', { exact: true }).waitFor();
      assert.ok(calls.some(([name, method]) => name === '/charge-adjustments/21' && method === 'GET'));
      assert.ok(calls.some(([name, method]) => name === '/charge-adjustments/21/approve' && method === 'POST'));
      await page.keyboard.press('Escape');
      await adjustmentDialog.waitFor({ state: 'hidden' });
      await page.goto(origin + '/portal/adjustments?request=18');
      const dialog = page.getByRole('dialog');
      await dialog.getByText('You cannot decide your own request.').waitFor();
      assert.equal(await dialog.getByRole('button', { name: /^(Approve|Reject)$/ }).count(), 0);
      await page.goto(origin + '/portal/adjustments?request=19');
      await dialog.getByLabel('I verified the ledger and external payout evidence').check();
      await dialog.getByLabel('Verified bank reference').fill('DEMO-REF');
      const [reconcile] = await Promise.all([
        page.waitForResponse((response) => response.request().method() === 'POST'
          && new URL(response.url()).pathname === '/api/v1/refunds/19/reconcile'),
        dialog.getByRole('button', { name: 'Record verified success' }).click(),
      ]);
      assert.equal(reconcile.status(), 200);
      await dialog.locator('.mantine-Badge-label').filter({ hasText: /^Refunded$/ }).waitFor();
      assert.ok(calls.some(([name, method]) => name === '/refunds/19/reconcile' && method === 'POST'));
      assert.ok(!calls.some(([name]) => name.endsWith('/execute')));
    });
    await verify(['refunds.request'], async (page, calls) => {
      const dialog = page.getByRole('dialog');
      await page.goto(origin + path + '?request=20');
      await dialog.getByText(/Preparation evidence is missing/).waitFor();
      assert.equal(await dialog.getByRole('button', { name: 'Record pending transfer' }).count(), 0);
      await page.goto(origin + path + '?request=22');
      await dialog.getByLabel('I verified the ledger and external payout evidence').check();
      await dialog.getByRole('button', { name: 'Record pending transfer' }).click();
      await dialog.getByText(/Pending verification\. Read the saved result/).waitFor();
      await page.reload();
      const recover = dialog.getByRole('button', { name: 'Recover the same operation' });
      await recover.waitFor();
      assert.equal(calls.filter(([name]) => name.endsWith('/execute')).length, 1);
      await recover.click();
      await dialog.getByText(/Ledger record only.*#3$/).waitFor();
      assert.equal(calls.filter(([name]) => name.endsWith('/execute')).length, 2);
    });
    await verify(['refunds.request'], async (page, calls) => {
      await page.goto(origin + path + '?request=22');
      for (let visit = 0; visit < 2; visit++) {
        const dialog = page.getByRole('dialog');
        await dialog.getByText(/establish a recoverable session/).waitFor();
        assert.equal(await dialog.getByRole('button', { name: 'Record pending transfer' }).count(), 0);
        if (visit === 0) await page.reload();
      }
      assert.ok(!calls.some(([name, method]) => name.endsWith('/execute') && method === 'POST'));
    }, 'no-session-id');
    if (process.env.NEXT_PUBLIC_LIVE_PREPARATION === 'true') {
      await verify(['sales.manage', 'refunds.request'], async (page, calls, _, denyPreflight) => {
        await page.goto(origin + '/portal/preparation?order=3');
        await page.getByRole('button', { name: 'Cancel item quantity' }).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel('Reason or decision basis').fill('Wrong item');
        denyPreflight();
        await dialog.getByRole('button', { name: 'Cancel item quantity' }).click();
        await dialog.getByText(/server refused the action/).waitFor();
        assert.equal(calls.filter(([name]) => name.endsWith('/cancellations')).length, 0);
        await dialog.getByLabel('Reason or decision basis').fill('Corrected reason');
        await dialog.getByRole('button', { name: 'Cancel item quantity' }).dblclick();
        await dialog.getByText(/result is unknown/).waitFor();
        assert.equal(calls.filter(([name]) => name.endsWith('/cancellations')).length, 1);
        const resumed = await page.context().newPage();
        await resumed.goto(origin + '/portal/preparation?order=3');
        await resumed.getByRole('button', { name: 'Recover the same operation' }).click();
        const recovery = resumed.getByRole('dialog');
        await recovery.getByRole('button', { name: 'Recover the same operation' }).click();
        await recovery.getByText('Saved.', { exact: true }).waitFor();
        if (process.env.BL062_SCREENSHOT_DIRECTORY) await resumed.screenshot({ path: join(process.env.BL062_SCREENSHOT_DIRECTORY, 'preparation-cancellation.png') });
        assert.equal(calls.filter(([name]) => name.endsWith('/cancellations')).length, 2);
      });
      await verify(['sales.manage'], async (page, calls) => {
        await page.addInitScript(() => localStorage.setItem(
          'cafeinn.live-refund.d7cba15a-a1ef-4655-8e9d-4b33b118bcff.item.3:4', 'legacy-key-without-payload'));
        await page.goto(origin + '/portal/preparation?order=3');
        await page.getByRole('button', { name: 'Recover the same operation' }).click();
        const legacy = page.getByRole('dialog');
        await legacy.getByText(/result is unknown/).waitFor();
        assert.equal(await legacy.getByRole('button', { name: 'Recover the same operation' }).isDisabled(), true);
        assert.equal(calls.filter(([name, method]) => name.endsWith('/cancellations') && method === 'POST').length, 0);
      });
      await verify(['sales.manage'], async (page, calls) => {
        const peer = await page.context().newPage();
        await Promise.all([page.goto(origin + '/portal/preparation?order=3'), peer.goto(origin + '/portal/preparation?order=3')]);
        await page.getByRole('button', { name: 'Cancel item quantity' }).click();
        const dialog = page.getByRole('dialog');
        const reason = dialog.getByLabel('Reason or decision basis');
        const quantity = dialog.getByLabel('Quantity');
        await reason.fill('Unsent form entry');
        const marker = 'cafeinn.live-refund.d7cba15a-a1ef-4655-8e9d-4b33b118bcff.item.3:4';
        const save = (payload) => peer.evaluate(([key, value]) => localStorage.setItem(key, JSON.stringify(value)), [marker, payload]);
        const count = () => calls.filter(([name, method]) => name.endsWith('/cancellations') && method === 'POST').length;
        await save({ key: '10cba15a-a1ef-4655-8e9d-4b33b118bcff', amount: 2, reason: 'Other tab recorded an attempt' });
        await dialog.getByRole('button', { name: 'Cancel item quantity' }).click();
        await dialog.getByRole('button', { name: 'Recover the same operation' }).waitFor();
        assert.equal(count(), 0);
        assert.equal(await quantity.inputValue(), '2');
        assert.equal(await reason.inputValue(), 'Other tab recorded an attempt');
        await save({ key: '20cba15a-a1ef-4655-8e9d-4b33b118bcff', amount: 3, reason: 'Other tab changed the pending attempt' });
        await dialog.getByRole('button', { name: 'Recover the same operation' }).click();
        await page.waitForFunction(() => document.querySelector('[role="dialog"] input[maxlength="255"]')?.value === 'Other tab changed the pending attempt');
        assert.equal(count(), 0);
        assert.equal(await quantity.inputValue(), '3');
        await Promise.all([
          page.waitForResponse((response) => response.url().endsWith('/orders/3/items/4/cancellations')),
          dialog.getByRole('button', { name: 'Recover the same operation' }).click(),
        ]);
        assert.equal(count(), 1);
      }, 'cross-tab-form');
      console.log('PASS preflight, last-unit cross-tab replay, pending refresh and legacy marker gate');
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
            await page.getByRole('button', { name: 'Check order status #30' }).click();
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
      await verify(['sales.manage'], async (page, calls) => {
        await page.goto(origin + '/portal/sales?table=5');
        const cancel = page.getByRole('button', { name: 'Cancel order', exact: true });
        const dialog = page.getByRole('dialog');
        await cancel.click();
        await dialog.getByLabel('Reason or decision basis').fill('Customer changed their mind');
        await dialog.getByRole('button', { name: 'Cancel order', exact: true }).click();
        await dialog.getByText('This order has a confirmed collection.').waitFor();
        await page.keyboard.press('Escape');
        const prior = page.getByRole('button', { name: 'Check order status #30' });
        await prior.click();
        await dialog.getByText('This order has a confirmed collection.').waitFor();
        await page.keyboard.press('Escape');
        await cancel.click();
        await page.getByRole('heading', { name: 'Cancel order #31' }).waitFor();
        await dialog.getByLabel('Reason or decision basis').fill('Cancel current order');
        await dialog.getByRole('button', { name: 'Cancel order', exact: true }).click();
        await dialog.getByText('Order is cancelled.').waitFor();
        assert.deepEqual(calls.filter(([path, method]) => path.endsWith('/cancel') && method === 'POST').map(([path]) => path),
          ['/orders/30/cancel', '/orders/31/cancel']);
      }, 'next-order');
      console.log('PASS whole-order cancellation readback after lost response, eligible reopen and failed-read recovery');
    }
    console.log('PASS live refund list/detail, standalone access, fixture isolation and closed cash gate');
  }
} finally {
  await browser?.close();
  server?.kill();
}
