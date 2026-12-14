import { z } from 'zod';
import { optionalIntId } from '../../../shared/api/query-id.schema.ts';
import { periodParams } from '../../reports/report-period.ts';

// AuditAction values published by the backend OpenAPI contract.
export const auditActions = [
  'LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGOUT', 'SESSION_EXPIRED', 'PASSWORD_RESET',
  'OTP_REQUESTED', 'OTP_VERIFIED', 'OTP_FAILED', 'OTP_EXPIRED',
  'USER_CREATED', 'USER_UPDATED', 'USER_SUSPENDED', 'ROLE_ASSIGNED', 'ROLE_REVOKED',
  'RECORD_CREATED', 'RECORD_UPDATED', 'RECORD_DELETED', 'PROGRAM_PUBLISHED', 'PROGRAM_CANCELLED',
  'SCHEDULE_FINALIZED', 'RECURRING_GENERATED', 'INVITATION_SENT', 'INVITATION_RESPONDED',
  'BOOKING_CREATED', 'BOOKING_CANCELLED', 'BOOKING_HOLD_RELEASED', 'CHECKIN_RECORDED',
  'SURCHARGE_ASSIGNED', 'ROOM_CHECKED_IN', 'ROOM_EXTENDED', 'ROOM_MOVED', 'ROOM_CHECKED_OUT',
  'ORDER_CREATED', 'ORDER_ITEMS_CHANGED', 'ITEM_PREPARED', 'ITEM_CANCELLED', 'TABLE_RELEASED',
  'PAYMENT_CONFIRMED', 'PAYMENT_MISMATCH', 'RECEIPT_ISSUED', 'RECEIPT_REPRINTED',
  'REFUND_REQUESTED', 'REFUND_APPROVED', 'REFUND_REJECTED', 'REFUND_COMPLETED',
  'SHIFT_OPENED', 'REPORT_CREATED', 'REPORT_CHECKED', 'REPORT_EXPORTED', 'SHIFT_CLOSED',
  'RECORD_SOFT_DELETED', 'RECORD_RESTORED',
] as const;

const filters = z.object({
  from: z.string(), to: z.string(),
  employeeId: optionalIntId,
  action: z.string().trim().refine(value => value === '' || auditActions.some(action => action === value)),
  entityType: z.string().trim().refine(value => value === '' || /^[a-zA-Z][a-zA-Z0-9_-]{0,29}$/.test(value)),
  entityId: z.string().trim().refine(value => value === '' || (
    /^[1-9]\d{0,15}$/.test(value) && Number.isSafeInteger(Number(value))
  )),
  sort: z.enum(['newest', 'oldest']),
});

export type AuditFilterValues = z.input<typeof filters>;

export function auditParams(values: AuditFilterValues) {
  const parsed = filters.safeParse(values);
  if (!parsed.success) return null;
  const params = periodParams(parsed.data, { allowOpenRange: true });
  if (!params) return null;
  for (const key of ['employeeId', 'action', 'entityType', 'entityId', 'sort'] as const) {
    if (parsed.data[key]) params.set(key, parsed.data[key]);
  }
  return params;
}
