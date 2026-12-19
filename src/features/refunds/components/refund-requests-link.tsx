'use client';

import Link from 'next/link';
import { Button } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { salesRefundsPath } from './refund-request-dialog';

/** "Yêu cầu hoàn" on the table board: the entry to the sales refund list (D32). */
export function RefundRequestsLink() {
  const { t } = useTranslation('refunds');
  return <Button component={Link} href={salesRefundsPath()} variant="default" size="sm">{t('list.entry')}</Button>;
}
