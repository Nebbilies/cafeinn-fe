import { createServer } from 'node:http';
import { once } from 'node:events';
import { collectionResponse, metricsResponse, auditDetailResponse } from '../support/report-responses.ts';

// Test-only HTTP responses. The application never imports this fixture server.
export async function startReportFixture() {
  const state = {
    authenticated: false,
    identity: { id: 1, fullName: 'Nguyễn Minh', roles: ['ADMIN'], permissions: ['reports.read', 'audit.read'] },
    reportStatus: 200, metricsStatus: 200, auditStatus: 200, exportStatus: 200,
    reportMode: 'default', auditRows: 24, detailMode: 'room', holdExport: false,
  };
  const calls = [];
  const exports = [];
  const heldExports = [];
  const sourceRows = [
    ...Array.from({ length: 20 }, (_, index) => ({
      kind: 'COLLECTION', id: index + 1, transactionId: index + 1, orderId: 2,
      occurredAt: '2026-12-06T00:00:00.000Z', source: 'ORDER_ITEMS', method: 'CASH', shiftId: 1, amount: '3000',
    })),
    { ...collectionResponse.items[0], id: 21, transactionId: 21, source: 'EVENT_SURCHARGE', amount: '20000' },
    { ...collectionResponse.items[0], id: 22, transactionId: 22, source: 'ROOM_RENTAL', amount: '40000' },
    { ...collectionResponse.items[0], id: 23, transactionId: 23, orderId: 3, source: 'ROOM_RENTAL', amount: '10000' },
    { ...collectionResponse.items[1], id: 42 },
  ].reverse();
  const json = (response, body, status = 200, headers = {}) => {
    response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'private, no-store', ...headers });
    response.end(JSON.stringify(body));
  };
  const failure = (response, status, code) => json(response, { error: { code } }, status);
  const server = createServer(async (request, response) => {
    try {
      // Resolve relative request targets against the fixture's loopback host.
      const url = new URL(request.url, 'http://127.0.0.1');
      const { pathname, searchParams: params } = url;
      calls.push({ path: pathname, query: Object.fromEntries(params), method: request.method });
      if (pathname === '/api/v1/auth/login' && request.method === 'POST') {
        state.authenticated = true;
        return json(response, state.identity, 200, { 'set-cookie': 'cafeinn_session=bl064-fixture; Path=/; HttpOnly; SameSite=Lax' });
      }
      if (pathname === '/api/v1/auth/logout') {
        state.authenticated = false;
        return json(response, null, 200, { 'set-cookie': 'cafeinn_session=; Path=/; HttpOnly; Max-Age=0' });
      }
      if (!state.authenticated || !request.headers.cookie?.includes('cafeinn_session=bl064-fixture')) {
        return failure(response, 401, 'SESSION_REQUIRED');
      }
      if (pathname === '/api/v1/auth/session') return json(response, state.identity);
      const isAudit = pathname.startsWith('/api/v1/audit-logs');
      if (!state.identity.permissions.includes(isAudit ? 'audit.read' : 'reports.read')) {
        return failure(response, 403, 'FORBIDDEN');
      }
      if (pathname.endsWith('/export')) {
        const allowed = isAudit
          ? ['from', 'to', 'employeeId', 'action', 'entityType', 'entityId', 'sort']
          : ['from', 'to', 'groupBy', 'method', 'source', 'eventId', 'shiftId', 'orderId'];
        if ([...params.keys()].some(key => !allowed.includes(key))) return failure(response, 400, 'INVALID_INPUT');
        if (state.holdExport) await new Promise(resolve => heldExports.push(resolve));
        if (state.exportStatus !== 200) {
          return failure(response, state.exportStatus, state.exportStatus === 422
            ? isAudit ? 'AUDIT_EXPORT_TOO_LARGE' : 'COLLECTION_REPORT_TOO_LARGE'
            : state.exportStatus === 401 ? 'SESSION_REQUIRED' : 'FORBIDDEN');
        }
        const body = isAudit
          ? '"id","created_at","actor","action"\r\n"9007199254740993","2026-12-06T12:00:00.000Z","Nguyễn Minh","ROOM_EXTENDED"\r\n'
          : '"record_type","data_status","order_id","collected_vnd","refunded_vnd","net_vnd"\r\n"REPORT","MISSING_DATA",,,,\r\n"MOVEMENT",,41,0,15000,-15000\r\n';
        exports.push({ action: 'REPORT_EXPORTED', entityType: isAudit ? 'AuditLogExport' : 'CollectionRefundReport', filters: Object.fromEntries(params) });
        response.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${isAudit ? 'audit-logs' : 'collection-refund-report'}.csv"` });
        return response.end(body);
      }
      if (pathname === '/api/v1/collection-refund-reports') {
        if (state.reportStatus !== 200) return failure(response, state.reportStatus, state.reportStatus === 403 ? 'FORBIDDEN' : state.reportStatus === 401 ? 'SESSION_REQUIRED' : 'UNAVAILABLE');
        const data = structuredClone(collectionResponse);
        const page = Number(params.get('page') ?? 1);
        const pageSize = Number(params.get('pageSize') ?? 10);
        const rows = state.reportMode === 'empty' ? [] : state.reportMode === 'short' ? sourceRows.slice(0, 2) : sourceRows;
        data.viewerId = state.identity.id;
        data.filters = Object.fromEntries([...params].filter(([key]) => key !== 'page' && key !== 'pageSize'));
        data.items = rows.slice((page - 1) * pageSize, page * pageSize);
        data.pagination = { page, pageSize, totalItems: rows.length, totalPages: Math.ceil(rows.length / pageSize) };
        if (state.reportMode === 'empty') {
          data.summary = { ...data.summary, collected: '0', refunded: '0', net: '0', orderCount: 0, fullyCollectedOrderCount: 0, partiallyCollectedOrderCount: 0, unclassifiedOrderCount: 0, averagePayment: '0.00', sources: data.summary.sources.map(row => ({ ...row, collected: '0', refunded: '0', net: '0' })) };
          data.buckets = [];
          data.dataStatus = 'COMPLETE';
          data.issues = [];
          data.bestSellingItems = { status: 'COMPLETE', items: [] };
        }
        if (state.reportMode === 'large') {
          data.summary.collected = '9007199254740993';
          data.summary.averagePayment = '4503599627370496.50';
        }
        if (['method', 'source', 'eventId', 'shiftId'].some(key => params.has(key))) {
          data.bestSellingItems = { status: 'FILTERED_OUT', items: [] };
        }
        return json(response, data);
      }
      if (pathname === '/api/v1/reports/operational-metrics') {
        if (state.metricsStatus !== 200) return failure(response, state.metricsStatus, state.metricsStatus === 403 ? 'FORBIDDEN' : 'UNAVAILABLE');
        const data = state.reportMode === 'empty'
          ? { averagePreparationMinutes: null, events: [], roomUtilization: [], artists: [], shifts: [], dataStatus: 'COMPLETE', issues: [] }
          : metricsResponse;
        return json(response, data);
      }
      if (pathname === '/api/v1/audit-logs') {
        if (state.auditStatus !== 200) return failure(response, state.auditStatus, state.auditStatus === 401 ? 'SESSION_REQUIRED' : state.auditStatus === 403 ? 'FORBIDDEN' : 'UNAVAILABLE');
        const page = Number(params.get('page') ?? 1);
        const pageSize = Number(params.get('pageSize') ?? 10);
        const summary = {
          id: auditDetailResponse.id, createdAt: auditDetailResponse.createdAt,
          actor: auditDetailResponse.actor, action: auditDetailResponse.action,
          entityType: auditDetailResponse.entityType, entityId: auditDetailResponse.entityId,
        };
        const rows = Array.from({ length: state.auditRows }, (_, index) => ({
          ...summary, actor: { id: 1, fullName: 'Nguyễn Minh' }, id: String(9007199254740993n + BigInt(index)),
        }));
        return json(response, { items: rows.slice((page - 1) * pageSize, page * pageSize), pagination: { page, pageSize, totalItems: rows.length, totalPages: Math.ceil(rows.length / pageSize) } });
      }
      if (/^\/api\/v1\/audit-logs\/\d+$/.test(pathname)) {
        if (state.auditStatus !== 200) return failure(response, state.auditStatus, state.auditStatus === 403 ? 'FORBIDDEN' : 'UNAVAILABLE');
        return json(response, {
          ...auditDetailResponse, id: pathname.split('/').at(-1), actor: { id: 1, fullName: 'Nguyễn Minh' },
          ...(state.detailMode === 'change' ? { action: 'RECORD_UPDATED', details: { before: { status: 'DRAFT' }, after: { status: 'PUBLISHED' } } } : {}),
        });
      }
      failure(response, 404, 'NOT_FOUND');
    } catch {
      if (!response.headersSent) failure(response, 500, 'INTERNAL_ERROR');
      else response.end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    origin: 'http://127.0.0.1:' + server.address().port, state, calls, exports, heldExports,
    async close() {
      heldExports.splice(0).forEach(resolve => resolve());
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    },
  };
}
