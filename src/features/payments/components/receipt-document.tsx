'use client';

import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { paymentMethodKey, receiptRows, vietnamDateTime, vietnamTimeRange } from '../payment-view';
import type { Receipt } from '../schemas/payment.schema';
import classes from './receipt-print.module.css';

/** R3: the internal receipt; also the only block the print stylesheet shows (D14). */
export function ReceiptDocument({ receipt }: { receipt: Receipt }) {
  const { t } = useTranslation('payments');
  const formatMoney = useFormatMoney();
  const rows = receiptRows(receipt);
  const { order } = receipt;
  const place = () => {
    if (order.table) return t('receipt.table', { code: order.table.code });
    if (order.rental) return `${order.rental.room.code} · ${order.rental.room.name}`;
    return t('result.takeaway');
  };
  const row = ({ key, amount, text, strong }: (typeof rows.totals)[number]) => (
    <div key={key} className={`${classes.row} ${strong ? classes.strong : ''}`}>
      <dt>{t(key)}</dt>
      <dd>{text ?? formatMoney(amount ?? 0)}</dd>
    </div>
  );
  return (
    <article className={classes.document} aria-label={t('receipt.code', { code: receipt.code })}>
      <div className={classes.heading}>
        <h3 className={classes.code}>{t('receipt.code', { code: receipt.code })}</h3>
        <span className={classes.context}>{vietnamDateTime(receipt.issuedAt)}</span>
      </div>
      <span className={classes.context}>{t('receipt.context', { order: order.code, place: place(), shift: receipt.shift.code })}</span>
      <table className={classes.lines}>
        <tbody>
          {receipt.items.map((item) => (
            <tr key={`item-${item.id}`}>
              <td>{item.name} × {item.quantity - item.cancelledQuantity}{item.notes && <span className={classes.meta}>{item.notes}</span>}</td>
              <td className={classes.amount}>{formatMoney(item.amount)}</td>
            </tr>
          ))}
          {receipt.surcharges.map((surcharge) => (
            <tr key={`surcharge-${surcharge.id}`}>
              <td>{surcharge.label} × {surcharge.quantity}</td>
              <td className={classes.amount}>{formatMoney(surcharge.amount)}</td>
            </tr>
          ))}
          {receipt.roomCharges.map((charge) => (
            <tr key={`room-${charge.rentalId}`}>
              <td>
                {t('sources.roomRow', { name: charge.room.name, minutes: charge.billedMinutes })}
                <span className={classes.meta}>{vietnamTimeRange(charge.checkedInAt, charge.checkedOutAt)}</span>
              </td>
              <td className={classes.amount}>{formatMoney(charge.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className={classes.rows}>{rows.totals.map(row)}</dl>
      <dl className={classes.rows}>
        <div className={classes.row}><dt>{t('receipt.method')}</dt><dd>{t(paymentMethodKey(receipt.method))}</dd></div>
        {rows.payment.map(row)}
      </dl>
      <p className={classes.internal}>{t(rows.internalNoteKey)}</p>
    </article>
  );
}
