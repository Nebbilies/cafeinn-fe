'use client';

import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Badge, Button, CheckIcon, Group, Loader, Modal, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { liveOrdersEnabled, liveRoomsEnabled } from '@/shared/config/env';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { rentalWriteErrorKey, roomBookingErrorKey } from '../../api/room-bookings.queries';
import { useRoomRental } from '../../hooks/use-room-rental';
import { useConfirmRoomReady } from '../../hooks/use-room-rental-mutations';
import {
  checkoutLabelKeys, checkoutResultView, formatInstantTime, rentalStatusKey, visibleRentalDialogButtons, type RentalActionResult, type RentalButtonId,
} from '../../rental-view';
import { formatLocalDate, vietnamDate } from '../../room-schedule';
import type { RoomRental } from '../../schemas/room-rental.schema';
import { CheckoutDialog } from './checkout-dialog';
import { livePaymentPath, paymentPath } from '@/features/payments';
import { useLivePayment } from '@/features/payments/live';
import { ExtendRentalDialog } from './extend-rental-dialog';
import { MoveRentalDialog } from './move-rental-dialog';
import { DetailRows, DialogActions, useResultGate } from './rental-dialog-parts';
import classes from '../room-booking.module.css';

type RoomRentalDialogProps = {
  rentalId: number | null;
  onClose: () => void;
  onStartAction: () => void;
  onViewSchedule?: () => void;
  /**
   * Called after a successful action with the rental to show next (for a transfer, the new
   * rental), so the page can show a toast and keep BH10 open on it.
   */
  onDone: (action: RentalActionResult, rental: RoomRental) => void;
};

type SubDialog = 'extend' | 'move' | 'checkOut';

/** The POS with this rental as its context (BL-058). */
const posRentalPath = (rentalId: number) => `/portal/sales?rental=${rentalId}`;

const buttonLabels: Record<RentalButtonId, string> = {
  orderItems: 'roomBookings.rental.buttons.orderItems',
  extend: 'roomBookings.rental.buttons.extend',
  move: 'roomBookings.rental.buttons.move',
  checkOut: checkoutLabelKeys(liveRoomsEnabled).button, // D29
  pay: 'roomBookings.rental.buttons.pay',
  confirmReady: 'roomBookings.rental.buttons.confirmReady',
};

const buttonIcons: Record<RentalButtonId, ReactNode> = {
  orderItems: <CafeIcon name="menu-book" />,
  extend: <CafeIcon name="clock" />,
  move: <CafeIcon name="chevrons-right" />,
  checkOut: <CafeIcon name="room" />,
  pay: <CafeIcon name="receipt" />,
  confirmReady: <CheckIcon size={16} aria-hidden="true" />,
};

/**
 * BH10 "Chi tiết lượt thuê" for a rental: in use (BH10InUse) or checked out (BH10Paid layout,
 * D6). Buttons come from the server's allowedActions through the view model (rental-view.ts).
 */
export function RoomRentalDialog({ rentalId, onClose, onStartAction, onDone, onViewSchedule }: RoomRentalDialogProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const query = useRoomRental(rentalId);
  const ready = useConfirmRoomReady(rentalId);
  // A ready answer that arrives after BH10 closed or moved to another rental changes nothing on screen.
  const gate = useResultGate(rentalId);
  const [sub, setSub] = useState<SubDialog | null>(null);
  // The button that opened the last sub-dialog gets focus back when BH10 reopens.
  const [returnTo, setReturnTo] = useState<SubDialog | null>(null);
  // Right after a checkout, "Thanh toán" reads "Thanh toán ngay" and is the primary action (D24).
  const [checkedOutNow, setCheckedOutNow] = useState(false);
  const rental = rentalId !== null && query.data?.id === rentalId ? query.data : null;
  const payment = useLivePayment(liveRoomsEnabled && rental?.status === 'CHECKED_OUT' ? rental.order?.id ?? 0 : 0, null);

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
    onStartAction();
    if (id === 'confirmReady') ready.submit(rental.id, gate.guard(finish('ready')));
    else if (id === 'orderItems') router.push(posRentalPath(rental.id)); // BL-058 D8
    else if (id === 'pay' && rental.order) router.push(liveRoomsEnabled
      ? livePaymentPath(rental.order.id, 'rental', rental.id)
      : paymentPath(rental.order.id, 'rental'));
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
    const buttons = visibleRentalDialogButtons(rental, liveRoomsEnabled, liveOrdersEnabled);
    if (liveRoomsEnabled && rental.status === 'CHECKED_OUT' && payment.data?.status === 'OPEN' &&
      payment.data.dueAmount > 0 && !payment.isError) {
      buttons.unshift({ id: 'pay', disabled: false, reasonKey: null });
    }
    const primary = buttons.find(({ id }) => id === 'checkOut' || id === 'pay' || id === 'confirmReady')?.id ?? null;
    return (
      <Stack gap="md">
        <RentalDetails rental={rental} />
        {ready.error && <Text size="sm" c="var(--cafe-status-error)" role="alert">{t(rentalWriteErrorKey(ready.error))}</Text>}
        <DialogActions
          primaryAction={primary}
          actions={[
            // D15: a paid rental's receipt opens BH06 on BH05 (a VIEW reprint); hidden while the backend serves rooms (N5).
            ...(!liveRoomsEnabled && rental.order?.paymentState === 'PAID' ? [{
              id: 'receipt',
              label: t('roomBookings.rental.viewReceipt'),
              reasonKey: null,
              onClick: () => router.push(paymentPath(rental.order!.id, 'rental', true)),
              buttonProps: { variant: 'default', leftSection: <CafeIcon name="receipt" /> },
            }] : []),
            ...buttons.map((button) => ({
              id: button.id,
              label: t(button.id === 'pay' && checkedOutNow ? 'roomBookings.rental.payNow' : buttonLabels[button.id]),
              reasonKey: button.reasonKey,
              onClick: () => press(button.id),
              buttonProps: {
                variant: button.id === primary ? 'filled' : 'default',
                leftSection: buttonIcons[button.id],
                loading: button.id === 'confirmReady' && ready.busy,
                'data-autofocus': button.id === returnTo || (button.id === 'pay' && checkedOutNow) || undefined,
              },
            })),
          ]}
          closeButton={(
            <Button variant="outline" size="sm" onClick={close} data-autofocus={!buttons.some(({ id }) => id === returnTo || (id === 'pay' && checkedOutNow)) || undefined}>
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
      <MoveRentalDialog rental={sub === 'move' ? rental : null} onClose={() => setSub(null)} onViewSchedule={() => { close(); onViewSchedule?.(); }} onDone={({ to }) => finish('moved')(to)} />
      <CheckoutDialog rental={sub === 'checkOut' ? rental : null} onClose={() => setSub(null)} onDone={finish('checkedOut')} />
    </>
  );
}

function RentalDetails({ rental }: { rental: RoomRental }) {
  const { t } = useTranslation();
  const formatMoney = useFormatMoney();
  const result = checkoutResultView(rental);
  const date = formatLocalDate(vietnamDate(new Date(rental.checkedInAt)));
  const statusKey = rentalStatusKey(rental);
  const statusColor = rental.status === 'COMPLETED' ? 'success'
    : statusKey.endsWith('CHECKED_OUT_UNPAID') ? 'warning' : 'info';
  const contact: [string, ReactNode][] = [
    [t('roomBookings.fields.booking'), rental.booking?.code ?? t('roomBookings.rental.walkIn.title')],
    [t('roomBookings.fields.contact'), rental.contactName],
    [t('roomBookings.form.phone'), rental.phone],
    [t('roomBookings.rental.fields.guestCount'), String(rental.guestCount)],
  ];
  if (result) contact.push([t('roomBookings.rental.fields.order'), result.orderCode ?? '—']);
  const charges: [string, ReactNode][] = [
    [t(result ? 'roomBookings.rental.fields.roomCharge' : 'roomBookings.fields.roomCharge'),
      result ? formatMoney(result.orderRoomCharge ?? result.amount) : <strong key="estimate">{formatMoney(rental.estimatedAmount)}</strong>],
    [t('roomBookings.rental.fields.itemsAmount'), formatMoney(rental.order?.itemsAmount ?? 0)],
  ];
  if (result) {
    charges.push(
      [t('roomBookings.rental.fields.paidAmount'), formatMoney(rental.order?.paidAmount ?? 0)],
    );
    if (rental.order) charges.push([t('roomBookings.rental.fields.total'), <strong key="total">{formatMoney(rental.order.total)}</strong>]);
  }

  return (
    <Stack gap="md">
      <Stack gap="xs">
        <Group justify="space-between" align="flex-start" gap="xs">
          <Stack gap={2}>
            <Text component="h2" size="lg" fw={600} className={classes.rentalName}>{rental.room.name}</Text>
            <Group gap={6} c="dimmed"><CafeIcon name="room" /><Text size="sm">{rental.room.code}</Text></Group>
          </Stack>
          <Group gap={6} className={classes.rentalStatuses}>
            <Badge color={statusColor} variant="light" size="md">{t(statusKey)}</Badge>
            {rental.overstay && <Badge color="warning" variant="light" size="md" leftSection={<CafeIcon name="clock" size={12} />}>{t('roomBookings.rental.overstay')}</Badge>}
          </Group>
        </Group>
        {rental.status === 'CHECKED_OUT' && <Text size="sm" c="dimmed">{t('roomBookings.rental.notReady')}</Text>}
        <Group gap={6} c="dimmed"><CafeIcon name="calendar" /><Text size="sm">{date}</Text></Group>
        <DetailRows className={classes.rentalTimes} rows={[
          [t('roomBookings.rental.fields.checkedInAt'), formatInstantTime(rental.checkedInAt)],
          [t(rental.checkedOutAt ? 'roomBookings.rental.fields.checkedOutAt' : 'roomBookings.rental.fields.expectedCheckout'),
            formatInstantTime(rental.checkedOutAt ?? rental.expectedCheckoutAt)],
        ]} />
      </Stack>
      <div className={classes.rentalSections}>
        <section>
          <Text component="h3" size="sm" fw={600} mb={4}>{t('roomBookings.rental.fields.bookingSection')}</Text>
          <DetailRows className={classes.rentalFacts} rows={contact} />
        </section>
        <section>
          <Text component="h3" size="sm" fw={600} mb={4}>{t('roomBookings.rental.fields.chargesSection')}</Text>
          <DetailRows className={classes.rentalCharges} rows={charges} />
          {result ? (
            <DetailRows className={classes.rentalCharges} rows={[
              ...(result.partOfOrder ? [[t('roomBookings.rental.fields.thisRentalCharge'), formatMoney(result.amount)] as [string, ReactNode]] : []),
              [t('roomBookings.rental.fields.actualDuration'), t('roomBookings.rental.fields.minutes', { count: result.actualMinutes })],
              [t('roomBookings.rental.fields.billableDuration'), t('roomBookings.rental.fields.minutes', { count: result.billableMinutes })],
            ]} />
          ) : (
            <DetailRows className={classes.rentalCharges} rows={[
              [t('roomBookings.fields.rate'), t('roomBookings.fields.perHour', { amount: formatMoney(rental.snapshot.hourlyRate) })],
              [t('roomBookings.rental.fields.minimumDuration'), t('roomBookings.rental.fields.minutes', { count: rental.snapshot.minimumDurationMinutes })],
              [t('roomBookings.rental.fields.roundingBlock'), t('roomBookings.rental.fields.minutes', { count: rental.snapshot.roundingBlockMinutes })],
            ]} />
          )}
        </section>
      </div>
    </Stack>
  );
}
