import { Badge, Group } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import type { OrderItem } from '../schemas/order.schema';

type PreparationCounts = Pick<OrderItem, 'quantity' | 'remainingQuantity' | 'preparedQuantity' | 'cancelledQuantity'>;

export function OrderLinePreparation({ item }: { item: PreparationCounts }) {
  const { t } = useTranslation();
  const { quantity, remainingQuantity, preparedQuantity, cancelledQuantity } = item;
  return (
    <Group gap={4}>
      {remainingQuantity > 0 && (
        <Badge color="warning" variant="light" size="sm" tt="none">
          {t('orders.detail.remainingCount', { count: remainingQuantity })}
        </Badge>
      )}
      {preparedQuantity > 0 && (
        <Badge color="success" variant="light" size="sm" tt="none">
          {preparedQuantity === quantity ? t('orders.lineStatus.PREPARED') : t('orders.detail.preparedCount', { count: preparedQuantity })}
        </Badge>
      )}
      {cancelledQuantity > 0 && (
        <Badge color="error" variant="light" size="sm" tt="none">
          {cancelledQuantity === quantity ? t('orders.lineStatus.CANCELLED') : t('orders.detail.cancelledCount', { count: cancelledQuantity })}
        </Badge>
      )}
    </Group>
  );
}
