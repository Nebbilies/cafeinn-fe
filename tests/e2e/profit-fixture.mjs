import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { ZodError } from 'zod';
import { expenseInputSchema, expensePatchSchema, expenseCancellationSchema, expenseSchema } from '../../src/features/expenses/api/expenses.schema.ts';
import { createProfitReportSchema, costCodes, revenueCodes, profitReportSchema } from '../../src/features/reports/api/profit-report.schema.ts';
import { expenseResponse, savedProfitReport } from '../support/profit-responses.ts';
import { collectionResponse, metricsResponse } from '../support/report-responses.ts';

// Isolated test HTTP server. No application imports this module; it never accesses a database.
export async function startProfitFixture() {
  const state = {
    authenticated: false,
    identity: { id: 1, fullName: 'Nguyễn Minh', roles: ['ADMIN'], permissions: ['expenses.manage', 'reports.read', 'reports.manage'] },
    expenseStatus: 200, readStatus: 200, manageStatus: 200, forceExpenseConflict: false, forceReportError: '',
    revenueRevision: 1, revenueIssue: false, zeroRevenue: false, holdExport: false,
  };
  const calls = []; const exports = []; const heldExports = [];
  const expenses = Array.from({ length: 12 }, (_, index) => ({ ...expenseResponse, id: index + 1,
    sourceCode: index ? `OPERATING/${index + 1}` : expenseResponse.sourceCode,
    category: index % 3 ? 'H5' : 'H4', amount: index ? 1000 + index : expenseResponse.amount,
  }));
  const reports = new Map(Array.from({ length: 12 }, (_, index) => {
    const id = index + 1; const kind = id === 2 ? 'missing' : id === 3 ? 'zero' : id === 4 ? 'loss' : 'complete';
    return [id, profitReportSchema.parse(savedProfitReport(kind, id))];
  }));
  const json = (response, body, status = 200, headers = {}) => {
    response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'private, no-store', ...headers }); response.end(JSON.stringify(body));
  };
  const failure = (response, status, code) => json(response, { error: { code } }, status);
  const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  function expenseGroups(period) {
    return costCodes.map(code => {
      const entries = expenses.filter(row => !row.voidedAt && row.category === code && row.occurredOn >= period.fromDate && row.occurredOn <= period.toDate).toSorted((a, b) => a.id - b.id);
      return { code, entries, recordedAmount: entries.reduce((total, row) => total + row.amount, 0), entryCount: entries.length,
        digest: digest([period, code, entries]), canConfirm: entries.every(row => row.sourceCode && row.allocationEndsOn) };
    });
  }
  function revenueGroups(period) {
    return revenueCodes.map((code, index) => ({ code, recordedAmount: state.zeroRevenue ? 0 : [100_000, 20_000, 30_000, 5_000][index],
      entryCount: state.zeroRevenue ? 0 : 1, digest: digest([period, code, state.revenueRevision, state.zeroRevenue, state.revenueIssue]),
      canConfirm: !(code === 'D' && state.revenueIssue),
      issues: code === 'D' && state.revenueIssue ? ['A completed refund lacks verified completion or revenue impact evidence.'] : [],
    }));
  }
  function paginated(rows, params) {
    const page = Number(params.get('page') ?? 1); const pageSize = Number(params.get('pageSize') ?? 10);
    return { items: rows.slice((page - 1) * pageSize, page * pageSize), pagination: { page, pageSize, totalItems: rows.length, totalPages: Math.ceil(rows.length / pageSize) } };
  }
  const statusCode = status => status === 401 ? 'SESSION_REQUIRED' : status === 403 ? 'FORBIDDEN' : 'INTERNAL_ERROR';
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://127.0.0.1'); const { pathname, searchParams: params } = url;
      const chunks = []; for await (const chunk of request) chunks.push(chunk);
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined;
      calls.push({ path: pathname, method: request.method, query: Object.fromEntries(params), ...(!pathname.includes('/auth/') && body && { body }) });
      if (pathname === '/api/v1/auth/login') {
        state.authenticated = true;
        return json(response, state.identity, 200, { 'set-cookie': 'cafeinn_session=bl065-fixture; Path=/; HttpOnly; SameSite=Lax' });
      }
      if (pathname === '/api/v1/auth/logout') {
        state.authenticated = false;
        return json(response, null, 200, { 'set-cookie': 'cafeinn_session=; Path=/; HttpOnly; Max-Age=0' });
      }
      if (!state.authenticated || !request.headers.cookie?.includes('cafeinn_session=bl065-fixture')) return failure(response, 401, 'SESSION_REQUIRED');
      if (pathname === '/api/v1/auth/session') return json(response, state.identity);
      const expensePath = pathname.startsWith('/api/v1/expenses');
      const management = !expensePath && (request.method === 'POST' || pathname.endsWith('-summary'));
      const permission = expensePath ? 'expenses.manage' : management ? 'reports.manage' : 'reports.read';
      if (!state.identity.permissions.includes(permission)) return failure(response, 403, 'FORBIDDEN');
      const status = expensePath ? state.expenseStatus : management ? state.manageStatus : state.readStatus;
      if (status !== 200) return failure(response, status, statusCode(status));
      if (pathname === '/api/v1/collection-refund-reports') return json(response, collectionResponse);
      if (pathname === '/api/v1/reports/operational-metrics') return json(response, metricsResponse);
      if (pathname === '/api/v1/expenses' && request.method === 'GET') {
        if ([...params.keys()].some(key => !['fromDate', 'toDate', 'category', 'status', 'sort', 'page', 'pageSize'].includes(key))) return failure(response, 400, 'INVALID_INPUT');
        const rows = expenses.filter(row => (!params.get('fromDate') || row.occurredOn >= params.get('fromDate'))
          && (!params.get('toDate') || row.occurredOn <= params.get('toDate')) && (!params.get('category') || row.category === params.get('category'))
          && (params.get('status') === 'all' || (params.get('status') === 'voided' ? row.voidedAt : !row.voidedAt)))
          .toSorted((a, b) => (a.occurredOn.localeCompare(b.occurredOn) * (params.get('sort') === 'occurredOn.asc' ? 1 : -1)) || a.id - b.id);
        return json(response, paginated(rows, params));
      }
      if (pathname === '/api/v1/expenses' && request.method === 'POST') {
        const input = expenseInputSchema.parse(body);
        if (expenses.some(row => row.sourceCode === input.sourceCode)) return failure(response, 409, 'EXPENSE_SOURCE_CONFLICT');
        const occurredOn = input.monthlyStatementReceivedOn && input.monthlyStatementReceivedOn > input.allocationEndsOn
          ? new Date(Date.UTC(Number(input.monthlyStatementReceivedOn.slice(0, 4)), Number(input.monthlyStatementReceivedOn.slice(5, 7)), 0)).toISOString().slice(0, 10) : input.allocationEndsOn;
        const row = expenseSchema.parse({ ...expenseResponse, ...input, monthlyStatementReceivedOn: input.monthlyStatementReceivedOn ?? null, documentNumber: input.documentNumber ?? null, allocationBasis: input.allocationBasis ?? null,
          id: expenses.length + 1, occurredOn, revision: 1, voidedAt: null });
        expenses.push(row); return json(response, row, 201);
      }
      const expenseMatch = pathname.match(/^\/api\/v1\/expenses\/(\d+)(\/cancel)?$/);
      if (expenseMatch) {
        const row = expenses.find(entry => entry.id === Number(expenseMatch[1])); if (!row) return failure(response, 404, 'EXPENSE_NOT_FOUND');
        if (request.method === 'GET') return json(response, row);
        if (state.forceExpenseConflict) { state.forceExpenseConflict = false; row.revision++; }
        const input = expenseMatch[2] ? expenseCancellationSchema.parse(body) : expensePatchSchema.parse(body);
        if (row.voidedAt || row.revision !== input.revision) return failure(response, 409, 'EXPENSE_STATE_CONFLICT');
        if (expenseMatch[2]) { row.voidedAt = new Date().toISOString(); row.revision++; return json(response, row); }
        if (input.sourceCode && row.sourceCode && input.sourceCode !== row.sourceCode) return failure(response, 409, 'EXPENSE_SOURCE_IMMUTABLE');
        const changes = Object.fromEntries(Object.entries(input).filter(([field]) => field !== 'revision' && field !== 'reason'));
        Object.assign(row, changes, { revision: row.revision + 1 }); return json(response, row);
      }
      if (pathname.endsWith('/expense-summary') || pathname.endsWith('/revenue-summary')) {
        const period = { fromDate: params.get('fromDate'), toDate: params.get('toDate') };
        return json(response, { ...period, ...(pathname.endsWith('/expense-summary')
          ? { categories: expenseGroups(period).map(group => ({ code: group.code, recordedAmount: group.recordedAmount, entryCount: group.entryCount, digest: group.digest, canConfirm: group.canConfirm })) } : { lines: revenueGroups(period) }) });
      }
      if (pathname === '/api/v1/profit-reports' && request.method === 'GET') {
        const rows = [...reports.values()].filter(row => (!params.get('fromDate') || row.fromDate >= params.get('fromDate'))
          && (!params.get('toDate') || row.toDate <= params.get('toDate')) && (!params.get('status') || row.status === params.get('status'))).toSorted((a, b) => b.id - a.id);
        return json(response, paginated(rows, params));
      }
      if (pathname === '/api/v1/profit-reports' && request.method === 'POST') {
        const input = createProfitReportSchema.parse(body);
        if (state.forceReportError) { const code = state.forceReportError; state.forceReportError = ''; return failure(response, 409, code); }
        const period = { fromDate: input.fromDate, toDate: input.toDate };
        const costs = expenseGroups(period); const revenue = revenueGroups(period);
        for (const confirmation of [...input.expenseConfirmations, ...input.revenueConfirmations]) {
          const group = [...costs, ...revenue].find(row => row.code === confirmation.code);
          if (confirmation.digest !== group.digest) return failure(response, 409, costCodes.includes(confirmation.code) ? 'REPORT_EXPENSES_CHANGED' : 'REPORT_REVENUE_CHANGED');
          if (!group.canConfirm) return failure(response, 409, 'REPORT_REVENUE_UNVERIFIED');
        }
        const id = Math.max(...reports.keys()) + 1; const saved = savedProfitReport('complete', id);
        Object.assign(saved, period, { notes: input.notes ?? null, status: 'PROVISIONAL', version: Math.max(0, ...[...reports.values()].filter(row => row.fromDate === input.fromDate && row.toDate === input.toDate).map(row => row.version)) + 1 });
        for (const line of saved.lines) {
          const group = [...costs, ...revenue].find(row => row.code === line.code);
          const confirmation = [...input.expenseConfirmations, ...input.revenueConfirmations].find(row => row.code === line.code);
          line.amount = confirmation ? group.recordedAmount : null;
          line.dataStatus = confirmation ? group.entryCount ? 'AVAILABLE' : 'NO_ACTIVITY' : 'MISSING_DATA';
          line.notes = confirmation?.note ?? null;
          if (line.expenseEvidence) Object.assign(line.expenseEvidence, { entries: group.entries, expenseDigest: group.digest, confirmedById: confirmation ? 1 : null });
          else Object.assign(line.revenueEvidence, { entries: group.entryCount ? [{ sourceId: line.code + ':fixture', amount: group.recordedAmount, occurredOn: input.toDate }] : [], revenueDigest: group.digest, confirmedById: confirmation ? 1 : null });
        }
        const values = Object.fromEntries(saved.lines.map(row => [row.code, row.amount]));
        const sum = codes => codes.some(code => values[code] === null) ? null : codes.reduce((total, code) => total + values[code], 0);
        const revenueTotal = sum(['A', 'B', 'C']); const E = revenueTotal === null || values.D === null ? null : revenueTotal - values.D;
        const G = E === null || values.F === null ? null : E - values.F; const H = sum(['H1', 'H2', 'H3', 'H4', 'H5']); const I = G === null || H === null ? null : G - H;
        saved.totals = { E, G, H, I, J: I === null || E === null || E === 0 ? null : I / E * 100, outcome: I === null ? null : I > 0 ? 'PROFIT' : I < 0 ? 'LOSS' : 'BREAK_EVEN' };
        saved.dataCompleteness = saved.lines.some(row => row.dataStatus === 'MISSING_DATA') ? 'MISSING_DATA' : 'COMPLETE';
        const parsed = profitReportSchema.parse(saved); reports.set(id, parsed); return json(response, parsed, 201);
      }
      const reportMatch = pathname.match(/^\/api\/v1\/profit-reports\/(\d+)(\/(check|export))?$/);
      if (reportMatch) {
        const report = reports.get(Number(reportMatch[1])); if (!report) return failure(response, 404, 'PROFIT_REPORT_NOT_FOUND');
        if (reportMatch[3] === 'check') {
          if (request.method !== 'POST') return failure(response, 405, 'METHOD_NOT_ALLOWED');
          if (state.forceReportError) { const code = state.forceReportError; state.forceReportError = ''; return failure(response, 409, code); }
          if (report.dataCompleteness !== 'COMPLETE') return failure(response, 409, 'REPORT_DATA_INCOMPLETE');
          report.status = 'CHECKED'; report.reviewerId = 1; report.checkedAt ??= new Date().toISOString(); return json(response, report);
        }
        if (reportMatch[3] === 'export') {
          if (state.holdExport) await new Promise(resolve => heldExports.push(resolve));
          const lines = report.lines.map(line => `${report.id},${report.version},${line.code},${line.amount ?? ''},${line.dataStatus}`);
          lines.push(`${report.id},${report.version},I,${report.totals.I ?? ''},`, `${report.id},${report.version},J,${report.totals.J ?? ''},`, `${report.id},${report.version},SCOPE,,${report.scope}`);
          exports.push({ reportId: report.id, version: report.version, action: 'REPORT_EXPORTED' });
          response.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="profit-report-${report.id}-v${report.version}.csv"` });
          return response.end('report_id,version,line,amount,data_status\r\n' + lines.join('\r\n') + '\r\n');
        }
        return json(response, report);
      }
      return failure(response, 404, 'NOT_FOUND');
    } catch (error) {
      return failure(response, error instanceof ZodError ? 400 : 500, error instanceof ZodError ? 'INVALID_INPUT' : 'INTERNAL_ERROR');
    }
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  return { origin: 'http://127.0.0.1:' + server.address().port, state, calls, exports, expenses, reports, heldExports,
    async close() { heldExports.splice(0).forEach(resolve => resolve()); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); } };
}
