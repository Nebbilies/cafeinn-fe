'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Alert, Button, Container, Group, Stack, Text, Title } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { OnlineBooking } from '@/features/event-bookings';
import { ApiError } from '@/shared/api/api-error';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { CafeImage } from '@/shared/ui/cafe-image';
import { programDetailOptions } from '../api/public-programs.queries';
import { eventHref, readEventFilters } from '../public-event-filters';
import { ProgramFacts, ProgramWhen } from './program-facts';
import classes from './public-events.module.css';

export function ProgramDetail({ id }: { id: number }) {
  const { t } = useTranslation('publicEvents');
  const params = useSearchParams();
  const result = useQuery(programDetailOptions(id));
  const program = result.data;
  const missing = result.error instanceof ApiError && result.error.code === 'PUBLIC_PROGRAM_NOT_FOUND';

  return (
    <Container size="md" py="xl">
      <Stack gap="lg">
        <Link className={classes.backLink} href={eventHref(readEventFilters(params))}>
          <CafeIcon name="chevron-left" />{t('back')}
        </Link>
        {result.isPending && <Text role="status">{t('loading')}</Text>}
        {result.isError && (
          <Alert color="error" role="alert">
            <Group justify="space-between" gap="xs">
              <Text fz="sm">{t(missing ? 'missing' : 'readError')}</Text>
              {!missing && <Button variant="subtle" className={classes.filterAction} onClick={() => void result.refetch()}>{t('retry')}</Button>}
            </Group>
          </Alert>
        )}
        {program && !result.isError && (
          <>
            <Stack gap="xs">
              <Text fz="sm" c="dimmed">{t(program.kind)}</Text>
              <Title>{program.name}</Title>
              <ProgramWhen startsAt={program.startsAt} endsAt={program.endsAt} />
            </Stack>
            <div className={classes.cover}><CafeImage src={program.coverImageUrl} ratio="16 / 8" alt="" lazy={false} /></div>
            <div className={classes.overview}>
              <Stack gap="xs">
                {program.venueName && <Text fz="sm"><strong>{t('venue')}</strong>{' '}{program.venueName}</Text>}
                {program.description && <Text className={classes.description}>{program.description}</Text>}
              </Stack>
              <ProgramFacts program={program} />
            </div>
          </>
        )}
        <OnlineBooking key={id} programId={id} eligible={!result.isError && program?.kind === 'SPECIAL' && program.bookingAllowed} />
        {program && !result.isError && program.publicationState === 'PUBLISHED' && (
          <section className={classes.schedule} aria-labelledby="public-event-schedule">
            <Title id="public-event-schedule" order={2} size="h3">{t('schedule')}</Title>
            {program.slots.length ? (
              <ol className={classes.slots}>
                {program.slots.map(slot => (
                  <li key={slot.id} className={classes.slot}>
                    <ProgramWhen startsAt={slot.startsAt} endsAt={slot.endsAt} contextStartsAt={program.startsAt} />
                    <Stack gap={4}>
                      <Title order={3} size="h4">{t(slot.kind)}</Title>
                      <Text fz="sm" c="dimmed">{slot.stage}</Text>
                      {!!slot.artists.length && <Text fz="sm" fw={600}>{slot.artists.join(', ')}</Text>}
                      {slot.content && <Text fz="sm">{slot.content}</Text>}
                    </Stack>
                  </li>
                ))}
              </ol>
            ) : <Text mt="sm" fz="sm" c="dimmed">{t('noSlots')}</Text>}
          </section>
        )}
      </Stack>
    </Container>
  );
}
