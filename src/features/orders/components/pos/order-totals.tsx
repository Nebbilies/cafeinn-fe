'use client';

import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import type { Order } from '../../schemas/order.schema';
import classes from '../orders.module.css';

/** Server amounts (R9), then the draft estimate, which is the only client-side amount (D6). */
export function OrderTotals({ order, estimate }: { order: Order | null; estimate: number }) {
  const { t } = useTranslation();
  const formatMoney = useFormatMoney();
  const rows: [label: string, value: number, className?: string][] = [];
  if (order) {
    rows.push([t('orders.amounts.items'), order.amounts.items]);
    for (const surcharge of order.surcharges) {
      rows.push([t('orders.amounts.surcharge', { label: surcharge.label.startsWith('orders.') ? t(surcharge.label) : surcharge.label, quantity: surcharge.quantity, price: formatMoney(surcharge.unitPrice) }), surcharge.amount]);
    }
    if (order.amounts.roomCharge > 0) rows.push([t('orders.amounts.roomCharge'), order.amounts.roomCharge]);
    rows.push([t('orders.amounts.total'), order.amounts.total, classes.grandTotal]);
    if (order.amounts.paid > 0) rows.push([t('orders.amounts.paid'), order.amounts.paid]);
  }
  if (estimate > 0) rows.push([t('orders.amounts.estimate'), estimate, classes.estimate]);
  if (rows.length === 0) return null;
  return (
    <dl className={classes.totals}>
      {rows.map(([label, value, className], index) => (
        <div key={`${index}-${label}`} className={`${classes.totalRow} ${className ?? ''}`}>
          <dt>{label}</dt>
          <dd>{formatMoney(value)}</dd>
        </div>
      ))}
    </dl>
  );
}
