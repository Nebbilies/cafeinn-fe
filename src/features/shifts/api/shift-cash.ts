import type { PaymentFixtureState } from '../../payments/fixture.ts';
import type { ShiftCash } from '../schemas/shift.schema.ts';

/**
 * S5/S6: what the drawer of a shift should hold. Cash in reconciliation is in the drawer too; a
 * transfer in reconciliation is not settled, so it is left to the backlog. A completed cash refund
 * leaves the drawer of the shift that paid it, whatever shift the collection belongs to (F9).
 */
export function shiftCashOf(state: PaymentFixtureState, shiftId: number): ShiftCash {
  const shift = state.pos.shift.shifts.find((item) => item.id === shiftId)!;
  const own = state.payments.filter((payment) => payment.shiftId === shiftId);
  const sum = (items: typeof own) => items.reduce((total, payment) => total + payment.amount, 0);
  const inReconciliation = own.filter((payment) => payment.method === 'CASH' && payment.status === 'NEEDS_RECONCILIATION');
  const cash = [...own.filter((payment) => payment.method === 'CASH' && payment.status === 'CONFIRMED'), ...inReconciliation];
  const transfers = own.filter((payment) => payment.method === 'BANK_TRANSFER' && payment.status === 'CONFIRMED');
  const opening = state.pos.shift.openingCashOf(shift);
  const refunded = state.refunds.refundedBy(shiftId);
  return {
    opening, cashCollected: sum(cash), cashInReconciliation: sum(inReconciliation), cashRefunded: refunded.cash, expected: opening + sum(cash) - refunded.cash,
    transferCollected: sum(transfers), transferRefunded: refunded.transfer, collectionCount: cash.length + transfers.length,
  };
}
