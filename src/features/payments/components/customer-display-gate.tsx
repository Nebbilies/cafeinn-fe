'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Button, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { sessionQuery } from '@/features/auth/api/auth.api';
import { canAccessSection } from '@/features/portal/portal-navigation';
import { CustomerDisplayPage } from './customer-display-page';

/** D13: the same session and `sales.manage` check as the portal, without the portal shell. */
export function CustomerDisplayGate() {
  const { t } = useTranslation('payments');
  const session = useQuery(sessionQuery);
  if (session.isError) {
    return (
      <Stack p="xl" gap="sm" align="flex-start" role="alert">
        <Text size="sm">{t('apiErrors.generic')}</Text>
        <Button variant="default" size="sm" onClick={() => session.refetch()}>{t('retry')}</Button>
      </Stack>
    );
  }
  if (session.data === undefined) return <Text p="xl" role="status">{t('loading')}</Text>;
  if (session.data === null || !canAccessSection(session.data, 'sales')) {
    return (
      <Stack p="xl" gap="sm" align="flex-start" role="alert">
        <Text size="sm">{t(session.data === null ? 'display.signIn' : 'display.forbidden')}</Text>
        {session.data === null && <Button component={Link} href="/login" size="sm">{t('display.signInAction')}</Button>}
      </Stack>
    );
  }
  return <CustomerDisplayPage />;
}
