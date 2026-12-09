'use client';

import { UnstyledButton } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import type { MenuItem } from '../../schemas/order.schema';
import classes from '../orders.module.css';

/** Cafe/POS/ProductCard: Available (tap adds one unit) or SoldOut ("Hết hàng", disabled). */
export function ProductCard({ item, onAdd, locked = false }: { item: MenuItem; onAdd: (item: MenuItem) => void; locked?: boolean }) {
  const { t } = useTranslation();
  const formatMoney = useFormatMoney();
  const soldOut = item.status !== 'AVAILABLE';
  return (
    <UnstyledButton
      className={classes.product}
      disabled={soldOut || locked}
      onClick={() => onAdd(item)}
      aria-label={soldOut ? t('orders.pos.menu.soldOutLabel', { name: item.name }) : t('orders.pos.menu.addLabel', { name: item.name, price: formatMoney(item.unitPrice) })}
    >
      <span className={classes.productName}>{item.name}</span>
      <span className={classes.productFooter}>
        <span className={classes.productPrice}>{formatMoney(item.unitPrice)}</span>
        {soldOut ? <span className={classes.soldOut}>{t('orders.pos.menu.soldOut')}</span> : <span className={classes.productAdd} aria-hidden="true">+</span>}
      </span>
    </UnstyledButton>
  );
}
