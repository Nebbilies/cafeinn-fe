'use client';

import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import type { ShiftCash } from '../schemas/shift.schema';
import classes from './shifts.module.css';

/** Drawer movements and transfers are displayed separately (S5, S6). */
export function CashRows({ cash }: { cash: ShiftCash }) {
  const { t } = useTranslation('shifts');
  const formatMoney = useFormatMoney();
  return (
    <>
      <div className={classes.cashSubgroup}>
        <h3 className={classes.sectionTitle}>{t('cash.breakdown')}</h3>
        <dl className={classes.rows}>
          <CashRow label={t('cash.opening')}>{formatMoney(cash.opening)}</CashRow>
          <CashRow label={t('cash.collected')}>{formatMoney(cash.cashCollected)}</CashRow>
          {cash.cashInReconciliation > 0 && <CashRow label={t('cash.inReconciliation')} detail>{formatMoney(cash.cashInReconciliation)}</CashRow>}
          <CashRow label={t('cash.refunded')}>{formatMoney(cash.cashRefunded)}</CashRow>
        </dl>
      </div>
      <div className={classes.cashSubgroup}>
        <h3 className={classes.sectionTitle}>{t('cash.transfers')}</h3>
        <dl className={classes.rows}>
          <CashRow label={t('cash.transfersReceived')}>{formatMoney(cash.transferCollected)}</CashRow>
          {cash.transferRefunded > 0 && <CashRow label={t('cash.transfersRefunded')}>{formatMoney(cash.transferRefunded)}</CashRow>}
        </dl>
      </div>
    </>
  );
}

export function CashRow({ label, detail, strong, children }: { label: string; detail?: boolean; strong?: boolean; children: ReactNode }) {
  return <div className={classes.row} data-detail={detail || undefined} data-strong={strong || undefined}><dt>{label}</dt><dd>{children}</dd></div>;
}
