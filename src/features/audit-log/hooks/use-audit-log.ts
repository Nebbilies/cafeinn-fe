import { useQuery, useQueryClient } from '@tanstack/react-query';
import { readReport } from '@/features/reports/api/report.api';
import { auditAccessOptions, auditQueryOptions } from '../api/audit-log.queries';
import { auditPageSchema } from '../api/audit-log.schema';

export function useAuditLog(accountId: number, params: string) {
  const client = useQueryClient();
  const access = useQuery(auditAccessOptions(accountId));
  const query = useQuery({
    ...auditQueryOptions(client, accountId, params, signal => readReport('/audit-logs', params, auditPageSchema, signal)),
    enabled: !access.data,
  });
  return { ...query, denied: access.data };
}
