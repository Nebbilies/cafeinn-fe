'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { sessionQuery } from '../../auth/api/auth.api';
import { orderKeys, preparationKeys } from '../../orders';
import { roomBookingKeys, roomRentalKeys } from '../../room-bookings';
import { shiftKeys } from '../../shifts';
import { PortalPageHeader } from '../../portal';
import { canAccessSection } from '../../portal/portal-navigation';
import { livePaymentKeys } from '../api/payments-live.queries';
import { LiveReconciliationQueue } from './live-reconciliation-queue';
import classes from './payments.module.css';

export function LiveReconciliationPage() {
  const { t } = useTranslation('payments');
  const session = useQuery(sessionQuery).data;
  const client = useQueryClient();
  if (!session || !canAccessSection(session, 'payment-reconciliation')) return null;
  const generation = session.sessionGeneration;
  function refresh() {
    for (const queryKey of [shiftKeys.live(generation), livePaymentKeys.session(generation), orderKeys.all, preparationKeys.all,
      roomRentalKeys.all, roomBookingKeys.schedule, roomBookingKeys.bookings, roomBookingKeys.availability]) {
      void client.invalidateQueries({ queryKey });
    }
  }
  return <>
    <PortalPageHeader title={t('reconcile.dialogTitle')} />
    <div className={classes.liveWorkspace}>
      <LiveReconciliationQueue key={generation} generation={generation} standalone
        writable={session.permissions.includes('refunds.approve')}
        mayReadOrders={session.permissions.includes('sales.manage')} refresh={refresh} />
    </div>
  </>;
}
