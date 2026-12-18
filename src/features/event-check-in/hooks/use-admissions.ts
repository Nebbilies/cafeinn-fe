import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { hasProgramAccess, programKeys, programRequest, verifyProgramSession } from '@/features/events/api/programs.queries';
import { refreshBookings, ambiguousWrite } from '@/features/event-bookings/api/booking-queries';
import { ApiError } from '@/shared/api/api-error';
import { listAttendances, readAttendance, readContext, recordArrival, type AdmissionReceipt, type AdmissionRequest } from '../api/admissions.api';

export type Reception = { scope: NonNullable<Parameters<typeof programKeys.data>[0]>; programId: number };
const root = ({ scope, programId }: Reception) => [...programKeys.data(scope), 'admissions', programId];
const reads = (desk: Reception) => [...root(desk), 'reads'];
const readOptions = { retry: false, staleTime: 0, gcTime: 0, refetchOnWindowFocus: true, refetchInterval: 30_000 } as const;

export function useAdmissionContext(desk: Reception, holdUntil?: string) {
  return useQuery({
    ...readOptions, queryKey: [...reads(desk), 'context'],
    queryFn: ({ client, signal }) => programRequest(client, desk.scope, () => readContext(desk.programId, signal), signal),
    refetchInterval: ({ state }) => {
      const now = Date.now();
      const times = [state.data?.opensAt, state.data?.closesAt, holdUntil];
      return Math.min(30_000, ...times.map(time => Date.parse(time ?? '') - now).filter(ms => ms > 0).map(ms => ms + 1));
    },
  });
}
export function useHistory(desk: Reception, page: number, size: number, search: string) {
  return useQuery({ ...readOptions, queryKey: [...reads(desk), 'list', page, size, search],
    queryFn: ({ client, signal }) => programRequest(client, desk.scope,
      () => listAttendances(desk.programId, page, size, search, signal), signal) });
}
export function useAttendance(desk: Reception, id: number) {
  return useQuery({ ...readOptions, queryKey: [...reads(desk), 'detail', id],
    queryFn: ({ client, signal }) => programRequest(client, desk.scope, () => readAttendance(desk.programId, id, signal), signal) });
}

type Outcome =
  | { status: 'sending'; request: AdmissionRequest }
  | { status: 'unknown'; request: AdmissionRequest; code?: string }
  | { status: 'recorded'; receipt: AdmissionReceipt }
  | { status: 'rejected'; code: string };

export function useRecordArrival(desk: Reception) {
  const client = useQueryClient();
  // Keep an unresolved batch across dialog closure and navigation within this login.
  const key = [...root(desk), 'operation'];
  const { data: outcome } = useQuery<Outcome | null>({ queryKey: key, queryFn: skipToken, initialData: null, gcTime: Infinity });
  const mutation = useMutation({
    retry: false, networkMode: 'always', gcTime: 0,
    mutationFn: async (request: AdmissionRequest) => {
      const previous = client.getQueryData<Outcome>(key);
      if (!hasProgramAccess(client, desk.scope) || previous?.status === 'sending') return;
      if (previous?.status === 'unknown' && previous.request !== request) return;
      const save = (value: Outcome) => client.setQueryData<Outcome>(key, value);
      save({ status: 'sending', request });
      let dispatched = false;
      try {
        await verifyProgramSession(client, desk.scope);
        const receipt = await programRequest(client, desk.scope, () => {
          dispatched = true;
          return recordArrival(desk.programId, request);
        });
        save({ status: 'recorded', receipt });
      } catch (error) {
        if (!hasProgramAccess(client, desk.scope)) return;
        if ((dispatched && ambiguousWrite(error)) || previous?.status === 'unknown') {
          save({ status: 'unknown', request, code: error instanceof ApiError ? error.code : undefined });
        } else {
          save({ status: 'rejected', code: dispatched && error instanceof ApiError ? error.code : 'STAFF_SESSION_CHECK' });
        }
      }
      if (hasProgramAccess(client, desk.scope)) {
        void client.invalidateQueries({ queryKey: reads(desk) });
        refreshBookings(client);
      }
    },
  });
  function resolveAfterReview(request: AdmissionRequest) {
    const current = client.getQueryData<Outcome>(key);
    if (hasProgramAccess(client, desk.scope) && current?.status === 'unknown' && current.request === request) {
      client.setQueryData(key, null);
    }
  }
  return { outcome, submit: mutation.mutate, resolveAfterReview };
}
