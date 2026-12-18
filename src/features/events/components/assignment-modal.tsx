'use client';

import { useState } from 'react';
import { Alert, Button, Group, Modal, Pagination, Select, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useProgramInvitations } from '../hooks/use-invitations';
import type { Artist } from '../schemas/artist.schema';
import { canResendOrSupersede, formatInvitationCode } from '../schemas/invitation.schema';
import { formatVietnamDateTime, formatVietnamTime } from '../schemas/program.schema';
import { doesInvitationMatchSlotTime, type ArtistAssignment } from '../schemas/schedule.schema';
import type { DraftSlot } from '../schemas/schedule-draft';
import { ArtistContactPicker } from './artist-contact-picker';

export function AssignmentModal({ programId, slot, disabled, onClose, onApply }: {
  programId: number;
  slot: DraftSlot;
  disabled: boolean;
  onClose: () => void;
  onApply: (assignment: ArtistAssignment) => void;
}) {
  const { t } = useTranslation();
  const [artist, setArtist] = useState<Artist | null>(null);
  const [invitation, setInvitation] = useState<string | null>(null);
  const [nested, setNested] = useState(false);
  const [page, setPage] = useState(1);
  const list = useProgramInvitations(programId, {
    page, pageSize: 10, artistId: artist?.id, startsAfter: slot.startsAt, endsBefore: slot.endsAt,
  }, !!artist);
  const total = list.data?.pagination.totalPages;
  if (total !== undefined && page > Math.max(1, total)) {
    setPage(Math.max(1, total));
    setInvitation(null);
  }
  const matches = (list.data?.items ?? []).filter(row =>
    row.programId === programId && row.artistId === artist?.id &&
    !row.commitmentReleasedAt && !row.snapshotStale && doesInvitationMatchSlotTime(row, slot) &&
    (row.status === 'ACCEPTED' || canResendOrSupersede(row)));
  const selected = matches.find(row => String(row.id) === invitation);
  const duplicate = slot.assignments.some(row => row.artistId === artist?.id);
  const ready = !disabled && !duplicate && !list.denied && list.isSuccess && list.fetchStatus === 'idle';

  function apply() {
    if (!artist || !selected || !ready) return;
    if (selected.status === 'PENDING' && !canResendOrSupersede(selected)) {
      void list.refetch();
      return;
    }
    const status = selected.status === 'ACCEPTED' ? 'PARTICIPATING' : 'PENDING';
    onApply({ artistId: artist.id, artistName: artist.stageName, artistEmail: artist.email,
      invitationId: selected.id, status, effectiveStatus: status });
    onClose();
  }

  return (
    <Modal opened centered size="lg" onClose={() => { if (!nested) onClose(); }}
      closeOnEscape={!nested} closeOnClickOutside={!nested} title={t('events.schedules.assignTitle')}>
      <Stack>
        <Text fw={500}>{slot.stage}</Text>
        <Text size="sm" c="dimmed">{formatVietnamDateTime(slot.startsAt)} – {formatVietnamTime(slot.endsAt)}</Text>
        <Text size="sm" c="dimmed">{t('events.schedules.assignNote')}</Text>
        <ArtistContactPicker value={artist?.id ?? null} disabled={disabled} onModalOpenChange={setNested}
          error={duplicate ? t('events.schedules.errors.ARTIST_TIME_CONFLICT') : undefined}
          onChange={value => { setPage(1); setInvitation(null); setArtist(value); }} />
        {artist && !duplicate && (
          <>
            {(list.denied || list.isError) && <Alert color="error" role="alert">
              {t(list.denied ? 'auth.errors.FORBIDDEN' : 'auth.errors.generic')}
              <Button variant="subtle" onClick={() => void list.refetch()}>{t('retry')}</Button>
            </Alert>}
            <Select required label={t('events.schedules.fields.invitationLink')}
              data={matches.map(row => ({ value: String(row.id),
                label: formatInvitationCode(row.id) + ' (' + t('events.invitations.status.' + row.status) + ')' }))}
              value={selected ? invitation : null} onChange={setInvitation} disabled={!ready || !matches.length} />
            {list.isSuccess && !matches.length && <Text size="sm">{t('events.schedules.noMatchingTimeInvitation')}</Text>}
            {!!total && total > 1 && <Pagination total={total} value={page}
              onChange={next => { setPage(next); setInvitation(null); }} />}
          </>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>{t('foundations.cancel')}</Button>
          <Button disabled={!ready || !selected} onClick={apply}>{t('events.schedules.apply')}</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
