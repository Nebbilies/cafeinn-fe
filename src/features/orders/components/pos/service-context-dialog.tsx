'use client';

import { useState } from 'react';
import { Button, Group, Loader, Modal, Radio, SegmentedControl, Select, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { orderErrorKey } from '../../api/orders.queries';
import { useServiceContexts } from '../../hooks/use-service-contexts';
import { tableAvailable } from '../../table-sales-navigation';
import type { PosContext } from '../../pos-view';
import type { ServiceType } from '../../schemas/order.schema';
import classes from '../orders.module.css';

export type ContextSelection =
  | { serviceType: 'DINE_IN'; tableId: number }
  | { serviceType: 'STUDY_ROOM'; rentalId: number }
  | { serviceType: 'TAKEAWAY' };

type ServiceContextDialogProps = {
  opened: boolean;
  current: PosContext | null;
  onClose: () => void;
  onSelect: (selection: ContextSelection) => void;
};

/** BH03Context "Nhập đơn tại quầy": service type, then a table or a rental in use (R1). */
export function ServiceContextDialog({ opened, current, onClose, onSelect }: ServiceContextDialogProps) {
  const { t } = useTranslation();
  return (
    <Modal opened={opened} onClose={onClose} size={640} centered title={t('orders.pos.context.title')} closeButtonProps={{ 'aria-label': t('orders.close') }}>
      {opened && <ContextForm current={current} onClose={onClose} onSelect={onSelect} />}
    </Modal>
  );
}

function ContextForm({ current, onClose, onSelect }: Omit<ServiceContextDialogProps, 'opened'>) {
  const { t } = useTranslation();
  const contexts = useServiceContexts(true);
  const [type, setType] = useState<ServiceType>(current?.serviceType ?? 'DINE_IN');
  const [tableId, setTableId] = useState<string | null>(current?.serviceType === 'DINE_IN' ? String(current.tableId) : null);
  const [rentalId, setRentalId] = useState<string | null>(current?.serviceType === 'STUDY_ROOM' ? String(current.rentalId) : null);
  const tables = contexts.data?.tables ?? [];
  const rentals = contexts.data?.rentals ?? [];
  const usableTable = tables.find((table) => String(table.id) === tableId && tableAvailable(table));
  const usableRental = rentals.find((rental) => String(rental.id) === rentalId);
  const ready = type === 'TAKEAWAY' || (type === 'DINE_IN' ? !!usableTable : !!usableRental);

  const submit = () => {
    if (type === 'TAKEAWAY') onSelect({ serviceType: 'TAKEAWAY' });
    else if (type === 'DINE_IN' && usableTable) onSelect({ serviceType: 'DINE_IN', tableId: usableTable.id });
    else if (type === 'STUDY_ROOM' && usableRental) onSelect({ serviceType: 'STUDY_ROOM', rentalId: usableRental.id });
  };

  const picker = () => {
    if (type === 'TAKEAWAY') return <Text size="sm">{t('orders.pos.context.takeawayHint')}</Text>;
    if (contexts.isError && !contexts.data) {
      return (
        <Stack gap="xs" align="flex-start" role="alert">
          <Text size="sm">{t(orderErrorKey(contexts.error))}</Text>
          <Button variant="default" size="sm" onClick={() => contexts.refetch()}>{t('orders.retry')}</Button>
        </Stack>
      );
    }
    if (!contexts.data) return <Loader size="sm" aria-label={t('orders.loading')} />;
    if (type === 'DINE_IN') {
      return (
        <Select
          label={t('orders.pos.context.table')}
          placeholder={t('orders.pos.context.tablePlaceholder')}
          searchable
          nothingFoundMessage={t('orders.pos.context.noTable')}
          value={tableId}
          onChange={setTableId}
          data={tables.map((table) => ({
            value: String(table.id),
            label: [table.code, table.area.name, table.openOrder?.code, tableAvailable(table) ? null : t('orders.pos.context.inactive')].filter(Boolean).join(', '),
            disabled: !tableAvailable(table),
          }))}
        />
      );
    }
    if (rentals.length === 0) return <Text size="sm" c="dimmed">{t('orders.pos.context.noRental')}</Text>;
    return (
      <Radio.Group label={t('orders.pos.context.rental')} value={rentalId} onChange={setRentalId}>
        <Stack gap="xs" mt="xs">
          {rentals.map((rental) => (
            <Radio.Card key={rental.id} value={String(rental.id)} className={classes.rentalOption}>
              <Group gap="sm" wrap="nowrap">
                <Radio.Indicator />
                <Stack gap={2}>
                  <Group gap="xs">
                    <CafeIcon name="room" />
                    <Text size="sm" fw={600}>{t('orders.location.room', { code: rental.room.code, name: rental.room.name })}</Text>
                  </Group>
                  <Text size="xs" c="dimmed">
                    {rental.booking?.code ?? t('orders.pos.context.walkInContact', { name: rental.contactName })}
                  </Text>
                  {rental.openOrder && <Text size="xs" c="dimmed">{t('orders.pos.header.roomOrder', { code: rental.openOrder.code })}</Text>}
                </Stack>
              </Group>
            </Radio.Card>
          ))}
        </Stack>
      </Radio.Group>
    );
  };

  return (
    <Stack gap="md">
      <Stack gap={6}>
        <Text size="sm" fw={500} id="service-type-label">{t('orders.pos.context.serviceType')}</Text>
        <SegmentedControl
          fullWidth
          aria-labelledby="service-type-label"
          value={type}
          onChange={(value) => setType(value as ServiceType)}
          data={(['DINE_IN', 'STUDY_ROOM', 'TAKEAWAY'] as const).map((value) => ({ value, label: t(`orders.serviceType.${value}`) }))}
        />
      </Stack>
      {picker()}
      <Group justify="flex-end" gap="sm">
        <Button variant="default" size="sm" onClick={onClose}>{t('orders.close')}</Button>
        <Button size="sm" disabled={!ready} onClick={submit}>{t(`orders.pos.context.submit.${type}`)}</Button>
      </Group>
    </Stack>
  );
}
