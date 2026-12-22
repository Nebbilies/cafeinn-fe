'use client';

import { Button, Group, Loader, Modal, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { liveRoomsEnabled } from '@/shared/config/env';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { useSingleFlightState } from '@/shared/hooks/use-single-flight';
import { rentalWriteErrorKey, roomBookingErrorKey } from '../../api/room-bookings.queries';
import { useCheckoutPreview } from '../../hooks/use-room-rental';
import { useCheckOutRoomRental } from '../../hooks/use-room-rental-mutations';
import { checkoutLabelKeys, checkoutPreviewChargeView, formatInstantTime } from '../../rental-view';
import type { RoomRental } from '../../schemas/room-rental.schema';
import { DetailRows, FeedbackLine, ShiftClosedAction, useResultGate } from './rental-dialog-parts';

type CheckoutDialogProps = {
  rental: RoomRental | null;
  onClose: () => void;
  /** Receives the checked-out rental; the caller shows it in BH10 (D5, D11). */
  onDone: (rental: RoomRental) => void;
};

/**
 * BH10Checkout "Trả phòng" (480px) with D4/D5: the server time cannot be edited, and the preview
 * is informative only. After confirmation only the returned result is shown (D11).
 */
export function CheckoutDialog({ rental, onClose, onDone }: CheckoutDialogProps) {
  const { t } = useTranslation();
  return (
    <Modal opened={rental !== null} onClose={onClose} size={480} centered title={t('roomBookings.rental.checkout.title')} closeButtonProps={{ 'aria-label': t('roomBookings.close') }}>
      {rental && <CheckoutForm key={rental.id} rental={rental} onDone={onDone} />}
    </Modal>
  );
}

function CheckoutForm({ rental, onDone }: { rental: RoomRental; onDone: (rental: RoomRental) => void }) {
  const { t } = useTranslation();
  const formatMoney = useFormatMoney();
  const checkOut = useCheckOutRoomRental();
  const { run: singleFlight, busy } = useSingleFlightState();
  const gate = useResultGate(rental.id);
  // The preview stops loading once the checkout has started, so a late preview never replaces the result.
  const preview = useCheckoutPreview(rental.id, !checkOut.isPending && !checkOut.isSuccess);

  const writeFeedback = (
    <FeedbackLine
      message={checkOut.error ? t(rentalWriteErrorKey(checkOut.error)) : null}
      action={<ShiftClosedAction error={checkOut.error} />}
    />
  );

  if (preview.isError) {
    return (
      <Stack gap="md" align="flex-start">
        <Text size="sm" c="var(--cafe-status-error)" role="alert">{t(roomBookingErrorKey(preview.error))}</Text>
        {checkOut.error && writeFeedback}
        <Button variant="default" size="sm" onClick={() => preview.refetch()}>{t('roomBookings.grid.retry')}</Button>
      </Stack>
    );
  }
  if (!preview.data) return <Group justify="center" py="xl"><Loader size="sm" aria-label={t('roomBookings.loading')} /></Group>;

  const { at, actualMinutes, billableMinutes, itemsAmount, total } = preview.data;
  const charge = checkoutPreviewChargeView(rental, preview.data);
  return (
    <Stack gap="md">
      <DetailRows rows={[
        [t('roomBookings.fields.room'), `${rental.room.code} · ${rental.room.name}`],
        [t('roomBookings.rental.checkout.at'), formatInstantTime(at)],
        [t('roomBookings.rental.checkout.roomCharge', { block: rental.snapshot.roundingBlockMinutes }), (
          <Stack key="charge" gap={0}>
            <span>{formatMoney(charge.roomCharge)}</span>
            <Text span size="xs" c="dimmed">
              {charge.partOfOrder
                ? t('roomBookings.rental.fields.billingPart', { amount: formatMoney(charge.rentalCharge), billable: billableMinutes, actual: actualMinutes })
                : t('roomBookings.rental.fields.billing', { billable: billableMinutes, actual: actualMinutes })}
            </Text>
          </Stack>
        )],
        [t('roomBookings.rental.fields.itemsAmount'), formatMoney(itemsAmount)],
        [t('roomBookings.rental.checkout.total'), <Text key="total" span fw={600} size="sm">{formatMoney(total)}</Text>],
      ]} />
      <Text size="sm" c="dimmed">{t('roomBookings.rental.checkout.previewNote')}</Text>
      {writeFeedback}
      <Button size="md" fullWidth loading={busy || checkOut.isPending} onClick={() => void singleFlight(() => checkOut.mutateAsync(rental.id).then(gate.guard(onDone), () => undefined))}>
        {t(checkoutLabelKeys(liveRoomsEnabled).confirm)}
      </Button>
    </Stack>
  );
}
