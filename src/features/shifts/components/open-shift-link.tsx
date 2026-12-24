'use client';

import type { MouseEvent } from 'react';
import Link from 'next/link';
import { Anchor } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { sessionQuery } from '../../auth/api/auth.api';
import { liveShiftsEnabled } from '../../../shared/config/env';
import { openShiftPath } from '../shift-navigation';

/** S14: "Mở ca" in every closed-shift message. `onClick` may prevent it to ask about unsent work first. */
export function OpenShiftLink({ onClick, source = 'fixture', returnTo }: {
  onClick?: (event: MouseEvent) => void;
  source?: 'live' | 'fixture';
  returnTo?: string;
}) {
  const { t } = useTranslation('shifts');
  const session = useQuery({ ...sessionQuery, enabled: source === 'live' && liveShiftsEnabled });
  if (source === 'live' && (!liveShiftsEnabled || !session.data?.permissions.includes('sales.manage'))) return null;
  return <Anchor component={Link} href={openShiftPath(source, returnTo)} size="sm" fw={600} onClick={onClick}>{t('open.action')}</Anchor>;
}
