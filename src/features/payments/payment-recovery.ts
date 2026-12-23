import type { LiveCashInput } from './schemas/payment-live.schema.ts';

export type CashAttempt = { orderId: number; shiftId: number; body: LiveCashInput };

export function clearLivePaymentRecovery(storage: Storage, keepScope?: string) {
  const prefixes = ['cafeinn.live-cash.', 'cafeinn.live-qr.'];
  if (!keepScope) prefixes.push('cafeinn.live-reconciliation.');
  for (let index = storage.length - 1; index >= 0; index--) {
    const key = storage.key(index);
    const prefix = prefixes.find((value) => key?.startsWith(value));
    if (key && prefix && (!keepScope || !key.startsWith(prefix + keepScope + '.'))) storage.removeItem(key);
  }
}

/** An attempt that cannot be verified stays available for explicit recovery. */
export async function dispatchCash<Result>(
  attempt: CashAttempt,
  actions: {
    canSend: () => boolean;
    readShiftId: () => Promise<number | null>;
    send: (orderId: number, body: LiveCashInput) => Promise<Result>;
  },
) {
  if (!actions.canSend()) return null;
  try {
    if (await actions.readShiftId() !== attempt.shiftId) return null;
  } catch {
    return null;
  }
  return actions.canSend() ? actions.send(attempt.orderId, attempt.body) : null;
}

export async function recoverCash<Result extends { transaction: { receivedInShiftId: number } }>(
  attempt: CashAttempt,
  actions: {
    reread: () => Promise<unknown>;
    send: (attempt: CashAttempt) => Promise<Result | null>;
  },
) {
  try {
    await actions.reread();
  } catch {
    return null;
  }
  const result = await actions.send(attempt);
  return result ? { result, shiftChanged: result.transaction.receivedInShiftId !== attempt.shiftId } : null;
}
