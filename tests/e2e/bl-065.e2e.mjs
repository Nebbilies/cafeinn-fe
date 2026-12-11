import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { resolve, join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { startProfitFixture } from './profit-fixture.mjs';

const artifacts = resolve(process.env.BL065_ARTIFACT_DIR ?? 'test-results/bl-065', new Date().toISOString().replaceAll(/[:.]/g, '-'));
await mkdir(artifacts, { recursive: true });
const results = {
  branch: execFileSync('git', ['branch', '--show-current'], { encoding: 'utf8' }).trim(),
  commit: execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim(),
  includesUncommittedChanges: Boolean(execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim()),
  environment: 'Production Next.js build, Chromium, isolated contract HTTP fixture API, recorded video',
  limitations: 'Verifies frontend workflows, HTTP payloads and downloads. Does not verify real MySQL calculations, migrations or audit persistence.',
  generatedAt: new Date().toISOString(), checks: [], status: 'running',
};
const fixture = await startProfitFixture();
const environment = { ...process.env, NEXT_PUBLIC_API_BASE_URL: '/api/v1', API_UPSTREAM_ORIGIN: fixture.origin, NEXT_TELEMETRY_DISABLED: '1' };
const nextCli = resolve('node_modules/next/dist/bin/next');
let application; let browser; let context; let page; let video; let serverLog;
const exceptions = []; const downloads = [];
async function until(predicate, label, timeout = 20_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { if (await predicate()) return; await pause(100); }
  throw new Error('Timed out: ' + label);
}
async function waitForRequestStart(promise, label, timeout = 20_000) {
  let timer;
  try {
    await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Timed out: ' + label)), timeout);
    })]);
  } finally { clearTimeout(timer); }
}
async function check(name, work) {
  await work(); results.checks.push({ name, status: 'passed' }); console.log('PASS ' + name);
  if (page && !page.isClosed()) {
    await page.evaluate(caption => {
      let label = document.getElementById('bl065-caption');
      if (!label) { label = document.createElement('div'); label.id = 'bl065-caption'; label.style.cssText = 'position:fixed;bottom:4px;left:4px;right:4px;z-index:2147483647;background:#202725;color:white;padding:5px 10px;font:12px system-ui;pointer-events:none'; document.body.append(label); }
      label.textContent = 'BL-065 · isolated fixture API · ' + caption;
    }, name);
    await pause(180);
  }
}

try {
  await check('Production build', async () => {
    const log = createWriteStream(join(artifacts, 'build.log'));
    const child = spawn(process.execPath, [nextCli, 'build'], { env: environment, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.pipe(log, { end: false }); child.stderr.pipe(log, { end: false });
    const [code] = await once(child, 'exit'); await new Promise(resolve => log.end(resolve));
    assert.equal(code, 0, 'Build failed; see build.log');
  });
  const probe = createServer(); probe.listen(0, '127.0.0.1'); await once(probe, 'listening');
  const port = probe.address().port; await new Promise(resolve => probe.close(resolve)); const base = 'http://127.0.0.1:' + port;
  serverLog = createWriteStream(join(artifacts, 'server.log'));
  application = spawn(process.execPath, [nextCli, 'start', '--hostname', '127.0.0.1', '--port', String(port)], { env: environment, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  application.stdout.pipe(serverLog, { end: false }); application.stderr.pipe(serverLog, { end: false });
  await until(async () => { try { return (await fetch(base + '/login')).ok; } catch { return false; } }, 'production startup');
  const assets = new Set();
  for (const path of ['/login', '/portal/expenses', '/portal/revenue']) await check('Smoke HTTP 200: ' + path, async () => {
    const response = await fetch(base + path); assert.equal(response.status, 200); const html = await response.text(); assert.match(html, /<html/);
    for (const match of html.matchAll(/(?:src|href)="([^"]+\.(?:js|css)(?:\?[^"]*)?)"/g)) assets.add(match[1].replaceAll('&amp;', '&'));
  });
  await check('Smoke JavaScript and CSS assets; development gallery excluded', async () => {
    assert.ok(assets.size); for (const path of assets) assert.equal((await fetch(new URL(path, base))).status, 200, path);
    assert.equal((await fetch(base + '/dev/foundations')).status, 404); results.assetCount = assets.size;
  });
  browser = await chromium.launch({ headless: true, ...(process.env.BL065_BROWSER_PATH ? { executablePath: process.env.BL065_BROWSER_PATH } : {}) });
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, recordVideo: { dir: artifacts, size: { width: 1440, height: 1000 } }, acceptDownloads: true });
  await context.addCookies([{ name: 'cafeinn-locale', value: 'en', url: base }]);
  page = await context.newPage(); page.setDefaultTimeout(20_000); video = page.video();
  page.on('pageerror', error => exceptions.push(error.message)); page.on('download', download => downloads.push(download));
  const table = name => page.getByRole('table', { name, exact: true });
  const latest = path => fixture.calls.filter(call => call.path === path).at(-1);
  const expensePath = '/api/v1/expenses'; const reportPath = '/api/v1/profit-reports';
  const go = path => page.goto(base + path);
  async function signIn() {
    await go('/login'); await page.locator('input[name="identifier"]').fill('bl065-test'); await page.locator('input[name="password"]').fill('Bl065-test-password');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click(); await page.getByRole('tab', { name: 'Profit (BM28)' }).waitFor();
  }
  async function profit() {
    await go('/portal/revenue'); await page.getByRole('tab', { name: 'Profit (BM28)' }).click();
    await page.getByLabel('Service period from', { exact: false }).fill('2026-12-01'); await page.getByLabel('Service period to', { exact: false }).fill('2026-12-31');
    await table('Report versions').waitFor();
  }
  async function createExpense(source, category = 'H4') {
    await page.getByRole('button', { name: 'Record expense', exact: true }).click(); const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Source code', { exact: false }).fill(source); await dialog.getByLabel('Expense category', { exact: false }).selectOption(category);
    await dialog.getByLabel('Allocated amount (VND)', { exact: false }).fill('500000'); await dialog.getByLabel('Allocation end date', { exact: false }).fill('2026-11-30');
    await dialog.getByLabel('Monthly statement receipt date', { exact: false }).fill('2026-12-02'); await dialog.getByLabel('Document reference', { exact: false }).fill('NOVEMBER-BILL');
    await dialog.getByLabel('Allocation basis', { exact: false }).fill('November statement received December 2'); await dialog.getByLabel('Description', { exact: false }).fill('Recorded browser test allocation');
    await dialog.getByRole('button', { name: 'Save expense', exact: true }).click();
  }
  async function reconcileAll() {
    const dialog = page.getByRole('dialog'); await dialog.getByLabel('Confirm A coverage', { exact: false }).waitFor();
    for (const code of ['A', 'B', 'C', 'D', 'F', 'H1', 'H2', 'H3', 'H4', 'H5']) {
      const checkbox = dialog.getByLabel(`Confirm ${code} coverage`, { exact: false });
      if (await checkbox.count()) { await checkbox.check(); await dialog.getByLabel(`Reconciliation note for ${code}`, { exact: false }).fill('Reviewed fixture coverage for ' + code); }
    }
  }
  await check('Sign in through the production HTTP rewrite and open expenses', async () => { await signIn(); await go('/portal/expenses'); await table('Expense allocations').waitFor(); });
  await check('Expense pagination and all supported server filters', async () => {
    await page.getByRole('navigation', { name: 'Expense pages' }).getByRole('button', { name: 'Next page', exact: true }).click();
    await until(() => latest(expensePath)?.query.page === '2', 'expense page two');
    await page.getByLabel('Expense category', { exact: false }).selectOption('H4'); await page.getByLabel('Expense status', { exact: false }).selectOption('all');
    await page.getByLabel('Expense sort order', { exact: false }).selectOption('occurredOn.asc');
    await page.getByLabel('Recognition date from', { exact: false }).fill('2026-12-01'); await page.getByLabel('Recognition date to', { exact: false }).fill('2026-12-31');
    await until(() => latest(expensePath)?.query.toDate === '2026-12-31', 'expense filters');
    assert.deepEqual(latest(expensePath).query, { fromDate: '2026-12-01', toDate: '2026-12-31', category: 'H4', status: 'all', sort: 'occurredOn.asc', page: '1', pageSize: '10' });
    await page.getByLabel('Expense category', { exact: false }).selectOption(''); await page.getByLabel('Expense status', { exact: false }).selectOption('active');
  });
  let newExpense;
  await check('Create a late monthly expense and display the server recognition date', async () => {
    await createExpense('e2e/utility'); await page.getByRole('dialog').waitFor({ state: 'hidden' });
    newExpense = fixture.expenses.at(-1); assert.equal(newExpense.sourceCode, 'E2E/UTILITY'); assert.equal(newExpense.occurredOn, '2026-12-31');
    const write = fixture.calls.findLast(call => call.path === expensePath && call.method === 'POST'); assert.equal(write.body.occurredOn, undefined); assert.equal(write.body.allocationEndsOn, '2026-11-30');
    await page.getByRole('navigation', { name: 'Expense pages' }).getByRole('button', { name: 'Next page', exact: true }).click();
    const row = table('Expense allocations').getByRole('row').filter({ hasText: 'E2E/UTILITY' }); await row.waitFor();
    assert.equal(await row.getByRole('cell').nth(2).innerText(), '2026-12-31');
    await page.screenshot({ path: join(artifacts, 'expenses-desktop.png'), fullPage: true });
  });
  await check('Duplicate source code across categories is surfaced and preserves form input', async () => {
    await createExpense('E2E/UTILITY', 'F'); await page.getByText('This source code is already reserved', { exact: false }).waitFor();
    assert.equal(await page.getByRole('dialog').getByLabel('Source code', { exact: false }).inputValue(), 'E2E/UTILITY');
    await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).last().click();
  });
  await check('Correct an expense with its revision and required reason', async () => {
    const row = table('Expense allocations').getByRole('row').filter({ hasText: 'E2E/UTILITY' }); await row.getByRole('button', { name: 'Correct expense', exact: true }).click();
    const dialog = page.getByRole('dialog'); await dialog.getByLabel('Allocated amount (VND)', { exact: false }).fill('600000'); await dialog.getByLabel('Reason for change', { exact: false }).fill('Corrected statement amount');
    const listStarted = Promise.withResolvers(); const listResponse = Promise.withResolvers();
    const listRoute = url => url.pathname === expensePath;
    await page.route(listRoute, async route => {
      if (route.request().method() === 'GET') { listStarted.resolve(); await listResponse.promise; }
      await route.continue();
    });
    try {
      await dialog.getByRole('button', { name: 'Save expense', exact: true }).click(); await waitForRequestStart(listStarted.promise, 'expense list request after correction');
      await until(async () => (await dialog.innerText()).includes('Revision: 2'), 'detail updated before list invalidation finishes');
      assert.equal(await dialog.getByRole('button', { name: 'Save expense', exact: true }).isDisabled(), true);
      listResponse.resolve(); await dialog.waitFor({ state: 'hidden' }); await page.getByText('Expense saved.', { exact: true }).waitFor();
    } finally { listResponse.resolve(); await page.unroute(listRoute); }
    assert.equal(newExpense.amount, 600000); assert.equal(newExpense.revision, 2); assert.equal(fixture.calls.findLast(call => call.path === expensePath + '/' + newExpense.id && call.method === 'PATCH').body.revision, 1);
  });
  await check('Expense reloads and writes are serialized in both event orders', async () => {
    const expense = fixture.expenses.find(row => row.sourceCode === 'OPERATING/12');
    const row = table('Expense allocations').getByRole('row').filter({ hasText: expense.sourceCode }); await row.getByRole('button', { name: 'Correct expense', exact: true }).click();
    const dialog = page.getByRole('dialog'); await dialog.getByLabel('Reason for change', { exact: false }).fill('Verify serialized expense operations');
    const detailRoute = '**' + expensePath + '/' + expense.id; const requests = [];
    const reloadStarted = Promise.withResolvers(); const reloadResponse = Promise.withResolvers();
    const writeStarted = Promise.withResolvers(); const writeResponse = Promise.withResolvers();
    let getMode = 'fail';
    await page.route(detailRoute, async route => {
      const method = route.request().method(); requests.push(method);
      if (method === 'GET' && getMode !== 'pass') {
        if (getMode === 'hold') { reloadStarted.resolve(); await reloadResponse.promise; }
        return route.fulfill({ status: 500, json: { error: { code: 'INTERNAL_ERROR' } } });
      }
      if (method === 'PATCH') { writeStarted.resolve(); await writeResponse.promise; }
      await route.continue();
    });
    try {
      await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
      await dialog.getByText('Could not load or save the expense.', { exact: false }).waitFor();
      assert.equal(await dialog.getByRole('button', { name: 'Save expense', exact: true }).isEnabled(), true);
      getMode = 'hold';
      await dialog.locator('form').evaluate(form => {
        [...form.querySelectorAll('button')].find(button => button.textContent === 'Reload current expense').click();
        form.requestSubmit();
      });
      await waitForRequestStart(reloadStarted.promise, 'expense reload request');
      assert.equal(await dialog.getByRole('button', { name: 'Save expense', exact: true }).isDisabled(), true);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(requests.filter(method => method === 'PATCH').length, 0);
      reloadResponse.resolve(); await until(async () => await dialog.getByRole('button', { name: 'Save expense', exact: true }).isEnabled(), 'failed reload settles');
      getMode = 'pass'; const reads = requests.filter(method => method === 'GET').length;
      await dialog.locator('form').evaluate(form => {
        form.requestSubmit();
        [...form.querySelectorAll('button')].find(button => button.textContent === 'Reload current expense').click();
      });
      await waitForRequestStart(writeStarted.promise, 'expense correction request');
      assert.equal(await dialog.getByRole('button', { name: 'Reload current expense', exact: true }).isDisabled(), true);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(requests.filter(method => method === 'GET').length, reads);
      assert.equal(requests.filter(method => method === 'PATCH').length, 1);
      writeResponse.resolve(); await dialog.waitFor({ state: 'hidden' }); await page.getByText('Expense saved.', { exact: true }).waitFor();
    } finally { reloadResponse.resolve(); writeResponse.resolve(); await page.unroute(detailRoute); }
  });
  await check('A stale revision requires reloading before correction can be retried', async () => {
    fixture.state.forceExpenseConflict = true;
    const row = table('Expense allocations').getByRole('row').filter({ hasText: 'E2E/UTILITY' }); await row.getByRole('button', { name: 'Correct expense', exact: true }).click();
    let dialog = page.getByRole('dialog'); await dialog.getByLabel('Reason for change', { exact: false }).fill('Concurrent correction'); await dialog.getByRole('button', { name: 'Save expense', exact: true }).click();
    await page.getByText('This expense changed or was canceled.', { exact: false }).waitFor(); assert.equal(await dialog.getByRole('button', { name: 'Save expense', exact: true }).isDisabled(), true);
    const reloadStarted = Promise.withResolvers(); const reloadResponse = Promise.withResolvers();
    const detailRoute = '**' + expensePath + '/' + newExpense.id;
    await page.route(detailRoute, async route => { reloadStarted.resolve(); await reloadResponse.promise; await route.fulfill({ status: 500, json: { error: { code: 'INTERNAL_ERROR' } } }); });
    try {
      await page.getByRole('button', { name: 'Reload current expense', exact: true }).click(); await waitForRequestStart(reloadStarted.promise, 'stale expense reload request');
      assert.equal(await dialog.getByRole('button', { name: 'Save expense', exact: true }).isDisabled(), true);
      await dialog.getByText('This expense changed or was canceled.', { exact: false }).waitFor();
      reloadResponse.resolve(); await dialog.getByText('Could not load or save the expense.', { exact: false }).waitFor();
      assert.equal(await dialog.getByRole('button', { name: 'Save expense', exact: true }).isDisabled(), true);
    } finally { reloadResponse.resolve(); await page.unroute(detailRoute); }
    await page.getByRole('button', { name: 'Reload current expense', exact: true }).click(); dialog = page.getByRole('dialog');
    await until(async () => (await dialog.innerText()).includes('Revision: 3'), 'current expense revision');
    await dialog.getByLabel('Reason for change', { exact: false }).fill('Reviewed latest revision'); await dialog.getByRole('button', { name: 'Save expense', exact: true }).click(); await dialog.waitFor({ state: 'hidden' }); assert.equal(newExpense.revision, 4);
  });
  await check('Cancellation retains the record and source code and uses POST with a reason', async () => {
    const row = table('Expense allocations').getByRole('row').filter({ hasText: 'E2E/UTILITY' }); await row.getByRole('button', { name: 'Cancel expense', exact: true }).click();
    const dialog = page.getByRole('dialog'); await dialog.getByLabel('Reason for change', { exact: false }).fill('Duplicate allocation found during review'); await dialog.getByRole('button', { name: 'Confirm cancellation', exact: true }).click(); await dialog.waitFor({ state: 'hidden' });
    assert.ok(newExpense.voidedAt); const call = latest(expensePath + '/' + newExpense.id + '/cancel'); assert.equal(call.method, 'POST'); assert.equal(call.body.revision, 4); assert.ok(call.body.reason);
    await page.getByLabel('Expense status', { exact: false }).selectOption('voided'); await table('Expense allocations').getByText('E2E/UTILITY', { exact: true }).waitFor();
    await createExpense('e2e/utility'); await page.getByText('This source code is already reserved', { exact: false }).waitFor(); await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).last().click();
  });
  await check('Invalid expense dates block requests', async () => {
    await page.getByLabel('Recognition date from', { exact: false }).fill('2027-01-01'); await page.getByText('Choose valid recognition dates', { exact: false }).waitFor();
    const count = fixture.calls.length; await pause(250); assert.equal(fixture.calls.length, count);
  });
  await check('Expense denial keeps date controls available and retries only a valid range', async () => {
    await page.getByLabel('Recognition date from', { exact: false }).fill('2026-12-01');
    fixture.state.expenseStatus = 403; await page.getByRole('button', { name: 'Refresh expenses', exact: true }).click();
    await page.getByRole('button', { name: 'Retry', exact: true }).waitFor(); assert.equal(await table('Expense allocations').count(), 0);
    await page.getByLabel('Recognition date from', { exact: false }).fill('2027-01-01');
    const count = fixture.calls.length; await page.getByRole('button', { name: 'Retry', exact: true }).click(); await pause(250); assert.equal(fixture.calls.length, count);
    fixture.state.expenseStatus = 200; await page.getByLabel('Recognition date from', { exact: false }).fill('2026-12-01');
    await page.getByRole('button', { name: 'Retry', exact: true }).click(); await table('Expense allocations').waitFor();
    assert.equal(latest(expensePath).query.fromDate, '2026-12-01'); assert.equal(latest(expensePath).query.toDate, '2026-12-31');
  });
  await check('Linking a legacy expense preserves its original recognition date', async () => {
    const recognitionDate = '2026-10-15';
    const description = 'Legacy operating expense without source evidence';
    const legacy = {
      ...fixture.expenses[0], id: fixture.expenses.length + 1, sourceCode: null,
      category: 'H4', occurredOn: recognitionDate, allocationEndsOn: null,
      monthlyStatementReceivedOn: null, documentNumber: null, allocationBasis: null, description,
      revision: 1, voidedAt: null,
    };
    fixture.expenses.push(legacy);
    await go('/portal/expenses');
    await page.getByLabel('Recognition date from', { exact: false }).fill(recognitionDate);
    await page.getByLabel('Recognition date to', { exact: false }).fill(recognitionDate);
    const row = table('Expense allocations').getByRole('row').filter({ hasText: description });
    await row.getByRole('button', { name: 'Correct expense', exact: true }).click();
    const dialog = page.getByRole('dialog');
    const allocationDate = await dialog.getByLabel('Allocation end date', { exact: false }).inputValue();
    await dialog.getByLabel('Source code', { exact: false }).fill('LEGACY/H4');
    await dialog.getByLabel('Reason for change', { exact: false }).fill('Link the historical source evidence');
    await dialog.getByRole('button', { name: 'Save expense', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });

    const write = fixture.calls.findLast(call => call.path === expensePath + '/' + legacy.id && call.method === 'PATCH');
    assert.equal(write?.body.allocationEndsOn, recognitionDate, 'Correction must send the original recognition date');
    assert.equal(allocationDate, recognitionDate);
    await row.getByText('LEGACY/H4', { exact: true }).waitFor();
    assert.equal(await row.getByRole('cell').nth(2).innerText(), recognitionDate);
  });
  await check('BM28 history uses server pagination and inclusive date filters', async () => {
    await profit();
    await page.getByLabel('Report status', { exact: true }).selectOption('CHECKED');
    await until(() => latest(reportPath)?.query.status === 'CHECKED', 'checked status filter');
    await page.getByLabel('Report status', { exact: true }).selectOption('');
    await page.getByRole('navigation', { name: 'Report version pages' }).getByRole('button', { name: 'Next page', exact: true }).click();
    await until(() => latest(reportPath)?.query.page === '2', 'report page two'); assert.equal(latest(reportPath).query.fromDate, '2026-12-01'); assert.equal(latest(reportPath).query.toDate, '2026-12-31');
    await page.getByRole('button', { name: 'View v1', exact: true }).click(); await table('BM28 profit statement').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Mark checked', exact: true }).isDisabled(), true);
  });
  await check('Persisted evidence and scope are shown for the selected version', async () => {
    await page.getByText('Operating profit within this report excludes', { exact: false }).waitFor();
    await page.getByRole('button', { name: 'H4 · Utilities and services', exact: true }).click(); await table('Expense evidence for H4').waitFor();
    assert.match(await table('Expense evidence for H4').innerText(), /UTILITY\/2026-11/); assert.match(await table('Expense evidence for H4').innerText(), /2026-11-30/);
    await page.screenshot({ path: join(artifacts, 'profit-desktop.png'), fullPage: true });
  });
  await check('Missing expense data stays distinct from zero and blocks checking', async () => {
    await page.getByRole('button', { name: 'View v2', exact: true }).click(); await page.getByText('Missing or unconfirmed lines: F, H5.', { exact: false }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Mark checked', exact: true }).isDisabled(), true);
    const row = table('BM28 profit statement').getByRole('row').filter({ hasText: 'Cost of goods sold' }); assert.match(await row.innerText(), /Missing data/);
  });
  await check('Confirmed no-activity version has zero amounts and undefined margin', async () => {
    await page.getByRole('navigation', { name: 'Report version pages' }).getByRole('button', { name: 'Previous page', exact: true }).click(); await page.getByRole('button', { name: 'View v3', exact: true }).click();
    await until(async () => (await table('BM28 profit statement').innerText()).includes('Confirmed no activity'), 'zero snapshot');
    assert.match(await table('BM28 profit statement').getByRole('row').filter({ hasText: 'Operating profit margin' }).innerText(), /Undefined/);
  });
  await check('Signed losses and unrounded backend margins are formatted without changing their values', async () => {
    await page.getByRole('button', { name: 'View v4', exact: true }).click(); await until(async () => /-\D*50[,.]000/.test(await table('BM28 profit statement').innerText()), 'negative profit');
    assert.equal(fixture.reports.get(4).totals.J, -34.48275862068966);
  });
  await check('CSV exports the selected snapshot and adds an Excel BOM', async () => {
    const waiting = page.waitForEvent('download'); await page.getByRole('button', { name: 'Export BM28 CSV', exact: true }).click(); const file = await waiting;
    assert.equal(file.suggestedFilename(), 'profit-report-4-v4.csv'); await file.saveAs(join(artifacts, file.suggestedFilename()));
    const bytes = await readFile(join(artifacts, file.suggestedFilename())); assert.deepEqual([...bytes.subarray(0, 3)], [239, 187, 191]); assert.match(bytes.toString('utf8'), /4,4,I,-50000/); assert.equal(fixture.exports.at(-1).reportId, 4);
  });
  await check('Creating without confirmations saves missing lines and a new provisional version', async () => {
    await page.getByRole('button', { name: 'Create BM28 report', exact: true }).click(); const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Confirm A coverage', { exact: false }).waitFor(); await dialog.getByRole('button', { name: 'Save provisional version', exact: true }).click(); await dialog.waitFor({ state: 'hidden' });
    const report = fixture.reports.get(Math.max(...fixture.reports.keys())); assert.equal(report.status, 'PROVISIONAL'); assert.ok(report.lines.every(line => line.amount === null && line.dataStatus === 'MISSING_DATA'));
    assert.equal(latest(reportPath).method, 'GET'); await page.getByText('A new provisional report version was saved.', { exact: true }).waitFor();
  });
  await check('Source evidence issues prevent confirming the affected revenue line', async () => {
    fixture.state.revenueIssue = true; await page.getByRole('button', { name: 'Create BM28 report', exact: true }).click();
    const dialog = page.getByRole('dialog'); await dialog.getByText('A completed refund lacks completion or revenue impact evidence.', { exact: true }).waitFor();
    assert.equal(await dialog.getByLabel('Confirm D coverage', { exact: false }).count(), 0); await dialog.getByRole('button', { name: 'Close', exact: true }).last().click(); fixture.state.revenueIssue = false;
  });
  await check('Stale preview digests are rejected; refreshing clears changed confirmations', async () => {
    await page.getByRole('button', { name: 'Create BM28 report', exact: true }).click(); await reconcileAll(); fixture.state.revenueRevision++;
    const dialog = page.getByRole('dialog'); await dialog.getByRole('button', { name: 'Save provisional version', exact: true }).click(); await dialog.getByText('Revenue evidence changed.', { exact: false }).waitFor();
    await dialog.getByRole('button', { name: 'Refresh source summaries', exact: true }).click();
    await until(async () => !(await dialog.getByLabel('Confirm A coverage', { exact: false }).isChecked()), 'fresh confirmation');
    await reconcileAll(); await dialog.getByRole('button', { name: 'Save provisional version', exact: true }).click(); await dialog.waitFor({ state: 'hidden' });
    const report = fixture.reports.get(Math.max(...fixture.reports.keys())); assert.equal(report.dataCompleteness, 'COMPLETE'); assert.equal(report.lines.find(line => line.code === 'F').dataStatus, 'NO_ACTIVITY');
    const create = fixture.calls.findLast(call => call.path === reportPath && call.method === 'POST'); assert.equal(create.body.expenseConfirmations.length, 6); assert.equal(create.body.revenueConfirmations.length, 4); assert.ok(create.body.revenueConfirmations.every(line => line.note && /^[a-f0-9]{64}$/.test(line.digest)));
  });
  await check('Checking detects source changes and a new reconciled version can be checked', async () => {
    fixture.state.forceReportError = 'REPORT_EXPENSES_CHANGED'; await page.getByRole('button', { name: 'Mark checked', exact: true }).click(); await page.getByText('Expense evidence changed.', { exact: false }).waitFor();
    await page.getByRole('button', { name: 'Create another version', exact: true }).click(); await reconcileAll(); const dialog = page.getByRole('dialog'); await dialog.getByRole('button', { name: 'Save provisional version', exact: true }).click(); await dialog.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Mark checked', exact: true }).click(); await until(async () => fixture.reports.get(Math.max(...fixture.reports.keys())).status === 'CHECKED' && await page.getByRole('button', { name: 'Mark checked', exact: true }).isDisabled(), 'checked snapshot');
    const report = fixture.reports.get(Math.max(...fixture.reports.keys())); assert.equal(report.status, 'CHECKED'); assert.ok(report.checkedAt);
  });
  await check('Later expense changes do not replace a saved snapshot', async () => {
    const report = fixture.reports.get(Math.max(...fixture.reports.keys())); const saved = structuredClone(report); fixture.expenses[0].amount += 10000; fixture.expenses[0].revision++;
    const before = fixture.calls.length;
    const reread = page.waitForResponse(response => new URL(response.url()).pathname === reportPath + '/' + report.id && response.request().method() === 'GET');
    await page.getByRole('button', { name: 'Refresh reports', exact: true }).click(); await until(() => fixture.calls.slice(before).some(call => call.path === reportPath + '/' + report.id && call.method === 'GET'), 'saved detail reread');
    assert.equal(await (await reread).finished(), null);
    const expected = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(saved.lines.find(line => line.code === 'H4').amount);
    assert.equal(await table('BM28 profit statement').getByRole('row').filter({ has: page.getByRole('cell', { name: 'H4', exact: true }) }).getByRole('cell').nth(3).innerText(), expected);
    assert.deepEqual(report, saved);
  });
  await check('Invalid service periods hide reports and block requests', async () => {
    await page.getByLabel('Service period from', { exact: false }).fill('2027-01-01'); await page.getByText('Choose valid service dates', { exact: false }).waitFor();
    const count = fixture.calls.length; await pause(250); assert.equal(fixture.calls.length, count); assert.equal(await table('BM28 profit statement').count(), 0); await page.getByLabel('Service period from', { exact: false }).fill('2026-12-01');
  });
  await check('Manage denial keeps saved reports readable and retry restores management without a modal', async () => {
    fixture.state.manageStatus = 403; await page.getByRole('button', { name: 'Create BM28 report', exact: true }).click(); await page.getByRole('dialog').getByRole('alert').waitFor();
    await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click(); await table('BM28 profit statement').waitFor(); assert.equal(await page.getByRole('button', { name: 'Create BM28 report', exact: true }).count(), 0);
    const deniedBefore = fixture.calls.length; await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await until(() => fixture.calls.slice(deniedBefore).some(call => call.path === reportPath + '/expense-summary' && call.method === 'GET'), 'manage retry still denied');
    assert.equal(await page.getByRole('button', { name: 'Create BM28 report', exact: true }).count(), 0);
    fixture.state.manageStatus = 500; await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await page.getByText('Could not load or save this report. Try again.', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Create BM28 report', exact: true }).count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Retry', exact: true }).isVisible(), true); await table('BM28 profit statement').waitFor();
    fixture.state.manageStatus = 200; const before = fixture.calls.length; await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await page.getByRole('button', { name: 'Create BM28 report', exact: true }).waitFor(); await page.getByRole('button', { name: 'Mark checked', exact: true }).waitFor();
    assert.ok(fixture.calls.slice(before).some(call => call.path === reportPath + '/expense-summary' && call.method === 'GET'));
    assert.equal(await page.getByText('Could not load or save this report. Try again.', { exact: true }).count(), 0);
  });
  await check('Read denial removes cached financial data and explicit retry recovers', async () => {
    fixture.state.readStatus = 403; await page.getByRole('button', { name: 'Refresh reports', exact: true }).click(); await page.getByRole('button', { name: 'Retry', exact: true }).waitFor();
    assert.equal(await table('BM28 profit statement').count(), 0); assert.equal(await table('Report versions').count(), 0);
    fixture.state.readStatus = 200; await page.getByRole('button', { name: 'Retry', exact: true }).click(); await table('BM28 profit statement').waitFor();
  });
  await check('Read-only delegated staff can view and export but cannot prepare or check', async () => {
    await page.getByRole('button', { name: 'Sign out', exact: true }).click(); await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
    fixture.state.identity.roles = ['SALES_STAFF']; fixture.state.identity.permissions = ['reports.read']; await signIn(); await profit();
    assert.equal(await page.getByRole('button', { name: 'Create BM28 report', exact: true }).count(), 0); assert.equal(await page.getByRole('button', { name: 'Mark checked', exact: true }).count(), 0); await page.getByRole('button', { name: 'Export BM28 CSV', exact: true }).waitFor();
  });
  await check('An export finishing after sign-out cannot start a browser download', async () => {
    await page.evaluate(() => {
      window.__bl065Download = { settled: false, clicked: false };
      const originalFetch = window.fetch; window.fetch = async function(...args) {
        const response = await originalFetch.apply(this, args); if (!String(args[0]).endsWith('/export')) return response;
        const originalBlob = response.blob.bind(response); response.blob = async () => {
          const blob = await originalBlob(); const originalSlice = blob.slice.bind(blob); blob.slice = (...sliceArgs) => {
            const part = originalSlice(...sliceArgs); const originalRead = part.arrayBuffer.bind(part); part.arrayBuffer = async () => { const bytes = await originalRead(); window.__bl065Download.settled = true; return bytes; }; return part;
          }; return blob;
        }; return response;
      };
      const originalClick = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function(...args) { window.__bl065Download.clicked = true; return originalClick.apply(this, args); };
    });
    fixture.state.holdExport = true; const before = downloads.length; const responded = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/export'));
    await page.getByRole('button', { name: 'Export BM28 CSV', exact: true }).click(); await until(() => fixture.heldExports.length === 1, 'held export');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click(); await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor(); fixture.state.holdExport = false; fixture.heldExports.splice(0).forEach(resolve => resolve());
    const response = await responded; assert.equal(await response.finished(), null); await page.waitForFunction(() => window.__bl065Download?.settled);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))); assert.equal(await page.evaluate(() => window.__bl065Download.clicked), false); assert.equal(downloads.length, before);
  });
  await check('Vietnamese, dark theme and mobile layouts keep expense and BM28 controls usable', async () => {
    fixture.state.identity.roles = ['ADMIN']; fixture.state.identity.permissions = ['expenses.manage', 'reports.read', 'reports.manage']; await signIn();
    await context.addCookies([{ name: 'cafeinn-locale', value: 'vi', url: base }]); await page.evaluate(() => localStorage.setItem('mantine-color-scheme-value', 'dark')); await page.setViewportSize({ width: 390, height: 844 });
    await go('/portal/expenses'); await table('Các khoản phân bổ chi phí').waitFor(); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: join(artifacts, 'expenses-mobile-vi-dark.png'), fullPage: true });
    await page.getByRole('button', { name: 'Ghi nhận chi phí', exact: true }).click(); await page.getByRole('dialog').getByLabel('Mã nguồn chi phí', { exact: false }).waitFor(); await page.screenshot({ path: join(artifacts, 'expense-form-mobile-vi-dark.png'), fullPage: true }); await page.getByRole('dialog').getByRole('button', { name: 'Đóng', exact: true }).last().click();
    await go('/portal/revenue'); await page.getByRole('tab', { name: 'Lợi nhuận (BM28)', exact: true }).click(); await page.getByLabel('Kỳ phục vụ từ ngày', { exact: false }).fill('2026-12-01'); await page.getByLabel('Kỳ phục vụ đến ngày', { exact: false }).fill('2026-12-31'); await table('Báo cáo lợi nhuận BM28').waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true); assert.equal(await page.locator('html').getAttribute('data-mantine-color-scheme'), 'dark'); await page.screenshot({ path: join(artifacts, 'profit-mobile-vi-dark.png'), fullPage: true });
  });
  await check('No uncaught browser exceptions', async () => assert.deepEqual(exceptions, []));
  results.status = 'passed'; results.exportCount = fixture.exports.length; results.downloadCount = downloads.length;
} catch (error) {
  results.status = 'failed'; results.failure = error.stack ?? String(error); console.error(results.failure); process.exitCode = 1;
  if (page && !page.isClosed()) await page.screenshot({ path: join(artifacts, 'failure.png'), fullPage: true }).catch(() => {});
} finally {
  await context?.close(); if (video) results.recording = await video.path(); await browser?.close();
  if (application && application.exitCode === null && application.signalCode === null) { const ended = once(application, 'exit'); application.kill(); await ended; }
  if (serverLog) await new Promise(resolve => serverLog.end(resolve));
  await fixture.close(); results.finishedAt = new Date().toISOString(); await writeFile(join(artifacts, 'results.json'), JSON.stringify(results, null, 2) + '\n');
  console.log('Verification artifacts: ' + artifacts);
}
