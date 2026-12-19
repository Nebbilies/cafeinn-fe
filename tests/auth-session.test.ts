import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { QueryClient } from '@tanstack/react-query';
import { readStaffLoginMarker, sessionQuery, signIn } from '../src/features/auth/api/auth.api.ts';

const staff = { id: 1, sessionId: crypto.randomUUID(), fullName: 'Staff', roles: ['Admin'], permissions: ['reports.view'] };

function mockServerLogins(context: TestContext) {
  let sessionId = staff.sessionId;
  context.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.endsWith('/auth/login')) sessionId = crypto.randomUUID();
    return Response.json({ ...staff, sessionId });
  });
}

function createClient(context: TestContext) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  context.after(() => client.clear());
  return client;
}

test('session refetch preserves the login generation when profile and permissions change', async context => {
  const client = createClient(context);
  let response = staff;
  context.mock.method(globalThis, 'fetch', async () => Response.json(response));
  const login = await signIn('staff', 'password');
  client.setQueryData(sessionQuery.queryKey, login);

  response = { ...staff, fullName: 'Updated staff', permissions: [] };
  const refreshed = await client.fetchQuery(sessionQuery);
  assert.notStrictEqual(refreshed, login);
  assert.equal(refreshed?.sessionGeneration, login.sessionGeneration);
  assert.equal(refreshed?.fullName, response.fullName);
  assert.deepEqual(refreshed?.permissions, []);
});

test('each successful login starts a new generation even with an identical account response', async context => {
  const client = createClient(context);
  context.mock.method(globalThis, 'fetch', async () => Response.json(staff));
  const first = await signIn('staff', 'password');
  client.setQueryData(sessionQuery.queryKey, first);
  const second = await signIn('staff', 'password');
  client.removeQueries({ queryKey: ['private'] });
  client.setQueryData(sessionQuery.queryKey, second);

  assert.equal(first.id, second.id);
  assert.notEqual(first.sessionGeneration, second.sessionGeneration);
  assert.equal((await client.fetchQuery(sessionQuery))?.sessionGeneration, second.sessionGeneration);
});

for (const boundary of ['logout', '401', 'cache removal', 'account change'] as const) {
  test(`${boundary} ends the previous session generation`, async context => {
    const client = createClient(context);
    let response = staff;
    let status = 200;
    context.mock.method(globalThis, 'fetch', async () => Response.json(response, { status }));
    const first = await client.fetchQuery(sessionQuery);
    assert.ok(first);

    if (boundary === 'logout') client.setQueryData(sessionQuery.queryKey, null);
    if (boundary === 'cache removal') client.removeQueries({ queryKey: ['private'] });
    if (boundary === 'account change') response = { ...staff, id: 2 };
    if (boundary === '401') {
      status = 401;
      assert.equal(await client.fetchQuery(sessionQuery), null);
      status = 200;
    }

    const next = await client.fetchQuery(sessionQuery);
    assert.ok(next);
    assert.notEqual(next.sessionGeneration, first.sessionGeneration);
  });
}

test('session generations are isolated between QueryClients', async context => {
  const first = createClient(context);
  const second = createClient(context);
  context.mock.method(globalThis, 'fetch', async () => Response.json(staff));
  const [a, b] = await Promise.all([first.fetchQuery(sessionQuery), second.fetchQuery(sessionQuery)]);
  assert.ok(a && b);
  assert.notEqual(a.sessionGeneration, b.sessionGeneration);
});

test('a same-account sign-in in another tab expires the generation used for review', async context => {
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {
    localStorage: { getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value) },
  } });
  context.after(() => { Reflect.deleteProperty(globalThis, 'window'); });
  mockServerLogins(context);
  const reviewingTab = createClient(context);
  const reviewed = await reviewingTab.fetchQuery(sessionQuery);
  await signIn('staff', 'password');
  const current = await reviewingTab.fetchQuery(sessionQuery);
  assert.ok(reviewed && current);
  assert.equal(current.id, reviewed.id);
  assert.notEqual(current.sessionGeneration, reviewed.sessionGeneration);
  assert.equal((await reviewingTab.fetchQuery(sessionQuery))?.sessionGeneration, current.sessionGeneration);
});

test('a failed marker publication cannot validate the previous login on a session refetch', async context => {
  let stored: string | null = null;
  let readOnly = false;
  const storage = {
    getItem: () => stored,
    setItem: (_key: string, value: string) => {
      if (readOnly) throw new Error('Storage is read-only');
      stored = value;
    },
    removeItem: () => { if (!readOnly) stored = null; },
  };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: storage } });
  context.after(() => { Reflect.deleteProperty(globalThis, 'window'); });
  mockServerLogins(context);
  const client = createClient(context);
  stored = 'invalid';
  assert.equal(readStaffLoginMarker(), undefined);
  const first = await signIn('staff', 'password');
  assert.equal(readStaffLoginMarker(), first.sessionGeneration);
  client.setQueryData(sessionQuery.queryKey, first);
  readOnly = true;
  const replacement = await signIn('staff', 'password');
  assert.equal(stored, first.loginMarker);
  assert.equal(replacement.loginMarker, undefined);
  const refreshed = await client.fetchQuery(sessionQuery);
  assert.ok(refreshed);
  assert.notEqual(refreshed.sessionGeneration, first.sessionGeneration);
  assert.equal(refreshed.loginMarker, undefined);
  readOnly = false;
  const next = await signIn('staff', 'password');
  assert.equal(readStaffLoginMarker(), next.sessionGeneration);
});
