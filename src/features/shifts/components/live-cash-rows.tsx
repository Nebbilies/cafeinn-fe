'use client';

import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import type { HandoverPreview } from '../schemas/shift-live.schema';
import { CashRow } from './cash-rows';
import classes from './shifts.module.css';

type CashBreakdown = NonNullable<HandoverPreview['previousReconciliation']>['cash'];

export function LiveCashRows({ opening, cash }: { opening: number; cash: CashBreakdown }) {
  const { t } = useTranslation('shifts');
  const money = useFormatMoney();
  const reconciliation = cash.cashReconciliationRequired;

  return (
    <>
      <div className={classes.cashSubgroup}>
        <h3 className={classes.sectionTitle}>{t('cash.breakdown')}</h3>
        <dl className={classes.rows}>
          <CashRow label={t('live.opening')}>{money(opening)}</CashRow>
          <CashRow label={t('live.cashCollected')}>{money(cash.cashCollections.total)}</CashRow>
          {reconciliation && reconciliation.count > 0 && (
            <CashRow label={t('cash.inReconciliation')} detail>{money(reconciliation.total)}</CashRow>
          )}
          <CashRow label={t('live.cashRefunded')}>{money(cash.cashRefunds.total)}</CashRow>
          <CashRow label={t('live.cashIn')}>{money(cash.cashIn.total)}</CashRow>
          <CashRow label={t('live.cashOut')}>{money(cash.cashOut.total)}</CashRow>
        </dl>
      </div>
      <div className={classes.cashSubgroup}>
        <h3 className={classes.sectionTitle}>{t('cash.transfers')}</h3>
        <dl className={classes.rows}>
          <CashRow label={t('live.bankCollected')}>{money(cash.bankTransferCollections.total)}</CashRow>
          <CashRow label={t('cash.transfersRefunded')}>{money(cash.bankTransferRefunds.total)}</CashRow>
        </dl>
      </div>
    </>
  );
}
