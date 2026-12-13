'use client';

import { Paper, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { vietnamDate, vietnamTimeRange } from '../payment-view';
import type { PaymentSummary } from '../schemas/payment.schema';
import classes from './payments.module.css';
import tableStyles from '@/shared/ui/data-table.module.css';

/** BH05 "Chi tiết đơn hàng": items, surcharges and room charges as the server counted them (P2). */
export function PaymentSources({ summary }: { summary: PaymentSummary }) {
  const { t } = useTranslation('payments');
  const formatMoney = useFormatMoney();
  const { amounts } = summary;
  const hasRows = summary.items.length + summary.surcharges.length + summary.roomCharges.length > 0;
  const totals: [string, number, boolean][] = [
    [t('sources.items'), amounts.items, amounts.items > 0],
    [t('sources.surcharges'), amounts.surcharges, amounts.surcharges > 0],
    [t('sources.roomCharge'), amounts.roomCharge, amounts.roomCharge > 0],
    [t('sources.paid'), amounts.paid, amounts.paid > 0],
  ];
  return (
    <Paper withBorder radius="md" className={classes.panel} component="section" aria-labelledby="payment-sources-title">
      <h2 id="payment-sources-title" className={classes.panelTitle}>{t('sources.title')}</h2>
      {hasRows ? (
        <table className={`${tableStyles.table} ${classes.table}`}>
          <thead>
            <tr>
              <th scope="col">{t('sources.item')}</th>
              <th scope="col" className={classes.number}>{t('sources.quantity')}</th>
              <th scope="col" className={classes.number}>{t('sources.unitPrice')}</th>
              <th scope="col" className={classes.number}>{t('sources.amount')}</th>
            </tr>
          </thead>
          <tbody>
            {summary.items.map((item) => (
              <tr key={`item-${item.id}`}>
                <td>
                  {item.name}
                  {item.notes && <span className={classes.meta}>{item.notes}</span>}
                  {item.cancelledQuantity > 0 && <span className={classes.meta}>{t('sources.cancelled', { count: item.cancelledQuantity })}</span>}
                </td>
                <td className={classes.number}>{item.quantity - item.cancelledQuantity}</td>
                <td className={classes.number}>{formatMoney(item.unitPrice)}</td>
                <td className={classes.number}>{formatMoney(item.amount)}</td>
              </tr>
            ))}
            {summary.surcharges.map((surcharge) => (
              <tr key={`surcharge-${surcharge.id}`}>
                <td>{surcharge.label}</td>
                <td className={classes.number}>{surcharge.quantity}</td>
                <td className={classes.number}>{formatMoney(surcharge.unitPrice)}</td>
                <td className={classes.number}>{formatMoney(surcharge.amount)}</td>
              </tr>
            ))}
            {summary.roomCharges.map((charge) => (
              <tr key={`room-${charge.rentalId}`}>
                <td>
                  {t('sources.roomRow', { name: charge.room.name, minutes: charge.billedMinutes })}
                  <span className={classes.meta}>{t('sources.roomTime', { date: vietnamDate(charge.checkedInAt), time: vietnamTimeRange(charge.checkedInAt, charge.checkedOutAt) })}</span>
                </td>
                <td className={classes.number}>1</td>
                <td className={classes.number}>{formatMoney(charge.amount)}</td>
                <td className={classes.number}>{formatMoney(charge.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <Text size="sm" c="dimmed">{t('sources.empty')}</Text>}
      <dl className={classes.totals}>
        {totals.filter(([, , shown]) => shown).map(([label, value]) => (
          <div key={label} className={classes.totalRow}><dt>{label}</dt><dd>{formatMoney(value)}</dd></div>
        ))}
        <div className={`${classes.totalRow} ${classes.grandTotal}`}><dt>{t('sources.total')}</dt><dd>{formatMoney(amounts.total)}</dd></div>
      </dl>
    </Paper>
  );
}
