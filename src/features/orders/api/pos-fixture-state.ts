import type { FixtureAccount, FixtureOrder, FixtureRental, FixtureState } from '../../room-bookings/fixture.ts';
import { createShiftFixtureState, type ShiftFixtureState } from '../../shifts/fixture.ts';
import {
  fixtureAreas, fixtureMenuCategories, fixtureMenuItems, fixtureTables, posFixturePolicy,
  type FixtureArea, type FixtureOrderLine, type FixtureSurcharge, type FixtureTable, type PosFixturePolicy,
} from '../fixtures/pos.fixture.ts';
import type { MenuItem, NewOrderLine } from '../schemas/order.schema.ts';

export type PosFixtureOptions = {
  /** The counter's shifts; without it, this state creates its own, with shift 1 open unless `shiftOpen` is false. */
  shift?: ShiftFixtureState;
  shiftOpen?: boolean;
  policy?: PosFixturePolicy;
  menuItems?: MenuItem[];
  tables?: FixtureTable[];
};

export type PosAuditEntry = {
  action: 'ORDER_CREATED' | 'ORDER_ITEMS_CHANGED' | 'ORDER_ITEMS_CANCELLED' | 'ORDER_CANCELLED' | 'ITEM_PREPARED' | 'TABLE_RELEASED';
  orderId: number;
  at: string;
  payload: unknown;
};

/** YEU_CAU_HUY: one cancelled quantity of one line, with its reason, actor and time (BL-062 X5). */
export type FixtureCancellation = {
  orderId: number; orderItemId: number; quantity: number; reason: string; actor: FixtureAccount; at: string;
};

/**
 * Mutable in-memory POS data (menu, tables, lines, surcharges, shift) next to the room fixture's
 * rentals and orders, so that the POS, the preparation queue and BH10 read the same orders. Creating
 * it connects the room state to the shift state, so a checkout reads the same open shift (BL-063 S13).
 */
export function createPosFixtureState(room: FixtureState, options: PosFixtureOptions = {}) {
  const policy = options.policy ?? posFixturePolicy;
  const menuItems = options.menuItems ?? fixtureMenuItems();
  const tables = options.tables ?? fixtureTables();
  const areas: FixtureArea[] = fixtureAreas;
  const lines: FixtureOrderLine[] = [];
  const surcharges: FixtureSurcharge[] = [];
  const audit: PosAuditEntry[] = [];
  const cancellations: FixtureCancellation[] = [];
  /** Stored responses of processed `requestId` / `operationId` values, replayed as they were (G5, G7). */
  const processed = new Map<string, unknown>();
  const shift = options.shift ?? createShiftFixtureState(room);
  if (!options.shift && options.shiftOpen !== false) shift.open({ topUp: 0 });
  room.shift.isOpen = () => shift.current !== null;
  room.shift.currentId = () => shift.current?.id ?? null;
  let nextLineId = 1;
  let nextSurchargeId = 1;

  const linesOf = (orderId: number) => lines.filter((line) => line.orderId === orderId);
  /** F19 resolver slot, filled by the refund state: unprepared units held for a refund, and refunded ones. */
  const refunds = { unitsOf: (lineId: number): { held: number; refunded: number } => { void lineId; return { held: 0, refunded: 0 }; } };
  /** One remainder for preparation, room readiness and table release (F19). */
  const remainingOf = (line: FixtureOrderLine) => {
    const units = refunds.unitsOf(line.id);
    return line.quantity - line.preparedQuantity - line.cancelledQuantity - units.held - units.refunded;
  };
  const findOrder = (id: number) => room.orders.find((order) => order.id === id);
  const findRental = (id: number | null | undefined) => room.rentals.find((rental) => rental.id === id);

  /** Rewrites the summary the BL-057 rental store reads (R9 items amount, units left to prepare). */
  function syncOrderSummary(order: FixtureOrder) {
    const own = linesOf(order.id);
    order.itemsAmount = own.reduce((sum, line) => sum + (line.quantity - line.cancelledQuantity) * line.unitPrice, 0);
    order.pendingItems = own.reduce((sum, line) => sum + remainingOf(line), 0);
  }

  /** R5/R6: a new line with the item's current price. */
  function addLine(order: FixtureOrder, input: NewOrderLine, createdAt: string) {
    const item = menuItems.find((candidate) => candidate.id === input.menuItemId)!;
    const line: FixtureOrderLine = {
      id: nextLineId++, orderId: order.id, menuItemId: item.id, name: item.name, quantity: input.quantity,
      preparedQuantity: 0, cancelledQuantity: 0, unitPrice: item.unitPrice, notes: input.notes, createdAt,
    };
    lines.push(line);
    return line;
  }

  /** An order without a service type was created by checkout or transfer for a rental (BL-057). */
  const serviceTypeOf = (order: FixtureOrder) => order.serviceType ?? 'STUDY_ROOM';

  /** The rental a room order serves now: the latest rental of its transfer chain. */
  function currentRentalOf(order: FixtureOrder): FixtureRental | undefined {
    if (serviceTypeOf(order) !== 'STUDY_ROOM') return undefined;
    let rental = findRental(order.serviceRentalId ?? order.rentalIds[0]);
    while (rental && rental.movedToRentalId !== null) rental = findRental(rental.movedToRentalId);
    return rental;
  }

  function createdAtOf(order: FixtureOrder) {
    if (order.createdAt) return order.createdAt;
    const rental = findRental(order.rentalIds[0]);
    return rental?.checkedOutAt ?? rental?.checkedInAt ?? room.nowIso();
  }

  function assignTableVisit(order: FixtureOrder) {
    const table = tables.find((entry) => entry.id === order.tableId);
    if (!table) return;
    table.visitId ??= order.id;
    table.occupancy = 'OCCUPIED';
    order.tableVisitId = table.visitId;
  }

  return {
    room,
    policy,
    menuCategories: fixtureMenuCategories,
    menuItems,
    tables,
    areas,
    lines,
    surcharges,
    audit,
    cancellations,
    processed,
    shift,
    refunds,
    linesOf,
    remainingOf,
    findOrder,
    findRental,
    syncOrderSummary,
    addLine,
    serviceTypeOf,
    currentRentalOf,
    createdAtOf,
    assignTableVisit,
    takeSurchargeId: () => nextSurchargeId++,
    record(action: PosAuditEntry['action'], orderId: number, payload: unknown) {
      audit.push({ action, orderId, at: room.nowIso(), payload });
    },
  };
}

export type PosFixtureState = ReturnType<typeof createPosFixtureState>;
