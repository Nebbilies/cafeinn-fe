import { Badge, Group } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import type { OrderItem } from '../schemas/order.schema';

type PreparationCounts = Pick<OrderItem, 'quantity' | 'remainingQuantity' | 'preparedQuantity' | 'cancelledQuantity' | 'refundHeldQuantity' | 'refundedQuantity'>;

export function OrderLinePreparation({ item }: { item: PreparationCounts }) {
  const { t } = useTranslation();
  const { quantity, remainingQuantity, preparedQuantity, cancelledQuantity, refundHeldQuantity, refundedQuantity } = item;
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
      {/* F19: held units cannot be prepared; refunded ones stay out. */}
      {refundHeldQuantity > 0 && (
        <Badge color="gray" variant="light" size="sm" tt="none">
          {refundHeldQuantity === quantity ? t('orders.lineStatus.REFUND_HELD') : t('orders.detail.refundHeldCount', { count: refundHeldQuantity })}
        </Badge>
      )}
      {refundedQuantity > 0 && (
        <Badge color="gray" variant="outline" size="sm" tt="none">
          {refundedQuantity === quantity ? t('orders.lineStatus.REFUNDED') : t('orders.detail.refundedCount', { count: refundedQuantity })}
        </Badge>
      )}
    </Group>
  );
}
