import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { chromium } from 'playwright-core';

// Run against a production build with all three live switches on.
// Install the independent image decoder outside the repository.
const decoderRoot = process.env.BL060_DECODER_DIRECTORY;
assert.ok(decoderRoot, 'Set BL060_DECODER_DIRECTORY to a directory containing jsqr and pngjs');
const requireDecoder = createRequire(join(decoderRoot, 'package.json'));
const decodeQr = requireDecoder('jsqr');
const { PNG } = requireDecoder('pngjs');
const payload = '00020101021238540010A00000072701240006970422011000123456780208QRIBFTTA53037045405100005802VN62130809CAFEINN416304DE39';
const evidence = process.env.BL060_SCREENSHOT_DIRECTORY;
const instant = '2026-12-23T03:00:00.000Z';
const orderId = 943;
const qrId = 171;
const rentalId = 41;
const rentalQrId = 512;
const itemsOnlyQrId = 513;
const shiftA = 4;
const shiftB = 5;

function assertPayload(image) {
  const png = PNG.sync.read(image);
  const decoded = decodeQr(new Uint8ClampedArray(png.data), png.width, png.height);
  assert.deepEqual(decoded?.binaryData, Array.from(Buffer.from(payload, 'utf8')));
}

let server;
let browser;
run: try {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const origin = 'http://127.0.0.1:' + port;
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(port)], { stdio: 'ignore', windowsHide: true });
  for (let tries = 0; ; tries++) {
    try { await fetch(origin); break; } catch (error) {
      if (tries >= 80) throw error;
      await pause(150);
    }
  }
  const testDuplicate = process.env.BL060_DUPLICATE_TAB === 'true';
  browser = await chromium.launch({ channel: process.env.BL060_BROWSER_CHANNEL ?? 'msedge', headless: !testDuplicate });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, timezoneId: 'Asia/Ho_Chi_Minh' });
  const errors = [];
  context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)));
  await context.addCookies([{ name: 'cafeinn-locale', value: 'en', url: origin }]);

  const expiresAt = new Date(Date.now() + 300_000).toISOString();
  const deliveryStub = process.env.BL061_TEST_DELIVERY === 'true';
  let rejectDeliveryIdentity = false;
  let finishPrint;
  const printResponse = new Promise((resolve) => { finishPrint = resolve; });
  let printRequests = 0;
  let emailRequests = 0;
  const receiptDemo = process.env.NEXT_PUBLIC_LIVE_RECEIPTS === 'true';
  let issuedReceipt = false;
  let issueCount = 0;
  let receiptReads = 0;
  const qrReceiptWrites = [];
  let deliveryCount = 0;
  let qrState = null;
  let zeroDue = false;
  let changeAllocation = false;
  let failPreflight = false;
  let failApply = false;
  let failQueueRead = false;
  let loseFirstQrResponse = true;
  const qrWrites = [];
  let paid = false;
  let shift = shiftA;
  let cashMode = 'drop';
  let reconciliation = [];
  let rentalStatus = 'IN_USE';
  const cashBodies = [];
  const resolveBodies = [];
  let readyWrites = 0;
  const rental = () => ({
    id: rentalId, room: { id: 2, code: 'P02', name: 'QA room' }, booking: null,
    checkInType: 'WALK_IN', contactName: 'QA guest', phone: '0912345678', guestCount: 2,
    checkedInAt: instant, expectedCheckoutAt: '2026-12-23T04:00:00.000Z',
    checkedOutAt: rentalStatus === 'IN_USE' ? null : '2026-12-23T04:00:00.000Z',
    snapshot: { hourlyRate: 10_000, minimumDurationMinutes: 60, roundingBlockMinutes: 15 },
    status: rentalStatus, endReason: rentalStatus === 'IN_USE' ? null : 'CHECKED_OUT',
    movedFromRentalId: null, movedToRentalId: null, overstay: false,
    estimatedAmount: 10_000,
    billing: rentalStatus === 'IN_USE' ? null : { actualMinutes: 60, billableMinutes: 60, amount: 10_000 },
    order: rentalStatus === 'IN_USE' ? null : {
      id: orderId, code: 'QA943', status: paid ? 'PAID' : 'OPEN', roomCharge: 10_000,
      itemsAmount: 0, paidAmount: paid ? 10_000 : 0, total: 10_000,
    },
    readyBlockers: rentalStatus === 'CHECKED_OUT' && !paid ? ['ORDER_UNPAID'] : [],
    allowedActions: rentalStatus === 'IN_USE' ? ['CHECK_OUT'] :
      rentalStatus === 'CHECKED_OUT' && paid ? ['CONFIRM_READY'] : [],
  });
  const intent = () => ({
    transactionId: qrId, orderId, orderCode: 'QA943', amount: 10_000, status: qrState,
    transferContent: 'CAFEINN416', qrPayload: payload, expiresAt,
  });
  const order = () => {
    const roomOrder = rentalStatus !== 'IN_USE';
    const totals = { amount: 10_000, collectedAmount: paid ? 10_000 : 0, refundedAmount: 0, dueAmount: paid || zeroDue ? 0 : 10_000 };
    return {
      orderId, orderCode: 'QA943', status: paid ? 'PAID' : 'OPEN', serviceType: roomOrder ? 'STUDY_ROOM' : 'TAKEAWAY',
      currency: 'VND', totalAmount: totals.amount, collectedAmount: totals.collectedAmount,
      refundedAmount: 0, dueAmount: totals.dueAmount,
      sources: {
        items: { source: 'ORDER_ITEMS', orderId, ...totals,
          ...(roomOrder || changeAllocation ? { amount: 0, collectedAmount: 0, dueAmount: 0 } : {}) },
        eventSurcharges: changeAllocation ? [{
          ...totals, source: 'EVENT_SURCHARGE', eventSurchargeId: 8, checkInId: 9, unitPrice: 10_000,
        }] : [],
        roomRentals: roomOrder ? [{ ...totals, source: 'ROOM_RENTAL', roomId: 2, roomRentalId: rentalId,
          checkedInAt: instant, checkedOutAt: '2026-12-23T04:00:00.000Z' }] : [],
      },
    };
  };
  const stubReceipt = (id = qrId) => {
    const amount = id === 502 || id === 511 ? 5_000 : 10_000;
    const source = { orderId, orderCode: 'QA943', allocatedAmount: amount };
    const cash = id === 201;
    const surcharge = id === 502;
    const room = id === 511 || id === rentalQrId;
    return {
      receiptId: id === qrId ? 70 : id, transactionId: id, transactionCode: `QA-${id}`, issuedAt: instant,
      transactionCreatedAt: instant, documentLabel: 'Internal receipt', isLegalInvoice: false,
      disclaimer: 'Internal use', copyKind: 'ORIGINAL', isCopy: false, currency: 'VND',
      payment: { method: cash ? 'CASH' : 'BANK_TRANSFER', cashTendered: cash ? amount : null,
        change: cash ? 0 : null, transferContent: cash ? null : 'CAFEINN416', bankReference: null },
      groups: {
        items: room || surcharge ? [] : [{ ...source, lines: [] }],
        roomCharges: room ? [{ ...source, roomRentalId: rentalId, roomId: 2, roomCode: 'P02', roomName: 'Study room 41',
          checkedInAt: instant, checkedOutAt: '2026-12-23T04:00:00.000Z', amount }] : [],
        surcharges: surcharge ? [{ ...source, eventSurchargeId: 8, checkInId: 9, unitPrice: 10_000, amount }] : [],
        discounts: [],
      },
      totals: { itemsAmount: room || surcharge ? 0 : amount, surchargesAmount: surcharge ? amount : 0,
        roomChargesAmount: room ? amount : 0, discountAmount: 0, transactionAmount: amount },
    };
  };
  await context.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    const send = (json, status = 200) => route.fulfill({ json, status });
    if (path === '/auth/session' && rejectDeliveryIdentity) {
      rejectDeliveryIdentity = false;
      return send({ error: { code: 'HTTP_ERROR' } }, 503);
    }
    if (path === '/auth/session') return send({
      id: 99, sessionId: '35b2591c-6325-4c42-b5f3-8bd2b85c437e', fullName: 'Payment QA',
      roles: ['CASHIER'], permissions: ['sales.manage', 'rooms.manage', 'refunds.approve', 'audit.read'],
    });
    if (receiptDemo && path === `/payments/${qrId}/receipt`) {
      if (route.request().method() === 'POST') {
        issueCount++;
        issuedReceipt = true;
        return route.abort();
      }
      receiptReads++;
      if (!issuedReceipt) return send({ error: { code: 'RECEIPT_NOT_FOUND' } }, 404);
      return send(stubReceipt());
    }
    const matchingReceipt = /^\/payments\/(201|502|511)\/receipt$/.exec(path);
    if (receiptDemo && matchingReceipt && route.request().method() === 'GET') return send(stubReceipt(Number(matchingReceipt[1])));
    if (receiptDemo && [rentalQrId, itemsOnlyQrId].some((id) => path === `/payments/${id}/receipt`)) {
      const id = Number(path.split('/')[2]);
      if (route.request().method() === 'POST') {
        qrReceiptWrites.push(id);
        return send(stubReceipt(id), 201);
      }
      if (qrReceiptWrites.includes(id)) return send(stubReceipt(id));
      return send({ error: { code: 'RECEIPT_NOT_FOUND' } }, 404);
    }
    if (path.endsWith('/receipt/deliver') || path.endsWith('/receipt/reprint')) {
      deliveryCount++;
      if (!deliveryStub || path !== `/payments/${qrId}/receipt/deliver`) return route.abort();
      const body = route.request().postDataJSON();
      if (body.channel === 'EMAIL') { emailRequests++; return route.abort(); }
      printRequests++;
      await printResponse;
      return send({ receiptId: 70, transactionId: qrId, channel: 'PRINT', status: 'READY_TO_PRINT',
        recipient: null, deliveredAt: instant, retryable: false, receipt: stubReceipt() });
    }
    if (path === '/shifts/current') {
      if (shift === null) return send({ error: { code: 'SHIFT_NOT_OPEN' } }, 409);
      if (shift === 'offline') return send({ error: { code: 'INTERNAL_ERROR' } }, 503);
      return send({ shift: { id: shift, openedAt: instant, openingBalance: 0 } });
    }
    if (path === `/orders/${orderId}/payment-sources`) {
      if (failPreflight) {
        failPreflight = false;
        return send({ error: { code: 'INTERNAL_ERROR' } }, 500);
      }
      const id = url.searchParams.get('transactionId');
      if (receiptDemo && [String(rentalQrId), String(itemsOnlyQrId)].includes(id)) {
        assert.equal(url.searchParams.get('includeReceiptEvidence'), 'true');
        return send({ ...order(), qrIntent: { ...intent(), transactionId: Number(id), status: 'SUCCEEDED',
          confirmedRentalIds: id === String(rentalQrId) ? [rentalId] : [] }, reconciliationTransactions: [] });
      }
      return send({ ...order(), qrIntent: qrState && (id === String(qrId) || (!id && qrState === 'PENDING')) ? intent() : null,
        reconciliationTransactions: reconciliation.map(({ transactionId, method, amount }) => ({ transactionId, method, amount })) });
    }
    if (path === '/orders/944/payment-sources') {
      const snapshot = order();
      return send({ ...snapshot, orderId: 944, orderCode: 'QA944',
        sources: { ...snapshot.sources, items: { ...snapshot.sources.items, orderId: 944 } },
        qrIntent: null, reconciliationTransactions: [] });
    }
    if (path === `/orders/${orderId}/payments/qr-intents`) {
      const body = route.request().postDataJSON();
      const replay = qrWrites.some((previous) => previous.requestKey === body.requestKey);
      qrWrites.push(body);
      if (replay) return send({ ...intent(), status: 'PENDING' }, 200);
      qrState = 'PENDING';
      if (loseFirstQrResponse) { loseFirstQrResponse = false; return route.abort(); }
      return send(intent(), 201);
    }
    if (path === `/orders/${orderId}/payments/cash`) {
      const body = route.request().postDataJSON();
      cashBodies.push(body);
      if (cashMode === 'drop') return route.abort();
      paid = true;
      return send({
        transactionId: 201, change: body.cashTendered - body.amount, order: order(), replayed: cashMode === 'replay',
        transaction: {
          id: 201, kind: 'COLLECTION', method: 'CASH', status: 'SUCCEEDED', amount: body.amount,
          cashTendered: body.cashTendered, change: body.cashTendered - body.amount,
          receivedInShiftId: cashMode === 'race' ? shiftB : shift, targetOrderId: orderId, requestKey: body.requestKey,
          createdAt: instant, allocations: body.allocations.map((item) => ({
            id: 1, amount: item.amount, orderId: item.orderId ?? null, eventSurchargeId: null, roomRentalId: item.roomRentalId ?? null,
          })),
        },
      });
    }
    if (path === '/payments/reconciliation') {
      if (failQueueRead) return send({ error: { code: 'INTERNAL_ERROR' } }, 500);
      return send({
        items: reconciliation, pagination: { page: 1, pageSize: 20, totalItems: reconciliation.length, totalPages: reconciliation.length ? 1 : 0 },
      });
    }
    const resolved = /^\/payments\/(\d+)\/reconcile$/.exec(path);
    if (resolved) {
      const item = reconciliation.find((candidate) => candidate.transactionId === Number(resolved[1]));
      const body = route.request().postDataJSON();
      resolveBodies.push(body);
      if (failApply) { failApply = false; return route.abort(); }
      reconciliation = reconciliation.filter((candidate) => candidate !== item);
      return send({ ...item, status: 'SUCCEEDED', receivedInShiftId: shiftB, reconciliationNote: body.reconciliationNote,
        allocations: body.allocations.map((line, index) => ({
          id: index + 1, amount: line.amount, orderId: line.orderId ?? null, eventSurchargeId: line.eventSurchargeId ?? null,
          roomRentalId: line.roomRentalId ?? null,
        })), fullyPaidOrderIds: [] });
    }
    if (path === `/room-rentals/${rentalId}`) return send(rental());
    if (path === `/room-rentals/${rentalId}/checkout-preview`) return send({
      at: '2026-12-23T04:00:00.000Z', actualMinutes: 60, billableMinutes: 60, roomCharge: 10_000, itemsAmount: 0, total: 10_000,
    });
    if (path === `/room-rentals/${rentalId}/check-out`) { rentalStatus = 'CHECKED_OUT'; return send(rental()); }
    if (path === `/room-rentals/${rentalId}/ready`) { readyWrites++; rentalStatus = 'COMPLETED'; return send(rental()); }
    if (path === '/rooms/availability' || path === '/bookings' || path === '/rooms') return send({
      items: [], pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 },
    });
    return send({ error: { code: 'ORDER_NOT_FOUND' } }, 404);
  });
  if (deliveryStub) await context.addInitScript(() => {
    window.receiptPrintPrompts = 0;
    window.print = () => { window.receiptPrintPrompts++; };
  });
  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  const button = (name) => page.getByRole('button', { name, exact: true });
  const live = origin + `/portal/sales/live-payment?order=${orderId}&from=pos&source=live`;
  const code = (target) => target.locator('svg[role="img"]').filter({ has: target.locator('title') });
  const tender = () => page.getByRole('textbox', { name: /cash received|cash tendered|received from/i });
  async function collect() {
    await tender().fill('10000');
    await button('Confirm cash payment').click();
  }

  await page.goto(live);
  await tender().fill('20000');
  await page.getByRole('status').filter({ hasText: /change.*10,000/i }).waitFor();
  assert.equal(cashBodies.length, 0);
  await page.getByRole('button', { name: /create.*qr/i }).click();
  await code(page).waitFor();
  assertPayload(await code(page).screenshot(evidence ? { path: join(evidence, 'bh05-qr.png') } : {}));
  const [display] = await Promise.all([page.waitForEvent('popup'), button('Customer display').click()]);
  await code(display).waitFor();
  assertPayload(await code(display).screenshot(evidence ? { path: join(evidence, 'customer-display-qr.png') } : {}));
  assert.equal(await page.getByRole('region', { name: /bank simulation/i }).count(), 0);
  let otherTab;
  if (testDuplicate) {
    const pendingDuplicate = context.waitForEvent('page', { timeout: 120_000 });
    await page.bringToFront();
    console.log('Use Edge Duplicate tab on the active BH05 tab now.');
    otherTab = await pendingDuplicate;
  } else otherTab = await context.newPage();
  await otherTab.goto(live.replace('order=943', 'order=944'));
  await otherTab.getByText('QA944', { exact: true }).waitFor();
  const [otherDisplay] = await Promise.all([
    otherTab.waitForEvent('popup'),
    otherTab.getByRole('button', { name: 'Customer display', exact: true }).click(),
  ]);
  await otherDisplay.getByText('QA944', { exact: true }).waitFor();
  await page.reload();
  await code(page).waitFor();
  await code(display).waitFor();
  await display.getByText('QA943', { exact: true }).waitFor();
  assert.equal(await display.getByText('QA944', { exact: true }).count(), 0);
  assertPayload(await code(display).screenshot());
  await otherDisplay.close();
  await otherTab.close();
  console.log('PASS separate displays follow their own BH05, including after reload');
  assertPayload(await code(display).screenshot());
  for (const status of ['PAID', 'OPEN']) {
    paid = status === 'PAID';
    zeroDue = true;
    await button('Refresh status').click();
    await code(page).waitFor({ state: 'hidden' });
    await code(display).waitFor({ state: 'hidden' });
    paid = false;
    zeroDue = false;
    await button('Refresh status').click();
    await code(page).waitFor();
    await code(display).waitFor();
  }
  qrState = 'EXPIRED';
  await button('Refresh status').click();
  await page.getByText('The bank transfer QR has expired.').waitFor();
  await code(display).waitFor({ state: 'hidden' });
  assert.equal(await button('Create QR code').count(), 0);
  await button('Recover QR request').click();
  await button('Create QR code').waitFor();
  assert.deepEqual(qrWrites[0], qrWrites[1]);
  await page.getByRole('button', { name: /create.*qr/i }).click();
  await code(page).waitFor();
  assert.notEqual(qrWrites[2].requestKey, qrWrites[0].requestKey);
  qrState = 'SUCCEEDED';
  paid = true;
  await button('Refresh status').click();
  await page.getByText(/Transfer #171 confirmed/).waitFor();
  await code(display).waitFor({ state: 'hidden' });
  if (receiptDemo) {
    const receiptButton = page.getByRole('button', { name: /view receipt/i });
    await receiptButton.click();
    await page.getByRole('button', { name: 'Issue receipt' }).click();
    await page.getByText(/QA-171/).waitFor();
    await page.keyboard.press('Escape');
    const beforeReopen = receiptReads;
    const reopened = page.waitForResponse((response) => response.request().method() === 'GET'
      && new URL(response.url()).pathname.endsWith(`/payments/${qrId}/receipt`));
    await receiptButton.click();
    await reopened;
    assert.equal(receiptReads, beforeReopen + 1);
    await page.getByText(/QA-171/).waitFor();
    await page.getByRole('dialog').getByText('Internal use', { exact: true }).waitFor();
    assert.equal(issueCount, 1);
    assert.ok(receiptReads >= 2);
    assert.equal(deliveryCount, 0);
    if (deliveryStub) {
      const modal = page.getByRole('dialog');
      const verifyDelivery = modal.getByRole('checkbox', { name: 'I verified delivery history and any original claim' });
      const print = modal.getByRole('button', { name: 'Print receipt' });
      await verifyDelivery.check();
      rejectDeliveryIdentity = true;
      await print.click();
      await modal.getByText(/Something went wrong/).waitFor();
      assert.equal(deliveryCount, 0);
      await verifyDelivery.check();
      await Promise.all([
        page.waitForRequest((request) => request.url().endsWith('/receipt/deliver')),
        print.click(),
      ]);
      await page.keyboard.press('Escape');
      assert.equal(await modal.isVisible(), true);
      assert.equal(await modal.locator('button.mantine-Modal-close').count(), 0);
      finishPrint();
      const openPrint = modal.getByRole('button', { name: 'Open print dialog' });
      await openPrint.waitFor();
      assert.equal(await page.getByText('Internal use', { exact: true }).count(), 2);
      await openPrint.click();
      assert.equal(await page.evaluate(() => window.receiptPrintPrompts), 1);
      assert.equal(printRequests, 1);
      const email = modal.getByLabel('Customer email');
      assert.equal(await email.getAttribute('maxlength'), '100');
      await email.fill('qa@example.test');
      await verifyDelivery.check();
      await modal.getByRole('button', { name: 'Send', exact: true }).click();
      await modal.getByText('Delivery unconfirmed', { exact: true }).waitFor();
      await page.keyboard.press('Escape');
      await receiptButton.click();
      await modal.getByText('Delivery unconfirmed', { exact: true }).waitFor();
      await email.fill('qa@example.test');
      await verifyDelivery.check();
      assert.equal(await modal.getByRole('button', { name: 'Send', exact: true }).isDisabled(), true);
      assert.equal(emailRequests, 1);
      assert.equal(deliveryCount, 2);
      console.log('PASS stub-only delivery preflight, pending modal, print reuse and uncertain email reopen');
      break run;
    }
    await page.keyboard.press('Escape');
    console.log('PASS receipt issue response loss, GET readback and reopen with delivery disabled');
  }
  reconciliation = [{ transactionId: 502, method: 'BANK_TRANSFER', amount: 10_000, bankReference: 'LATE-SECOND',
    transferContent: 'CAFEINN416', receivedInShiftId: shiftA, reconciliationNote: null, createdAt: instant, updatedAt: instant }];
  await button('Refresh status').click();
  await page.getByText('This order has a collection awaiting reconciliation.', { exact: true }).waitFor();
  await display.getByText('Being checked', { exact: true }).waitFor();
  reconciliation = [];
  console.log('PASS exact QR pixels in BH05 and display, reload, expiry, terminal state and cleanup');

  qrState = null;
  paid = false;
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await collect();
  await button('Verify shift and recover collection').waitFor();
  for (const invalidShift of [shiftB, null, 'offline']) {
    shift = invalidShift;
    await button('Verify shift and recover collection').click();
    await page.getByRole('alert').filter({ hasText: /verify whether cash was received/i }).first().waitFor();
    await page.waitForFunction(() => !document.querySelector('[data-loading]'));
    assert.equal(cashBodies.length, 1);
  }
  shift = shiftA;
  cashMode = 'race';
  await button('Verify shift and recover collection').click();
  await page.getByText(/recorded shift differs/i).waitFor();
  assert.deepEqual(cashBodies[1], cashBodies[0]);
  assert.equal(cashBodies.length, 2);
  await page.getByText(/recorded in shift #5/).waitFor();
  console.log('PASS cash timeout, changed/closed/unverifiable shift guards and BE-confirmed shift mismatch');

  paid = false;
  cashMode = 'drop';
  await page.reload();
  await collect();
  await button('Verify shift and recover collection').waitFor();
  cashMode = 'replay';
  await button('Verify shift and recover collection').click();
  await page.getByText(/recorded in shift #4/).waitFor();
  assert.deepEqual(cashBodies[3], cashBodies[2]);
  assert.equal(cashBodies.length, 4);
  console.log('PASS intentionally replayed cash in the original shift with identical request body');

  shift = shiftB;
  reconciliation = [shiftA, null].map((receivedInShiftId, index) => ({
    transactionId: 501 + index, method: 'BANK_TRANSFER', amount: 5000, bankReference: 'BANK-' + index,
    transferContent: 'CAFEINN416', receivedInShiftId, reconciliationNote: null, createdAt: instant, updatedAt: instant,
  }));
  await page.getByRole('link', { name: 'Payment reconciliation', exact: true }).click();
  await page.getByText(/Collection #501/).waitFor();
  await button('Review collection').first().click();
  await page.getByRole('textbox', { name: 'Order ID' }).fill(String(orderId));
  await button('Review order sources').click();
  await page.getByText(/This order cannot absorb/).waitFor();
  assert.equal(resolveBodies.length, 0);
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  console.log('PASS live queue reachable from navigation even with a paid order');

  paid = false;
  await page.goto(live.replace('/live-payment?', '/payment?'));
  await button('View reconciliation').click();
  for (const id of [501, 502]) {
    await page.getByText('Collection #' + id, { exact: true }).waitFor();
    await button('Review collection').first().click();
    await page.getByRole('textbox', { name: 'Reconciliation note' }).fill('Verified bank receipt');
    if (id === 501) {
      changeAllocation = true;
      await button('Apply receipt').click();
      await page.getByText(/balance changed/i).waitFor();
      await page.getByRole('dialog').getByText(/Event surcharge/).waitFor();
      assert.equal(resolveBodies.length, 0);
      failPreflight = true;
      await button('Apply receipt').click();
      await page.getByText(/Something went wrong/i).waitFor();
      assert.equal(await button('Apply receipt').isEnabled(), true);
      assert.equal(resolveBodies.length, 0);
      failApply = true;
      await button('Apply receipt').click();
      await page.getByText(/result is unclear/i).waitFor();
      assert.equal(await button('Apply receipt').isDisabled(), true);
      assert.equal(resolveBodies.length, 1);
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      await button('Review collection').first().click();
      await page.getByRole('dialog').getByText(/Event surcharge/).waitFor();
      await page.getByRole('textbox', { name: 'Reconciliation note' }).fill('Verified unresolved in queue');
      const modal = page.getByRole('dialog');
      await modal.getByRole('textbox', { name: /reference.*bank|bank.*reference/i }).fill('Test return reference');
      await modal.getByText(/result is unclear/i).waitFor();
      assert.equal(await button('Apply receipt').isDisabled(), true);
      assert.equal(await button('Record completed return').isDisabled(), true);
      failQueueRead = true;
      await modal.getByRole('button', { name: 'Refresh status', exact: true }).click();
      await modal.getByText(/Something went wrong/i).waitFor();
      assert.equal(await button('Apply receipt').isDisabled(), true);
      assert.equal(resolveBodies.length, 1);
      failQueueRead = false;
      await modal.getByRole('button', { name: 'Refresh status', exact: true }).click();
      await button('Apply receipt').and(page.locator(':enabled')).waitFor();
    }
    await button('Apply receipt').click();
    await page.getByText(new RegExp('Collection #' + id + ' confirmed in reconciliation shift #5')).waitFor();
  }
  assert.equal(resolveBodies.length, 3);
  console.log('PASS existing-shift and null-shift reconciliation results show B');

  if (receiptDemo) {
    const receiptButton = page.getByRole('button', { name: 'View receipt', exact: true });
    const readReceipt = (id) => page.waitForResponse((response) => response.request().method() === 'GET'
      && new URL(response.url()).pathname.endsWith(`/payments/${id}/receipt`));
    const reconciledRead = readReceipt(502);
    await receiptButton.click();
    assert.equal((await reconciledRead).status(), 200);
    await page.getByRole('dialog').getByRole('heading', { name: 'QA-502' }).waitFor();
    await page.getByRole('dialog').locator('dt').filter({ hasText: /surcharge/i }).waitFor();
    await page.keyboard.press('Escape');
    cashMode = 'paid';
    await collect();
    await page.getByText(/recorded in shift #5/).waitFor();
    const cashRead = readReceipt(201);
    await receiptButton.click();
    assert.equal((await cashRead).status(), 200);
    await page.getByRole('dialog').getByRole('heading', { name: 'QA-201' }).waitFor();
    await page.getByRole('dialog').getByText('Cash', { exact: true }).waitFor();
    await page.keyboard.press('Escape');
    paid = false;
    console.log('PASS surcharge-only reconciliation opens its own receipt and the next cash result replaces it');
  }
  changeAllocation = false;
  await page.goto(origin + `/portal/study-room-bookings?rental=${rentalId}`);
  await button('Check out').click();
  await button('Confirm checkout').click();
  if (receiptDemo) reconciliation = [{
    transactionId: 511, method: 'BANK_TRANSFER', amount: 5000, bankReference: 'BANK-RENTAL',
    transferContent: 'CAFEINN416', receivedInShiftId: shiftA, reconciliationNote: null, createdAt: instant, updatedAt: instant,
  }];
  await button('Pay now').click();
  await page.waitForURL(/\/sales\/live-payment\?.*source=live/);
  if (receiptDemo) {
    await button('View reconciliation').click();
    await page.getByText('Collection #511', { exact: true }).waitFor();
    await button('Review collection').click();
    await page.getByRole('textbox', { name: 'Reconciliation note' }).fill('Verified rental collection');
    await button('Apply receipt').click();
    const opened = page.waitForResponse((response) => response.request().method() === 'GET'
      && new URL(response.url()).pathname.endsWith('/payments/511/receipt'));
    await page.getByRole('button', { name: 'View receipt', exact: true }).click();
    assert.equal((await opened).status(), 200);
    await page.getByRole('dialog').getByRole('heading', { name: 'QA-511' }).waitFor();
    await page.getByRole('dialog').getByText('Study room 41 (P02)', { exact: true }).waitFor();
    assert.equal(resolveBodies.at(-1).allocations[0].roomRentalId, rentalId);
    await page.keyboard.press('Escape');
    console.log('PASS room-only reconciliation exposes the verified receipt in BH10');
    const payment = page.url();
    const rentalQrUrl = new URL(payment);
    rentalQrUrl.searchParams.set('transactionId', String(rentalQrId));
    await page.goto(rentalQrUrl.toString());
    const viewReceipt = button('View receipt');
    await viewReceipt.click();
    const receipt = page.getByRole('dialog');
    await receipt.getByRole('button', { name: 'Issue receipt' }).click();
    await receipt.getByRole('heading', { name: `QA-${rentalQrId}` }).waitFor();
    await receipt.getByText('Study room 41 (P02)', { exact: true }).waitFor();
    await page.reload();
    const savedReceipt = page.waitForResponse((response) => response.request().method() === 'GET'
      && new URL(response.url()).pathname.endsWith(`/payments/${rentalQrId}/receipt`));
    await viewReceipt.click();
    assert.equal((await savedReceipt).status(), 200);
    await receipt.getByRole('heading', { name: `QA-${rentalQrId}` }).waitFor();
    assert.deepEqual(qrReceiptWrites, [rentalQrId]);

    rentalQrUrl.searchParams.set('transactionId', String(itemsOnlyQrId));
    await page.goto(rentalQrUrl.toString());
    await page.getByText(/This collection did not include a charge for this rental/).waitFor();
    assert.equal(await viewReceipt.count(), 0);
    assert.deepEqual(qrReceiptWrites, [rentalQrId]);
    await page.evaluate(() => sessionStorage.clear());
    await page.goto(payment);
    console.log('PASS confirmed BH10 QR receipt issue, GET-only reload and zero receipt writes for an items-only QR');
  }
  cashMode = 'paid';
  await collect();
  await page.getByText(/recorded in shift #5/).waitFor();
  await page.getByRole('link', { name: 'Back to rental' }).click();
  await page.waitForURL(/study-room-bookings\?rental=41/);
  await button('Confirm room ready').click();
  await page.waitForFunction(() => !document.querySelector('[data-loading]'));
  assert.equal(readyWrites, 1);
  await page.goto(origin + '/portal/sales/payment?order=3&source=fixture');
  await page.getByRole('region', { name: /bank simulation/i }).waitFor();
  await page.goto(origin + '/portal/sales/live-payment?order=3&source=fixture');
  await page.getByText('This payment link is not valid.', { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS BH10 checkout, live cash, return to the same rental and ready write; simulator is fixture-only');
} finally {
  await browser?.close();
  server?.kill();
}
