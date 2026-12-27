'use client';

import { Menu } from '@mantine/core';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslation } from 'react-i18next';
import { BrandLogo } from './brand-logo';
import { CafeIcon } from './cafe-icon';
import { LocaleSwitcher } from './locale-switcher';
import classes from './customer-top-bar.module.css';

const guestLinks = [
  { key: 'menu', href: '/menu' },
  { key: 'events', href: '/events' },
  { key: 'rooms', href: '/rooms' },
] as const;

const lookupLinks = [
  { key: 'roomLookup', href: '/bookings' },
  { key: 'eventLookup', href: '/booking-lookup' },
] as const;

export function CustomerTopBar() {
  const { t } = useTranslation();
  const pathname = usePathname();
  const lookupActive = lookupLinks.some(({ href }) => pathname === href);

  return (
    <header className={classes.bar}>
      <nav className={classes.nav} aria-label={t('customer.nav.label')}>
        <Link href="/" className={classes.logo} aria-label={t('customer.nav.home')}
          aria-current={pathname === '/' ? 'page' : undefined}>
          <BrandLogo height={38} />
        </Link>
        <ul className={classes.group}>
          {guestLinks.map(({ key, href }) => {
            const active = pathname === href || pathname.startsWith(`${href}/`);
            return (
              <li key={key}>
                <Link href={href} className={classes.item} data-active={active || undefined}
                  aria-current={pathname === href ? 'page' : active ? 'location' : undefined}>
                  {t(`customer.nav.${key}`)}
                </Link>
              </li>
            );
          })}
          <li>
            <Menu position="bottom-end" offset={6}>
              <Menu.Target>
                <button type="button" className={classes.item} data-active={lookupActive || undefined}>
                  {t('customer.nav.lookup')}<CafeIcon name="chevron-down" size={14} />
                </button>
              </Menu.Target>
              <Menu.Dropdown>
                {lookupLinks.map(({ key, href }) => (
                  <Menu.Item key={key} component={Link} href={href}
                    aria-current={pathname === href ? 'page' : undefined}>
                    {t(`customer.nav.${key}`)}
                  </Menu.Item>
                ))}
              </Menu.Dropdown>
            </Menu>
          </li>
        </ul>
        <div className={classes.utility}>
          <LocaleSwitcher compact />
          <Link href="/portal" className={classes.portal}>
            {t('customer.nav.portal')}
          </Link>
        </div>
      </nav>
    </header>
  );
}
