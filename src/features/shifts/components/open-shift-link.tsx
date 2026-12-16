'use client';

import type { MouseEvent } from 'react';
import Link from 'next/link';
import { Anchor } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { shiftsRoute } from '../shift-view';

/** S14: "Mở ca" in every closed-shift message. `onClick` may prevent it to ask about unsent work first. */
export function OpenShiftLink({ onClick }: { onClick?: (event: MouseEvent) => void }) {
  const { t } = useTranslation('shifts');
  return <Anchor component={Link} href={shiftsRoute} size="sm" fw={600} onClick={onClick}>{t('open.action')}</Anchor>;
}
