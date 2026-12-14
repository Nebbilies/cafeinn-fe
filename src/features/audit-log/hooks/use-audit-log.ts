import { useQuery, useQueryClient } from '@tanstack/react-query';
import { listAuditLogs, readAuditLog } from '../api/audit-log.api';
import { auditAccessOptions, auditDetailQueryOptions, auditQueryOptions } from '../api/audit-log.queries';

export function useAuditLog(accountId: number, params: string, enabled = true) {
  const client = useQueryClient();
  const access = useQuery(auditAccessOptions(accountId));
  const query = useQuery({
    ...auditQueryOptions(client, accountId, params, signal => listAuditLogs(params, signal)),
    enabled: enabled && !access.data,
  });
  return { ...query, denied: access.data };
}

export function useAuditLogDetail(accountId: number, id: string) {
  const client = useQueryClient();
  const access = useQuery(auditAccessOptions(accountId));
  const query = useQuery({
    ...auditDetailQueryOptions(client, accountId, id, signal => readAuditLog(id, signal)),
    enabled: !access.data,
  });
  return { ...query, denied: access.data };
}
