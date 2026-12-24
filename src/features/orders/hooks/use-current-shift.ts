'use client';

import { useQuery } from '@tanstack/react-query';
import { sessionQuery } from '../../auth/api/auth.api';
import { liveOrdersEnabled } from '../../../shared/config/env';
import { liveCurrentShiftOptions } from '../../shifts/api/current-shift-live.api';
import { mapLiveShift } from '../api/orders.adapter';
import { currentShiftQueryOptions } from '../api/orders.queries';

/** The open cashier shift, or a confirmed closed state. */
export function useCurrentShift() {
  const session = useQuery(sessionQuery).data;
  const live = useQuery({
    ...liveCurrentShiftOptions(session?.sessionGeneration ?? ''),
    select: value => ({ shift: value ? mapLiveShift(value.shift) : null }),
    enabled: liveOrdersEnabled && !!session?.permissions.includes('sales.manage'),
  });
  const fixture = useQuery({ ...currentShiftQueryOptions(), enabled: !liveOrdersEnabled });
  return liveOrdersEnabled ? live : fixture;
}
