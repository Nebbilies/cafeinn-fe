import { ApiError } from '@/shared/api/api-error';
import { admissionRequestSchema, type AdmissionRequest } from './admissions.api';

const prefix = 'cafeinn.admissions.pending.v1.';

export type PendingArrivalScope = {
  accountId: number;
  sessionId?: string;
  loginMarker?: string;
};

function scopePrefix(scope?: PendingArrivalScope) {
  if (!scope?.sessionId || !scope.loginMarker) return undefined;
  return prefix + [scope.accountId, scope.sessionId, scope.loginMarker].join('.') + '.';
}

export function pendingArrivalKey(scope: PendingArrivalScope, programId: number) {
  const key = scopePrefix(scope);
  return key && key + programId;
}

// The original body is required for an idempotent retry. Keep it in this tab and verified login.
export function readPendingArrival(key?: string): AdmissionRequest | undefined {
  if (!key) return undefined;
  try {
    const raw = window.sessionStorage.getItem(key);
    if (raw !== null) return admissionRequestSchema.safeParse(JSON.parse(raw)).data;
  } catch { return undefined; }
}

export function storePendingArrival(key: string | undefined, request: AdmissionRequest) {
  if (!key) throw new ApiError(0, 'ADMISSION_STORAGE_UNAVAILABLE');
  try {
    window.sessionStorage.setItem(key, JSON.stringify(request));
  } catch {
    throw new ApiError(0, 'ADMISSION_STORAGE_UNAVAILABLE');
  }
}

export function removePendingArrival(key: string | undefined, operationId: string) {
  if (!key || readPendingArrival(key)?.body.operationId !== operationId) return;
  try { window.sessionStorage.removeItem(key); } catch { /* A recovered ID can only replay. */ }
}

export function clearUnownedPendingArrivals(scope?: PendingArrivalScope) {
  const keep = scopePrefix(scope);
  try {
    const storage = window.sessionStorage;
    for (let index = storage.length - 1; index >= 0; index--) {
      const key = storage.key(index);
      if (key?.startsWith(prefix) && !(keep && key.startsWith(keep))) storage.removeItem(key);
    }
  } catch { /* The UI prevents new submissions when storage is blocked. */ }
}
