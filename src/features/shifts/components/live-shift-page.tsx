'use client';

import { useQuery } from '@tanstack/react-query';
import { Alert, Loader } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { sessionQuery } from '../../auth/api/auth.api';
import { LiveShiftWorkspace } from './live-shift-workspace';

export function LiveShiftPage() {
  const { t } = useTranslation('shifts');
  const session = useQuery(sessionQuery);
  if (session.isPending) return <Loader aria-label={t('loading')} />;
  const actor = session.data;
  if (!actor?.permissions.includes('sales.manage')) return <Alert>{t('live.forbidden')}</Alert>;
  return <LiveShiftWorkspace key={actor.sessionGeneration} actor={actor} />;
}
