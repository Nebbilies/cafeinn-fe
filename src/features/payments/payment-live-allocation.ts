import type { LiveCashInput, LivePaymentSources } from './schemas/payment-live.schema.ts';

type Allocation = LiveCashInput['allocations'][number];

export function dueAllocations(sources: LivePaymentSources['sources']): Allocation[] {
  return [
    { orderId: sources.items.orderId, amount: sources.items.dueAmount },
    ...sources.eventSurcharges.map((item) => ({ eventSurchargeId: item.eventSurchargeId, amount: item.dueAmount })),
    ...sources.roomRentals.map((item) => ({ roomRentalId: item.roomRentalId, amount: item.dueAmount })),
  ].filter(({ amount }) => amount > 0);
}

export function singleOrderAllocation(sources: Allocation[], amount: number) {
  let remaining = amount;
  const result: Allocation[] = [];
  for (const source of sources) {
    if (remaining <= 0) break;
    const allocated = Math.min(remaining, source.amount);
    if (allocated <= 0) continue;
    result.push({ ...source, amount: allocated });
    remaining -= allocated;
  }
  return remaining === 0 && result.length > 0 && result.length <= 100 ? result : null;
}

type ReceiptAllocation = { orderId?: number | null; eventSurchargeId?: number | null;
  roomRentalId?: number | null; amount: number };

export function matchingReceiptAllocations(expected: readonly ReceiptAllocation[], confirmed: readonly ReceiptAllocation[]) {
  const signature = ({ orderId, eventSurchargeId, roomRentalId, amount }: ReceiptAllocation) =>
    JSON.stringify([orderId ?? null, eventSurchargeId ?? null, roomRentalId ?? null, amount]);
  const compareSignatures = (left: string, right: string) => left < right ? -1 : left > right ? 1 : 0;
  const actual = confirmed.map(signature).sort(compareSignatures);
  return expected.length > 0 && expected.length === confirmed.length
    && expected.map(signature).sort(compareSignatures).every((value, index) => value === actual[index]);
}
