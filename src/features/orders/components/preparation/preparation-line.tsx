'use client';

import { Button, Menu, Table, Text, Tooltip } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { prepareQuantityOptions } from '../../preparation-view';
import type { OrderItem } from '../../schemas/order.schema';
import { OrderLinePreparation } from '../order-line-preparation';
import classes from '../orders.module.css';

type PreparationLineProps = {
  item: OrderItem;
  busy: boolean;
  onPrepare: (item: OrderItem, quantity: number) => void;
};

/** A preparation line with partial and full completion actions. */
export function PreparationLine({ item, busy, onPrepare }: PreparationLineProps) {
  const { t } = useTranslation();
  return (
    <Table.Tr>
      <Table.Td>
        <Text size="sm" fw={500}>{item.menuItem.name}</Text>
        {item.notes && <Text size="xs" c="dimmed">{item.notes}</Text>}
      </Table.Td>
      <Table.Td className={classes.colQuantity}>{item.quantity}</Table.Td>
      <Table.Td><OrderLinePreparation item={item} /></Table.Td>
      <Table.Td>
        {item.remainingQuantity > 0 && (
          <Button.Group>
            <Button size="xs" disabled={busy} onClick={() => onPrepare(item, item.remainingQuantity)}>{t('orders.preparation.prepareLine')}</Button>
            {item.remainingQuantity > 1 && (
              <Menu position="bottom-end" withinPortal>
                <Tooltip label={t('orders.preparation.quantityMenu')} events={{ hover: true, focus: true, touch: false }} openDelay={250}>
                  <Menu.Target>
                    <Button size="xs" variant="default" w={30} px={0} disabled={busy} aria-label={t('orders.preparation.chooseQuantity', { name: item.menuItem.name })}>
                      <CafeIcon name="chevron-down" size={14} />
                    </Button>
                  </Menu.Target>
                </Tooltip>
                <Menu.Dropdown>
                  {prepareQuantityOptions(item).map((quantity) => (
                    <Menu.Item key={quantity} onClick={() => onPrepare(item, quantity)}>{t('orders.preparation.prepareCount', { count: quantity })}</Menu.Item>
                  ))}
                </Menu.Dropdown>
              </Menu>
            )}
          </Button.Group>
        )}
      </Table.Td>
    </Table.Tr>
  );
}
