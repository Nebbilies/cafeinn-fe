'use client';

import { ActionIcon, Group, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { buildItemNote, lineStatusView, sentLineActions, type DraftLine } from '../../pos-view';
import type { Order, OrderItem } from '../../schemas/order.schema';
import classes from '../orders.module.css';

type SentLineProps = {
  order: Pick<Order, 'allowedActions'>;
  item: OrderItem;
  pending: boolean;
  onChange: (item: OrderItem, quantity: number) => void;
};

/** A line already sent: status, snapshot amount, and − / remove for its unprepared part (R8a). */
export function SentLine({ order, item, pending, onChange }: SentLineProps) {
  const { t } = useTranslation();
  const formatMoney = useFormatMoney();
  const status = lineStatusView(item);
  const actions = sentLineActions(order, item, pending);
  return (
    <li className={classes.line}>
      <div className={classes.lineRow}>
        <span className={classes.lineName}>{item.menuItem.name}</span>
        <Text size="sm">{formatMoney(item.amount)}</Text>
      </div>
      {item.notes && <span className={classes.lineMeta}>{item.notes}</span>}
      <div className={classes.lineRow}>
        <span className={classes.lineMeta}>
          {t('orders.pos.cart.sentQuantity', { count: item.quantity, price: formatMoney(item.unitPrice) })} · {t(status.key, status.values)}
        </span>
        {actions && (
          <Group gap={4} wrap="nowrap">
            <ActionIcon
              variant="default"
              size="sm"
              disabled={actions.decrease.disabled}
              aria-label={t('orders.pos.cart.decreaseSent', { name: item.menuItem.name })}
              onClick={() => onChange(item, actions.decrease.quantity)}
            >
              <CafeIcon name="minus" size={14} />
            </ActionIcon>
            <ActionIcon
              variant="default"
              size="sm"
              disabled={actions.remove.disabled}
              aria-label={t(item.minQuantity === 0 ? 'orders.pos.cart.removeSent' : 'orders.pos.cart.removeUnprepared', { name: item.menuItem.name })}
              onClick={() => onChange(item, actions.remove.quantity)}
            >
              <CafeIcon name="trash" size={14} />
            </ActionIcon>
          </Group>
        )}
      </div>
    </li>
  );
}

type DraftLineRowProps = {
  line: DraftLine;
  rejected: boolean;
  onIncrement: (key: number) => void;
  onDecrement: (key: number) => void;
  onRemove: (key: number) => void;
  onEdit: (line: DraftLine) => void;
  /** While a confirmation is sending the draft, its lines cannot change. */
  locked: boolean;
};

/** A draft line ("Chưa gửi"): −/+, options and remove (D3). */
export function DraftLineRow({ line, rejected, onIncrement, onDecrement, onRemove, onEdit, locked }: DraftLineRowProps) {
  const { t } = useTranslation();
  const formatMoney = useFormatMoney();
  const note = buildItemNote(line.ice === 'NORMAL' ? null : t(`orders.ice.${line.ice}`), line.note);
  return (
    <li className={classes.line}>
      <div className={classes.lineRow}>
        <span className={classes.lineName}>{line.name}</span>
        <Text size="sm" className={classes.estimate}>{formatMoney(line.unitPrice * line.quantity)}</Text>
      </div>
      {note && <span className={classes.lineMeta}>{note}</span>}
      {rejected && <span className={`${classes.lineMeta} ${classes.lineRejected}`} role="alert">{t('orders.apiErrors.MENU_ITEM_UNAVAILABLE')}</span>}
      <div className={classes.lineRow}>
        <div className={classes.lineControls}>
          <ActionIcon variant="default" size="sm" disabled={locked || line.quantity <= 1} aria-label={t('orders.pos.cart.decrease', { name: line.name })} onClick={() => onDecrement(line.key)}>
            <CafeIcon name="minus" size={14} />
          </ActionIcon>
          <span className={classes.quantity} aria-label={t('orders.pos.cart.quantity')}>{line.quantity}</span>
          <ActionIcon variant="default" size="sm" disabled={locked} aria-label={t('orders.pos.cart.increase', { name: line.name })} onClick={() => onIncrement(line.key)}>
            <CafeIcon name="plus" size={14} />
          </ActionIcon>
        </div>
        <Group gap={4} wrap="nowrap">
          <ActionIcon variant="default" size="sm" disabled={locked} aria-label={t('orders.pos.cart.edit', { name: line.name })} onClick={() => onEdit(line)}>
            <CafeIcon name="pencil" size={14} />
          </ActionIcon>
          <ActionIcon variant="default" size="sm" disabled={locked} aria-label={t('orders.pos.cart.remove', { name: line.name })} onClick={() => onRemove(line.key)}>
            <CafeIcon name="trash" size={14} />
          </ActionIcon>
        </Group>
      </div>
    </li>
  );
}
