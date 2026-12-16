'use client';

import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import type { ShiftCash } from '../schemas/shift.schema';
import classes from './shifts.module.css';

/** The drawer rows BH11 and BH12 share (S5, S6); `children` adds the rows after the expected cash. */
export function CashRows({ cash, children }: { cash: ShiftCash; children?: ReactNode }) {
  const { t } = useTranslation('shifts');
  const formatMoney = useFormatMoney();
  return (
    <dl className={classes.rows}>
      <CashRow label={t('cash.opening')}>{formatMoney(cash.opening)}</CashRow>
      <CashRow label={t('cash.collected')}>{formatMoney(cash.cashCollected)}</CashRow>
      {cash.cashInReconciliation > 0 && <CashRow label={t('cash.inReconciliation')} detail>{formatMoney(cash.cashInReconciliation)}</CashRow>}
      <CashRow label={t('cash.refunded')}>{formatMoney(cash.cashRefunded)}</CashRow>
      <CashRow label={t('cash.expected')} strong>{formatMoney(cash.expected)}</CashRow>
      {children}
      <CashRow label={t('cash.transfers')} detail>{formatMoney(cash.transferCollected)}</CashRow>
      {cash.transferRefunded > 0 && <CashRow label={t('cash.transfersRefunded')} detail>{formatMoney(cash.transferRefunded)}</CashRow>}
    </dl>
  );
}

export function CashRow({ label, detail, strong, children }: { label: string; detail?: boolean; strong?: boolean; children: ReactNode }) {
  return <div className={classes.row} data-detail={detail || undefined} data-strong={strong || undefined}><dt>{label}</dt><dd>{children}</dd></div>;
}
