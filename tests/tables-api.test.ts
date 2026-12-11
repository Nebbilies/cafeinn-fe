import assert from 'node:assert/strict';
import test from 'node:test';
import { listDirectory, saveDirectoryRecord, deleteDirectoryRecord } from '../src/features/tables/api/tables.api.ts';

const stamp = '2026-12-11T08:00:00.000Z';
const area = { id: 3, name: 'Acoustic', kind: 'ACOUSTIC', status: 'ACTIVE', tableCount: 1, createdAt: stamp, updatedAt: stamp };
const table = { id: 5, areaId: 3, areaName: 'Acoustic', areaStatus: 'ACTIVE', code: 'B05', seats: 4, status: 'ACTIVE', occupancy: 'VACANT', createdAt: stamp, updatedAt: stamp };

test('admin directory sends server filters and parses the paginated result', async (context) => {
  const pagination = { page: 2, pageSize: 25, totalItems: 30, totalPages: 2 };
  const signal = new AbortController().signal;
  const fetch = context.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    assert.ok(url.pathname.endsWith('/tables'));
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      page: '2', pageSize: '25', search: 'B05', sort: 'code.desc', status: 'ACTIVE', areaId: '3',
    });
    assert.equal(init?.signal, signal);
    return Response.json({ items: [table], pagination });
  });
  assert.deepEqual(await listDirectory('tables', {
    page: 2, pageSize: 25, search: ' B05 ', sort: 'code.desc', status: 'ACTIVE', areaId: 3,
  }, signal), { items: [table], pagination });
  assert.equal(fetch.mock.callCount(), 1);
});

test('validates mutations, accepts a 204 delete and propagates backend conflicts', async (context) => {
  const fetch = context.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (init?.method === 'POST') {
      assert.ok(url.pathname.endsWith('/areas'));
      assert.deepEqual(JSON.parse(String(init.body)), { name: 'Acoustic', kind: 'ACOUSTIC', status: 'ACTIVE' });
      return Response.json(area, { status: 201 });
    }
    assert.equal(init?.method, 'DELETE');
    if (url.pathname.endsWith('/areas/3')) {
      return Response.json({ error: { code: 'AREA_HAS_BOOKINGS', message: 'Area has bookings' } }, { status: 409 });
    }
    assert.ok(url.pathname.endsWith('/tables/5'));
    return new Response(null, { status: 204 });
  });
  await assert.rejects(saveDirectoryRecord({ mode: 'tables', body: { code: 'B05', seats: 0, areaId: 3, status: 'ACTIVE' } }));
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(await saveDirectoryRecord({ mode: 'areas', body: { name: ' Acoustic ', kind: 'ACOUSTIC', status: 'ACTIVE' } }), area);
  await assert.rejects(deleteDirectoryRecord('areas', 3), { status: 409, code: 'AREA_HAS_BOOKINGS' });
  assert.equal(await deleteDirectoryRecord('tables', 5), undefined);
});
