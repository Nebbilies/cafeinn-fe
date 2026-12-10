import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createWriteStream } from 'node:fs';
import { cp, mkdir as makeDirectory, mkdtemp, readFile as readBytes, realpath, rm, writeFile as writeText } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, resolve, join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { startReportFixture } from './report-fixture.mjs';

// Production UI + real HTTP fixture transport. This suite never accesses MySQL.
const runName = new Date().toISOString().replaceAll(/[:.]/g, '-');
const artifacts = resolve(process.env.BL064_ARTIFACT_DIR ?? 'test-results/bl-064', runName);
await makeDirectory(artifacts, { recursive: true });
const results = {
  branch: execFileSync('git', ['branch', '--show-current'], { encoding: 'utf8' }).trim(),
  commit: execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim(),
  includesUncommittedChanges: Boolean(execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim()),
  generatedAt: new Date().toISOString(),
  environment: 'Production Next.js build, Chromium, isolated HTTP fixture API, recorded browser video',
  limitations: 'Fixture API responses verify frontend workflows and HTTP contracts. Real database calculations and audit persistence are not exercised.',
  checks: [], status: 'running',
};
const fixture = await startReportFixture();
const environment = { ...process.env, NEXT_PUBLIC_API_BASE_URL: '/api/v1', API_UPSTREAM_ORIGIN: fixture.origin, NEXT_TELEMETRY_DISABLED: '1' };
const nextCli = resolve('node_modules/next/dist/bin/next');
let buildDirectory;
let application;
let browser;
let context;
let page;
let video;
const exceptions = [];
const downloads = [];

async function check(name, work) {
  await work();
  results.checks.push({ name, status: 'passed' });
  console.log('PASS ' + name);
  if (page && !page.isClosed()) {
    await page.evaluate(caption => {
      let label = document.getElementById('bl064-verification-caption');
      if (!label) {
        label = document.createElement('div');
        label.id = 'bl064-verification-caption';
        label.style.cssText = 'position:fixed;bottom:6px;left:6px;right:6px;z-index:2147483647;background:#202725;color:white;padding:6px 10px;font:12px system-ui;pointer-events:none';
        document.body.append(label);
      }
      label.textContent = 'BL-064 · fixture API · ' + caption;
    }, name);
    await pause(180);
  }
}

async function until(predicate, label, timeout = 20_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await pause(100);
  }
  throw new Error('Timed out: ' + label);
}

async function runBuild() {
  // Next also writes TypeScript metadata into its project, so run it against a copy under out/.
  const buildRoot = join(await realpath('.'), 'out');
  await makeDirectory(buildRoot, { recursive: true });
  assert.equal(await realpath(buildRoot), buildRoot, 'The test build directory must stay inside the checkout');
  buildDirectory = await mkdtemp(join(buildRoot, '.bl-064-'));
  const buildInputs = ['src', 'public', 'tests', 'next.config.ts', 'next-env.d.ts', 'package.json', 'tsconfig.json'];
  for (const entry of buildInputs) {
    await cp(entry, join(buildDirectory, entry), { recursive: true });
  }

  const log = createWriteStream(join(artifacts, 'build.log'));
  const child = spawn(process.execPath, [nextCli, 'build'], { cwd: buildDirectory, env: environment, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.pipe(log, { end: false });
  child.stderr.pipe(log, { end: false });
  const [code] = await once(child, 'exit');
  log.end();
  assert.equal(code, 0, 'Production build failed; see build.log');
}

try {
  console.log('Building the production frontend for the isolated fixture API…');
  await check('Production build', runBuild);
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const base = 'http://127.0.0.1:' + port;
  const serverLog = createWriteStream(join(artifacts, 'server.log'));
  application = spawn(process.execPath, [nextCli, 'start', '--hostname', '127.0.0.1', '--port', String(port)], { cwd: buildDirectory, env: environment, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  application.stdout.pipe(serverLog);
  application.stderr.pipe(serverLog);
  await until(async () => { try { return (await fetch(base + '/login')).ok; } catch { return false; } }, 'production server startup');
  const assets = new Set();
  for (const path of ['/login', '/portal/revenue', '/portal/audit-log']) {
    await check('Smoke HTTP 200: ' + path, async () => {
      const response = await fetch(base + path);
      assert.equal(response.status, 200);
      const html = await response.text();
      assert.match(html, /<html/);
      for (const match of html.matchAll(/(?:src|href)="([^\"]+\.(?:js|css)(?:\?[^\"]*)?)"/g)) assets.add(match[1].replaceAll('&amp;', '&'));
    });
  }
  await check('Smoke JavaScript and CSS assets', async () => {
    assert.ok(assets.size > 0);
    for (const path of assets) assert.equal((await fetch(new URL(path, base))).status, 200, path);
    results.assetCount = assets.size;
  });
  await check('Production foundations preview stays unavailable', async () => assert.equal((await fetch(base + '/dev/foundations')).status, 404));

  browser = await chromium.launch({ headless: true, ...(process.env.BL064_BROWSER_PATH ? { executablePath: process.env.BL064_BROWSER_PATH } : {}) });
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, recordVideo: { dir: artifacts, size: { width: 1440, height: 1000 } }, acceptDownloads: true });
  await context.addCookies([{ name: 'cafeinn-locale', value: 'en', url: base }]);
  page = await context.newPage();
  page.setDefaultTimeout(20_000);
  video = page.video();
  page.on('pageerror', error => exceptions.push(error.message));
  page.on('download', download => downloads.push(download));
  const from = () => page.getByLabel('From date and time');
  const to = () => page.getByLabel('To date and time');
  const table = name => page.getByRole('table', { name, exact: true });
  const latest = path => fixture.calls.filter(call => call.path === path).at(-1);
  const go = path => page.goto(base + path);
  const cashPath = '/api/v1/collection-refund-reports';
  const auditPath = '/api/v1/audit-logs';
  async function signIn() {
    await go('/login');
    await page.locator('input[name="identifier"]').fill('bl064-test');
    await page.locator('input[name="password"]').fill('Bl064-test-password');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('tab', { name: 'Collections & refunds (BM27)' }).waitFor();
    await table('Collection and refund reconciliation').waitFor();
  }
  await check('Sign in and load BM27 through the production HTTP rewrite', signIn);
  await check('BM27 totals, distinct orders, source split, original refund order and negative item returns', async () => {
    await page.getByText('Successful collections', { exact: true }).first().waitFor();
    assert.ok((await page.locator('body').innerText()).includes('cash flow, not profit'));
    assert.match(await table('Collections and refunds by source').innerText(), /130|60,000|60\.000/);
    assert.match(await table('Collection and refund reconciliation').innerText(), /Refund[\s\S]*41/);
    assert.match(await table('Top-selling items').innerText(), /Coffee[\s\S]*-1/);
    assert.equal(fixture.exports.length, 0);
    assert.equal(latest(cashPath).query.groupBy, 'day');
    assert.equal(latest(cashPath).query.method, undefined);
    await page.screenshot({ path: join(artifacts, 'revenue-desktop.png'), fullPage: true, animations: 'disabled' });
  });
  await check('Reconciliation page uses server paging and recovers when totals shrink', async () => {
    await page.getByLabel('Movement pages').getByRole('button', { name: '2', exact: true }).click();
    await until(() => latest(cashPath)?.query.page === '2', 'movement page 2');
    fixture.state.reportMode = 'short';
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await until(() => latest(cashPath)?.query.page === '1', 'movement page recovery');
    fixture.state.reportMode = 'default';
  });
  await check('Every BM27 filter uses backend names and filters reset the movement page', async () => {
    await from().fill('2026-12-01T00:00');
    await to().fill('2026-12-31T23:59');
    await page.getByLabel('Group by', { exact: true }).selectOption('month');
    await page.getByLabel('Payment method', { exact: true }).selectOption('BANK_TRANSFER');
    await page.getByLabel('Source', { exact: true }).selectOption('EVENT_SURCHARGE');
    await page.getByLabel('Event ID', { exact: true }).fill('12');
    await page.getByLabel('Shift ID', { exact: true }).fill('3');
    await page.getByLabel('Order ID', { exact: true }).fill('41');
    await until(() => latest(cashPath)?.query.orderId === '41', 'selected filters');
    assert.deepEqual(latest(cashPath).query, { from: '2026-12-01T00:00:00+07:00', to: '2027-01-01T00:00:00+07:00', groupBy: 'month', method: 'BANK_TRANSFER', source: 'EVENT_SURCHARGE', eventId: '12', shiftId: '3', orderId: '41', page: '1', pageSize: '20' });
    await page.getByText('Item ranking does not apply', { exact: false }).waitFor();
    assert.equal(await page.getByRole('heading', { name: 'Top-selling items', exact: true }).count(), 0);
  });
  await check('BM27 CSV uses all selected filters, adds BOM and preserves reconciliation bytes', async () => {
    const downloaded = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export CSV', exact: true }).click();
    const file = await downloaded;
    await file.saveAs(join(artifacts, 'bm27.csv'));
    const bytes = await readBytes(join(artifacts, 'bm27.csv'));
    assert.deepEqual([...bytes.subarray(0, 3)], [239, 187, 191]);
    assert.match(bytes.toString('utf8'), /"MOVEMENT",,41,0,15000,-15000/);
    const exported = fixture.exports.at(-1);
    assert.equal(exported.entityType, 'CollectionRefundReport');
    assert.equal(exported.filters.orderId, '41');
    assert.equal(exported.filters.page, undefined);
    assert.equal(exported.filters.format, undefined);
  });
  await check('Invalid IDs, excessive periods and unsupported dates hide report data and block requests', async () => {
    await page.getByLabel('Order ID', { exact: true }).fill('1e2');
    await page.getByText('Choose a valid period', { exact: false }).waitFor();
    const count = fixture.calls.filter(call => call.path === cashPath).length;
    await pause(250);
    assert.equal(fixture.calls.filter(call => call.path === cashPath).length, count);
    assert.equal(await table('Collection and refund reconciliation').count(), 0);
    await page.getByLabel('Order ID', { exact: true }).fill('41');
    await to().fill('2028-01-01T00:00');
    await page.getByText('Choose a valid period', { exact: false }).waitFor();
    await to().fill('2038-01-19T10:14');
    assert.equal(await page.getByRole('button', { name: 'Export CSV', exact: true }).count(), 0);
    await to().fill('2026-12-31T23:59');
    await table('Collection and refund reconciliation').waitFor();
  });
  await check('Operational metrics use inclusive final milliseconds and only date filters', async () => {
    await page.getByRole('tab', { name: 'Operational metrics', exact: true }).click();
    await table('Room utilization').waitFor();
    assert.deepEqual(latest('/api/v1/reports/operational-metrics').query, { from: '2026-12-01T00:00:00+07:00', to: '2026-12-31T23:59:59.999+07:00' });
    await page.getByText('No recorded preparation samples', { exact: true }).waitFor();
    assert.match(await table('Events').innerText(), /20%/);
    assert.match(await table('Room utilization').innerText(), /50%/);
    assert.match(await table('Cash discrepancies').innerText(), /-\D*5[,.]000/);
    await page.getByText('Some expected cash amounts are estimates', { exact: false }).waitFor();
    await page.screenshot({ path: join(artifacts, 'operational-metrics.png'), fullPage: true, animations: 'disabled' });
  });
  await check('Zero-data metrics preserve null preparation and explicit empty states', async () => {
    fixture.state.reportMode = 'empty';
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await table('Room utilization').waitFor({ state: 'detached' });
    await page.getByText('No recorded preparation samples', { exact: true }).waitFor();
    assert.ok(await page.getByText('No records for the selected period.', { exact: true }).count() >= 4);
  });
  await check('Empty BM27 keeps zero totals and a finite average', async () => {
    await go('/portal/revenue');
    await page.getByText('Average collected per order', { exact: true }).waitFor();
    const text = await page.locator('body').innerText();
    assert.ok(!text.includes('NaN') && !text.includes('Infinity'));
    assert.equal(await table('Collection and refund reconciliation').count(), 0);
  });
  await check('Large monetary strings retain all digits and fractional average precision', async () => {
    fixture.state.reportMode = 'large';
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await page.getByText('₫9,007,199,254,740,993', { exact: false }).waitFor();
    assert.ok((await page.locator('body').innerText()).includes('4,503,599,627,370,496.5'));
    fixture.state.reportMode = 'default';
  });
  await check('Revenue 503 refresh preserves cached data and retry recovers', async () => {
    fixture.state.reportStatus = 503;
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await page.getByText('Could not refresh the report.', { exact: false }).waitFor();
    await table('Collection and refund reconciliation').waitFor();
    fixture.state.reportStatus = 200;
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await page.getByText('Could not refresh the report.', { exact: false }).waitFor({ state: 'detached' });
  });
  await check('Revenue 403 removes cached data and exports until a successful retry', async () => {
    fixture.state.reportStatus = 403;
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await page.getByText('Access denied.', { exact: true }).waitFor();
    assert.equal(await table('Collection and refund reconciliation').count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Export CSV', exact: true }).count(), 0);
    fixture.state.reportStatus = 200;
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await table('Collection and refund reconciliation').waitFor();
  });
  await check('Audit summary paging, localized actions and separate exact-ID detail request', async () => {
    await go('/portal/audit-log');
    await table('History').waitFor();
    await page.getByLabel('Audit history pages').getByRole('button', { name: '2', exact: true }).click();
    await until(() => latest(auditPath)?.query.page === '2', 'audit page 2');
    await page.getByRole('button', { name: 'Details', exact: true }).first().click();
    await page.getByRole('dialog').getByText('oldExpectedCheckout', { exact: false }).waitFor();
    const call = fixture.calls.findLast(call => /^\/api\/v1\/audit-logs\/\d+$/.test(call.path));
    assert.equal(call.path, '/api/v1/audit-logs/9007199254741013');
    assert.ok((await page.getByRole('dialog').innerText()).includes('120, 135'));
    await page.screenshot({ path: join(artifacts, 'audit-room-details.png'), fullPage: true, animations: 'disabled' });
    await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  });
  await check('Invalid audit filter values keep applied results and never reach the API', async () => {
    await page.getByLabel('Employee ID', { exact: true }).fill('1e2');
    assert.equal(await page.getByRole('button', { name: 'Apply', exact: true }).isDisabled(), true);
    const calls = fixture.calls.filter(call => call.path === auditPath).length;
    await pause(200);
    assert.equal(fixture.calls.filter(call => call.path === auditPath).length, calls);
    await table('History').waitFor();
    await page.getByLabel('Employee ID', { exact: true }).fill('1');
    await page.getByLabel('Entity ID', { exact: true }).fill('9007199254740992');
    assert.equal(await page.getByRole('button', { name: 'Apply', exact: true }).isDisabled(), true);
  });
  await check('Audit filters preserve exact IDs, include the selected final minute and reset page', async () => {
    await page.getByLabel('Entity ID', { exact: true }).fill('7');
    await page.getByLabel('Entity type', { exact: true }).fill('RoomRental');
    await page.getByLabel('Action', { exact: true }).selectOption('ROOM_EXTENDED');
    await page.getByLabel('Sort order', { exact: true }).selectOption('oldest');
    await from().fill('2026-12-01T00:00');
    await to().fill('2026-12-31T23:59');
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await until(() => latest(auditPath)?.query.action === 'ROOM_EXTENDED', 'applied audit filters');
    assert.deepEqual(latest(auditPath).query, { from: '2026-12-01T00:00:00+07:00', to: '2027-01-01T00:00:00+07:00', employeeId: '1', action: 'ROOM_EXTENDED', entityType: 'RoomRental', entityId: '7', sort: 'oldest', page: '1', pageSize: '20' });
  });
  await check('Audit supports optional dates and exports active filters without pagination', async () => {
    await from().fill('');
    await to().fill('');
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await until(() => latest(auditPath)?.query.from === undefined, 'unbounded audit history');
    const downloaded = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export CSV', exact: true }).click();
    const file = await downloaded;
    await file.saveAs(join(artifacts, 'audit.csv'));
    const bytes = await readBytes(join(artifacts, 'audit.csv'));
    assert.deepEqual([...bytes.subarray(0, 3)], [239, 187, 191]);
    assert.match(bytes.toString('utf8'), /9007199254740993/);
    assert.match(bytes.toString('utf8'), /Nguyễn Minh/);
    assert.deepEqual(fixture.exports.at(-1).filters, { employeeId: '1', action: 'ROOM_EXTENDED', entityType: 'RoomRental', entityId: '7', sort: 'oldest' });
  });
  await check('Audit detail renders approved before/after changes and related references', async () => {
    fixture.state.detailMode = 'change';
    await page.getByRole('button', { name: 'Details', exact: true }).first().click();
    await page.getByRole('dialog').getByText('DRAFT', { exact: false }).waitFor();
    await page.getByRole('dialog').getByText('PUBLISHED', { exact: false }).waitFor();
    await page.screenshot({ path: join(artifacts, 'audit-before-after.png'), fullPage: true, animations: 'disabled' });
    await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  });
  await check('Audit page recovers when totals shrink and preserves cached rows on 503', async () => {
    await page.getByLabel('Audit history pages').getByRole('button', { name: '2', exact: true }).click();
    await until(() => latest(auditPath)?.query.page === '2', 'audit page 2');
    fixture.state.auditRows = 1;
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await until(() => latest(auditPath)?.query.page === '1', 'audit page recovery');
    fixture.state.auditStatus = 503;
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await page.getByText('Could not refresh the report.', { exact: false }).waitFor();
    await table('History').waitFor();
    fixture.state.auditStatus = 200;
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await page.getByText('Could not refresh the report.', { exact: false }).waitFor({ state: 'detached' });
  });
  await check('Audit export limits show the backend error without creating a download', async () => {
    fixture.state.exportStatus = 422;
    const count = downloads.length;
    await page.getByRole('button', { name: 'Export CSV', exact: true }).click();
    await page.getByText('More than 10,000 audit entries match.', { exact: false }).waitFor();
    assert.equal(downloads.length, count);
    fixture.state.exportStatus = 200;
  });
  await check('Audit 401 closes details, removes private rows and recovers only after retry', async () => {
    await page.getByRole('button', { name: 'Details', exact: true }).first().click();
    await page.getByRole('dialog').waitFor();
    fixture.state.auditStatus = 401;
    await page.evaluate(() => {
      window.dispatchEvent(new Event('offline'));
      window.dispatchEvent(new Event('online'));
    });
    await page.getByText('Access denied.', { exact: true }).waitFor();
    assert.equal(await table('History').count(), 0);
    assert.equal(await page.getByRole('dialog').count(), 0);
    fixture.state.auditStatus = 200;
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await table('History').waitFor();
  });
  await check('Revenue download finishing after sign-out is suppressed', async () => {
    await go('/portal/revenue');
    await table('Collection and refund reconciliation').waitFor();
    await page.evaluate(() => {
      const observation = { settled: false, bomRead: false, downloadAttempted: false };
      window.__bl064ExportObservation = observation;
      const readBuffer = Blob.prototype.arrayBuffer;
      const click = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () {
        if (this.download) observation.downloadAttempted = true;
        return click.call(this);
      };
      Blob.prototype.arrayBuffer = function () {
        const reading = readBuffer.call(this);
        if (this.size === 3) {
          Blob.prototype.arrayBuffer = readBuffer;
          const channel = new MessageChannel();
          // Run after the BOM read's promise continuations, including the download guard.
          channel.port1.onmessage = () => {
            HTMLAnchorElement.prototype.click = click;
            channel.port1.close();
            channel.port2.close();
            observation.settled = true;
          };
          reading.then(() => {
            observation.bomRead = true;
            channel.port2.postMessage(null);
          }, () => channel.port2.postMessage(null));
        }
        return reading;
      };
    });
    fixture.state.holdExport = true;
    const count = downloads.length;
    const exportResponse = page.waitForResponse(response => new URL(response.url()).pathname === cashPath + '/export');
    await page.getByRole('button', { name: 'Export CSV', exact: true }).click();
    await until(() => fixture.heldExports.length === 1, 'held export');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
    fixture.state.holdExport = false;
    fixture.heldExports.splice(0).forEach(resolve => resolve());
    const response = await exportResponse;
    assert.equal(response.status(), 200);
    assert.equal(await response.finished(), null);
    await page.waitForFunction(() => window.__bl064ExportObservation?.settled === true);
    const observation = await page.evaluate(() => window.__bl064ExportObservation);
    assert.equal(observation.bomRead, true, 'The export must finish reading its BOM prefix');
    assert.equal(observation.downloadAttempted, false, 'Export attempted a browser download after sign-out');
    assert.equal(downloads.length, count);
  });
  await check('Delegated read permissions allow reports without an ADMIN role', async () => {
    fixture.state.identity.roles = ['SALES_STAFF'];
    await signIn();
    await go('/portal/audit-log');
    await table('History').waitFor();
  });
  await check('Missing read permission prevents report requests even for ADMIN', async () => {
    fixture.state.identity = { ...fixture.state.identity, roles: ['ADMIN'], permissions: ['audit.read'] };
    const count = fixture.calls.filter(call => call.path === cashPath).length;
    await go('/portal/revenue');
    await page.waitForURL(base + '/portal/audit-log');
    await table('History').waitFor();
    assert.equal(fixture.calls.filter(call => call.path === cashPath).length, count);
    fixture.state.identity.permissions = ['reports.read', 'audit.read'];
  });
  await check('Vietnamese labels, dark theme and narrow layouts remain usable', async () => {
    await context.addCookies([{ name: 'cafeinn-locale', value: 'vi', url: base }]);
    await page.evaluate(() => localStorage.setItem('mantine-color-scheme-value', 'dark'));
    await page.setViewportSize({ width: 390, height: 844 });
    await go('/portal/revenue');
    await page.getByText('Thu ròng trong kỳ', { exact: true }).first().waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    assert.equal(await page.locator('html').getAttribute('data-mantine-color-scheme'), 'dark');
    await page.screenshot({ path: join(artifacts, 'revenue-mobile-vi-dark.png'), fullPage: true, animations: 'disabled' });
    await go('/portal/audit-log');
    await page.getByRole('button', { name: 'Chi tiết', exact: true }).first().waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await page.screenshot({ path: join(artifacts, 'audit-mobile-vi-dark.png'), fullPage: true, animations: 'disabled' });
  });
  await check('No uncaught browser exceptions', async () => assert.deepEqual(exceptions, []));
  results.exportCount = fixture.exports.length;
  results.downloadCount = downloads.length;
  results.status = 'passed';
} catch (error) {
  results.status = 'failed';
  results.failure = error.stack ?? String(error);
  console.error(results.failure);
  if (page && !page.isClosed()) await page.screenshot({ path: join(artifacts, 'failure.png'), fullPage: true }).catch(() => {});
  process.exitCode = 1;
} finally {
  await context?.close();
  if (video) results.recording = await video.path();
  await browser?.close();
  if (application?.pid && application.exitCode === null && application.signalCode === null) {
    const stopped = once(application, 'exit');
    application.kill();
    await stopped;
  }
  await fixture.close();
  if (buildDirectory) {
    const buildRoot = join(await realpath('.'), 'out');
    assert.equal(dirname(await realpath(buildDirectory)), buildRoot, 'Refusing to remove anything outside the test build directory');
    await rm(buildDirectory, { recursive: true, force: true, maxRetries: 3 });
  }
  results.finishedAt = new Date().toISOString();
  await writeText(join(artifacts, 'results.json'), JSON.stringify(results, null, 2) + '\n');
  console.log('Verification artifacts: ' + artifacts);
}
