'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { sessionQuery, staffRequest } from '@/features/auth/api/auth.api';
import { clearUnownedPendingArrivals } from '@/features/event-check-in';
import { orderKeys } from '@/features/orders';
import { clearLivePaymentRecovery } from '@/features/payments/live';

/** Ends the session and removes the private data of the features; the shell then shows the login page. */
export function useSignOut() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => staffRequest('/auth/logout', 'POST'),
    onSuccess: async () => {
      clearUnownedPendingArrivals();
      try { clearLivePaymentRecovery(sessionStorage); } catch { /* Storage can be blocked by browser settings. */ }
      await client.cancelQueries({ queryKey: sessionQuery.queryKey, exact: true });
      client.setQueryData(sessionQuery.queryKey, null);
      for (const feature of ['invitations', 'artists', 'programs', 'schedules', 'admission-operations']) {
        client.removeQueries({ queryKey: ['private', feature] });
      }
      client.removeQueries({ queryKey: ['private', 'employees'] });
      client.removeQueries({ queryKey: ['private', 'reports'] });
      client.removeQueries({ queryKey: ['private', 'audit-log'] });
      client.removeQueries({ queryKey: ['private', 'menu'] });
      client.removeQueries({ queryKey: ['private', 'tables'] });
      client.removeQueries({ queryKey: orderKeys.tableOrdersAll });
      // Collections, QR content and receipts are staff data (BL-060/061).
      client.removeQueries({ queryKey: ['private', 'payments'] });
      client.removeQueries({ queryKey: ['private', 'cashier-shifts'] });
      client.removeQueries({ queryKey: ['private', 'expenses'] });
      client.removeQueries({ queryKey: ['private', 'profit-reports'] });
    },
  });
}
