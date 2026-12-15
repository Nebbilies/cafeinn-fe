'use client';

import { Fragment, type ReactNode } from 'react';
import { Alert, Button, Group } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { sessionQuery } from '@/features/auth/api/auth.api';
import { programKeys, programScope } from '@/features/events/api/programs.queries';
import { useProgramAccess } from '@/features/events/hooks/use-programs';

export default function EventsLayout({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const session = useQuery({ ...sessionQuery, enabled: false });
  const { scope, allowed } = useProgramAccess();

  async function retryAccess() {
    const result = await session.refetch();
    const current = programScope(result.data);
    if (result.isSuccess && current && current.generation === scope?.generation &&
        current.accountId === scope.accountId) {
      client.setQueryData(programKeys.access(current), false);
    }
  }

  if (!allowed || !scope) {
    return (
      <Alert color="error" role="alert" m="lg">
        <Group justify="space-between">
          {t('auth.errors.FORBIDDEN')}
          <Button variant="default" loading={session.isFetching} onClick={retryAccess}>
            {t('retry')}
          </Button>
        </Group>
      </Alert>
    );
  }

  return <Fragment key={`${scope.accountId}:${scope.generation}`}>{children}</Fragment>;
}
