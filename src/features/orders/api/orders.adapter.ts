import type { LiveMenuPage, LiveOrder, LiveRentalAvailabilityPage, LiveTablePage } from '../schemas/order-live.schema.ts';
import type {
  MenuCategory, MenuItem, NewOrderLine, Order, OrderAction, OrderContext, PosMenu, PosRental, PosTable,
} from '../schemas/order.schema.ts';

// Pure mapping from the live DTOs to the POS types, kept apart from fetching so it is easy to test.

/** The backend sends only an amount for an event surcharge, so the label is a translation key the totals resolve. */
export const eventSurchargeLabelKey = 'orders.amounts.eventSurcharge';

type MapOrderOptions = {
  tables?: readonly PosTable[];
  rentals?: readonly PosRental[];
};

/** Payment eligibility follows the balance from the live order. */
export function liveAllowedActions(status: LiveOrder['status'], dueAmount = 1): OrderAction[] {
  return status === 'OPEN' ? (dueAmount > 0 ? ['ADD_ITEMS', 'PAY'] : ['ADD_ITEMS']) : [];
}

export function mapLiveOrder(order: LiveOrder, options: MapOrderOptions = {}): Order {
  const { tables = [], rentals = [] } = options;
  const table = order.diningTableId === null ? null
    : tables.find((candidate) => candidate.id === order.diningTableId) ?? null;
  const rental = order.roomRentalId === null ? null : rentals.find((candidate) => candidate.id === order.roomRentalId) ?? null;
  const sum = (pick: (item: LiveOrder['items'][number]) => number) => order.items.reduce((total, item) => total + pick(item), 0);

  return {
    id: order.id,
    code: order.code,
    serviceType: order.serviceType,
    table: order.diningTableId === null ? null
      : table ? { id: table.id, code: table.code, areaName: table.area.name }
        : { id: order.diningTableId, code: `Bàn #${order.diningTableId}`, areaName: '' },
    rental: order.roomRentalId === null ? null
      : rental ? { id: rental.id, room: rental.room, booking: rental.booking }
        : null,
    status: order.status,
    paymentState: order.status === 'CANCELLED' ? 'CANCELLED' : order.status === 'PAID' ? 'PAID' : 'UNPAID',
    createdAt: order.createdAt,
    shiftId: order.createdInShiftId,
    items: order.items.map((item) => ({
      id: item.id,
      menuItem: { id: item.menuItemId, name: item.menuItemName },
      quantity: item.quantity,
      preparedQuantity: item.preparedQuantity,
      cancelledQuantity: item.cancelledQuantity,
      remainingQuantity: item.remainingQuantity,
      refundHeldQuantity: 0,
      refundedQuantity: 0,
      minQuantity: item.preparedQuantity + item.cancelledQuantity,
      unitPrice: item.unitPrice,
      amount: item.lineTotal,
      notes: item.notes,
      createdAt: item.createdAt,
      status: item.status,
    })),
    surcharges: order.surcharges.map((surcharge) => ({
      id: surcharge.id, label: eventSurchargeLabelKey, unitPrice: surcharge.amount, quantity: 1, amount: surcharge.amount,
    })),
    amounts: {
      items: order.itemsAmount,
      surcharges: order.surchargeAmount,
      roomCharge: order.roomCharge,
      total: order.totalAmount,
      paid: order.paidAmount,
      due: order.dueAmount,
      refunded: order.refundedAmount,
    },
    preparation: {
      pendingUnits: sum((item) => item.remainingQuantity),
      preparedUnits: sum((item) => item.preparedQuantity),
      cancelledUnits: sum((item) => item.cancelledQuantity),
    },
    allowedActions: liveAllowedActions(order.status, order.dueAmount),
    cancelBlockers: [],
  };
}

export const liveShiftCode = (id: number) => `CA${id}`;

export function mapLiveShift(shift: { id: number; openedAt: string; openingBalance: number }) {
  return { id: shift.id, code: liveShiftCode(shift.id), openedAt: shift.openedAt, employeeName: '', openingCash: shift.openingBalance };
}

/** Merges the pages of the public menu; the server-side category object becomes `categoryId`. */
export function mapLiveMenu(categories: readonly MenuCategory[], pages: readonly LiveMenuPage[]): PosMenu {
  const items: MenuItem[] = pages.flatMap((page) => page.items.map((item) => ({
    id: item.id, categoryId: item.category.id, name: item.name, unitPrice: item.unitPrice, status: item.status,
  })));
  return { categories: categories.map(({ id, name }) => ({ id, name })), items };
}

export function mapLiveTables(pages: readonly LiveTablePage[]): PosTable[] {
  return pages.flatMap((page) => page.items.map((table) => ({
    id: table.id,
    code: table.code,
    seats: table.seats,
    // The table directory does not send the area kind, which the POS does not use.
    area: { id: table.areaId, name: table.areaName, kind: 'REGULAR' as const, status: table.areaStatus },
    status: table.status,
    occupancy: table.occupancy,
    openOrder: null,
    visitId: null,
    latestPaidOrder: null,
    hasOrderHistory: false,
  })));
}

/** Every `IN_USE` stay on the staff calendar is a rental the POS can bill. */
export function mapLiveRentals(pages: readonly LiveRentalAvailabilityPage[]): PosRental[] {
  const rentals = new Map<number, PosRental>();
  for (const page of pages) {
    for (const room of page.items) {
      for (const interval of room.busyIntervals) {
        if (interval.status !== 'IN_USE' || interval.rentalId === undefined || rentals.has(interval.rentalId)) continue;
        rentals.set(interval.rentalId, {
          id: interval.rentalId,
          room: { id: room.id, code: room.code, name: room.name },
          booking: interval.bookingId !== undefined && interval.bookingCode !== undefined ? { id: interval.bookingId, code: interval.bookingCode } : null,
          contactName: interval.contactName ?? '',
          openOrder: null,
        });
      }
    }
  }
  return [...rentals.values()];
}

/** The strict body of POST /orders: each service type sends exactly its own context field. */
export function liveOrderEntryBody(context: OrderContext, lines: NewOrderLine[], requestId: string) {
  const sentLines = lines.map(({ menuItemId, quantity, notes }) => ({ menuItemId, quantity, notes }));
  switch (context.serviceType) {
    case 'DINE_IN': return { serviceType: 'DINE_IN' as const, diningTableId: context.tableId, lines: sentLines, requestId };
    case 'STUDY_ROOM': return { serviceType: 'STUDY_ROOM' as const, roomRentalId: context.rentalId, lines: sentLines, requestId };
    case 'TAKEAWAY': return { serviceType: 'TAKEAWAY' as const, lines: sentLines, requestId };
  }
}

/** The body of POST /orders/:id/items. */
export function liveAddItemsBody(lines: NewOrderLine[], requestId: string) {
  return { lines: lines.map(({ menuItemId, quantity, notes }) => ({ menuItemId, quantity, notes })), requestId };
}

/** Today in Asia/Ho_Chi_Minh as `YYYY-MM-DD`, the date the availability query needs. */
export function vietnamDateOf(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
