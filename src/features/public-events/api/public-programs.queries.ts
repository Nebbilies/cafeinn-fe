import { queryOptions } from '@tanstack/react-query';
import { getPublicProgram, listPublicPrograms, type ProgramFilters, type PublicProgram } from './public-programs.api';

export const publicProgramsKey = ['public-programs'] as const;

// Refresh at visible start/end boundaries, and periodically for eligibility changes
// whose deadlines are not exposed by the public projection.
function nextRefresh(items: PublicProgram[] = []) {
  const now = Date.now();
  const upcoming = items.flatMap(item => [Date.parse(item.startsAt), Date.parse(item.endsAt)]).filter(at => at > now);
  return Math.min(30_000, ...upcoming.map(at => at - now + 100));
}
export function programListOptions(filters: ProgramFilters) {
  return queryOptions({
    queryKey: [...publicProgramsKey, 'list', filters], retry: false, staleTime: 0, refetchOnWindowFocus: true,
    queryFn: ({ signal }) => listPublicPrograms(filters, signal),
    refetchInterval: q => nextRefresh(q.state.data?.items),
  });
}
export function programDetailOptions(id: number) {
  return queryOptions({
    queryKey: [...publicProgramsKey, 'detail', id], retry: false, staleTime: 0, refetchOnWindowFocus: true,
    queryFn: ({ signal }) => getPublicProgram(id, signal),
    refetchInterval: q => nextRefresh(q.state.data && [q.state.data]),
  });
}
