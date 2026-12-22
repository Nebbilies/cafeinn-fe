import type { CSSProperties } from 'react';
import classes from './cafe-icon.module.css';

export const cafeIconNames = [
  'calendar', 'chevron-down', 'chevron-left', 'chevron-right', 'chevrons-left', 'chevrons-right', 'clock',
  'eye', 'info', 'menu-book', 'minus', 'pencil', 'phone', 'plus', 'receipt', 'room', 'search', 'trash', 'upload', 'users',
] as const;

export type CafeIconName = (typeof cafeIconNames)[number];

const reusedIconPaths: Partial<Record<CafeIconName, string>> = {
  clock: '/portal/icons/shifts.svg',
  receipt: '/portal/icons/receipt.svg',
  search: '/portal/icons/search.svg',
  users: '/portal/icons/users.svg',
};

/** Decorative Cafe icon tinted with the current text color. */
export function CafeIcon({ name, size = 16 }: { name: CafeIconName; size?: number }) {
  const path = reusedIconPaths[name] ?? `/icons/${name}.svg`;
  return (
    <span
      aria-hidden="true"
      className={classes.icon}
      style={{ '--cafe-icon': `url('${path}')`, '--cafe-icon-size': `${size / 16}rem` } as CSSProperties}
    />
  );
}
