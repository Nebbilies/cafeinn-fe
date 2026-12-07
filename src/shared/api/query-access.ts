import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { ApiError } from './api-error.ts';

export function handleAccessError(client: QueryClient, scope: QueryKey, accessKey: QueryKey, error: unknown) {
  if (!(error instanceof ApiError) || !(
    error.status === 401 || error.status === 403 || error.code === 'UNAUTHENTICATED' || error.code === 'FORBIDDEN'
  )) return;
  client.setQueryData(accessKey, true);
  // Explicit cancellation lets mounted retry observers return to idle after eviction.
  const queries = { queryKey: scope };
  void client.cancelQueries(queries, { revert: false });
  client.removeQueries(queries);
}

export function accessControlledQuery<T>(
  client: QueryClient,
  scope: QueryKey,
  accessKey: QueryKey,
  request: (signal: AbortSignal) => Promise<T>,
) {
  return async ({ signal }: { signal: AbortSignal }) => {
    try {
      const data = await request(signal);
      // Cancelled requests from before a denial cannot restore access.
      if (!signal.aborted && client.getQueryData(accessKey)) client.setQueryData(accessKey, false);
      return data;
    } catch (error) {
      if (!signal.aborted) handleAccessError(client, scope, accessKey, error);
      throw error;
    }
  };
}
