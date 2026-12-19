'use client';

import { NumberInput, Table, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import type { ItemChoice } from '../refund-view';
import type { RefundSource } from '../schemas/refund.schema';
import classes from './refunds.module.css';
import tableStyles from '@/shared/ui/data-table.module.css';

type Field = 'preparedQuantity' | 'unpreparedQuantity';

/**
 * F5/F19: prepared and unprepared units have separate steppers, so it is clear which units leave the
 * preparation queue while the request is held.
 */
export function RefundItemPicker({ items, choices, disabled, onChange }: {
  items: RefundSource['items']; choices: ItemChoice[]; disabled: boolean; onChange: (choices: ItemChoice[]) => void;
}) {
  const { t } = useTranslation('refunds');
  const formatMoney = useFormatMoney();
  const choiceOf = (orderItemId: number) => choices.find((choice) => choice.orderItemId === orderItemId) ?? { orderItemId, preparedQuantity: 0, unpreparedQuantity: 0 };
  const set = (orderItemId: number, field: Field, value: number) => {
    const next = { ...choiceOf(orderItemId), [field]: value };
    onChange([...choices.filter((choice) => choice.orderItemId !== orderItemId), next]);
  };
  const stepper = (item: RefundSource['items'][number], field: Field, max: number) => (max === 0
    ? <Text size="sm" c="dimmed">–</Text>
    : (
      <NumberInput
        className={classes.stepper}
        size="xs"
        min={0}
        max={max}
        step={1}
        allowDecimal={false}
        allowNegative={false}
        clampBehavior="strict"
        disabled={disabled}
        aria-label={t(field === 'preparedQuantity' ? 'request.items.preparedFor' : 'request.items.unpreparedFor', { name: item.name, max })}
        value={choiceOf(item.orderItemId)[field]}
        onChange={(value) => set(item.orderItemId, field, typeof value === 'number' ? value : 0)}
      />
    ));
  if (items.length === 0) return <Text size="sm" c="dimmed">{t('request.items.none')}</Text>;
  return (
    <Table.ScrollContainer minWidth={480} type="native">
      <Table verticalSpacing="xs" className={tableStyles.table}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>{t('request.items.item')}</Table.Th>
            <Table.Th className={classes.money}>{t('request.items.unitPrice')}</Table.Th>
            <Table.Th>{t('request.items.prepared')}</Table.Th>
            <Table.Th>{t('request.items.unprepared')}</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {items.map((item) => (
            <Table.Tr key={item.orderItemId}>
              <Table.Td>{item.name}</Table.Td>
              <Table.Td className={classes.money}>{formatMoney(item.unitPrice)}</Table.Td>
              <Table.Td>{stepper(item, 'preparedQuantity', item.preparedAvailable)}</Table.Td>
              <Table.Td>{stepper(item, 'unpreparedQuantity', item.unpreparedAvailable)}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}
