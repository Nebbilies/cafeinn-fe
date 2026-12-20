import type { PaymentFixtureState } from '../../payments/fixture.ts';
import { bookingCode, orderCode, rentalStatus } from '../../room-bookings/fixture.ts';
import type { BacklogEntry } from '../schemas/shift.schema.ts';

/**
 * S7: the unfinished work at this moment, by kind and then by id. A booked room without a guest is
 * not in it: future bookings stay in the schedule (C12).
 */
export function shiftBacklog(state: PaymentFixtureState): BacklogEntry[] {
  const { room, orders } = state;
  const refOf = (orderId: number | null) => (orderId === null ? null : { id: orderId, code: orderCode(orderId) });
  const roomName = (roomId: number) => { const found = room.roomById(roomId)!; return `${found.code} · ${found.name}`; };
  const locationOf = (orderId: number | null) => {
    if (orderId === null) return null;
    const order = orders.getOrder(orderId);
    return order.table?.code ?? (order.rental && `${order.rental.room.code} · ${order.rental.room.name}`);
  };

  const orderEntries = room.orders.map((order) => orders.getOrder(order.id)).flatMap((order): BacklogEntry[] => {
    const { paymentState } = order;
    if (paymentState === 'CANCELLED' || (paymentState === 'PAID' && order.preparation.pendingUnits === 0)) return [];
    return [{
      key: `ORDER:${order.id}`, kind: 'ORDER', code: order.code, location: locationOf(order.id), order: refOf(order.id),
      paid: order.amounts.paid, due: order.amounts.due, pendingUnits: order.preparation.pendingUnits, state: paymentState, targetId: order.id,
    }];
  });

  // The rental's money is on its order, which has its own entry, so it is not repeated here.
  const rentalEntries = room.rentals.flatMap((rental): BacklogEntry[] => {
    const status = rentalStatus(rental);
    if (status === 'COMPLETED') return [];
    return [{
      key: `RENTAL:${rental.id}`, kind: 'RENTAL', code: rental.bookingId === null ? room.roomById(rental.roomId)!.code : bookingCode(rental.bookingId),
      location: roomName(rental.roomId), order: refOf(rental.orderId), paid: 0, due: 0, pendingUnits: 0, state: status, targetId: rental.id,
    }];
  });

  const paymentEntries = state.payments.flatMap((payment): BacklogEntry[] => {
    const pending = payment.status === 'PENDING';
    if (!pending && (payment.status !== 'NEEDS_RECONCILIATION' || payment.resolvedAt !== null)) return [];
    return [{
      key: `PAYMENT:${payment.id}`, kind: 'PAYMENT', code: state.toDto(payment).code, location: locationOf(payment.orderId), order: refOf(payment.orderId),
      paid: pending ? 0 : payment.reportedAmount ?? payment.amount, due: pending ? payment.amount : 0, pendingUnits: 0,
      state: pending ? 'PENDING' : payment.reconciliationReason!, targetId: payment.id,
    }];
  });

  // BL-062: a request neither completed nor rejected still holds its amount.
  const refundEntries = state.refunds.open().map((request): BacklogEntry => ({
    key: `REFUND:${request.id}`, kind: 'REFUND', code: request.code, location: locationOf(request.orderId), order: refOf(request.orderId),
    paid: 0, due: request.amount, pendingUnits: 0, state: request.status, targetId: request.id,
  }));

  return [...orderEntries, ...rentalEntries, ...paymentEntries, ...refundEntries];
}
