'use client';

import { Button, Group, Menu, Table, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { livePreparationEnabled } from '../../api/preparation.api';
import { lineStatusView } from '../../pos-view';
import { lineProgress, prepareQuantityOptions } from '../../preparation-view';
import type { OrderItem } from '../../schemas/order.schema';
import classes from '../orders.module.css';

type PreparationLineProps = {
  item: OrderItem;
  busy: boolean;
  onPrepare: (item: OrderItem, quantity: number) => void;
};

/**
 * Cafe/POS/PreparationItem: the item name and its preparation note, the progress ("1/2 đã làm") and
 * "Làm xong" / a chosen quantity. The four counts are in "Xem đơn" (D9).
 */
export function PreparationLine({ item, busy, onPrepare }: PreparationLineProps) {
  const { t } = useTranslation();
  const status = lineStatusView(item);
  return (
    <Table.Tr>
      <Table.Td>
        <Text size="sm" fw={500}>{item.menuItem.name}</Text>
        {item.notes && <Text size="xs" c="dimmed">{item.notes}</Text>}
        {livePreparationEnabled && <Text size="xs" c="dimmed">{t('orders.preparation.lineCounts', lineProgress(item))}</Text>}
      </Table.Td>
      <Table.Td className={classes.colQuantity}>{item.quantity}</Table.Td>
      <Table.Td>{t(status.key, status.values)}</Table.Td>
      <Table.Td>
        {item.remainingQuantity > 0 && (
          <Group gap={4} wrap="nowrap">
            <Button size="xs" disabled={busy} onClick={() => onPrepare(item, item.remainingQuantity)}>{t('orders.preparation.prepareLine')}</Button>
            {item.remainingQuantity > 1 && (
              <Menu position="bottom-end" withinPortal>
                <Menu.Target>
                  <Button size="xs" variant="default" disabled={busy} aria-label={t('orders.preparation.chooseQuantity', { name: item.menuItem.name })}>
                    {t('orders.preparation.quantityShort')}
                  </Button>
                </Menu.Target>
                <Menu.Dropdown>
                  {prepareQuantityOptions(item).map((quantity) => (
                    <Menu.Item key={quantity} onClick={() => onPrepare(item, quantity)}>{t('orders.preparation.prepareCount', { count: quantity })}</Menu.Item>
                  ))}
                </Menu.Dropdown>
              </Menu>
            )}
          </Group>
        )}
      </Table.Td>
    </Table.Tr>
  );
}
