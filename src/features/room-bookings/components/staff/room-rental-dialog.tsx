'use client';

import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Badge, Button, Group, Loader, Modal, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { liveOrdersEnabled, liveRoomsEnabled } from '@/shared/config/env';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { useSingleFlightState } from '@/shared/hooks/use-single-flight';
import { rentalWriteErrorKey, roomBookingErrorKey } from '../../api/room-bookings.queries';
import { useRoomRental } from '../../hooks/use-room-rental';
import { useConfirmRoomReady } from '../../hooks/use-room-rental-mutations';
import {
  checkoutLabelKeys, checkoutResultView, rentalStatusKey, visibleRentalDialogButtons, type RentalActionResult, type RentalButtonId,
} from '../../rental-view';
import { formatLocalDate, formatTimeRange, vietnamDate } from '../../room-schedule';
import type { RoomRental } from '../../schemas/room-rental.schema';
import { CheckoutDialog } from './checkout-dialog';
import { paymentPath } from '@/features/payments';
import { ExtendRentalDialog } from './extend-rental-dialog';
import { MoveRentalDialog } from './move-rental-dialog';
import { DetailRows, DialogActions, DialogRoomTitle, useResultGate } from './rental-dialog-parts';

type RoomRentalDialogProps = {
  rentalId: number | null;
  onClose: () => void;
  /**
   * Called after a successful action with the rental to show next (for a transfer, the new
   * rental), so the page can show a toast and keep BH10 open on it.
   */
  onDone: (action: RentalActionResult, rental: RoomRental) => void;
};

type SubDialog = 'extend' | 'move' | 'checkOut';

/** The POS with this rental as its context (BL-058). */
const posRentalPath = (rentalId: number) => `/portal/sales?rental=${rentalId}`;

/** The filled button: checkout, "Thanh toán ngay" right after a checkout, or the ready confirmation. */
function primaryButton(id: RentalButtonId, checkedOutNow: boolean): boolean {
  if (id === 'checkOut') return true;
  if (id === 'pay') return checkedOutNow;
  return id === 'confirmReady';
}

const buttonLabels: Record<RentalButtonId, string> = {
  orderItems: 'roomBookings.rental.buttons.orderItems',
  extend: 'roomBookings.rental.buttons.extend',
  move: 'roomBookings.rental.buttons.move',
  checkOut: checkoutLabelKeys(liveRoomsEnabled).button, // D29
  pay: 'roomBookings.rental.buttons.pay',
  confirmReady: 'roomBookings.rental.buttons.confirmReady',
};

/**
 * BH10 "Chi tiết lượt thuê" for a rental: in use (BH10InUse) or checked out (BH10Paid layout,
 * D6). Buttons come from the server's allowedActions through the view model (rental-view.ts).
 */
export function RoomRentalDialog({ rentalId, onClose, onDone }: RoomRentalDialogProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const query = useRoomRental(rentalId);
  const ready = useConfirmRoomReady();
  const { run: singleFlight, busy } = useSingleFlightState();
  // A ready answer that arrives after BH10 closed or moved to another rental changes nothing on screen.
  const gate = useResultGate(rentalId);
  const [sub, setSub] = useState<SubDialog | null>(null);
  // The button that opened the last sub-dialog gets focus back when BH10 reopens.
  const [returnTo, setReturnTo] = useState<SubDialog | null>(null);
  // Right after a checkout, "Thanh toán" reads "Thanh toán ngay" and is the primary action (D24).
  const [checkedOutNow, setCheckedOutNow] = useState(false);
  const rental = rentalId !== null && query.data?.id === rentalId ? query.data : null;

  const close = () => {
    setSub(null);
    setReturnTo(null);
    setCheckedOutNow(false);
    ready.reset();
    onClose();
  };
  const finish = (action: RentalActionResult) => (next: RoomRental) => {
    setSub(null);
    setCheckedOutNow(action === 'checkedOut');
    ready.reset();
    onDone(action, next);
  };
  const press = (id: RentalButtonId) => {
    if (!rental) return;
    if (id === 'confirmReady') void singleFlight(() => ready.mutateAsync(rental.id).then(gate.guard(finish('ready')), () => undefined));
    else if (id === 'orderItems') router.push(posRentalPath(rental.id)); // BL-058 D8
    else if (id === 'pay' && rental.order) router.push(paymentPath(rental.order.id, 'rental')); // BL-060 D24
    else if (id === 'extend' || id === 'move' || id === 'checkOut') { setSub(id); setReturnTo(id); }
  };

  // BH10 body: the error with a retry, the loader, or the rental.
  const body = () => {
    if (query.isError) {
      return (
        <Stack gap="md" align="flex-start">
          <Text size="sm" c="var(--cafe-status-error)" role="alert">{t(roomBookingErrorKey(query.error))}</Text>
          <Button variant="default" size="sm" onClick={() => query.refetch()}>{t('roomBookings.grid.retry')}</Button>
        </Stack>
      );
    }
    if (!rental) {
      return (
        <Group justify="center" py="xl"><Loader size="sm" aria-label={t('roomBookings.loading')} /></Group>
      );
    }
    return (
      <Stack gap="md">
        <DialogRoomTitle room={rental.room} />
        <RentalDetails rental={rental} />
        {ready.error && <Text size="sm" c="var(--cafe-status-error)" role="alert">{t(rentalWriteErrorKey(ready.error))}</Text>}
        <DialogActions
          actions={[
            // D15: a paid rental's receipt opens BH06 on BH05 (a VIEW reprint); hidden while the backend serves rooms (N5).
            ...(!liveRoomsEnabled && rental.order?.paymentState === 'PAID' ? [{
              id: 'receipt',
              label: t('roomBookings.rental.viewReceipt'),
              reasonKey: null,
              onClick: () => router.push(paymentPath(rental.order!.id, 'rental', true)),
              buttonProps: { variant: 'default' },
            }] : []),
            ...visibleRentalDialogButtons(rental, liveRoomsEnabled, liveOrdersEnabled).map((button) => ({
              id: button.id,
              label: t(button.id === 'pay' && checkedOutNow ? 'roomBookings.rental.payNow' : buttonLabels[button.id]),
              reasonKey: button.reasonKey,
              onClick: () => press(button.id),
              buttonProps: {
                variant: primaryButton(button.id, checkedOutNow) ? 'filled' : 'default',
                loading: button.id === 'confirmReady' && (busy || ready.isPending),
                'data-autofocus': button.id === returnTo || (button.id === 'pay' && checkedOutNow) || undefined,
              },
            })),
          ]}
          closeButton={(
            <Button variant="default" size="sm" onClick={close} data-autofocus>
              {rental.status === 'IN_USE' ? t('roomBookings.close') : t('roomBookings.rental.backToSchedule')}
            </Button>
          )}
        />
      </Stack>
    );
  };

  return (
    <>
      <Modal opened={rentalId !== null && sub === null} onClose={close} size={560} centered title={t('roomBookings.staff.actionsTitle')} closeButtonProps={{ 'aria-label': t('roomBookings.close') }}>
        {body()}
      </Modal>
      <ExtendRentalDialog rental={sub === 'extend' ? rental : null} onClose={() => setSub(null)} onDone={finish('extended')} />
      <MoveRentalDialog rental={sub === 'move' ? rental : null} onClose={() => setSub(null)} onDone={({ to }) => finish('moved')(to)} />
      <CheckoutDialog rental={sub === 'checkOut' ? rental : null} onClose={() => setSub(null)} onDone={finish('checkedOut')} />
    </>
  );
}

function RentalDetails({ rental }: { rental: RoomRental }) {
  const { t } = useTranslation();
  const formatMoney = useFormatMoney();
  const result = checkoutResultView(rental);
  const date = formatLocalDate(vietnamDate(new Date(rental.checkedInAt)));
  const status: ReactNode = (
    <Group key="status" gap="xs">
      <span>{t(rentalStatusKey(rental))}</span>
      {rental.overstay && <Badge color="var(--cafe-status-warning)" variant="light" size="sm">{t('roomBookings.rental.overstay')}</Badge>}
      {/* D6 "Phòng chưa sẵn sàng", next to the status instead of under the buttons. */}
      {rental.status === 'CHECKED_OUT' && <Badge color="var(--cafe-text-dimmed)" variant="light" size="sm">{t('roomBookings.rental.notReady')}</Badge>}
    </Group>
  );
  const common: [string, ReactNode][] = [
    [t('roomBookings.fields.date'), date],
    [t('roomBookings.fields.time'), formatTimeRange(rental.checkedInAt, rental.checkedOutAt ?? rental.expectedCheckoutAt)],
    [t('roomBookings.fields.booking'), rental.booking?.code ?? t('roomBookings.rental.walkIn.title')],
    [t('roomBookings.fields.contact'), `${rental.contactName} · ${rental.phone}`],
    [t('roomBookings.rental.fields.guestCount'), String(rental.guestCount)],
  ];

  if (!result) {
    return (
      <Stack gap="xs">
        <DetailRows rows={[
          ...common,
          [t('roomBookings.fields.status'), status],
          [t('roomBookings.fields.rate'), t('roomBookings.fields.perHour', { amount: formatMoney(rental.snapshot.hourlyRate) })],
          [t('roomBookings.fields.roomCharge'), formatMoney(rental.estimatedAmount)],
          [t('roomBookings.rental.fields.itemsAmount'), formatMoney(rental.order?.itemsAmount ?? 0)],
        ]} />
        <Text size="xs" c="dimmed">
          {t('roomBookings.rental.fields.snapshot', {
            rate: formatMoney(rental.snapshot.hourlyRate), minimum: rental.snapshot.minimumDurationMinutes, block: rental.snapshot.roundingBlockMinutes,
          })}
        </Text>
      </Stack>
    );
  }

  // D6 (BH10Paid layout) and D11: amounts are the stored checkout result.
  return (
    <DetailRows rows={[
      ...common,
      [t('roomBookings.fields.status'), status],
      [t('roomBookings.rental.fields.order'), result.orderCode ?? '—'],
      [t('roomBookings.rental.fields.roomCharge'), (
        <Stack key="charge" gap={0}>
          <span>{formatMoney(result.orderRoomCharge ?? result.amount)}</span>
          <Text span size="xs" c="dimmed">
            {result.partOfOrder
              ? t('roomBookings.rental.fields.billingPart', { amount: formatMoney(result.amount), billable: result.billableMinutes, actual: result.actualMinutes })
              : t('roomBookings.rental.fields.billing', { billable: result.billableMinutes, actual: result.actualMinutes })}
          </Text>
        </Stack>
      )],
      [t('roomBookings.rental.fields.itemsAmount'), formatMoney(rental.order?.itemsAmount ?? 0)],
      [t('roomBookings.rental.fields.paidAmount'), formatMoney(rental.order?.paidAmount ?? 0)],
      ...(rental.order ? [[t('roomBookings.rental.fields.total'), formatMoney(rental.order.total)] as [string, ReactNode]] : []),
    ]} />
  );
}
