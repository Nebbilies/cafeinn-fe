import { Alert, Badge, Card, Divider, Group, Stack, Text, Title } from '@mantine/core';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { formatEventTime } from '@/shared/lib/format-event-time';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import type { Receipt } from '../schemas/booking.schema';
import { BookingEventTime, BookingFacts } from './booking-facts';
import classes from './event-bookings.module.css';

const statusColor = {
  HELD: 'info',
  PARTIALLY_ARRIVED: 'warning',
  ARRIVED: 'success',
  CANCELLED: 'neutral',
  NO_SHOW: 'neutral',
  HOLD_EXPIRED: 'warning',
} as const;

export function BookingSummary({ booking, deliveryStatus, showDelivery = true, withBorder = true, children }: Receipt & {
  showDelivery?: boolean; withBorder?: boolean; children?: ReactNode;
}) {
  const { t, i18n } = useTranslation('bookings');
  const money = useFormatMoney();
  const eventCancelled = booking.status === 'CANCELLED' && booking.cancelledByEvent;
  const dateTime = (value: string) => <time dateTime={value}>{formatEventTime(value, i18n.language)}</time>;
  const holding = booking.status === 'HELD' || booking.status === 'PARTIALLY_ARRIVED';
  const holdUntil = dateTime(booking.holdUntil);
  const emailWarning = deliveryStatus === 'FAILED' || deliveryStatus === 'UNCERTAIN';
  const cancellationReason = booking.cancellationReason === 'BOOKING_CANCELLATION_CLOSED'
    || booking.cancellationReason === 'BOOKING_ALREADY_CHECKED_IN';

  return (
    <Card component="article" withBorder={withBorder} p={withBorder ? 'md' : 0}>
      <Stack gap="sm">
        <Group justify="space-between" gap="xs" className={classes.summaryHeader}>
          <Title order={3} size="h4" className={classes.bookingCode}>{booking.bookingCode}</Title>
          <Badge variant="light" color={eventCancelled ? 'error' : statusColor[booking.status]}
            classNames={{ root: classes.summaryBadge, label: classes.summaryBadgeLabel }}>
            {t(eventCancelled ? 'status.EVENT_CANCELLED' : 'status.' + booking.status)}
          </Badge>
        </Group>
        <Stack gap={4}>
          <Text fw={600}>{booking.program.name}</Text>
          <BookingEventTime {...booking.program} />
        </Stack>
        <Divider />
        <BookingFacts columns facts={[
          { label: t('guestCount'), value: booking.guestCount },
          { label: t('arrivedCount'), value: booking.arrivedGuestCount },
          { label: t('heldCount'), value: booking.heldGuestCount },
        ]} />
        <BookingFacts facts={[
          { label: t('price'), value: <Text span fw={600}>{t('perGuest', { amount: money(booking.surchargePerPerson) })}</Text> },
          { label: t('hold'), value: holding ? <Text span fw={600}>{holdUntil}</Text> : holdUntil, icon: 'clock' },
          { label: t('cancelBy'), value: dateTime(booking.cancellationDeadline) },
          { label: t('createdAt'), value: dateTime(booking.createdAt) },
        ]} />
        {'contactName' in booking && <>
          <Divider />
          <BookingFacts facts={[
            { label: t('contactName'), value: booking.contactName },
            ...(booking.phone ? [{ label: t('phone'), value: booking.phone, icon: 'phone' as const }] : []),
            ...(booking.email ? [{ label: t('EMAIL'), value: booking.email }] : []),
            ...(booking.notes ? [{ label: t('notes'), value: booking.notes }] : []),
          ]} />
        </>}
        {(showDelivery || children || cancellationReason) && <Stack gap="xs">
          <Divider />
          {showDelivery && (emailWarning
            ? <Alert color="warning" icon={<CafeIcon name="info" />}>{t('delivery.' + deliveryStatus)}</Alert>
            : <Text size="sm" c="dimmed">{t('delivery.' + (deliveryStatus ?? 'UNKNOWN'))}</Text>)}
          {cancellationReason && <Text c="dimmed" size="sm">{t('errors.' + booking.cancellationReason)}</Text>}
          {children}
        </Stack>}
      </Stack>
    </Card>
  );
}
