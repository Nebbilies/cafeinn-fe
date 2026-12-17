'use client';

import Link from 'next/link';
import { Alert, Anchor, Button, Card, Container, Stack, Text, Title } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { CafeImage } from '@/shared/ui/cafe-image';
import { formatEventTime } from '@/shared/lib/format-event-time';
import { programDetailOptions } from '../api/public-programs.queries';
import { ProgramFacts } from './program-facts';
import { OnlineBooking } from '@/features/event-bookings';

export function ProgramDetail({ id }: { id: number }) {
  const { t, i18n } = useTranslation('publicEvents');
  const result = useQuery(programDetailOptions(id));
  const program = result.data;
  const missing = result.error instanceof ApiError && result.error.code === 'PUBLIC_PROGRAM_NOT_FOUND';
  return <Container size="sm" py="xl"><Stack>
    <Anchor component={Link} href="/events">{t('back')}</Anchor>
    {result.isPending && <Text role="status">{t('loading')}</Text>}
    {result.isError && <Alert color="error" role="alert">{t(missing ? 'missing' : 'readError')}
      {!missing && <Button variant="subtle" onClick={() => void result.refetch()}>{t('retry')}</Button>}</Alert>}
    {program && !result.isError && <>
      <Title>{program.name}</Title>
      <CafeImage src={program.coverImageUrl} ratio="16 / 7" alt="" />
      <ProgramFacts program={program} />
      <Text style={{ whiteSpace: 'pre-line' }}>{program.description}</Text>
    </>}
    <OnlineBooking key={id} programId={id} eligible={!result.isError && program?.kind === 'SPECIAL' && program.bookingAllowed} />
    {program && !result.isError && program.publicationState === 'PUBLISHED' && <Stack>
        <Title order={2}>{t('schedule')}</Title>
        {!program.slots.length && <Text>{t('noSlots')}</Text>}
        {program.slots.map(slot => <Card key={slot.id} withBorder><Stack gap="xs">
          <Title order={3} size="h4">{t(slot.kind)} · {slot.stage}</Title>
          <Text size="sm">{formatEventTime(slot.startsAt, i18n.language)} – {formatEventTime(slot.endsAt, i18n.language)}</Text>
          {slot.content && <Text>{slot.content}</Text>}
          {!!slot.artists.length && <Text>{slot.artists.join(', ')}</Text>}
        </Stack></Card>)}
    </Stack>}
  </Stack></Container>;
}
