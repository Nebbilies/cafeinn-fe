import { parsePositiveId } from '../../shared/utils/url-id.ts';

export const shiftsRoute = '/portal/shifts';
export type ShiftReturn = { kind: 'pos' | 'payment' | 'rental'; href: string };

const sales: ShiftReturn = { kind: 'pos', href: '/portal/sales' };
const portalOrigin = 'https://cafeinn.invalid';

export function openShiftPath(source: 'live' | 'fixture', returnTo?: string) {
  const params = new URLSearchParams({ source });
  if (source === 'live' && returnTo) params.set('returnTo', returnTo);
  return `${shiftsRoute}?${params}`;
}

/** Restore only a screen that can send a cashier to live shift management. */
export function readShiftReturn(value: string | string[] | undefined): ShiftReturn | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return sales;
  const url = URL.parse(value, portalOrigin);
  if (!url || url.origin !== portalOrigin || url.hash) return sales;

  const { pathname, search, searchParams } = url;
  const href = pathname + search;
  if (pathname === sales.href) {
    const ids = ['table', 'rental', 'order'].flatMap(key => searchParams.getAll(key));
    const newOrder = searchParams.get('new');
    const validContext = ids.length <= 1 && ids.every(id => parsePositiveId(id) !== null) &&
      (newOrder === null || newOrder === 'takeaway' && ids.length === 0);
    return validContext ? { kind: 'pos', href } : sales;
  }
  if (pathname === '/portal/study-room-bookings' && parsePositiveId(searchParams.get('rental'))) {
    return { kind: 'rental', href };
  }
  if (pathname === '/portal/sales/live-payment' && searchParams.get('source') === 'live' &&
    parsePositiveId(searchParams.get('order'))) {
    const from = searchParams.get('from');
    if (from === 'pos' || (from === 'rental' && parsePositiveId(searchParams.get('rental')))) {
      return { kind: 'payment', href };
    }
  }
  return sales;
}
