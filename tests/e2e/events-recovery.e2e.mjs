import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { setTimeout as pause } from 'node:timers/promises';
import ts from 'typescript';
import { chromium } from 'playwright-core';

// Runs the real workspace and IndexedDB against an isolated HTTP contract fixture.
// No backend or database is contacted.
const labels = JSON.parse(await readFile('src/shared/i18n/locales/en/common.json', 'utf8'));
const text = labels.events.schedules;
const source = await readFile('src/features/events/api/draft-recovery.store.ts', 'utf8');
const storeScript = 'window.recoveryStore = {}; (() => { const exports = window.recoveryStore;\n' +
  ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText + '\n})();';
const portProbe = createServer().listen(0, '127.0.0.1');
await once(portProbe, 'listening');
const port = portProbe.address().port;
await new Promise(resolve => portProbe.close(resolve));
const origin = `http://127.0.0.1:${port}`;
const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--hostname', '127.0.0.1', '--port', String(port)], {
  env: { ...process.env, NEXT_PUBLIC_API_BASE_URL: '/api/v1', NEXT_TELEMETRY_DISABLED: '1' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
app.stdout.on('data', data => { log += data; });
app.stderr.on('data', data => { log += data; });
let browser;
async function until(check, label, timeout = 60_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { if (await check()) return; await pause(100); }
  throw new Error('Timed out: ' + label);
}
const fixtureNow = Date.now();
const date = new Date(fixtureNow + 86_400_000).toISOString();
const program = { id: 1, areaId: 1, name: 'Current program', description: 'Program details', coverImageUrl: null,
  revision: 1, kind: 'RECURRING', startsAt: date, endsAt: new Date(fixtureNow + 90_000_000).toISOString(), status: 'PUBLISHED',
  recurringBatchId: null, publishedScheduleVersionId: null, createdAt: date, updatedAt: date, specialEvent: null,
  bookingAllowed: false, publicationState: 'UPDATING' };
function version(id, status = 'FINALIZED') {
  return { id, version: id, reason: null, status, programRevision: 1, slots: [], finalized: null, published: null,
    createdAt: date, updatedAt: date, snapshot: { musicCutoff: null, program: {
      name: id === 1 ? 'Historical copy' : 'Current copy', description: 'Details', kind: 'RECURRING',
      areaId: 1, startsAt: date, endsAt: program.endsAt, coverImageUrl: null,
    } } };
}
function page(items) { return { items, pagination: { page: 1, pageSize: 10, totalItems: items.length, totalPages: items.length ? 1 : 0 } }; }
try {
  await until(() => log.includes('Ready in') || log.includes('ready in'), 'Next.js startup');
  const executablePath = process.env.EVENTS_BROWSER_PATH ?? [
    'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ].find(path => existsSync(path));
  browser = await chromium.launch({ headless: true, ...(executablePath && { executablePath }) });
  const context = await browser.newContext();
  await context.addCookies([{ name: 'cafeinn-locale', value: 'en', url: origin }]);
  let versions = [version(2, 'DRAFT'), version(1)];
  let cookieAccount = 1;
  let submittedOwner;
  let acceptCreate = false;
  let switchDuringSave = false;
  let pagedHistory = false;
  let failHistoryPage = false;
  let historyPageReads = 0;
  let writes = 0;
  let notices = [];
  let invitations = [];
  await context.route('**/api/v1/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    let status = 200;
    let body = page([]);
    if (path.endsWith('/auth/session')) body = { id: cookieAccount, fullName: 'Event staff ' + cookieAccount, roles: ['EVENT_STAFF'], permissions: ['events.manage'] };
    else if (request.method() === 'PUT') {
      writes += 1;
      if (switchDuringSave) { cookieAccount = 2; switchDuringSave = false; }
      const multipart = request.headers()['content-type'].startsWith('multipart/form-data');
      const fields = multipart ? JSON.parse((await new Response(request.postDataBuffer(), {
        headers: { 'content-type': request.headers()['content-type'] },
      }).formData()).get('fields')) : request.postDataJSON();
      submittedOwner = fields.ownerAccountId;
      assert.notEqual(submittedOwner, cookieAccount);
      status = 409; body = { error: { code: 'DRAFT_OWNER_CHANGED' } };
    } else if (request.method() === 'POST' && acceptCreate && path.endsWith('/schedule-versions')) {
      writes += 1;
      program.revision += 1;
      body = { ...version(3, 'DRAFT'), programRevision: program.revision };
      versions = [body];
    } else if (request.method() === 'POST') { writes += 1; status = 503; body = { error: { code: 'UNAVAILABLE' } }; }
    else if (path === '/api/v1/programs/1') body = program;
    else if (path.endsWith('/schedule-versions')) {
      const requestedPage = Number(new URL(request.url()).searchParams.get('page'));
      if (pagedHistory && requestedPage === 2) historyPageReads += 1;
      if (pagedHistory && requestedPage === 2 && failHistoryPage) {
        status = 503; body = { error: { code: 'UNAVAILABLE' } };
      } else body = pagedHistory ? {
        items: [versions[requestedPage === 2 ? 1 : 0]],
        pagination: { page: requestedPage, pageSize: 10, totalItems: 11, totalPages: 2 },
      } : page(versions);
    }
    else if (/\/schedule-versions\/\d+$/.test(path)) body = versions.find(row => row.id === Number(path.split('/').at(-1)));
    else if (path.endsWith('/notifications')) body = page(notices);
    else if (path.endsWith('/invitations')) body = page(invitations);
    else if (path.includes('/public/')) { status = 404; body = { error: { code: 'PUBLIC_PROGRAM_NOT_FOUND' } }; }
    else if (path.includes('areas')) { status = 404; body = { error: { code: 'NOT_FOUND' } }; }
    await route.fulfill({ status, json: body });
  });
  const workspace = await context.newPage();
  await workspace.addInitScript(() => {
    window.blockStorage = true;
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (...args) => {
      if (window.blockStorage) throw new Error('Injected storage failure');
      return open(...args);
    };
  });
  await workspace.goto(origin + '/portal/events/1');
  await workspace.getByText(text.recoveryStorageError).waitFor();
  assert.equal(await workspace.getByRole('button', { name: text.actions.cancelProgram, exact: true }).isEnabled(), true);
  await workspace.addScriptTag({ content: storeScript });
  const draft = { base: version(2, 'DRAFT'), snapshot: version(2).snapshot, slots: [] };
  await workspace.evaluate(async draft => {
    window.blockStorage = false;
    await window.recoveryStore.writeRecovery('1:1:source', { owner: 1, generation: 'old', programId: 1, stamp: 'source',
      draft: { ...draft, image: new File(['cover bytes'], 'cover.png', { type: 'image/png' }) } });
  }, draft);
  await workspace.getByRole('button', { name: labels.retry, exact: true }).click();
  await workspace.evaluate(() => { window.blockStorage = true; });
  await workspace.getByRole('button', { name: new RegExp(text.recoveryRestore) }).click();
  await workspace.getByText(text.recoveryStorageError).waitFor();
  await workspace.evaluate(() => { window.blockStorage = false; });
  await workspace.getByRole('alert').filter({ hasText: text.recoveryStorageError }).getByRole('button', { name: labels.retry, exact: true }).click();
  await until(async () => await workspace.evaluate(async () => {
    const rows = await window.recoveryStore.readRecoveries('1:1');
    return rows.length === 1 && rows[0].key !== '1:1:source';
  }), 'restore persisted');
  const rows = await workspace.evaluate(async () => {
    const rows = await window.recoveryStore.readRecoveries('1:1');
    return Promise.all(rows.map(async row => ({ key: row.key, image: await row.value.draft.image.text() })));
  });
  assert.equal(rows[0].image, 'cover bytes');
  assert.notEqual(rows[0].key, '1:1:source');
  await workspace.getByRole('tab', { name: labels.events.workspace.schedulesTab }).click();
  await workspace.getByRole('button', { name: labels.events.invitations.actions.refresh, exact: true }).first().click();
  await until(async () => workspace.getByRole('button', { name: text.save, exact: true }).isEnabled(), 'restored draft reconciled');
  // The server must also bind the owner if the cookie switches after the session preflight.
  switchDuringSave = true;
  await workspace.getByRole('button', { name: text.save, exact: true }).click();
  await workspace.getByText(text.errors.DRAFT_OWNER_CHANGED).waitFor();
  assert.equal(submittedOwner, 1);
  cookieAccount = 1;
  await workspace.evaluate(async draft => {
    await window.recoveryStore.writeRecovery('1:1:other-workspace', { owner: 1, generation: 'other', programId: 1, stamp: 'other', draft });
    window.blockStorage = true;
  }, draft);
  await workspace.getByRole('button', { name: text.discard, exact: true }).click();
  await workspace.getByRole('dialog').getByRole('button', { name: text.discard, exact: true }).click();
  await workspace.getByText(text.recoveryStorageError).waitFor();
  await workspace.evaluate(() => { window.blockStorage = false; });
  await workspace.getByRole('alert').filter({ hasText: text.recoveryStorageError }).getByRole('button', { name: labels.retry, exact: true }).click();
  await until(async () => !(await workspace.getByText(text.recoveryStorageError).count()), 'clear retry');
  assert.deepEqual(await workspace.evaluate(async () => (await window.recoveryStore.readRecoveries('1:1')).map(row => row.key)), ['1:1:other-workspace']);
  console.log('PASS read/write/clear retries, cover recovery, draft-owner payload and workspace isolation');

  await workspace.evaluate(() => window.recoveryStore.removeRecovery('1:1:other-workspace', 'other'));
  await workspace.close();
  versions = [version(2), version(1)];
  const history = await context.newPage();
  await history.goto(origin + '/portal/events/1');
  await history.getByRole('tab', { name: labels.events.workspace.schedulesTab }).click();
  async function failCreate() {
    await history.getByRole('button', { name: text.actions.newVersion, exact: true }).click();
    const reason = history.getByRole('dialog').getByLabel(text.fields.reason);
    if (await reason.count()) await reason.fill('Create the next schedule');
    await history.getByRole('dialog').getByRole('button', { name: text.createDraft, exact: true }).click();
    await history.getByRole('dialog').getByText(text.uncertainWrite).waitFor();
    await history.getByRole('button', { name: labels.auth.closeDialog, exact: true }).click();
  }
  await failCreate();
  await history.getByRole('button', { name: /^v1 ·/ }).click();
  await history.getByRole('button', { name: labels.events.invitations.actions.refresh, exact: true }).first().click();
  await history.getByText('Historical copy', { exact: true }).waitFor();
  versions = [];
  await history.reload();
  await history.getByRole('tab', { name: labels.events.workspace.schedulesTab }).click();
  await failCreate();
  await history.getByRole('button', { name: labels.events.invitations.actions.refresh, exact: true }).first().click();
  await until(async () => history.getByRole('button', { name: text.actions.newVersion, exact: true }).isEnabled(), 'empty history reconciled');
  console.log('PASS historical detail verification and empty-history recovery after an uncertain write');
  await history.addScriptTag({ content: storeScript });
  await history.evaluate(draft => window.recoveryStore.writeRecovery('1:1:newer-workspace', {
    owner: 1, generation: 'newer', programId: 1, stamp: 'newer', draft,
  }), draft);
  acceptCreate = true;
  await history.getByRole('button', { name: text.actions.newVersion, exact: true }).click();
  await history.getByRole('dialog').getByRole('button', { name: text.createDraft, exact: true }).click();
  await until(async () => (await history.getByRole('dialog').count()) === 0, 'successful action in an empty older workspace');
  assert.deepEqual(await history.evaluate(async () => (await window.recoveryStore.readRecoveries('1:1')).map(row => row.key)), ['1:1:newer-workspace']);
  await history.evaluate(async () => {
    await window.recoveryStore.writeRecovery('1:1:newer-workspace', { stamp: 'replaced' });
    await window.recoveryStore.removeRecovery('1:1:newer-workspace', 'newer');
  });
  assert.equal(await history.evaluate(async () => (await window.recoveryStore.readRecoveries('1:1'))[0].value.stamp), 'replaced');
  await history.evaluate(() => { window.releaseRecovery = window.recoveryStore.holdRecovery('1:1:newer-workspace'); });
  await until(async () => history.evaluate(async () => (await navigator.locks.query()).held.some(lock => lock.name === 'cafeinn-draft:1:1:newer-workspace')), 'active recovery lease');
  await history.evaluate(() => window.recoveryStore.removeInactiveRecovery('1:1:newer-workspace', 'replaced'));
  assert.equal(await history.evaluate(async () => (await window.recoveryStore.readRecoveries('1:1')).length), 1);
  await history.evaluate(() => { window.releaseRecovery(); });
  await until(async () => history.evaluate(async () => !(await navigator.locks.query()).held.some(lock => lock.name === 'cafeinn-draft:1:1:newer-workspace')), 'recovery lease released');
  await history.evaluate(() => window.recoveryStore.removeInactiveRecovery('1:1:newer-workspace', 'replaced'));
  assert.equal(await history.evaluate(async () => (await window.recoveryStore.readRecoveries('1:1')).length), 0);
  console.log('PASS older workspace cleanup and conditional source deletion preserve newer recovery records');
  await history.close();
  acceptCreate = false;
  program.revision = 1;
  versions = [version(2, 'DRAFT'), version(1)];
  notices = [{ id: 1, event: 'PUBLISHED', versionId: 1, recipient: 'artist@example.com', status: 'UNCERTAIN',
    attempts: 1, lastAttemptAt: date, createdAt: date }];

  const recovery = await context.newPage();
  await recovery.addInitScript(() => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (...args) => {
      if (window.blockStorage) throw new Error('Injected storage failure');
      return open(...args);
    };
  });
  await recovery.goto(origin + '/portal/events/1');
  await recovery.addScriptTag({ content: storeScript });
  async function seedRecovery(key) {
    await recovery.evaluate(({ key, draft }) => window.recoveryStore.writeRecovery(key, {
      owner: 1, generation: 'source', programId: 1, stamp: 'source', draft,
    }), { key, draft });
    await recovery.reload();
    await recovery.addScriptTag({ content: storeScript });
    await recovery.getByRole('tab', { name: labels.events.workspace.schedulesTab }).click();
    await recovery.getByRole('button', { name: new RegExp(text.recoveryRestore) }).waitFor();
  }
  async function discardRecovery() {
    await recovery.getByRole('button', { name: text.discard, exact: true }).click();
    await recovery.getByRole('dialog').getByRole('button', { name: text.discard, exact: true }).click();
  }
  await seedRecovery('1:1:failed-restore');
  await recovery.getByRole('button', { name: new RegExp(text.delivery + ' ·') }).click();
  await recovery.getByText('artist@example.com', { exact: true }).waitFor();
  assert.equal(await recovery.getByRole('button', { name: text.retryNotice, exact: true }).isEnabled(), true);
  await recovery.evaluate(() => { window.blockStorage = true; });
  await recovery.getByRole('button', { name: new RegExp(text.recoveryRestore) }).click();
  await recovery.getByText(text.recoveryStorageError).waitFor();
  await recovery.evaluate(() => { window.blockStorage = false; });
  await discardRecovery();
  await until(async () => recovery.evaluate(async () => (await window.recoveryStore.readRecoveries('1:1')).length === 0), 'failed restore source discarded');

  await seedRecovery('1:1:locked-source');
  await recovery.evaluate(() => { window.releaseRecovery = window.recoveryStore.holdRecovery('1:1:locked-source'); });
  await until(async () => recovery.evaluate(async () => (await navigator.locks.query()).held.some(lock => lock.name === 'cafeinn-draft:1:1:locked-source')), 'source held');
  await recovery.getByRole('button', { name: new RegExp(text.recoveryRestore) }).click();
  await until(async () => recovery.evaluate(async () => (await window.recoveryStore.readRecoveries('1:1')).length === 2), 'locked source copied');
  await discardRecovery();
  await recovery.getByText(text.recoveryStorageError).waitFor();
  assert.equal(await recovery.getByRole('button', { name: text.discard, exact: true }).count(), 1);
  assert.deepEqual(await recovery.evaluate(async () => (await window.recoveryStore.readRecoveries('1:1')).map(row => row.key)), ['1:1:locked-source']);
  await recovery.evaluate(() => { window.releaseRecovery(); });
  await until(async () => recovery.evaluate(async () => !(await navigator.locks.query()).held.some(lock => lock.name === 'cafeinn-draft:1:1:locked-source')), 'source released');
  await recovery.getByRole('alert').filter({ hasText: text.recoveryStorageError }).getByRole('button', { name: labels.retry, exact: true }).click();
  await until(async () => recovery.evaluate(async () => (await window.recoveryStore.readRecoveries('1:1')).length === 0), 'locked-source discard retried');

  await seedRecovery('1:1:back-source');
  await recovery.getByRole('button', { name: new RegExp(text.recoveryRestore) }).click();
  await until(async () => recovery.evaluate(async () => {
    const rows = await window.recoveryStore.readRecoveries('1:1');
    return rows.length === 1 && rows[0].key !== '1:1:back-source';
  }), 'back draft persisted');
  await recovery.evaluate(() => { window.blockStorage = true; });
  const back = recovery.getByRole('link', { name: labels.events.workspace.backToEvents });
  await back.click();
  await recovery.getByRole('dialog').getByRole('button', { name: text.discard, exact: true }).click();
  await recovery.getByRole('dialog').getByText(text.recoveryStorageError).waitFor();
  await recovery.getByRole('dialog').getByRole('button', { name: labels.foundations.cancel, exact: true }).click();
  await back.click();
  await recovery.getByRole('dialog').waitFor();
  assert.equal(new URL(recovery.url()).pathname, '/portal/events/1');
  await recovery.evaluate(() => { window.blockStorage = false; });
  await recovery.getByRole('dialog').getByRole('button', { name: labels.retry, exact: true }).click();
  await recovery.waitForURL(origin + '/portal/events');
  assert.equal(await recovery.evaluate(async () => (await window.recoveryStore.readRecoveries('1:1')).length), 0);
  console.log('PASS inspection before restore, failed-restore discard, locked-source retry and Back confirmation after failed deletion');
  await recovery.close();

  pagedHistory = true;
  failHistoryPage = true;
  versions = [version(2), version(1)];
  const pagination = await context.newPage();
  await pagination.goto(origin + '/portal/events/1');
  await pagination.getByRole('tab', { name: labels.events.workspace.schedulesTab }).click();
  await pagination.getByRole('button', { name: text.actions.newVersion, exact: true }).click();
  await pagination.getByRole('dialog').getByLabel(text.fields.reason).fill('Create another version');
  await pagination.getByRole('dialog').getByRole('button', { name: text.createDraft, exact: true }).click();
  await pagination.getByRole('dialog').getByText(text.uncertainWrite).waitFor();
  await pagination.getByRole('button', { name: labels.auth.closeDialog, exact: true }).click();
  await pagination.getByRole('button', { name: '2', exact: true }).click();
  const pageError = pagination.getByRole('alert').filter({ hasNotText: text.uncertainWrite })
    .filter({ has: pagination.getByRole('button', { name: labels.retry, exact: true }) });
  await pageError.waitFor();
  assert.equal(await pagination.getByRole('button', { name: '1', exact: true }).count(), 1);
  const previousReads = historyPageReads;
  failHistoryPage = false;
  await pageError.getByRole('button', { name: labels.retry, exact: true }).click();
  await pagination.getByRole('button', { name: /^v1 ·/ }).waitFor();
  assert.ok(historyPageReads > previousReads);
  assert.equal(await pagination.getByRole('alert').filter({ hasText: text.uncertainWrite }).count(), 1);
  await pagination.getByRole('button', { name: '1', exact: true }).click();
  await pagination.getByRole('button', { name: /^v2 ·/ }).waitFor();
  console.log('PASS history-page retry preserves pagination and uncertain writes');
  await pagination.close();
  pagedHistory = false;

  versions = [{ ...version(2, 'DRAFT'), programRevision: 2 }];
  program.revision = 2;
  const comparison = await context.newPage();
  await comparison.goto(origin + '/portal/events/1');
  await comparison.addScriptTag({ content: storeScript });
  await comparison.evaluate(draft => window.recoveryStore.writeRecovery('1:1:comparison', {
    owner: 1, generation: 'source', programId: 1, stamp: 'source', draft,
  }), draft);
  await comparison.reload();
  await comparison.getByRole('button', { name: new RegExp(text.recoveryRestore) }).click();
  await comparison.getByRole('tab', { name: labels.events.workspace.schedulesTab }).click();
  await comparison.getByRole('button', { name: labels.events.invitations.actions.refresh, exact: true }).first().click();
  await comparison.getByRole('button', { name: text.compare, exact: true }).click();
  program.revision = 3;
  await comparison.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await comparison.getByRole('dialog').getByText(text.comparisonOutdated).waitFor();
  assert.equal(await comparison.getByRole('dialog').getByRole('button', { name: text.recoveryReplace, exact: true }).count(), 0);
  versions[0].programRevision = 3;
  await comparison.getByRole('dialog').getByRole('button', { name: labels.events.invitations.actions.refresh, exact: true }).click();
  await until(async () => !(await comparison.getByText(text.comparisonOutdated).count()), 'comparison refreshed');
  await comparison.getByRole('dialog').getByRole('button', { name: text.recoveryReplace, exact: true }).waitFor();
  await comparison.getByRole('button', { name: labels.auth.closeDialog, exact: true }).click();
  await comparison.getByRole('button', { name: text.discard, exact: true }).click();
  await comparison.getByRole('dialog').getByRole('button', { name: text.discard, exact: true }).click();
  console.log('PASS outdated comparison warning, refresh and replacement guard');
  await comparison.close();

  program.publicationState = 'PUBLISHED';
  invitations = [{ id: 1, programId: 1, artistId: 1, title: 'Confirmed artist', artistName: 'Test artist',
    startsAt: date, endsAt: program.endsAt, content: 'Performance', fee: 0, responseDeadline: date,
    status: 'ACCEPTED', respondedAt: date, createdAt: date, updatedAt: date,
    delivery: { status: 'SENT', attempts: 1, lastAttemptAt: date } }];
  for (const action of ['release', 'disrupt']) {
    cookieAccount = 1;
    const actor = await context.newPage();
    await actor.goto(origin + '/portal/events/1');
    await actor.getByRole('button', { name: text.lifecycle[action], exact: true }).click();
    await actor.getByRole('dialog').getByRole('textbox').fill('A reason reviewed by account one');
    cookieAccount = 2;
    const previousWrites = writes;
    await actor.getByRole('dialog').getByRole('button', { name: text.lifecycle[action + 'Confirm'], exact: true }).click();
    await until(async () => !(await actor.getByRole('dialog').count()), action + ' session rechecked');
    await actor.getByText('Event staff 2', { exact: true }).waitFor();
    assert.equal(writes, previousWrites);
    await actor.close();
  }
  cookieAccount = 1;
  const delivery = await context.newPage();
  await delivery.goto(origin + '/portal/events/1');
  await delivery.getByRole('tab', { name: labels.events.workspace.schedulesTab }).click();
  await delivery.getByRole('button', { name: new RegExp(text.delivery + ' ·') }).click();
  await delivery.getByRole('button', { name: text.retryNotice, exact: true }).click();
  cookieAccount = 2;
  const previousWrites = writes;
  await delivery.getByRole('dialog').getByRole('button', { name: text.retryNotice, exact: true }).click();
  await delivery.getByText('Event staff 2', { exact: true }).waitFor();
  await delivery.getByRole('tab', { name: labels.events.workspace.schedulesTab }).click();
  await delivery.getByRole('button', { name: new RegExp(text.delivery + ' ·') }).click();
  await delivery.getByText('artist@example.com', { exact: true }).waitFor();
  assert.equal(writes, previousWrites);
  await delivery.close();
  console.log('PASS preflight blocks release, disruption and delivery after an unobserved account switch');

  cookieAccount = 1;
  program.startsAt = new Date(fixtureNow - 3_600_000).toISOString();
  program.endsAt = new Date(fixtureNow - 1).toISOString();
  const ended = await context.newPage();
  await ended.goto(origin + '/portal/events/1');
  await ended.getByRole('button', { name: text.actions.cancelProgram, exact: true }).click();
  await ended.getByRole('dialog').getByRole('textbox').waitFor();
  console.log('PASS ended programs retain access to the reasoned cancellation workflow');
  await ended.close();
} catch (error) {
  console.error(log.slice(-3000));
  throw error;
} finally {
  await browser?.close();
  app.kill();
}
