'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { readStaffLoginMarker, sessionQuery } from '@/features/auth/api/auth.api';
import { clearUnownedPendingArrivals } from '@/features/event-check-in';
import { orderKeys } from '@/features/orders';
import { refundKeys } from '@/features/refunds';
import { shiftKeys } from '@/features/shifts';
import { canAccessSection, getPortalSection, permittedSections } from '../portal-navigation';
import Link from 'next/link';
import { ActionIcon, AppShell, Avatar, Burger, Drawer, Group, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { BrandLogo } from '@/shared/ui/brand-logo';
import { useSignOut } from '../hooks/use-sign-out';
import { getAccountInitial } from '../portal-account';
import { PortalNavigation } from './portal-navigation';
import { PortalIcon } from './portal-icon';
import classes from './portal.module.css';

export function PortalShell({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpened, setMobileOpened] = useState(false);
  const router = useRouter();
  const pathname = usePathname();
  const client = useQueryClient();
  const session = useQuery(sessionQuery);
  const sections = permittedSections(session.data);
  const section = getPortalSection(pathname);
  const allowed = sections.some((item) => item.slug === section?.slug)
    || (section?.slug === 'sales/refunds' && sections.some((item) => item.slug === 'sales'));
  const destination =
    session.data === null
      ? '/login'
      : session.data && !allowed && sections.length
        ? '/portal/' + sections[0].slug
        : null;
  useEffect(() => {
    if (session.data !== undefined && !session.data?.permissions.includes('users.manage'))
      client.removeQueries({ queryKey: ['private', 'employees'] });
    if (session.data !== undefined) {
      const staff = session.data;
      client.removeQueries({
        queryKey: [...shiftKeys.all, 'live'],
        predicate: ({ queryKey }) => !staff?.permissions.includes('sales.manage')
          || queryKey[shiftKeys.all.length + 1] !== staff?.sessionGeneration,
      });
      const reception = staff?.sessionId && staff.loginMarker && staff.permissions.includes('events.manage')
        && staff.loginMarker === readStaffLoginMarker()
        ? { accountId: staff.id, sessionId: staff.sessionId, loginMarker: staff.loginMarker }
        : undefined;
      clearUnownedPendingArrivals(reception);
      client.removeQueries({ queryKey: ['private', 'admission-operations'], predicate: ({ queryKey }) =>
        !reception || queryKey[2] !== reception.accountId || queryKey[3] !== reception.sessionId || queryKey[4] !== reception.loginMarker });
      for (const feature of ['programs', 'invitations']) {
        client.removeQueries({
          queryKey: ['private', feature],
          predicate: ({ queryKey }) => !session.data?.permissions.includes('events.manage')
            || queryKey[2] !== session.data.id || queryKey[3] !== session.data.sessionGeneration,
        });
      }
      if (!session.data?.permissions.includes('events.manage')) {
        for (const feature of ['artists', 'schedules']) {
          client.removeQueries({ queryKey: ['private', feature] });
        }
      }
      client.removeQueries({
        queryKey: orderKeys.tableOrdersAll,
        predicate: ({ queryKey }) => !session.data || !canAccessSection(session.data, 'sales')
          || queryKey[orderKeys.tableOrdersAll.length] !== session.data.sessionGeneration,
      });
      for (const [feature, slug] of [['reports', 'revenue'], ['audit-log', 'audit-log'], ['expenses', 'expenses'], ['profit-reports', 'revenue']] as const) {
        client.removeQueries({
          queryKey: ['private', feature],
          predicate: query => !session.data || !canAccessSection(session.data, slug) || query.queryKey[2] !== session.data.id
            || (feature === 'profit-reports' && query.queryKey[3] === 'manage' && !session.data.permissions.includes('reports.manage')),
        });
      }
      const scope = session.data?.permissions.includes('menu.manage') ? 'manage'
        : session.data?.permissions.includes('menu.status') ? 'status' : null;
      client.removeQueries({
        queryKey: ['private', 'menu'],
        predicate: ({ queryKey }) => !scope || queryKey[2] !== session.data?.id || queryKey[3] !== scope,
      });
      // BL-062: refund entries carry the generation, because `allowedActions` depend on the person.
      const refundAccess = ['sales.manage', 'refunds.request', 'refunds.approve'].some((key) => session.data?.permissions.includes(key));
      client.removeQueries({
        queryKey: refundKeys.all,
        predicate: ({ queryKey }) => !refundAccess || queryKey[refundKeys.all.length] !== session.data?.sessionGeneration,
      });
      for (const name of ['refunds-live', 'charge-adjustments-live']) {
        const canRead = session.data?.permissions.some((permission) => permission === 'refunds.request' || permission === 'refunds.approve');
        client.removeQueries({ queryKey: [name], predicate: ({ queryKey }) => !canRead || queryKey[1] !== session.data?.sessionGeneration });
      }
      client.removeQueries({
        queryKey: ['private', 'tables'],
        predicate: ({ queryKey }) => !session.data || !canAccessSection(session.data, 'tables')
          || queryKey[2] !== session.data.id || queryKey[3] !== session.data.sessionGeneration,
      });
    }
    if (destination) router.replace(destination);
  }, [client, destination, router, session.data]);
  useEffect(() => {
    const marker = session.data?.loginMarker;
    function onStorage() {
      if (marker && marker !== readStaffLoginMarker()) {
        clearUnownedPendingArrivals();
        client.removeQueries({ queryKey: ['private', 'admission-operations'] });
        void client.invalidateQueries({ queryKey: sessionQuery.queryKey, exact: true });
      }
    }
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [client, session.data?.loginMarker]);
  const signOut = useSignOut();
  const logoutAction = (
    <>
      <ActionIcon
        variant="subtle"
        color="error"
        size={36}
        loading={signOut.isPending}
        aria-label={t('auth.logout')}
        title={t('auth.logout')}
        onClick={() => signOut.mutate()}
      >
        <PortalIcon name="logout" />
      </ActionIcon>
      {signOut.isError && <Text role="alert">{t('auth.errors.generic')}</Text>}
    </>
  );
  if (session.isError)
    return (
      <Text role="alert">
        {t('auth.errors.generic')} <button onClick={() => session.refetch()}>{t('auth.retry')}</button>
      </Text>
    );
  if (session.data && !sections.length) {
    return (
      <Group p="md">
        <Text role="status">{t('auth.errors.FORBIDDEN')}</Text>
        {logoutAction}
      </Group>
    );
  }
  if (!session.data || !allowed) return <Text role="status">{t('auth.loading')}</Text>;

  return (
    <AppShell
      header={{ height: 64 }}
      navbar={{ width: collapsed ? 72 : 224, breakpoint: '48em', collapsed: { mobile: true } }}
      transitionDuration={0}
      classNames={{ header: classes.header, navbar: classes.sidebar, main: classes.main }}
    >
      <a href="#portal-content" className={classes.skipLink}>
        {t('portal.skipToContent')}
      </a>
      <AppShell.Header>
        <div className={classes.headerBrand}>
          <Burger
            hiddenFrom="sm"
            opened={mobileOpened}
            onClick={() => setMobileOpened((opened) => !opened)}
            size="sm"
            aria-label={t('portal.openMenu')}
            aria-expanded={mobileOpened}
            aria-controls="portal-mobile-menu"
          />
          <Link href="/portal" aria-label={t('portal.home')} className={classes.logoLink}>
            <BrandLogo height={39.68} />
          </Link>
        </div>
        <div className={classes.account}>
          <Avatar size={32} radius="xl" classNames={{ placeholder: classes.avatar }} aria-hidden="true">
            {getAccountInitial(session.data.fullName)}
          </Avatar>
          <Text size="sm" fw={500} truncate className={classes.accountName}>
            {session.data.fullName}
          </Text>
          {logoutAction}
        </div>
      </AppShell.Header>
      <AppShell.Navbar>
        <div className={classes.sidebarControls}>
          {!collapsed && (
            <Text size="xs" fw={600} c="dimmed">
              {t('portal.menu')}
            </Text>
          )}
          <ActionIcon
            variant="subtle"
            color="neutral"
            size={40}
            className={classes.toggle}
            data-collapsed={collapsed || undefined}
            onClick={() => setCollapsed((value) => !value)}
            aria-label={t(collapsed ? 'portal.expandMenu' : 'portal.collapseMenu')}
            aria-expanded={!collapsed}
            aria-controls="portal-desktop-menu"
          >
            <PortalIcon name="chevron-left" />
          </ActionIcon>
        </div>
        <div id="portal-desktop-menu" className={classes.menuScroll}>
          <PortalNavigation sections={sections} collapsed={collapsed} />
        </div>
        <div className={classes.sessionSlot} />
      </AppShell.Navbar>
      <Drawer
        id="portal-mobile-menu"
        opened={mobileOpened}
        onClose={() => setMobileOpened(false)}
        title={t('portal.menu')}
        size={280}
        padding="md"
        transitionProps={{ duration: 0 }}
        closeButtonProps={{ 'aria-label': t('portal.closeMenu') }}
        classNames={{ content: classes.drawer, header: classes.drawerHeader }}
      >
        <PortalNavigation sections={sections} onNavigate={() => setMobileOpened(false)} />
      </Drawer>
      <AppShell.Main>
        <div id="portal-content" tabIndex={-1} className={classes.content}>
          {children}
        </div>
      </AppShell.Main>
    </AppShell>
  );
}
