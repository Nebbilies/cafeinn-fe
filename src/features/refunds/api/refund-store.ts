import { orderCode } from '../../room-bookings/fixture.ts';
import { shiftCashOf, shiftCode } from '../../shifts/fixture.ts';
import type { FixtureAccount } from '../../room-bookings/fixture.ts';
import type {
  CreateRefundInput, DecideRefundInput, ExecuteRefundInput, RefundAction, RefundItem, RefundListCriteria, RefundRequest, RefundRequestPage,
  RefundResultInput, RefundSource, RefundSources, UnresolvedCollectionPage, UnresolvedCriteria,
} from '../schemas/refund.schema.ts';
import { RefundError } from './refund-error.ts';
import {
  refundableReasons, refundCode, type FixtureRefundRequest, type RefundFixtureState,
} from './refund-fixture-state.ts';

const maxTextLength = 255;
const maxBankReferenceLength = 50;
const maxPageSize = 50;
const filters = new Set(['ALL', 'PENDING_APPROVAL', 'APPROVED', 'PROCESSING', 'COMPLETED', 'REJECTED']);
const isWhole = (value: unknown, min: number): value is number => Number.isSafeInteger(value) && (value as number) >= min;

/** 1–255 characters after trimming (F1, F7). */
function text(value: unknown, max = maxTextLength): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (trimmed === '' || trimmed.length > max) throw new RefundError(400, 'VALIDATION_ERROR');
  return trimmed;
}

function page<T>(items: T[], { page: number, pageSize }: { page: number; pageSize: number }) {
  if (!isWhole(number, 1) || !isWhole(pageSize, 1) || pageSize > maxPageSize) throw new RefundError(400, 'VALIDATION_ERROR');
  const start = (number - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    pagination: { page: number, pageSize, totalItems: items.length, totalPages: Math.ceil(items.length / pageSize) },
  };
}

/**
 * In-memory stand-in for the refund endpoints (docs/refunds-and-shifts.md, "API and DTO"). Every
 * check runs before the first write, so a rejected request changes nothing; the backend remains
 * the authority. The actor is the signed-in account the room state reads; no function takes one.
 */
export function createRefundStore(refunds: RefundFixtureState) {
  const { payments, room, pos } = refunds;
  const replay = payments.replayFor('refund', (status, code) => new RefundError(status, code));
  const actor = (): FixtureAccount => { const { id, name } = room.account(); return { id, name }; };

  function sourceLabel(request: Pick<FixtureRefundRequest, 'source' | 'target' | 'paymentId'>): string {
    if (request.source === 'COLLECTION') return payments.toDto(payments.findPayment(request.paymentId)!).code;
    const allocation = request.target.kind === 'ALLOCATION' ? payments.allocations.find((item) => item.id === (request.target as { allocationId: number }).allocationId) : undefined;
    return allocation ? allocationLabel(allocation.source, allocation.sourceId) : request.source;
  }

  function allocationLabel(kind: RefundSource['kind'], sourceId: number | null): string {
    if (kind === 'SURCHARGE') return pos.surcharges.find((item) => item.id === sourceId)?.label ?? 'Phụ thu';
    if (kind === 'ROOM_CHARGE') {
      const rental = room.rentals.find((item) => item.id === sourceId);
      const roomOf = rental && room.roomById(rental.roomId);
      return roomOf ? `${roomOf.code} · ${roomOf.name}` : 'Tiền phòng';
    }
    return 'Tiền món';
  }

  /** The actions the signed-in person may take now; the requester never decides (F6). */
  function actionsOf(request: FixtureRefundRequest): RefundAction[] {
    const own = request.requestedBy.id === room.account().id;
    const pending = refunds.pendingTransaction(request) !== undefined;
    const executable = (request.status === 'APPROVED' && !pending) || request.status === 'FAILED';
    return [
      ...(request.status === 'PENDING_APPROVAL' && !own ? ['APPROVE' as const, 'REJECT' as const] : []),
      ...(executable && !own ? ['WITHDRAW' as const] : []),
      ...(executable ? ['EXECUTE' as const] : []),
      ...(pending ? ['RECORD_RESULT' as const] : []),
    ];
  }

  function toDto(request: FixtureRefundRequest): RefundRequest {
    const payment = payments.findPayment(request.paymentId)!;
    const latest = refunds.latestTransaction(request);
    const shown = latest && latest.status !== 'REFUSED' ? latest : undefined;
    const lineName = (orderItemId: number) => pos.lines.find((line) => line.id === orderItemId)?.name ?? '';
    return {
      id: request.id,
      code: refundCode(request.id),
      status: request.status,
      processing: refunds.processing(request),
      order: request.orderId === null ? null : { id: request.orderId, code: orderCode(request.orderId) },
      payment: {
        id: payment.id, code: payments.toDto(payment).code, method: payment.method, amount: refunds.receivedOf(payment),
        shift: { id: payment.shiftId, code: shiftCode(payment.shiftId) },
      },
      source: { kind: request.source, label: sourceLabel(request) },
      amount: request.amount,
      sourceAmounts: sourceAmountsOf(request),
      items: request.items.map((item) => ({ ...item, name: lineName(item.orderItemId) })),
      reason: request.reason,
      requestedBy: { ...request.requestedBy },
      requestedAt: request.requestedAt,
      decision: request.decision && { by: { ...request.decision.by }, basis: request.decision.basis, at: request.decision.at },
      refund: shown ? {
        id: shown.id, code: payments.toDto({ ...payment, id: shown.id }).code, method: shown.method, status: shown.status as 'PENDING' | 'SUCCEEDED',
        shift: { id: shown.shiftId, code: shiftCode(shown.shiftId) }, startedAt: shown.startedAt, completedAt: shown.completedAt, bankReference: shown.bankReference,
      } : null,
      allowedActions: actionsOf(request),
    };
  }

  function sourceAmountsOf(request: FixtureRefundRequest) {
    const target = request.target;
    const allocation = target.kind === 'ALLOCATION' ? payments.allocations.find((item) => item.id === target.allocationId) : undefined;
    return allocation ? refunds.allocationAmounts(allocation) : refunds.collectionAmounts(payments.findPayment(request.paymentId)!);
  }

  function findRequest(id: number) {
    const request = refunds.requests.find((item) => item.id === id);
    if (!request) throw new RefundError(404, 'REFUND_REQUEST_NOT_FOUND');
    return request;
  }

  const changed = (request: FixtureRefundRequest, code = 'REFUND_STATE_CHANGED') => new RefundError(409, code, { request: toDto(request) });

  function refundableSources(orderId: number): RefundSource[] {
    return refunds.allocationsOf(orderId).map((allocation) => ({
      allocationId: allocation.id,
      paymentId: allocation.paymentId,
      kind: allocation.source,
      label: allocationLabel(allocation.source, allocation.sourceId),
      ...refunds.allocationAmounts(allocation),
      items: allocation.source !== 'ITEMS' ? [] : pos.linesOf(orderId).filter((line) => line.quantity > line.cancelledQuantity).map((line) => {
        const available = refunds.availableUnits(line.id);
        return { orderItemId: line.id, name: line.name, unitPrice: line.unitPrice, preparedAvailable: available.prepared, unpreparedAvailable: available.unprepared };
      }),
    }));
  }

  /** F5: chosen units must still be available; their unit prices give the amount, which cannot be edited. */
  function validItems(orderId: number, items: unknown, amount: number): RefundItem[] {
    if (!Array.isArray(items)) throw new RefundError(400, 'VALIDATION_ERROR');
    const seen = new Set<number>();
    let total = 0;
    const valid = items.map((raw: RefundItem) => {
      const { orderItemId, preparedQuantity, unpreparedQuantity } = raw ?? {};
      if (!isWhole(preparedQuantity, 0) || !isWhole(unpreparedQuantity, 0) || preparedQuantity + unpreparedQuantity === 0 || seen.has(orderItemId)) {
        throw new RefundError(400, 'VALIDATION_ERROR');
      }
      seen.add(orderItemId);
      const line = pos.linesOf(orderId).find((item) => item.id === orderItemId);
      if (!line) throw new RefundError(404, 'ORDER_ITEM_NOT_FOUND');
      total += (preparedQuantity + unpreparedQuantity) * line.unitPrice;
      return { orderItemId, preparedQuantity, unpreparedQuantity };
    });
    if (valid.length > 0 && total !== amount) throw new RefundError(400, 'VALIDATION_ERROR');
    for (const item of valid) {
      const available = refunds.availableUnits(item.orderItemId);
      if (item.preparedQuantity > available.prepared || item.unpreparedQuantity > available.unprepared) throw new RefundError(409, 'REFUND_ITEMS_UNAVAILABLE');
    }
    return valid;
  }

  /** F2–F5: one source, a whole amount up to what is left, checked and held in one step (F4). */
  function allocationRequest(input: CreateRefundInput, reason: string): FixtureRefundRequest {
    const { target, amount, items } = input;
    const allocationId = target.kind === 'ALLOCATION' ? target.allocationId : -1;
    const allocation = payments.allocations.find((item) => item.id === allocationId);
    if (!allocation || payments.findPayment(allocation.paymentId)?.status !== 'CONFIRMED') throw new RefundError(404, 'PAYMENT_NOT_FOUND');
    if (!isWhole(amount, 1)) throw new RefundError(400, 'VALIDATION_ERROR');
    if (allocation.source !== 'ITEMS' && (!Array.isArray(items) || items.length > 0)) throw new RefundError(400, 'VALIDATION_ERROR');
    const valid = validItems(allocation.orderId, items, amount);
    const { refundable } = refunds.allocationAmounts(allocation);
    if (amount > refundable) throw new RefundError(409, 'REFUND_AMOUNT_EXCEEDED', { refundable });
    return newRequest({ target, paymentId: allocation.paymentId, orderId: allocation.orderId, source: allocation.source, amount, items: valid, reason });
  }

  /** F20: a collection in reconciliation that cannot be rechecked, refunded in full and only once. */
  function collectionRequest(input: CreateRefundInput, reason: string): FixtureRefundRequest {
    const { target, amount, items } = input;
    const payment = target.kind === 'COLLECTION' ? payments.findPayment(target.paymentId) : undefined;
    if (!payment) throw new RefundError(404, 'PAYMENT_NOT_FOUND');
    if (payment.status !== 'NEEDS_RECONCILIATION' || payment.resolvedAt !== null || !refundableReasons.has(payment.reconciliationReason ?? '')) {
      throw new RefundError(409, 'REFUND_NOT_ALLOWED');
    }
    if (!Array.isArray(items) || items.length > 0) throw new RefundError(400, 'VALIDATION_ERROR');
    const { collected, refundable } = refunds.collectionAmounts(payment);
    if (refundable === 0) throw new RefundError(409, 'REFUND_AMOUNT_EXCEEDED', { refundable });
    if (amount !== collected) throw new RefundError(400, 'VALIDATION_ERROR');
    return newRequest({ target, paymentId: payment.id, orderId: payment.orderId, source: 'COLLECTION', amount, items: [], reason });
  }

  function newRequest(fields: Pick<FixtureRefundRequest, 'target' | 'paymentId' | 'orderId' | 'source' | 'amount' | 'items' | 'reason'>): FixtureRefundRequest {
    // Writes start here.
    const request: FixtureRefundRequest = {
      ...fields, id: refunds.takeRequestId(), status: 'PENDING_APPROVAL', requestedBy: actor(), requestedAt: room.nowIso(), decision: null,
    };
    refunds.requests.push(request);
    refunds.syncOrder(request);
    return request;
  }

  /** F6/F7: a basis, someone other than the requester, and the state the action expects. */
  function decide(kind: 'approve' | 'reject' | 'withdraw', id: number, { basis, requestId }: DecideRefundInput, apply: (request: FixtureRefundRequest) => void) {
    return replay(kind, id, requestId, () => {
      const request = findRequest(id);
      const decisionBasis = text(basis);
      if (request.requestedBy.id === room.account().id) throw new RefundError(403, 'SELF_APPROVAL_NOT_ALLOWED');
      apply(request);
      // Writes start here.
      request.decision = { by: actor(), basis: decisionBasis, at: room.nowIso() };
      refunds.syncOrder(request);
      return toDto(request);
    });
  }

  /** F10/F12: the refund and the request complete in one step; an F20 collection is resolved (unlocking its order). */
  function complete(request: FixtureRefundRequest, transaction: { status: string; completedAt: string | null; bankReference: string | null }, bankReference: string | null) {
    const at = room.nowIso();
    Object.assign(transaction, { status: 'SUCCEEDED', completedAt: at, bankReference });
    request.status = 'COMPLETED';
    refunds.syncOrder(request);
    if (request.target.kind === 'COLLECTION') payments.findPayment(request.paymentId)!.resolvedAt = at;
  }

  function bankReferenceUsed(reference: string) {
    return payments.payments.some((payment) => payment.bankReference === reference)
      || refunds.transactions.some((item) => item.bankReference === reference);
  }

  return {
    /** GET /orders/:id/refund-sources (F2, F5). */
    getRefundSources(orderId: number): RefundSources {
      const order = pos.findOrder(orderId);
      if (!order) throw new RefundError(404, 'ORDER_NOT_FOUND');
      if (order.status !== 'PAID') throw new RefundError(409, 'REFUND_NOT_ALLOWED');
      return { order: { id: order.id, code: orderCode(order.id) }, sources: refundableSources(orderId) };
    },

    /** GET /payments?status=NEEDS_RECONCILIATION: unresolved collections, with or without an order, oldest first. */
    getUnresolvedCollections(criteria: UnresolvedCriteria): UnresolvedCollectionPage {
      const unresolved = payments.payments.filter((payment) => payment.status === 'NEEDS_RECONCILIATION' && payment.resolvedAt === null);
      return page(unresolved.map((payment) => ({
        payment: payments.toDto(payment),
        order: payment.orderId === null ? null : { id: payment.orderId, code: orderCode(payment.orderId) },
        reason: payment.reconciliationReason!,
        refundable: refundableReasons.has(payment.reconciliationReason ?? '') && refunds.collectionAmounts(payment).refundable > 0,
      })), criteria);
    },

    /** GET /refund-requests: newest first; the sales list puts requests that need action first (D32). */
    getRefundRequests({ scope, status, search, page: number, pageSize }: RefundListCriteria): RefundRequestPage {
      if (!filters.has(status) || (scope !== 'approve' && scope !== 'sales')) throw new RefundError(400, 'VALIDATION_ERROR');
      const query = (search ?? '').trim().toUpperCase();
      const matches = (request: FixtureRefundRequest) => {
        if (query && !refundCode(request.id).includes(query) && !(request.orderId !== null && orderCode(request.orderId).includes(query))) return false;
        switch (status) {
          case 'ALL': return true;
          case 'PROCESSING': return refunds.processing(request);
          case 'APPROVED': return request.status === 'APPROVED' && !refunds.processing(request);
          default: return request.status === status;
        }
      };
      const items = refunds.requests.filter(matches).map(toDto).sort((a, b) => b.id - a.id);
      if (scope === 'sales') {
        const needsAction = (request: RefundRequest) => request.allowedActions.includes('EXECUTE') || request.allowedActions.includes('RECORD_RESULT');
        items.sort((a, b) => Number(needsAction(b)) - Number(needsAction(a)) || b.id - a.id);
      }
      return page(items, { page: number, pageSize });
    },

    /** GET /refund-requests/:id */
    getRefundRequest(id: number): RefundRequest {
      return toDto(findRequest(id));
    },

    /** POST /refund-requests (F1–F5, F20): create and hold. No shift is needed (F1). */
    createRefundRequest(input: CreateRefundInput): RefundRequest {
      const target = input?.target;
      const targetKey = target?.kind === 'ALLOCATION' ? target.allocationId : target?.kind === 'COLLECTION' ? -target.paymentId : 0;
      return replay('create', targetKey, input?.requestId, () => {
        const reason = text(input.reason);
        if (target?.kind === 'ALLOCATION') return toDto(allocationRequest(input, reason));
        if (target?.kind === 'COLLECTION') return toDto(collectionRequest(input, reason));
        throw new RefundError(400, 'VALIDATION_ERROR');
      });
    },

    /** POST /refund-requests/:id/approve (F6–F8): moves no money. */
    approveRefund(id: number, input: DecideRefundInput): RefundRequest {
      return decide('approve', id, input, (request) => {
        if (request.status !== 'PENDING_APPROVAL') throw changed(request);
        request.status = 'APPROVED';
      });
    },

    /** POST /refund-requests/:id/reject (F7): only a request waiting for approval; releases the hold. */
    rejectRefund(id: number, input: DecideRefundInput): RefundRequest {
      return decide('reject', id, input, (request) => {
        if (request.status !== 'PENDING_APPROVAL') throw changed(request);
        request.status = 'REJECTED';
      });
    },

    /** POST /refund-requests/:id/withdraw (F18, D34): an approved or refused request without a pending refund. */
    withdrawRefund(id: number, input: DecideRefundInput): RefundRequest {
      return decide('withdraw', id, input, (request) => {
        if (refunds.pendingTransaction(request)) throw changed(request, 'REFUND_IN_PROGRESS');
        if (request.status !== 'APPROVED' && request.status !== 'FAILED') throw changed(request);
        request.status = 'REJECTED';
      });
    },

    /** POST /refund-requests/:id/execute (F9–F11, F15, F21): cash completes; a transfer starts and waits for its result. */
    executeRefund(id: number, { method, requestId }: ExecuteRefundInput): RefundRequest {
      return replay('execute', id, requestId, () => {
        const request = findRequest(id);
        if (method !== 'CASH' && method !== 'BANK_TRANSFER') throw new RefundError(400, 'VALIDATION_ERROR');
        if (request.status === 'COMPLETED') throw changed(request, 'REFUND_ALREADY_COMPLETED');
        if (refunds.pendingTransaction(request)) throw changed(request, 'REFUND_IN_PROGRESS');
        if (request.status !== 'APPROVED' && request.status !== 'FAILED') throw changed(request);
        const shift = pos.shift.current;
        if (!shift) throw new RefundError(409, 'SHIFT_NOT_OPEN');
        if (method === 'CASH') {
          const available = shiftCashOf(payments, shift.id).expected;
          if (request.amount > available) throw new RefundError(409, 'INSUFFICIENT_DRAWER_CASH', { available });
        }
        // Writes start here.
        const transaction = {
          id: payments.takeTransactionId(), requestId: request.id, method, amount: request.amount, shiftId: shift.id,
          status: 'PENDING' as const, startedAt: room.nowIso(), completedAt: null, bankReference: null,
        };
        refunds.transactions.push(transaction);
        request.status = 'APPROVED';
        if (method === 'CASH') complete(request, transaction, null);
        return toDto(request);
      });
    },

    /** POST /refund-requests/:id/result (F12–F15): no shift needed; a repeated result with the same content is ignored. */
    recordRefundResult(id: number, input: RefundResultInput): RefundRequest {
      return replay('result', id, input?.requestId, () => {
        const request = findRequest(id);
        const { outcome } = input;
        if (outcome !== 'SUCCEEDED' && outcome !== 'REFUSED' && outcome !== 'UNKNOWN') throw new RefundError(400, 'VALIDATION_ERROR');
        const reference = outcome === 'SUCCEEDED' ? text(input.bankReference, maxBankReferenceLength) : null;
        if (request.status === 'COMPLETED') {
          if (outcome === 'SUCCEEDED' && refunds.completedTransaction(request)?.bankReference === reference) return toDto(request);
          throw changed(request, 'REFUND_ALREADY_COMPLETED');
        }
        if (request.status === 'FAILED' && outcome === 'REFUSED') return toDto(request);
        const pending = refunds.pendingTransaction(request);
        if (!pending) throw changed(request);
        if (outcome === 'UNKNOWN') return toDto(request);
        if (reference !== null && bankReferenceUsed(reference)) throw new RefundError(409, 'BANK_REFERENCE_USED');
        // Writes start here.
        if (outcome === 'SUCCEEDED') {
          complete(request, pending, reference);
        } else {
          pending.status = 'REFUSED';
          request.status = 'FAILED';
        }
        return toDto(request);
      });
    },
  };
}

export type RefundStore = ReturnType<typeof createRefundStore>;
