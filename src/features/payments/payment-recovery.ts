import type { LiveCashInput } from './schemas/payment-live.schema.ts';

export type CashAttempt = { orderId: number; shiftId: number; body: LiveCashInput };

export function clearLivePaymentRecovery(storage: Storage, keepScope?: string) {
  const prefixes = ['cafeinn.live-cash.', 'cafeinn.live-qr.'];
  for (let index = storage.length - 1; index >= 0; index--) {
    const key = storage.key(index);
    const prefix = prefixes.find((value) => key?.startsWith(value));
    if (key && prefix && (!keepScope || !key.startsWith(prefix + keepScope + '.'))) storage.removeItem(key);
  }
}

export async function recoverCash<Result extends { transaction: { receivedInShiftId: number } }>(
  attempt: CashAttempt,
  actions: {
    reread: () => Promise<unknown>;
    readShiftId: () => Promise<number | null>;
    send: (orderId: number, body: LiveCashInput) => Promise<Result>;
  },
) {
  try {
    await actions.reread();
    if (await actions.readShiftId() !== attempt.shiftId) return null;
  } catch {
    return null;
  }
  const result = await actions.send(attempt.orderId, attempt.body);
  return { result, shiftChanged: result.transaction.receivedInShiftId !== attempt.shiftId };
}
