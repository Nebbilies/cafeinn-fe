import { z } from 'zod';

const money = z.number().int().nonnegative();
const liveDisplayQr = z.strictObject({
  qrPayload: z.string().min(1), transferContent: z.string(), amount: money,
  expiresAt: z.iso.datetime(), freshUntil: z.number().finite(),
});

/**
 * What BH05 shows the customer (D7, CD1–CD3): a browser message between two windows, never sent to
 * the server. It is data only (no action) and has no staff-only field (shift, staff, collection or
 * bank references, reconciliation reasons, cash handed over, change). Strict objects reject extras.
 */
export const customerDisplaySnapshotSchema = z.strictObject({
  version: z.literal(1),
  state: z.enum(['IDLE', 'UNPAID', 'AWAITING_BANK', 'NEEDS_RECONCILIATION', 'PAID']),
  order: z.strictObject({ code: z.string(), location: z.string() }).nullable(),
  lines: z.array(z.strictObject({ name: z.string(), notes: z.string().nullable(), quantity: z.number().int().positive(), unitPrice: money, amount: money })),
  extras: z.array(z.strictObject({ label: z.string(), detail: z.string().nullable(), amount: money })),
  total: money,
  method: z.enum(['CASH', 'BANK_TRANSFER']).nullable(),
  qr: z.union([
    z.strictObject({ imageDataUrl: z.string().startsWith('data:image/'), transferContent: z.string(), amount: money }),
    liveDisplayQr,
  ]).nullable(),
});

/** Messages on the channel. Another window is an untrusted boundary, so every message is parsed. */
export const customerDisplayMessageSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('snapshot'), snapshot: customerDisplaySnapshotSchema }),
  z.strictObject({ type: z.literal('request') }),
]);

export type CustomerDisplaySnapshot = z.infer<typeof customerDisplaySnapshotSchema>;
export type CustomerDisplayState = CustomerDisplaySnapshot['state'];
export type CustomerDisplayMessage = z.infer<typeof customerDisplayMessageSchema>;
