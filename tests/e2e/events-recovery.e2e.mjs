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
const startsAt = Date.now() + 24 * 60 * 60 * 1000;
const date = new Date(startsAt).toISOString();
const endsAt = new Date(startsAt + 60 * 60 * 1000).toISOString();
const program = { id: 1, areaId: 1, name: 'Current program', description: 'Program details', coverImageUrl: null,
  revision: 1, kind: 'RECURRING', startsAt: date, endsAt, status: 'PUBLISHED',
  recurringBatchId: null, publishedScheduleVersionId: null, createdAt: date, updatedAt: date, specialEvent: null,
  bookingAllowed: false, publicationState: 'UPDATING' };
function version(id, status = 'FINALIZED') {
  return { id, version: id, reason: null, status, programRevision: 1, slots: [], finalized: null, published: null,
    createdAt: date, updatedAt: date, snapshot: { musicCutoff: null, program: {
      name: id === 1 ? 'Historical copy' : 'Current copy', description: 'Details', kind: 'RECURRING',
      areaId: 1, startsAt: date, endsAt: program.endsAt, coverImageUrl: null,
    } } };
}
function page(items, number = 1) {
  return { items: items.slice((number - 1) * 10, number * 10),
    pagination: { page: number, pageSize: 10, totalItems: items.length, totalPages: Math.ceil(items.length / 10) } };
}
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
  let writes = 0;
  let notices = [];
  let invitations = [];
  let failSecondPage = false;
  let secondPageReads = 0;
  await context.route('**/api/v1/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    let status = 200;
    let body = page([]);
    if (path.endsWith('/auth/session')) body = { id: cookieAccount, fullName: 'Event staff ' + cookieAccount, roles: ['EVENT_STAFF'], permissions: ['events.manage'] };
    else if (request.method() === 'PUT') {
      writes += 1;
      if (switchDuringSave) { cookieAccount = 2; switchDuringSave = false; }
      const multipart = request.headers()['content-type'].startsWith('multipart/form-data');
      const form = multipart ? await new Response(request.postDataBuffer(), {
        headers: { 'content-type': request.headers()['content-type'] },
      }).formData() : null;
      const fields = form ? JSON.parse(form.get('fields')) : request.postDataJSON();
      if (form) {
        assert.ok(form.get('image') instanceof File);
        assert.equal(Object.hasOwn(fields.snapshot.program, 'coverImageUrl'), false);
      }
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
      const number = Number(url.searchParams.get('page') ?? 1);
      if (number === 2) secondPageReads += 1;
      if (number === 2 && failSecondPage) { status = 503; body = { error: { code: 'UNAVAILABLE' } }; }
      else body = page(versions, number);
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
  await workspace.getByRole('button', { name: labels.events.workspace.programActions, exact: true }).click();
  assert.equal(await workspace.getByRole('menuitem', { name: text.actions.cancelProgram, exact: true }).isEnabled(), true);
  await workspace.keyboard.press('Escape');
  await workspace.addScriptTag({ content: storeScript });
  const draft = { base: version(2, 'DRAFT'), snapshot: version(2).snapshot, slots: [] };
  await workspace.evaluate(async draft => {
    window.blockStorage = false;
    await window.recoveryStore.writeRecovery('1:1:source', { owner: 1, generation: 'old', programId: 1, stamp: 'source',
      draft: {
        ...draft, snapshot: { ...draft.snapshot, program: { ...draft.snapshot.program, coverImageUrl: '' } },
        image: new File(['cover bytes'], 'cover.png', { type: 'image/png' }),
      } });
    await window.recoveryStore.writeRecovery('1:1:unreadable', { owner: 1, generation: 'old', programId: 1,
      stamp: 'unreadable', draft: {} });
  }, draft);
  await workspace.getByRole('button', { name: labels.retry, exact: true }).click();
  await workspace.getByRole('tab', { name: labels.events.workspace.schedulesTab }).click();
  const restore = workspace.getByRole('button', { name: text.recoveryRestore.replace('{{version}}', '2'), exact: true });
  await restore.waitFor();
  await workspace.getByText(text.unreadableRecovery, { exact: true }).waitFor();
  await workspace.getByText(text.guestView, { exact: true }).waitFor();
  await workspace.getByRole('button', { name: new RegExp(text.delivery) }).click();
  await workspace.getByText(text.deliveryNote).waitFor();
  assert.equal(await workspace.getByRole('button', { name: text.actions.addSlot, exact: true }).count(), 0);
  await workspace.evaluate(() => { window.blockStorage = true; });
  await restore.click();
  await workspace.getByText(text.recoveryStorageError).waitFor();
  await workspace.evaluate(() => { window.blockStorage = false; });
  await workspace.getByRole('alert').filter({ hasText: text.recoveryStorageError }).getByRole('button', { name: labels.retry, exact: true }).click();
  await until(async () => await workspace.evaluate(async () => {
    const rows = await window.recoveryStore.readRecoveries('1:1');
    return rows.length === 2 && !rows.some(row => row.key === '1:1:source');
  }), 'restore persisted');
  const rows = await workspace.evaluate(async () => {
    const rows = await window.recoveryStore.readRecoveries('1:1');
    const recovered = rows.find(row => row.key !== '1:1:unreadable');
    return { keys: rows.map(row => row.key), image: await recovered.value.draft.image.text(),
      coverImageUrl: recovered.value.draft.snapshot.program.coverImageUrl };
  });
  assert.ok(rows.keys.includes('1:1:unreadable'));
  assert.equal(rows.image, 'cover bytes');
  assert.equal(rows.coverImageUrl, null);
  await workspace.evaluate(() => window.recoveryStore.removeRecovery('1:1:unreadable', 'unreadable'));
  await workspace.getByRole('tab', { name: labels.events.workspace.schedulesTab }).click();
  await workspace.getByRole('button', { name: labels.events.invitations.actions.refresh, exact: true }).first().click();
  await until(async () => workspace.getByRole('button', { name: text.save, exact: true }).isEnabled(), 'restored draft reconciled');
  // Bind the draft owner even if the cookie switches after the session preflight.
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
  await workspace.getByText(text.discardStorageError).waitFor();
  await workspace.evaluate(() => { window.blockStorage = false; });
  await workspace.getByRole('alert').filter({ hasText: text.discardStorageError }).getByRole('button', { name: labels.retry, exact: true }).click();
  await until(async () => workspace.evaluate(async () => {
    const records = await window.recoveryStore.readRecoveries('1:1');
    return records.length === 1 && records[0].key === '1:1:other-workspace';
  }), 'clear retry preserves the other workspace');
  console.log('PASS storage retries, legacy cover recovery beside an unreadable draft, cookie-account binding and workspace isolation');

  await workspace.evaluate(() => window.recoveryStore.removeRecovery('1:1:other-workspace', 'other'));
  await workspace.close();

  program.coverImageUrl = '';
  versions = [{ ...version(2, 'DRAFT'), snapshot: null }, version(1)];
  const legacy = await context.newPage();
  await legacy.goto(origin + '/portal/events/1');
  await legacy.getByRole('tab', { name: labels.events.workspace.schedulesTab }).click();
  await legacy.getByRole('button', { name: text.initialize, exact: true }).click();
  const coverDialog = legacy.getByRole('dialog', { name: text.editSnapshot });
  await coverDialog.locator('input[type="file"]').setInputFiles({
    name: 'replacement.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMBAJ+a0S0AAAAASUVORK5CYII=', 'base64'),
  });
  await coverDialog.getByRole('button', { name: text.apply, exact: true }).click();
  switchDuringSave = true;
  await legacy.getByRole('button', { name: text.save, exact: true }).click();
  await legacy.getByText(text.errors.DRAFT_OWNER_CHANGED).waitFor();
  cookieAccount = 1;
  await legacy.addScriptTag({ content: storeScript });
  await legacy.getByRole('button', { name: text.discard, exact: true }).click();
  await legacy.getByRole('dialog').getByRole('button', { name: text.discard, exact: true }).click();
  await until(async () => legacy.evaluate(async () =>
    (await window.recoveryStore.readRecoveries('1:1')).length === 0), 'replacement cover draft discarded');
  await legacy.close();
  console.log('PASS the legacy program form sends the replacement cover without its old empty URL');

  program.coverImageUrl = null;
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
  await history.getByRole('combobox', { name: text.currentVersion, exact: true }).selectOption('1');
  await history.getByRole('button', { name: labels.events.invitations.actions.refresh, exact: true }).first().click();
  await history.getByRole('button', { name: text.versionInformation, exact: true }).click();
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

  acceptCreate = false;
  versions = Array.from({ length: 11 }, (_, index) => ({
    ...version(11 - index), programRevision: program.revision,
  }));
  await history.reload();
  await history.getByRole('tab', { name: labels.events.workspace.schedulesTab }).click();
  await failCreate();
  failSecondPage = true;
  await history.getByRole('button', { name: '2', exact: true }).click();
  const pageError = history.getByRole('alert').filter({ hasText: text.historyReadFailed });
  await pageError.waitFor();
  assert.equal(await history.getByRole('button', { name: '1', exact: true }).isVisible(), true);
  const previousReads = secondPageReads;
  failSecondPage = false;
  await pageError.getByRole('button', { name: labels.retry, exact: true }).click();
  await pageError.waitFor({ state: 'hidden' });
  assert.equal(secondPageReads, previousReads + 1);
  await history.getByText(text.uncertainWrite, { exact: true }).waitFor();
  console.log('PASS history retry refetches page two and preserves write uncertainty');

  const recoveryKey = '1:1:failed-restore';
  const retainedDraft = { ...draft, base: { ...version(2, 'DRAFT'), programRevision: program.revision } };
  versions = [retainedDraft.base];
  await history.addScriptTag({ content: storeScript });
  const seedRecovery = () => history.evaluate(({ key, draft }) => window.recoveryStore.writeRecovery(key, {
    owner: 1, generation: 'source', programId: 1, stamp: 'restored-source', draft,
  }), { key: recoveryKey, draft: retainedDraft });
  await seedRecovery();
  const discardPage = await context.newPage();
  await discardPage.addInitScript(() => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (...args) => {
      if (window.blockStorage) throw new Error('Injected storage failure');
      return open(...args);
    };
  });
  await discardPage.goto(origin + '/portal/events/1');
  const restoreDiscard = discardPage.getByRole('button', {
    name: text.recoveryRestore.replace('{{version}}', '2'), exact: true,
  });
  await restoreDiscard.waitFor();
  await discardPage.evaluate(() => { window.blockStorage = true; });
  await restoreDiscard.click();
  await discardPage.getByText(text.recoveryStorageError).waitFor();
  const back = discardPage.getByRole('link', { name: labels.events.workspace.backToEvents, exact: true });
  await back.click();
  await discardPage.getByRole('dialog').getByRole('button', {
    name: labels.events.workspace.discardAndLeave, exact: true,
  }).click();
  const discardError = discardPage.getByRole('alert').filter({ hasText: text.discardStorageError });
  await discardError.waitFor();
  await back.click();
  assert.equal(new URL(discardPage.url()).pathname, '/portal/events/1');
  await discardPage.evaluate(() => { window.blockStorage = false; });
  await discardError.getByRole('button', { name: labels.retry, exact: true }).click();
  await discardPage.waitForURL(origin + '/portal/events');
  assert.deepEqual(await history.evaluate(() => window.recoveryStore.readRecoveries('1:1')), []);

  await seedRecovery();
  await history.evaluate(key => { window.releaseRecovery = window.recoveryStore.holdRecovery(key); }, recoveryKey);
  await until(async () => history.evaluate(key => navigator.locks.query().then(locks =>
    locks.held.some(lock => lock.name === 'cafeinn-draft:' + key)), recoveryKey), 'source is actively locked');
  await discardPage.goto(origin + '/portal/events/1');
  await restoreDiscard.click();
  await until(async () => history.evaluate(async () =>
    (await window.recoveryStore.readRecoveries('1:1')).length === 2), 'restored copy saved without deleting active source');
  await back.click();
  await discardPage.getByRole('dialog').getByRole('button', {
    name: labels.events.workspace.discardAndLeave, exact: true,
  }).click();
  const retained = discardPage.getByRole('dialog', { name: labels.events.workspace.recoverySourceRetainedTitle });
  await retained.getByText(text.recoverySourceRetained).waitFor();
  assert.equal(new URL(discardPage.url()).pathname, '/portal/events/1');
  assert.deepEqual(await history.evaluate(async () =>
    (await window.recoveryStore.readRecoveries('1:1')).map(row => row.key)), [recoveryKey]);
  await retained.getByRole('button', { name: labels.events.workspace.backToEvents, exact: true }).click();
  await discardPage.waitForURL(origin + '/portal/events');
  await history.evaluate(key => {
    window.releaseRecovery();
    return window.recoveryStore.removeRecovery(key, 'restored-source');
  }, recoveryKey);
  console.log('PASS failed restore discard, guarded Back retry and active source warning');

  await seedRecovery();
  await discardPage.goto(origin + '/portal/events/1');
  await restoreDiscard.click();
  program.revision += 1;
  versions = [{ ...retainedDraft.base, programRevision: program.revision }];
  await discardPage.getByRole('button', { name: labels.events.invitations.actions.refresh, exact: true }).first().click();
  await discardPage.getByRole('button', { name: text.compare, exact: true }).click();
  const comparison = discardPage.getByRole('dialog', { name: text.compare });
  await comparison.getByText(text.freshServerCopy, { exact: true }).waitFor();

  program.revision += 1;
  versions = [{ ...retainedDraft.base, programRevision: program.revision }];
  await discardPage.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    window.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    window.dispatchEvent(new Event('visibilitychange'));
    delete document.visibilityState;
  });
  await comparison.getByText(text.outdatedComparisonHeading, { exact: true }).waitFor();
  assert.equal(await comparison.getByRole('button', { name: text.recoveryReplace, exact: true }).count(), 0);
  await comparison.getByRole('button', { name: labels.events.invitations.actions.refresh, exact: true }).click();
  await comparison.getByText(text.freshServerCopy, { exact: true }).waitFor();
  await until(async () => comparison.getByRole('button', { name: text.recoveryReplace, exact: true }).isEnabled(),
    'replacement enabled after refreshing current server copy');
  console.log('PASS comparison marks a superseded revision and refreshes before replacement');

  await discardPage.getByRole('button', { name: labels.auth.closeDialog, exact: true }).click();
  await discardPage.getByRole('button', { name: text.discard, exact: true }).click();
  await discardPage.getByRole('dialog').getByRole('button', { name: text.discard, exact: true }).click();
  await until(async () => history.evaluate(async () =>
    (await window.recoveryStore.readRecoveries('1:1')).length === 0), 'comparison draft discarded');
  await discardPage.close();
  await history.close();

  program.publicationState = 'PUBLISHED';
  invitations = [{ id: 1, programId: 1, artistId: 1, title: 'Confirmed artist', artistName: 'Test artist',
    startsAt: date, endsAt: program.endsAt, content: 'Performance', fee: 0, responseDeadline: date,
    status: 'ACCEPTED', respondedAt: date, createdAt: date, updatedAt: date,
    delivery: { status: 'SENT', attempts: 1, lastAttemptAt: date } }];
  notices = [{ id: 1, event: 'PUBLISHED', versionId: 1, recipient: 'artist@example.com', status: 'UNCERTAIN',
    attempts: 1, lastAttemptAt: date, createdAt: date }];
  for (const action of ['release', 'disrupt']) {
    cookieAccount = 1;
    const actor = await context.newPage();
    await actor.goto(origin + '/portal/events/1');
    if (action === 'disrupt') {
      await actor.getByRole('button', { name: labels.events.workspace.programActions, exact: true }).click();
      await actor.getByRole('menuitem', { name: text.lifecycle.disrupt, exact: true }).click();
    } else await actor.getByRole('button', { name: text.lifecycle.release, exact: true }).click();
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
  await delivery.getByRole('button', { name: new RegExp(text.delivery) }).click();
  await delivery.getByRole('button', { name: text.retryNotice, exact: true }).click();
  cookieAccount = 2;
  const previousWrites = writes;
  await delivery.getByRole('dialog').getByRole('button', { name: text.retryNotice, exact: true }).click();
  await delivery.getByText('Event staff 2', { exact: true }).waitFor();
  await delivery.getByRole('tab', { name: labels.events.workspace.schedulesTab }).click();
  await delivery.getByRole('button', { name: new RegExp(text.delivery) }).click();
  await delivery.getByText('artist@example.com', { exact: true }).waitFor();
  assert.equal(writes, previousWrites);
  await delivery.close();
  console.log('PASS preflight blocks release, disruption and delivery after an unobserved account switch');

  cookieAccount = 1;
  program.startsAt = new Date(Date.now() - 3_600_000).toISOString();
  program.endsAt = new Date(Date.now() - 1).toISOString();
  const ended = await context.newPage();
  await ended.goto(origin + '/portal/events/1');
  await ended.getByRole('button', { name: labels.events.workspace.programActions, exact: true }).click();
  await ended.getByRole('menuitem', { name: text.actions.cancelProgram, exact: true }).click();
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
