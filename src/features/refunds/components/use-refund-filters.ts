'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { refundFiltersFromUrl, refundFiltersToUrl, type RefundFilters } from '../refund-view';
import type { RefundFilter } from '../schemas/refund.schema';

/** Filters and the open request live in the URL, so a reload or a shared link shows the same list. */
export function useRefundFilters(defaultStatus: RefundFilter, extra: Record<string, string | null> = {}) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const filters = refundFiltersFromUrl(params, defaultStatus);
  const navigate = (next: RefundFilters, nextExtra = extra) => {
    const query = new URLSearchParams(refundFiltersToUrl(next, defaultStatus));
    for (const [key, value] of Object.entries(nextExtra)) if (value !== null) query.set(key, value);
    const search = query.toString();
    router.replace(search ? `${pathname}?${search}` : pathname, { scroll: false });
  };
  return { filters, params, navigate };
}
