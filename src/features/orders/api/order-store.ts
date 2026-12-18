import { bookingCode, orderCode, rentalStatus, type FixtureOrder } from '../../room-bookings/fixture.ts';
import { currentShiftDto } from '../../shifts/fixture.ts';
import type { FixtureOrderLine, FixtureTable } from '../fixtures/pos.fixture.ts';
import type {
  CancelBlocker, CancelItemInput, CancelOrderInput, CurrentShift, NewOrderLine, Order, OrderContext, OrderItem, PlaceOrderResult, PosMenu, PosTable, ServiceContexts,
  TableBlocker, TableOrders, TableRelease,
} from '../schemas/order.schema.ts';
import { OrderError } from './order-error.ts';
import type { PosFixtureState } from './pos-fixture-state.ts';

/** Line status derived from the counts (no stored status, no delivery state). */
export function lineStatus(line: Pick<FixtureOrderLine, 'quantity' | 'preparedQuantity' | 'cancelledQuantity'>): OrderItem['status'] {
  if (line.cancelledQuantity === line.quantity) return 'CANCELLED';
  return line.quantity - line.preparedQuantity - line.cancelledQuantity > 0 ? 'PENDING' : 'PREPARED';
}

export function orderItemDto(line: FixtureOrderLine): OrderItem {
  return {
    id: line.id,
    menuItem: { id: line.menuItemId, name: line.name },
    quantity: line.quantity,
    preparedQuantity: line.preparedQuantity,
    cancelledQuantity: line.cancelledQuantity,
    remainingQuantity: line.quantity - line.preparedQuantity - line.cancelledQuantity,
    minQuantity: line.preparedQuantity + line.cancelledQuantity,
    unitPrice: line.unitPrice,
    amount: (line.quantity - line.cancelledQuantity) * line.unitPrice,
    notes: line.notes,
    createdAt: line.createdAt,
    status: lineStatus(line),
  };
}

/**
 * In-memory stand-in for the order endpoints (docs/pos-and-preparation.md). Every check runs
 * before the first write, so a rejected request changes nothing; the backend remains the authority.
 */
export function createOrderStore(pos: PosFixtureState) {
  const { room, policy, menuItems, tables, areas } = pos;

  function toOrderDto(order: FixtureOrder): Order {
    const items = pos.linesOf(order.id).map(orderItemDto);
    const surcharges = pos.surcharges.filter((item) => item.orderId === order.id)
      .map(({ id, label, unitPrice, quantity }) => ({ id, label, unitPrice, quantity, amount: unitPrice * quantity }));
    const roomCharge = room.rentals.filter((rental) => order.rentalIds.includes(rental.id)).reduce((sum, rental) => sum + (rental.billing?.amount ?? 0), 0);
    const itemsAmount = items.reduce((sum, item) => sum + item.amount, 0);
    const surchargeAmount = surcharges.reduce((sum, item) => sum + item.amount, 0);
    const total = itemsAmount + surchargeAmount + roomCharge;
    const table = tables.find((item) => item.id === order.tableId);
    const rental = pos.currentRentalOf(order);
    const roomOf = rental && room.roomById(rental.roomId)!;
    const due = Math.max(0, total - order.paidAmount);
    // P17 (BL-060): no line changes while a payment is in flight; BH05 stays reachable.
    const changeable = order.status === 'OPEN' && room.payment.lockOf(order.id) === null;
    const cancelBlockers = cancelBlockersOf(order);
    return {
      id: order.id,
      code: orderCode(order.id),
      serviceType: pos.serviceTypeOf(order),
      table: table ? { id: table.id, code: table.code, areaName: areas.find((area) => area.id === table.areaId)!.name } : null,
      rental: rental && roomOf ? {
        id: rental.id,
        room: { id: roomOf.id, code: roomOf.code, name: roomOf.name },
        booking: rental.bookingId === null ? null : { id: rental.bookingId, code: bookingCode(rental.bookingId) },
      } : null,
      status: order.status,
      paymentState: room.payment.stateOf(order),
      createdAt: pos.createdAtOf(order),
      shiftId: order.shiftId ?? null,
      items,
      surcharges,
      amounts: { items: itemsAmount, surcharges: surchargeAmount, roomCharge, total, paid: order.paidAmount, due },
      preparation: {
        pendingUnits: items.reduce((sum, item) => sum + item.remainingQuantity, 0),
        preparedUnits: items.reduce((sum, item) => sum + item.preparedQuantity, 0),
        cancelledUnits: items.reduce((sum, item) => sum + item.cancelledQuantity, 0),
      },
      allowedActions: [
        ...(changeable ? ['ADD_ITEMS' as const, 'CHANGE_ITEMS' as const] : []),
        ...(changeable && items.some((item) => item.remainingQuantity > 0) ? ['CANCEL_ITEMS' as const] : []),
        ...(order.status === 'OPEN' && cancelBlockers.length === 0 ? ['CANCEL_ORDER' as const] : []),
        ...(order.status === 'OPEN' && due > 0 ? ['PAY' as const] : []),
      ],
      cancelBlockers,
    };
  }

  /** X3/X6: why an open order cannot be cancelled as a whole; empty for an order that is not open. */
  function cancelBlockersOf(order: FixtureOrder): CancelBlocker[] {
    if (order.status !== 'OPEN') return [];
    const blockers: CancelBlocker[] = [];
    if (pos.linesOf(order.id).some((line) => line.preparedQuantity > 0)) blockers.push('ITEMS_PREPARED');
    if (order.rentalIds.length > 0 || pos.surcharges.some((item) => item.orderId === order.id)) blockers.push('OTHER_CHARGES');
    if (room.payment.lockOf(order.id) !== null) blockers.push('PAYMENT_IN_PROGRESS');
    return blockers;
  }

  function findOrder(id: number) {
    const order = pos.findOrder(id);
    if (!order) throw new OrderError(404, 'ORDER_NOT_FOUND');
    return order;
  }

  /** R2: the permission is checked by the server's auth layer; the fixture checks the shift. */
  function assertShiftOpen() {
    if (!pos.shift.current) throw new OrderError(409, 'SHIFT_NOT_OPEN');
  }

  /** P17 (BL-060): the amount of a pending QR or of money in reconciliation must not change. */
  function assertNotLocked(order: FixtureOrder) {
    const lock = room.payment.lockOf(order.id);
    if (lock) throw new OrderError(409, lock);
  }

  /** R4: 1–99 units of an available item, with an optional note of at most 255 characters. */
  function validateLines(lines: NewOrderLine[]): NewOrderLine[] {
    if (!Array.isArray(lines) || lines.length === 0) throw new OrderError(400, 'VALIDATION_ERROR');
    return lines.map((line) => {
      const notes = typeof line.notes === 'string' && line.notes.trim() !== '' ? line.notes.trim() : null;
      if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > policy.maxLineQuantity
        || (notes !== null && notes.length > policy.maxNoteLength)) {
        throw new OrderError(400, 'VALIDATION_ERROR');
      }
      const item = menuItems.find((candidate) => candidate.id === line.menuItemId);
      if (item?.status !== 'AVAILABLE') throw new OrderError(409, 'MENU_ITEM_UNAVAILABLE', { menuItemId: line.menuItemId });
      return { menuItemId: item.id, quantity: line.quantity, notes };
    });
  }

  /** The open order of a table or of a rental chain (R3, R19); takeaway never has one. */
  function openOrderOf(context: OrderContext): FixtureOrder | undefined {
    switch (context.serviceType) {
      case 'DINE_IN':
        return room.orders.find((order) => order.serviceType === 'DINE_IN' && order.tableId === context.tableId && order.status === 'OPEN');
      case 'STUDY_ROOM': {
        const rental = pos.findRental(context.rentalId);
        const order = rental && pos.findOrder(rental.orderId ?? -1);
        return order?.status === 'OPEN' ? order : undefined;
      }
      case 'TAKEAWAY':
        return undefined;
    }
  }

  /** R1/R2: the context must exist and be usable now. */
  function assertContext(context: OrderContext) {
    if (context.serviceType === 'DINE_IN') {
      const table = tables.find((entry) => entry.id === context.tableId);
      if (table?.status !== 'ACTIVE' || areas.find((area) => area.id === table.areaId)?.status !== 'ACTIVE') {
        throw new OrderError(409, 'TABLE_UNAVAILABLE');
      }
    } else if (context.serviceType === 'STUDY_ROOM') {
      const rental = pos.findRental(context.rentalId);
      if (!rental || rentalStatus(rental) !== 'IN_USE') throw new OrderError(409, 'RENTAL_NOT_IN_USE');
    } else if (context.serviceType !== 'TAKEAWAY') {
      throw new OrderError(400, 'VALIDATION_ERROR');
    }
  }

  function createOrder(context: OrderContext): FixtureOrder {
    const order: FixtureOrder = {
      id: room.takeOrderId(), rentalIds: [], status: 'OPEN', itemsAmount: 0, pendingItems: 0, paidAmount: 0,
      serviceType: context.serviceType,
      tableId: context.serviceType === 'DINE_IN' ? context.tableId : null,
      serviceRentalId: context.serviceType === 'STUDY_ROOM' ? context.rentalId : null,
      createdAt: room.nowIso(),
      shiftId: pos.shift.current?.id ?? null,
    };
    room.orders.push(order);
    if (context.serviceType === 'DINE_IN') pos.assignTableVisit(order); // R21
    // R19/D14: the rental now points to its open order; checkout records the room charge there.
    if (context.serviceType === 'STUDY_ROOM') pos.findRental(context.rentalId)!.orderId = order.id;
    pos.record('ORDER_CREATED', order.id, { serviceType: context.serviceType });
    return order;
  }

  function appendLines(order: FixtureOrder, lines: NewOrderLine[]) {
    const at = room.nowIso();
    const added = lines.map((line) => pos.addLine(order, line, at));
    pos.syncOrderSummary(order);
    pos.record('ORDER_ITEMS_CHANGED', order.id, { changes: added.map((line) => ({ orderItemId: line.id, before: null, after: line.quantity })) });
  }

  /**
   * A repeated request id returns a copy of the response the first request produced (G5), not the
   * order as it is now: a later change by another request must not show up in the replay. When a
   * `target` is given, the same id sent for another target is refused instead (BL-062 W1).
   */
  function replay<T>(kind: string, requestId: string | undefined, run: () => T, target: string | null = null): T {
    if (typeof requestId !== 'string' || requestId === '') throw new OrderError(400, 'VALIDATION_ERROR');
    const key = `${kind}:${requestId}`;
    if (pos.processed.has(key)) {
      const stored = pos.processed.get(key) as { target: string | null; result: T };
      if (stored.target !== target) throw new OrderError(409, 'VALIDATION_ERROR');
      return structuredClone(stored.result);
    }
    const result = run();
    pos.processed.set(key, { target, result: structuredClone(result) });
    return result;
  }

  /** X2: 1–255 characters after trimming. */
  function cancelReason(reason: unknown): string {
    const trimmed = typeof reason === 'string' ? reason.trim() : '';
    if (trimmed === '' || trimmed.length > policy.maxNoteLength) throw new OrderError(400, 'VALIDATION_ERROR');
    return trimmed;
  }

  /** X3: only an open order without a payment in flight; a paid part goes to the refund flow (X9). */
  function assertCancellable(order: FixtureOrder) {
    if (order.status === 'PAID') throw new OrderError(409, 'ORDER_ALREADY_PAID');
    if (order.status === 'CANCELLED') throw new OrderError(409, 'ORDER_CANCELLED');
    assertNotLocked(order);
  }

  /** X5: the line keeps its quantity; the cancelled count, summary and record change in one step. */
  function cancelUnits(order: FixtureOrder, units: { line: FixtureOrderLine; quantity: number }[], reason: string) {
    const actor = room.account();
    const at = room.nowIso();
    for (const { line, quantity } of units) {
      line.cancelledQuantity += quantity;
      pos.cancellations.push({ orderId: order.id, orderItemId: line.id, quantity, reason, actor: { id: actor.id, name: actor.name }, at });
    }
    pos.syncOrderSummary(order);
  }

  const orderRef = (order: FixtureOrder) => ({ id: order.id, code: orderCode(order.id) });
  const openRef = (order: FixtureOrder | undefined) => (order ? orderRef(order) : null);
  const ordersAtTable = (tableId: number) => room.orders
    .filter((order) => order.serviceType === 'DINE_IN' && order.tableId === tableId)
    .sort((left, right) => right.id - left.id);

  function tableDto(table: FixtureTable, orders: FixtureOrder[]): PosTable {
    const paid = table.visitId === undefined ? undefined : orders.find((order) =>
      order.tableVisitId === table.visitId && room.payment.stateOf(order) === 'PAID');
    return {
      id: table.id, code: table.code, seats: table.seats, status: table.status, occupancy: table.occupancy,
      area: { ...areas.find((area) => area.id === table.areaId)! },
      visitId: table.visitId ?? null,
      openOrder: openRef(orders.find((order) => order.status === 'OPEN')),
      latestPaidOrder: openRef(paid),
      hasOrderHistory: orders.length > 0,
    };
  }

  function releaseBlockers(orders: FixtureOrder[], visitId: number | undefined): TableBlocker[] {
    if (visitId === undefined) return [];
    return orders.flatMap((order) => {
      if (order.tableVisitId !== visitId || order.status === 'CANCELLED') return [];
      const unpaid = order.status === 'OPEN' || room.payment.stateOf(order) !== 'PAID';
      const pendingUnits = pos.linesOf(order.id).reduce((sum, line) => sum + pos.remainingOf(line), 0);
      return unpaid || pendingUnits > 0 ? [{ ...orderRef(order), unpaid, pendingUnits }] : [];
    });
  }

  function requireTable(tableId: number) {
    const table = tables.find((entry) => entry.id === tableId);
    if (!table) throw new OrderError(404, 'TABLE_NOT_FOUND');
    return table;
  }

  return {
    getCurrentShift(): CurrentShift {
      return { shift: currentShiftDto(pos.shift) };
    },

    getMenu(): PosMenu {
      return { categories: pos.menuCategories.map((category) => ({ ...category })), items: menuItems.map((item) => ({ ...item })) };
    },

    getServiceContexts(): ServiceContexts {
      return {
        tables: tables.map((table) => tableDto(table, ordersAtTable(table.id))),
        rentals: room.rentals.filter((rental) => rentalStatus(rental) === 'IN_USE').map((rental) => {
          const roomOf = room.roomById(rental.roomId)!;
          return {
            id: rental.id,
            room: { id: roomOf.id, code: roomOf.code, name: roomOf.name },
            booking: rental.bookingId === null ? null : { id: rental.bookingId, code: bookingCode(rental.bookingId) },
            contactName: rental.contactName,
            openOrder: openRef(openOrderOf({ serviceType: 'STUDY_ROOM', rentalId: rental.id })),
          };
        }),
      };
    },

    getTableOrders(tableId: number): TableOrders {
      const table = requireTable(tableId);
      const orders = ordersAtTable(tableId);
      return {
        table: tableDto(table, orders),
        orders: orders.map((order) => ({
          ...orderRef(order), visitId: order.tableVisitId ?? null, paymentState: room.payment.stateOf(order),
          createdAt: pos.createdAtOf(order), pendingUnits: order.pendingItems,
        })),
        blockers: releaseBlockers(orders, table.visitId),
      };
    },

    releaseTable(tableId: number, visitId: number): TableRelease {
      const table = requireTable(tableId);
      if (table.occupancy !== 'OCCUPIED' || table.visitId !== visitId) return { status: 'STALE_VISIT' };
      const blockers = releaseBlockers(ordersAtTable(tableId), visitId);
      if (blockers.length) return { status: 'BLOCKED', blockers };
      table.occupancy = 'VACANT';
      delete table.visitId;
      pos.record('TABLE_RELEASED', visitId, { tableId });
      return { status: 'RELEASED' };
    },

    getOrder(id: number): Order {
      return toOrderDto(findOrder(id));
    },

    /** GET /orders/open: the context's open order, or null (takeaway always null). */
    getOpenOrder(context: OrderContext): Order | null {
      const order = openOrderOf(context);
      return order ? toOrderDto(order) : null;
    },

    /** R2–R5, R21: find or create the context's open order and add the lines in one step. */
    placeOrder({ context, lines, requestId }: { context: OrderContext; lines: NewOrderLine[]; requestId: string }): PlaceOrderResult {
      return replay('place', requestId, () => {
        assertShiftOpen();
        assertContext(context);
        const valid = validateLines(lines);
        // Writes start here.
        const existing = openOrderOf(context);
        if (existing) assertNotLocked(existing);
        const order = existing ?? createOrder(context);
        appendLines(order, valid);
        return { order: toOrderDto(order), created: !existing };
      });
    },

    /** R6/R7: add-on to a known order; a paid order is never changed. */
    addOrderItems(orderId: number, { lines, requestId }: { lines: NewOrderLine[]; requestId: string }): Order {
      return replay('add', requestId, () => {
        const order = findOrder(orderId);
        assertShiftOpen();
        if (order.status === 'PAID') throw new OrderError(409, 'ORDER_ALREADY_PAID');
        if (order.status !== 'OPEN') throw new OrderError(409, 'ORDER_CHANGE_NOT_ALLOWED');
        assertNotLocked(order);
        const rental = pos.currentRentalOf(order);
        if (rental && rentalStatus(rental) !== 'IN_USE') throw new OrderError(409, 'RENTAL_NOT_IN_USE');
        appendLines(order, validateLines(lines));
        return toOrderDto(order);
      });
    },

    /** POST /orders/:id/items/:itemId/cancel (X1–X5, X7): no shift needed, no money moves (D30). */
    cancelOrderItem(orderId: number, itemId: number, { quantity, reason, requestId }: CancelItemInput): Order {
      return replay('cancel-item', requestId, () => {
        const order = findOrder(orderId);
        assertCancellable(order);
        const line = pos.linesOf(order.id).find((item) => item.id === itemId);
        if (!line) throw new OrderError(404, 'ORDER_ITEM_NOT_FOUND');
        const text = cancelReason(reason);
        if (!Number.isInteger(quantity) || quantity < 1) throw new OrderError(400, 'VALIDATION_ERROR');
        const remainingQuantity = pos.remainingOf(line);
        if (quantity > remainingQuantity) throw new OrderError(409, 'CANCEL_QUANTITY_EXCEEDED', { orderItemId: line.id, remainingQuantity });
        // Writes start here.
        cancelUnits(order, [{ line, quantity }], text);
        pos.record('ORDER_ITEMS_CANCELLED', order.id, { orderItemId: line.id, quantity, reason: text });
        return toOrderDto(order);
      }, `${orderId}:${itemId}`);
    },

    /** POST /orders/:id/cancel (X6): every remaining unit, one reason; the table or rental stays (X8). */
    cancelOrder(orderId: number, { reason, requestId }: CancelOrderInput): Order {
      return replay('cancel-order', requestId, () => {
        const order = findOrder(orderId);
        assertCancellable(order);
        const text = cancelReason(reason);
        const cancelBlockers = cancelBlockersOf(order);
        if (cancelBlockers.length > 0) throw new OrderError(409, 'ORDER_NOT_CANCELLABLE', { cancelBlockers });
        // Writes start here.
        const units = pos.linesOf(order.id).map((line) => ({ line, quantity: pos.remainingOf(line) })).filter((unit) => unit.quantity > 0);
        cancelUnits(order, units, text);
        order.status = 'CANCELLED';
        pos.record('ORDER_CANCELLED', order.id, { reason: text, units: units.map(({ line, quantity }) => ({ orderItemId: line.id, quantity })) });
        return toOrderDto(order);
      }, String(orderId));
    },

    /** R8a: lower a sent line to `quantity`, never below its prepared and cancelled units. */
    changeOrderItem(orderId: number, itemId: number, { quantity, requestId }: { quantity: number; requestId: string }): Order {
      return replay('change', requestId, () => {
        const order = findOrder(orderId);
        assertShiftOpen();
        if (order.status !== 'OPEN') throw new OrderError(409, 'ORDER_CHANGE_NOT_ALLOWED');
        assertNotLocked(order);
        const line = pos.linesOf(order.id).find((item) => item.id === itemId);
        if (!line) throw new OrderError(404, 'ORDER_ITEM_NOT_FOUND');
        if (!Number.isInteger(quantity) || quantity < 0) throw new OrderError(400, 'VALIDATION_ERROR');
        const minQuantity = line.preparedQuantity + line.cancelledQuantity;
        if (quantity >= line.quantity || quantity < minQuantity) throw new OrderError(409, 'ORDER_CHANGE_NOT_ALLOWED', { minQuantity });
        // Writes start here.
        const before = line.quantity;
        if (quantity === 0) pos.deleteLine(line);
        else line.quantity = quantity;
        pos.syncOrderSummary(order);
        pos.record('ORDER_ITEMS_CHANGED', order.id, { changes: [{ orderItemId: line.id, before, after: quantity }] });
        return toOrderDto(order);
      });
    },
  };
}

export type OrderStore = ReturnType<typeof createOrderStore>;
