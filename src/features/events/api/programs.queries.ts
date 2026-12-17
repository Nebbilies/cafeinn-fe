import { queryOptions, type QueryClient } from '@tanstack/react-query';
import { sessionQuery } from '@/features/auth/api/auth.api';
import { listAreaOptions } from '@/features/tables/api/tables.api';
import { ApiError } from '@/shared/api/api-error';
import { handleAccessError } from '@/shared/api/query-access';
import { getProgram, listPrograms } from './programs.api.ts';
import type { Program, ProgramListQuery } from '../schemas/program.schema.ts';

type Staff = { id: number; sessionGeneration: string; permissions: string[] };

export function programScope(session: Staff | undefined | null) {
  return session?.permissions.includes('events.manage')
    ? { accountId: session.id, generation: session.sessionGeneration }
    : null;
}

type Scope = ReturnType<typeof programScope>;

export const programKeys = {
  all: ['private', 'programs'] as const,
  session: (scope: Scope) => [...programKeys.all, scope?.accountId, scope?.generation] as const,
  access: (scope: Scope) => [...programKeys.session(scope), 'denied'] as const,
  data: (scope: Scope) => [...programKeys.session(scope), 'data'] as const,
  areas: (scope: Scope) => [...programKeys.data(scope), 'areas', 'ACOUSTIC', 'ACTIVE'] as const,
  programs: (scope: Scope) => [...programKeys.data(scope), 'programs'] as const,
  lists: (scope: Scope) => [...programKeys.programs(scope), 'list'] as const,
  list: (scope: Scope, query: ProgramListQuery) => [...programKeys.lists(scope), query] as const,
  detail: (scope: Scope, id: number) => [...programKeys.programs(scope), 'detail', id] as const,
};

export function hasProgramAccess(client: QueryClient, scope: Scope) {
  const current = programScope(client.getQueryData(sessionQuery.queryKey));
  return !!scope && current?.accountId === scope.accountId && current.generation === scope.generation &&
    !client.getQueryData(programKeys.access(scope));
}

// Observe shared-cookie changes before submitting a confirmation from this tab.
// Atomic actor binding still requires a backend precondition on the write itself.
export async function verifyProgramSession(client: QueryClient, scope: Scope) {
  await client.fetchQuery({ ...sessionQuery, staleTime: 0 });
  if (!hasProgramAccess(client, scope)) throw new Error('Program session changed');
}

// A delayed success or denial belongs to the login that started the request.
export async function programRequest<T>(
  client: QueryClient,
  scope: Scope,
  request: () => Promise<T>,
  signal?: AbortSignal,
) {
  if (!hasProgramAccess(client, scope)) throw new Error('Program session changed');
  try {
    const result = await request();
    if (!hasProgramAccess(client, scope)) throw new Error('Program session changed');
    return result;
  } catch (error) {
    if (!signal?.aborted && hasProgramAccess(client, scope) && error instanceof ApiError &&
        error.code !== 'ORIGIN_REJECTED') {
      handleAccessError(client, programKeys.data(scope), programKeys.access(scope), error);
      if (error.status === 401) {
        void client.cancelQueries({ queryKey: sessionQuery.queryKey, exact: true });
        client.setQueryData(sessionQuery.queryKey, null);
      }
    }
    throw error;
  }
}

function nextStatusChange(programs: Program[]) {
  const now = Date.now();
  let delay = Infinity;
  for (const program of programs) {
    if (program.status !== 'PUBLISHED') continue;
    for (const time of [program.startsAt, program.endsAt, program.specialEvent?.registrationDeadline]) {
      const remaining = time ? Date.parse(time) - now : 0;
      if (remaining > 0) delay = Math.min(delay, remaining);
    }
  }
  return Number.isFinite(delay) ? Math.min(delay + 100, 2_147_483_647) : false;
}

export function programsListQueryOptions(scope: Scope, query: ProgramListQuery) {
  return queryOptions({
    queryKey: programKeys.list(scope, query),
    queryFn: ({ client, signal }) => programRequest(client, scope, () => listPrograms(query, signal), signal),
    refetchInterval: ({ state }) => nextStatusChange(state.data?.items ?? []),
    refetchOnWindowFocus: 'always',
    retry: false,
  });
}

export function programDetailQueryOptions(scope: Scope, id: number) {
  return queryOptions({
    queryKey: programKeys.detail(scope, id),
    queryFn: ({ client, signal }) => programRequest(client, scope, () => getProgram(id, signal), signal),
    refetchInterval: ({ state }) => nextStatusChange(state.data ? [state.data] : []),
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    retry: false,
  });
}

export function acousticAreaOptions(scope: Scope) {
  return queryOptions({
    queryKey: programKeys.areas(scope),
    queryFn: ({ client, signal }) => programRequest(client, scope, () =>
      listAreaOptions(signal, { kind: 'ACOUSTIC', status: 'ACTIVE' }), signal),
    staleTime: 30_000,
    retry: false,
  });
}
