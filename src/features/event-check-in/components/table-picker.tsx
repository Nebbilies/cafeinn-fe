import { useEffect, useState } from 'react';
import { Select, Text } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { listDirectory } from '@/features/tables/api/tables.api';
import { hasProgramAccess, programKeys } from '@/features/events/api/programs.queries';
import { sessionQuery } from '@/features/auth/api/auth.api';
import { ApiError } from '@/shared/api/api-error';
import type { Reception } from '../hooks/use-admissions';
import { ReadState } from './reception-list';

export function TablePicker({ desk, areaId, value, onChange }: {
  desk: Reception; areaId: number; value: string | null; onChange: (id: string | null) => void;
}) {
  const { t } = useTranslation('admissions');
  const client = useQueryClient();
  const [search, setSearch] = useState('');
  const result = useQuery({
    queryKey: [...programKeys.data(desk.scope), 'admission-tables', areaId, search],
    queryFn: ({ signal }) => listDirectory('tables', { areaId, status: 'ACTIVE', sort: 'code.asc', page: 1, pageSize: 50, search }, signal),
    retry: false, gcTime: 0,
  });
  const denied = result.error instanceof ApiError && [401, 403].includes(result.error.status);
  const { accountId, generation } = desk.scope;
  useEffect(() => {
    if (denied && hasProgramAccess(client, { accountId, generation })) {
      onChange(null);
      void client.invalidateQueries({ queryKey: sessionQuery.queryKey, exact: true });
    }
  }, [client, accountId, generation, denied, onChange]);
  if (denied) return <Text role="status">{t('tableAccessLost')}</Text>;
  const page = result.isSuccess ? result.data : undefined;
  return <div><Select searchable clearable label={t('table')} value={value} onChange={onChange}
    searchValue={search} onSearchChange={setSearch}
    data={(page?.items ?? []).flatMap(row => 'code' in row ? [{ value: String(row.id), label: row.code }] : [])}
    nothingFoundMessage={t('noTables')} />
    <ReadState query={result} />
    {(page?.pagination.totalPages ?? 0) > 1 && <Text size="sm">{t('narrowTables')}</Text>}
  </div>;
}
