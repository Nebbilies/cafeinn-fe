import { useEffect, useMemo } from 'react';
import { skipToken, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { readStaffIdentity, readStaffLoginMarker, sessionQuery } from '@/features/auth/api/auth.api';
import { hasProgramAccess, programKeys } from '@/features/events/api/programs.queries';
import { refreshBookings, ambiguousWrite } from '@/features/event-bookings';
import { ApiError } from '@/shared/api/api-error';
import { handleAccessError } from '@/shared/api/query-access';
import { listAttendances, readAdmissionTables, readAttendance, readContext, recordArrival, type AdmissionReceipt, type AdmissionRequest } from '../api/admissions.api';
import { pendingArrivalKey, readPendingArrival, removePendingArrival, storePendingArrival } from '../api/pending-arrival';
import { subscribeReconciledAdmissionReference, updateAdmissionReference } from '../admission-references';

export type Reception = {
  scope: NonNullable<Parameters<typeof programKeys.data>[0]>; programId: number; sessionId?: string; loginMarker?: string;
};
const root = ({ scope, programId, loginMarker }: Reception) => [...programKeys.session(scope), 'admissions', programId, loginMarker];
const reads = (desk: Reception) => [...root(desk), 'reads'];
const deniedKey = (desk: Reception) => [...root(desk), 'denied'];
const submissionTimeoutMs = 30_000;
const readOptions = { retry: false, staleTime: 0, gcTime: 0, refetchOnWindowFocus: true, refetchInterval: 30_000 } as const;

function admissionError(client: QueryClient, desk: Reception, error: unknown) {
  if (!hasProgramAccess(client, desk.scope) || !(error instanceof ApiError) || error.code === 'ORIGIN_REJECTED') return;
  handleAccessError(client, reads(desk), deniedKey(desk), error);
  if (error.status === 401 || error.status === 403 || error.code === 'STAFF_SESSION_CHANGED') {
    void client.invalidateQueries({ queryKey: sessionQuery.queryKey, exact: true });
  }
}

async function admissionRead<T>(client: QueryClient, desk: Reception, signal: AbortSignal, read: () => Promise<T>) {
  try {
    if (!hasProgramAccess(client, desk.scope)) throw new Error('Program session changed');
    const result = await read();
    signal.throwIfAborted();
    if (!hasProgramAccess(client, desk.scope)) throw new Error('Program session changed');
    return result;
  } catch (error) {
    if (!signal.aborted) admissionError(client, desk, error);
    throw error;
  }
}

export function useReceptionAccess(desk: Reception) {
  const client = useQueryClient();
  const { data: denied } = useQuery({ queryKey: deniedKey(desk), queryFn: skipToken, initialData: false });
  const recheck = useMutation({
    mutationFn: () => client.fetchQuery({ queryKey: [...reads(desk), 'recheck'], staleTime: 0, retry: false,
      queryFn: ({ signal }) => admissionRead(client, desk, signal, () => readContext(desk.programId, signal)) }),
    onSuccess: () => { if (hasProgramAccess(client, desk.scope)) client.setQueryData(deniedKey(desk), false); },
  });
  return { denied, recheck };
}

export function useAdmissionContext(desk: Reception, holdUntil?: string) {
  return useQuery({
    ...readOptions, queryKey: [...reads(desk), 'context'],
    queryFn: ({ client, signal }) => admissionRead(client, desk, signal, () => readContext(desk.programId, signal)),
    refetchInterval: ({ state }) => {
      const now = Date.now();
      const times = [state.data?.opensAt, state.data?.closesAt, holdUntil];
      return Math.min(30_000, ...times.map(time => Date.parse(time ?? '') - now).filter(ms => ms > 0).map(ms => ms + 1));
    },
  });
}
export function useHistory(desk: Reception, page: number, size: number, search: string) {
  return useQuery({ ...readOptions, queryKey: [...reads(desk), 'list', page, size, search],
    queryFn: ({ client, signal }) => admissionRead(client, desk, signal,
      () => listAttendances(desk.programId, page, size, search, signal)) });
}
export function useAttendance(desk: Reception, id: number) {
  return useQuery({ ...readOptions, queryKey: [...reads(desk), 'detail', id],
    queryFn: ({ client, signal }) => admissionRead(client, desk, signal, () => readAttendance(desk.programId, id, signal)) });
}

export function useAdmissionTables(desk: Reception, page: number, search: string) {
  return useQuery({ ...readOptions, queryKey: [...reads(desk), 'tables', page, search], refetchInterval: false,
    queryFn: ({ client, signal }) => admissionRead(client, desk, signal,
      () => readAdmissionTables(desk.programId, page, search, signal)) });
}

type Outcome =
  | { status: 'sending'; request: AdmissionRequest; attempt: string }
  | { status: 'unknown'; request: AdmissionRequest; code?: string }
  | { status: 'recorded'; operationId: string; receipt: AdmissionReceipt }
  | { status: 'rejected'; code: string; maxGuestCount?: number };

const capacityError = z.object({ maxGuestCount: z.int().nonnegative() });

function canResolveFromRejection(error: unknown) {
  return error instanceof ApiError && (
    error.code === 'EVENT_CAPACITY_EXCEEDED' || error.code === 'BOOKING_HOLD_EXCEEDED' ||
    ['BOOKING_ALREADY_ARRIVED', 'BOOKING_HOLD_UNAVAILABLE', 'BOOKING_ARRIVALS_CHANGED',
      'EVENT_ATTENDANCE_ARRIVALS_CHANGED', 'EVENT_ADMISSION_CLOSED', 'EVENT_ADMISSION_UPDATING',
      'EVENT_SURCHARGE_CHANGED'].includes(error.code)
  );
}

export function useRecordArrival(desk: Reception) {
  const client = useQueryClient();
  // A restored server session can recover its batch even if read access and the UI generation were reset.
  const key = useMemo(
    () => ['private', 'admission-operations', desk.scope.accountId, desk.sessionId, desk.loginMarker, desk.programId] as const,
    [desk.scope.accountId, desk.sessionId, desk.loginMarker, desk.programId],
  );
  const storageKey = pendingArrivalKey({ accountId: desk.scope.accountId, sessionId: desk.sessionId, loginMarker: desk.loginMarker }, desk.programId);
  const { data: outcome } = useQuery<Outcome | null>({
    queryKey: key, queryFn: skipToken, gcTime: Infinity,
    initialData: () => {
      const request = readPendingArrival(storageKey);
      return request ? { status: 'unknown', request } : null;
    },
  });
  useEffect(() => {
    if (outcome?.status !== 'unknown') return;
    const operationId = outcome.request.body.operationId;
    return subscribeReconciledAdmissionReference(desk.programId, operationId, () => {
      removePendingArrival(storageKey, operationId);
      const current = client.getQueryData<Outcome>(key);
      if (current?.status === 'unknown' && current.request.body.operationId === operationId) {
        client.setQueryData(key, null);
        void client.invalidateQueries({ queryKey: reads(desk) });
      }
    });
  }, [client, desk, key, outcome, storageKey]);
  const mutation = useMutation({
    retry: false, networkMode: 'always', gcTime: 0,
    mutationFn: async (input: AdmissionRequest) => {
      const previous = client.getQueryData<Outcome>(key);
      if (!hasProgramAccess(client, desk.scope) || client.getQueryData(deniedKey(desk)) || previous?.status === 'sending') return;
      if (previous?.status === 'unknown' && previous.request.body.operationId !== input.body.operationId) return;
      const request = previous?.status === 'unknown' ? previous.request : input;
      const attempt = crypto.randomUUID();
      client.setQueryData<Outcome>(key, (): Outcome => ({ status: 'sending', request, attempt }));
      const controller = new AbortController();
      const { signal } = controller;
      const expiresAt = Date.now() + submissionTimeoutMs;
      let dispatched = false;
      async function send() {
        const staff = await readStaffIdentity(signal);
        signal.throwIfAborted();
        if (Date.now() >= expiresAt) throw new ApiError(0, 'STAFF_SESSION_CHECK');
        if (!desk.sessionId || !desk.loginMarker) throw new ApiError(0, 'STAFF_SESSION_CHECK');
        if (staff.sessionId !== desk.sessionId || staff.id !== desk.scope.accountId ||
            readStaffLoginMarker() !== desk.loginMarker || !hasProgramAccess(client, desk.scope)) {
          throw new ApiError(409, 'STAFF_SESSION_CHANGED');
        }
        if (!staff.permissions.includes('events.manage') || client.getQueryData(deniedKey(desk))) throw new ApiError(403, 'FORBIDDEN');
        storePendingArrival(storageKey, request);
        if (previous?.status === 'recorded') updateAdmissionReference(desk.programId, previous.operationId, false);
        updateAdmissionReference(desk.programId, request.body.operationId, true);
        dispatched = true;
        return recordArrival(desk.programId, request, desk.sessionId, signal);
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      let next: Outcome;
      try {
        const deadline = new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => { controller.abort(); reject(new Error('Check-in timed out')); }, submissionTimeoutMs);
        });
        next = { status: 'recorded', operationId: request.body.operationId, receipt: await Promise.race([send(), deadline]) };
      } catch (error) {
        admissionError(client, desk, error);
        const code = error instanceof ApiError ? error.code : undefined;
        const maxGuestCount = error instanceof ApiError ? capacityError.safeParse(error.details).data?.maxGuestCount : undefined;
        next = (previous?.status === 'unknown' && (!dispatched || !canResolveFromRejection(error)))
          || (dispatched && ambiguousWrite(error))
          ? { status: 'unknown', request, code }
          : { status: 'rejected', code: code ?? 'STAFF_SESSION_CHECK', maxGuestCount };
      } finally { clearTimeout(timer); }
      if (next.status !== 'unknown') removePendingArrival(storageKey, request.body.operationId);
      if (next.status === 'rejected' && dispatched) updateAdmissionReference(desk.programId, request.body.operationId, false);
      const current = client.getQueryData<Outcome>(key);
      if (current?.status !== 'sending' || current.attempt !== attempt) return;
      client.setQueryData<Outcome>(key, next);
      if (hasProgramAccess(client, desk.scope) && !client.getQueryData(deniedKey(desk))) {
        void client.invalidateQueries({ queryKey: reads(desk) });
        refreshBookings(client);
      }
      return next;
    },
  });
  function resolveAfterReview(operationId: string) {
    if (!hasProgramAccess(client, desk.scope)) return;
    const current = client.getQueryData<Outcome>(key);
    if (current?.status === 'sending' && current.request.body.operationId === operationId) return;
    removePendingArrival(storageKey, operationId);
    updateAdmissionReference(desk.programId, operationId, false);
    if (current?.status === 'unknown' && current.request.body.operationId === operationId) {
      client.setQueryData(key, null);
    }
  }
  function clearNotice() {
    const current = client.getQueryData<Outcome>(key);
    if (current?.status === 'rejected') client.setQueryData(key, null);
  }
  return { outcome, submit: mutation.mutate, resolveAfterReview, clearNotice };
}
