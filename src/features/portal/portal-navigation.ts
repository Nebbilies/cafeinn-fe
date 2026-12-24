import { liveOrdersEnabled, liveRoomsEnabled } from '../../shared/config/env.ts';

export const portalSections = [
  { slug: 'sales', icon: 'sales' },
  { slug: 'preparation', icon: 'preparation' },
  { slug: 'study-room-bookings', icon: 'room' },
  { slug: 'shifts', icon: 'shifts' },
  { slug: 'events', icon: 'microphone' },
  { slug: 'event-check-in', icon: 'check-in' },
  { slug: 'employees', icon: 'users' },
  { slug: 'menu', icon: 'menu-book' },
  { slug: 'tables', icon: 'table' },
  { slug: 'study-rooms', icon: 'room' },
  { slug: 'adjustments', icon: 'refund' },
  { slug: 'payment-reconciliation', icon: 'refund' },
  { slug: 'revenue', icon: 'bar-chart' },
  { slug: 'expenses', icon: 'receipt' },
  { slug: 'policies', icon: 'policy' },
  { slug: 'audit-log', icon: 'history' },
] as const;

export type PortalSection = (typeof portalSections)[number];

const permissions: Record<PortalSection['slug'], string> = {
  sales: 'sales.manage',
  preparation: 'sales.manage',
  'study-room-bookings': 'sales.manage',
  shifts: 'sales.manage',
  events: 'events.manage',
  'event-check-in': 'events.manage',
  employees: 'users.manage',
  menu: 'menu.manage',
  tables: 'tables.manage',
  'study-rooms': 'rooms.manage',
  adjustments: 'refunds.approve',
  'payment-reconciliation': 'refunds.approve',
  revenue: 'reports.read',
  expenses: 'expenses.manage',
  policies: 'policies.manage',
  'audit-log': 'audit.read',
};
type PortalAccess = { permissions: readonly string[]; roles: readonly string[] };

export function canAccessSection(session: PortalAccess, slug: PortalSection['slug']) {
  if (slug === 'payment-reconciliation') return (liveOrdersEnabled || liveRoomsEnabled) &&
    (session.permissions.includes('refunds.approve') || session.permissions.includes('reports.read'));
  if (slug === 'menu' && session.permissions.includes('menu.status')) return true;
  return session.permissions.includes(permissions[slug]);
}

export function permittedSections(session: PortalAccess | null | undefined) {
  return session ? portalSections.filter((section) => canAccessSection(session, section.slug)) : [];
}

export function getPortalSection(pathname: string): PortalSection | undefined {
  return portalSections.find((section) => {
    const href = `/portal/${section.slug}`;
    return pathname === href || pathname.startsWith(`${href}/`);
  });
}
