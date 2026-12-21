'use client';

import { ActionIcon, Badge, Group, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { buildItemNote, lineStatusView, sentLineActions, type DraftLine } from '../../pos-view';
import type { Order, OrderItem } from '../../schemas/order.schema';
import classes from '../orders.module.css';

type SentLineProps = {
  order: Pick<Order, 'allowedActions'>;
  item: OrderItem;
  /** Opens the cancellation dialog with its starting quantity (X7). */
  onCancel: (item: OrderItem, quantity: number) => void;
};

const preparationColors = {
  PENDING: 'warning',
  PREPARED: 'success',
  CANCELLED: 'error',
  REFUND_HELD: 'neutral',
  REFUNDED: 'neutral',
} satisfies Record<OrderItem['status'], string>;

/** A line already sent: status, snapshot amount, and − / remove, which cancel unprepared units with a reason (X7). */
export function SentLine({ order, item, onCancel }: SentLineProps) {
  const { t } = useTranslation();
  const formatMoney = useFormatMoney();
  const status = lineStatusView(item);
  const actions = sentLineActions(order, item);
  return (
    <li className={classes.line}>
      <div className={classes.lineRow}>
        <span className={classes.lineName}>{item.menuItem.name}</span>
        <Text size="sm">{formatMoney(item.amount)}</Text>
      </div>
      {item.notes && <span className={classes.lineMeta}>{item.notes}</span>}
      <div className={classes.lineRow}>
        <Group gap="xs">
          <span className={classes.lineMeta}>{t('orders.pos.cart.sentQuantity', { count: item.quantity, price: formatMoney(item.unitPrice) })}</span>
          <Badge color={preparationColors[item.status]} variant="light" size="sm" tt="none">{t(status.key, status.values)}</Badge>
        </Group>
        {actions && (
          <Group gap={4} wrap="nowrap">
            <ActionIcon
              variant="default"
              size="sm"
              aria-label={t('orders.pos.cart.decreaseSent', { name: item.menuItem.name })}
              onClick={() => onCancel(item, actions.decrease)}
            >
              <CafeIcon name="minus" size={14} />
            </ActionIcon>
            <ActionIcon
              variant="default"
              size="sm"
              aria-label={t('orders.pos.cart.removeUnprepared', { name: item.menuItem.name })}
              onClick={() => onCancel(item, actions.remove)}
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
