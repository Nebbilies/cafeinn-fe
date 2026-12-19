import { Badge, Card, Group, Stack, Text, Title } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { formatEventTime } from '@/shared/lib/format-event-time';
import type { Receipt } from '../schemas/booking.schema';

export function BookingSummary({ booking, deliveryStatus, showDelivery = true }: Receipt & { showDelivery?: boolean }) {
  const { t, i18n } = useTranslation('bookings');
  const money = useFormatMoney();
  return <Card withBorder><Stack gap="xs">
    <Group justify="space-between"><Title order={3} size="h4">{booking.bookingCode}</Title><Badge>{t('status.' + booking.status)}</Badge></Group>
    <Text fw={600}>{booking.program.name}</Text>
    <Text>{formatEventTime(booking.program.startsAt, i18n.language)} – {formatEventTime(booking.program.endsAt, i18n.language)} (GMT+7)</Text>
    <Text>{t('counts', { total: booking.guestCount, held: booking.heldGuestCount, arrived: booking.arrivedGuestCount })}</Text>
    <Text>{t('price', { amount: money(booking.surchargePerPerson) })}</Text>
    <Text>{t('hold', { time: formatEventTime(booking.holdUntil, i18n.language) })}</Text>
    <Text>{t('cancelBy', { time: formatEventTime(booking.cancellationDeadline, i18n.language) })}</Text>
    {'contactName' in booking && <Text>{[booking.contactName, booking.phone, booking.email, booking.notes].filter(Boolean).join(' · ')}</Text>}
    {showDelivery && <Text>{t('delivery.' + (deliveryStatus ?? 'UNKNOWN'))}</Text>}
    {booking.cancellationReason && <Text c="dimmed">{t('errors.' + booking.cancellationReason)}</Text>}
  </Stack></Card>;
}
