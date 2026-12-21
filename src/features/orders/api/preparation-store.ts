import { orderCode, vietnamDate, type FixtureOrder } from '../../room-bookings/fixture.ts';
import { searchText } from '../pos-view.ts';
import type {
  FixturePrepareRequest, PreparationCriteria, PreparationOrder, PreparationOrderSummary, PreparationQueue, PrepareResult,
} from '../schemas/preparation.schema.ts';
import { OrderError } from './order-error.ts';
import { orderItemDto } from './order-store.ts';
import type { PosFixtureState } from './pos-fixture-state.ts';

const minuteMs = 60_000;
type PreparedOperation = { order: PreparationOrder; throughOrderItemId: number | undefined };

/**
 * In-memory stand-in for the preparation endpoints (BL-059). Preparing never touches payment, the
 * shift or other orders; a repeated operation id writes nothing (R13–R16).
 */
export function createPreparationStore(pos: PosFixtureState) {
  const { room, policy, tables } = pos;
  const live = (order: FixtureOrder) => order.status !== 'CANCELLED';

  function location(order: FixtureOrder): string | null {
    switch (pos.serviceTypeOf(order)) {
      case 'DINE_IN': return tables.find((table) => table.id === order.tableId)?.code ?? null;
      case 'STUDY_ROOM': {
        const rental = pos.currentRentalOf(order);
        const roomOf = rental && room.roomById(rental.roomId);
        return roomOf ? `${roomOf.code} · ${roomOf.name}` : null;
      }
      case 'TAKEAWAY': return null;
    }
  }

  function summary(order: FixtureOrder): PreparationOrderSummary {
    const lines = pos.linesOf(order.id);
    const pending = lines.filter((line) => pos.remainingOf(line) > 0);
    const oldest = pending.length === 0 ? null : Math.min(...pending.map((line) => Date.parse(line.createdAt)));
    return {
      orderId: order.id,
      code: orderCode(order.id),
      serviceType: pos.serviceTypeOf(order),
      location: location(order),
      status: order.status,
      pendingUnits: pending.reduce((sum, line) => sum + pos.remainingOf(line), 0),
      preparedUnits: lines.reduce((sum, line) => sum + line.preparedQuantity, 0),
      refundHeldUnits: lines.reduce((sum, line) => sum + pos.refunds.unitsOf(line.id).held, 0),
      oldestPendingAt: oldest === null ? null : new Date(oldest).toISOString(),
      deadlineAt: oldest === null ? null : new Date(oldest + policy.waitThresholdMinutes * minuteMs).toISOString(),
    };
  }

  function detail(order: FixtureOrder): PreparationOrder {
    return {
      ...summary(order),
      createdAt: pos.createdAtOf(order),
      items: pos.linesOf(order.id).map((line) => orderItemDto(line, pos.refunds.unitsOf(line.id))),
      waitThresholdMinutes: policy.waitThresholdMinutes,
    };
  }

  function findOrder(id: number) {
    const order = pos.findOrder(id);
    if (!order || !live(order)) throw new OrderError(404, 'PREPARATION_ORDER_NOT_FOUND');
    return order;
  }

  /** R12: something left to prepare, or units on hold for a refund (F19). D19: today's orders with everything prepared. */
  const inTab = (item: PreparationOrderSummary, order: FixtureOrder, tab: PreparationCriteria['tab']) => (tab === 'pending'
    ? item.pendingUnits > 0 || item.refundHeldUnits > 0
    : item.pendingUnits === 0 && item.refundHeldUnits === 0 && item.preparedUnits > 0 && vietnamDate(new Date(pos.createdAtOf(order))) === room.today());
  /** R18: oldest first by the oldest pending line; F19: orders with only held units after them. */
  const pendingOrder = (a: PreparationOrderSummary, b: PreparationOrderSummary) => {
    if (a.oldestPendingAt === null || b.oldestPendingAt === null) return Number(a.oldestPendingAt === null) - Number(b.oldestPendingAt === null) || a.orderId - b.orderId;
    return Date.parse(a.oldestPendingAt) - Date.parse(b.oldestPendingAt) || a.orderId - b.orderId;
  };

  return {
    getPreparationQueue({ tab, search, serviceType }: PreparationCriteria): PreparationQueue {
      const query = searchText(search ?? '');
      const matching = room.orders.filter(live).map((order) => ({ order, item: summary(order) })).filter(({ item }) => (
        (serviceType === null || item.serviceType === serviceType)
        && (!query || searchText(`${item.code} ${item.location ?? ''}`).includes(query))));
      const pending = matching.filter(({ order, item }) => inTab(item, order, 'pending'));
      const prepared = matching.filter(({ order, item }) => inTab(item, order, 'prepared'));
      const items = tab === 'pending'
        ? pending.map(({ item }) => item).sort(pendingOrder)
        : prepared.sort((a, b) => Date.parse(pos.createdAtOf(b.order)) - Date.parse(pos.createdAtOf(a.order)) || b.order.id - a.order.id).map(({ item }) => item);
      return { items, counts: { pending: pending.length, prepared: prepared.length }, serverTime: room.nowIso() };
    },

    getPreparationOrder(orderId: number): PreparationOrder {
      return detail(findOrder(orderId));
    },

    /** R13 by line, R14 all remaining units of this order only, R15 idempotent by operation id. */
    prepareItems(orderId: number, request: FixturePrepareRequest): PrepareResult {
      const operationId = request?.operationId;
      if (typeof operationId !== 'string' || operationId === '') throw new OrderError(400, 'INVALID_INPUT');
      const throughOrderItemId = 'all' in request ? request.throughOrderItemId : undefined;
      if ('all' in request && (!Number.isSafeInteger(request.throughOrderItemId) || request.throughOrderItemId < 1)) {
        throw new OrderError(400, 'INVALID_INPUT');
      }
      const key = `prepare:${operationId}`;
      const previous = pos.processed.get(key) as PreparedOperation | undefined;
      if (previous) {
        if (previous.throughOrderItemId !== throughOrderItemId) throw new OrderError(409, 'PREPARATION_OPERATION_CONFLICT');
        return { order: structuredClone(previous.order), alreadyProcessed: true };
      }
      const order = findOrder(orderId);
      const lines = pos.linesOf(order.id);
      let plan: { line: (typeof lines)[number]; quantity: number }[];
      if (throughOrderItemId !== undefined) {
        if (!lines.some((line) => line.id === throughOrderItemId)) throw new OrderError(409, 'PREPARATION_CHANGED');
        plan = lines.map((line) => ({ line, quantity: pos.remainingOf(line) }))
          .filter(({ line, quantity }) => line.id <= throughOrderItemId && quantity > 0);
        if (plan.length === 0) throw new OrderError(409, 'PREPARE_QUANTITY_INVALID');
      } else if ('lines' in request && Array.isArray(request.lines) && request.lines.length > 0) {
        const requested = new Map<number, number>();
        for (const { orderItemId, quantity } of request.lines) {
          const line = lines.find((item) => item.id === orderItemId);
          if (!line) throw new OrderError(404, 'ORDER_ITEM_NOT_FOUND');
          const total = (requested.get(line.id) ?? 0) + quantity;
          if (!Number.isInteger(quantity) || quantity < 1 || total > pos.remainingOf(line)) {
            throw new OrderError(409, 'PREPARE_QUANTITY_INVALID', { orderItemId: line.id, remainingQuantity: pos.remainingOf(line) });
          }
          requested.set(line.id, total);
        }
        plan = [...requested].map(([id, quantity]) => ({ line: lines.find((item) => item.id === id)!, quantity }));
      } else {
        throw new OrderError(400, 'INVALID_INPUT');
      }
      // Writes start here.
      for (const { line, quantity } of plan) {
        line.preparedQuantity += quantity;
        pos.record('ITEM_PREPARED', order.id, { orderItemId: line.id, quantity });
      }
      pos.syncOrderSummary(order);
      const result = detail(order);
      pos.processed.set(key, { order: structuredClone(result), throughOrderItemId } satisfies PreparedOperation);
      return { order: result, alreadyProcessed: false };
    },
  };
}

export type PreparationStore = ReturnType<typeof createPreparationStore>;
