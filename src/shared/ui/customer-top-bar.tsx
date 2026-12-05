'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslation } from 'react-i18next';
import { CafeIcon, type CafeIconName } from './cafe-icon';
import classes from './customer-top-bar.module.css';

type NavItem = { key: 'menu' | 'events' | 'rooms' | 'contact'; icon: CafeIconName; href: string | null };

// Only room booking exists for guests so far; the other destinations are placeholders.
const start: NavItem[] = [
  { key: 'menu', icon: 'menu-book', href: null },
  { key: 'events', icon: 'calendar', href: null },
];
const end: NavItem[] = [
  { key: 'rooms', icon: 'room', href: '/rooms' },
  { key: 'contact', icon: 'phone', href: null },
];

/** Guest navigation (Figma "Customer top bar"): two items, the CafeInn mark, two items. */
export function CustomerTopBar() {
  const { t } = useTranslation();
  const pathname = usePathname();

  const item = ({ key, icon, href }: NavItem) => {
    const content = (
      <>
        <span className={classes.icon}><CafeIcon name={icon} size={20} /></span>
        <span className={classes.label}>{t(`customer.nav.${key}`)}</span>
      </>
    );
    if (!href) {
      return (
        <li key={key}>
          <span className={classes.item} aria-disabled="true" title={t('customer.comingSoon')}>{content}</span>
        </li>
      );
    }
    const active = pathname === href || pathname.startsWith(`${href}/`);
    return (
      <li key={key}>
        <Link href={href} className={classes.item} data-active={active || undefined} aria-current={active ? 'page' : undefined}>{content}</Link>
      </li>
    );
  };

  return (
    <header className={classes.bar}>
      <nav className={classes.nav} aria-label={t('customer.nav.label')}>
        <ul className={classes.group}>{start.map(item)}</ul>
        <Link href="/rooms" className={classes.logo} aria-label="CafeInn">
          <Image src="/brand/cafeinn-mark.svg" width={40} height={40} alt="" unoptimized />
        </Link>
        <ul className={classes.group}>{end.map(item)}</ul>
      </nav>
    </header>
  );
}
