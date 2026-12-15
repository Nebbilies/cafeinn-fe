'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  Anchor,
  Alert,
  Badge,
  Box,
  Button,
  Divider,
  Group,
  Modal,
  Paper,
  Stack,
  Text,
} from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { CafeImage } from '@/shared/ui/cafe-image';
import { artistErrorKey } from '../api/artists.api';
import { programErrorKey } from '../api/programs.api';
import { useArtistDetail } from '../hooks/use-artists';
import { useProgramAreas, useProgramDetail } from '../hooks/use-programs';
import { formatArtistCode } from '../schemas/artist.schema';
import {
  canEditOrDeleteDraft,
  formatProgramCode,
  formatVietnamDateTime,
  formatVietnamTime,
  formatVnd,
  getProgramDisplayState,
  type Program,
  type ProgramDisplayState,
} from '../schemas/program.schema';
import { ArtistContactPicker } from './artist-contact-picker';

export function displayStateColor(state: ProgramDisplayState): string {
  switch (state) {
    case 'DRAFT':
      return 'neutral';
    case 'UPCOMING':
      return 'info';
    case 'ONGOING':
      return 'success';
    case 'ENDED':
      return 'neutral';
    case 'CANCELLED':
      return 'error';
  }
}

function ProgramArtistContactSection({
  onModalOpenChange,
}: {
  onModalOpenChange?: (opened: boolean) => void;
}) {
  const { t } = useTranslation();
  const [selectedArtistId, setSelectedArtistId] = useState<number | null>(null);
  const selectedDetail = useArtistDetail(selectedArtistId);
  const selectedArtist = selectedDetail.data ?? null;

  return (
    <Stack gap="sm">
      <Box>
        <Text fw={600} size="sm">
          {t('events.programs.workspaceTitle')}
        </Text>
        <Text size="xs" c="dimmed" mt={2}>
          {t('events.programs.workspaceNote')}
        </Text>
      </Box>

      <ArtistContactPicker
        value={selectedArtistId}
        onChange={(artist) => setSelectedArtistId(artist?.id ?? null)}
        onModalOpenChange={onModalOpenChange}
      />

      {selectedArtistId !== null && selectedDetail.isPending && (
        <Text size="sm" c="dimmed" role="status">
          {t('auth.loading')}
        </Text>
      )}

      {selectedArtistId !== null && selectedDetail.error && (
        <Alert color="error" role="alert" icon={<CafeIcon name="info" />}>
          <Stack gap="xs">
            <Text size="sm">
              {t(artistErrorKey(selectedDetail.error), {
                defaultValue: t('auth.errors.generic'),
              })}
            </Text>
            <Group gap="xs">
              <Button
                variant="default"
                size="xs"
                loading={selectedDetail.isFetching}
                onClick={() => {
                  void selectedDetail.refetch();
                }}
              >
                {t('retry')}
              </Button>
              <Button
                variant="subtle"
                size="xs"
                onClick={() => setSelectedArtistId(null)}
              >
                {t('events.programs.clearSelection')}
              </Button>
            </Group>
          </Stack>
        </Alert>
      )}

      {selectedArtist && (
        <Paper withBorder p="sm" radius="sm">
          <Stack gap="xs">
            <Group justify="space-between" align="flex-start" wrap="wrap">
              <Box style={{ minWidth: 0, flex: 1 }}>
                <Text size="xs" c="dimmed">
                  {t('events.programs.selectedTitle')}
                </Text>
                <Group gap="xs" mt={2} wrap="wrap">
                  <Text fw={600} size="sm">
                    {formatArtistCode(selectedArtist.id)} · {selectedArtist.stageName}
                  </Text>
                  <Badge variant="light" size="sm" tt="none">
                    {t(`events.artists.kinds.${selectedArtist.kind}`)}
                  </Badge>
                  <Badge
                    variant="dot"
                    size="sm"
                    color={selectedArtist.status === 'ACTIVE' ? 'success' : 'neutral'}
                  >
                    {t(`events.artists.status.${selectedArtist.status}`)}
                  </Badge>
                </Group>
              </Box>
              <Button variant="subtle" size="xs" onClick={() => setSelectedArtistId(null)}>
                {t('events.programs.clearSelection')}
              </Button>
            </Group>

            <Group gap="md" wrap="wrap">
              <Text size="xs">
                <Text span c="dimmed">
                  {t('events.artists.fields.email')}:{' '}
                </Text>
                {selectedArtist.email}
              </Text>
              <Text size="xs">
                <Text span c="dimmed">
                  {t('events.artists.fields.phone')}:{' '}
                </Text>
                {selectedArtist.phone || t('auth.notProvided')}
              </Text>
              {selectedArtist.genre && (
                <Text size="xs">
                  <Text span c="dimmed">
                    {t('events.artists.fields.genre')}:{' '}
                  </Text>
                  {selectedArtist.genre}
                </Text>
              )}
            </Group>
          </Stack>
        </Paper>
      )}
    </Stack>
  );
}

export function ProgramDetailModal({
  programId,
  onClose,
  onEdit,
  onMissing,
}: {
  programId: number | null;
  onClose: () => void;
  onEdit: (program: Program) => void;
  onMissing: () => void;
}) {
  const { t } = useTranslation();
  const detail = useProgramDetail(programId, onMissing);
  const directory = useProgramAreas();
  const [nestedModalOpen, setNestedModalOpen] = useState(false);
  const program = detail.data;
  const displayState = program ? getProgramDisplayState(program) : null;
  const editable = detail.isSuccess && detail.fetchStatus === 'idle' && canEditOrDeleteDraft(detail.data);

  return (
    <Modal
      opened={programId !== null}
      onClose={() => {
        if (!nestedModalOpen) onClose();
      }}
      closeOnEscape={!nestedModalOpen}
      closeOnClickOutside={!nestedModalOpen}
      size={600}
      centered
      title={t('events.programs.detailTitle')}
      closeButtonProps={{ 'aria-label': t('auth.closeDialog') }}
    >
      {(detail.isPaused || detail.isPending) && (
        <Text role="status">{t(detail.isPaused ? 'events.programs.paused' : 'auth.loading')}</Text>
      )}

      {detail.error && (
        <Stack gap="md">
          <Alert color="error" role="alert" icon={<CafeIcon name="info" />}>
            {t(programErrorKey(detail.error), { defaultValue: t('auth.errors.generic') })}
          </Alert>
          <Group justify="flex-end" gap="sm">
            <Button
              variant="default"
              size="sm"
              loading={detail.isFetching}
              onClick={() => {
                void detail.refetch();
              }}
            >
              {t('retry')}
            </Button>
            <Button variant="default" size="sm" onClick={onClose}>
              {t('studyRooms.close')}
            </Button>
          </Group>
        </Stack>
      )}

      {program && displayState && (
        <Stack gap="md">
          <Box>
            <Text fw={600} size="lg">
              {program.name}
            </Text>
            <Group gap="xs" mt={4} wrap="wrap">
              <Text size="sm" c="dimmed">
                {formatProgramCode(program.id)}
              </Text>
              <Badge variant="light" tt="none">
                {t(`events.programs.kinds.${program.kind}`)}
              </Badge>
              <Badge variant="dot" color={displayStateColor(displayState)}>
                {t(`events.programs.displayState.${displayState}`)}
              </Badge>
              {program.recurringBatchId && (
                <Badge variant="outline" size="sm" tt="none">
                  {t('events.programs.batchRef', { id: program.recurringBatchId })}
                </Badge>
              )}
            </Group>
          </Box>

          <Divider />

          <Box
            component="dl"
            m={0}
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 11rem), 1fr))',
              gap: 'var(--mantine-spacing-md)',
              overflowWrap: 'anywhere',
            }}
          >
            <Box>
              <Text component="dt" size="sm" c="dimmed">
                {t('events.programs.fields.timeRange')}
              </Text>
              <Text component="dd" m={0}>
                {formatVietnamDateTime(program.startsAt)} – {formatVietnamTime(program.endsAt)}
              </Text>
            </Box>

            <Box>
              <Text component="dt" size="sm" c="dimmed">
                {t('events.programs.fields.areaId')}
              </Text>
              <Text component="dd" m={0}>
                {directory.name(program.areaId) ?? t('events.programs.areaLabel', { id: program.areaId })}
              </Text>
            </Box>

            {program.specialEvent ? (
              <>
                <Box>
                  <Text component="dt" size="sm" c="dimmed">
                    {t('events.programs.fields.capacityLimit')}
                  </Text>
                  <Text component="dd" m={0}>
                    {t('events.programs.capacityUnit', {
                      count: program.specialEvent.capacityLimit,
                    })}
                  </Text>
                </Box>

                <Box>
                  <Text component="dt" size="sm" c="dimmed">
                    {t('events.programs.fields.surchargePerPerson')}
                  </Text>
                  <Text component="dd" m={0}>
                    {program.specialEvent.surchargePerPerson === 0
                      ? t('events.programs.freeLabel')
                      : formatVnd(program.specialEvent.surchargePerPerson)}
                  </Text>
                </Box>

                <Box>
                  <Text component="dt" size="sm" c="dimmed">
                    {t('events.programs.fields.registrationDeadline')}
                  </Text>
                  <Text component="dd" m={0}>
                    {formatVietnamDateTime(program.specialEvent.registrationDeadline)}
                  </Text>
                </Box>

                <Box>
                  <Text component="dt" size="sm" c="dimmed">
                    {t('events.programs.fields.cancellationDeadline')}
                  </Text>
                  <Text component="dd" m={0}>
                    {formatVietnamDateTime(program.specialEvent.cancellationDeadline)}
                  </Text>
                </Box>

                <Box>
                  <Text component="dt" size="sm" c="dimmed">
                    {t('events.programs.fields.holdMinutes')}
                  </Text>
                  <Text component="dd" m={0}>
                    {t('events.programs.holdMinutesUnit', {
                      minutes: program.specialEvent.holdMinutes,
                    })}{' '}
                    ({t('events.programs.fields.holdUntil')}:{' '}
                    {formatVietnamTime(program.specialEvent.holdUntil)})
                  </Text>
                </Box>

                <Box>
                  <Text component="dt" size="sm" c="dimmed">
                    {t('events.programs.fields.bookingStatus')}
                  </Text>
                  <Text component="dd" m={0}>
                    {t(program.bookingAllowed ? 'events.programs.bookingEligible' : 'events.programs.bookingNotEligible')}
                  </Text>
                </Box>
              </>
            ) : null}

            <Box style={{ gridColumn: '1 / -1' }}>
              <Text component="dt" size="sm" c="dimmed">
                {t('events.programs.fields.description')}
              </Text>
              <Text component="dd" m={0}>
                {program.description || t('auth.notProvided')}
              </Text>
            </Box>

            {program.coverImageUrl && (
              <Box style={{ gridColumn: '1 / -1' }}>
                <Text component="dt" size="sm" c="dimmed">
                  {t('events.programs.fields.coverImage')}
                </Text>
                <Text component="dd" m={0}>
                  <Box maw={440}>
                    <Anchor href={program.coverImageUrl} target="_blank" rel="noreferrer">
                      <CafeImage src={program.coverImageUrl} alt={program.name} ratio="16 / 9" />
                    </Anchor>
                  </Box>
                </Text>
              </Box>
            )}
          </Box>

          {program.publicationState === 'UPDATING' && (
            <Alert color="warning">
              {t(program.kind === 'SPECIAL' ? 'events.programs.updating' : 'events.programs.scheduleUpdating')}
            </Alert>
          )}
          {program.kind === 'RECURRING' && (
            <Alert color="info" icon={<CafeIcon name="info" />}>
              {t('events.programs.recurringFreeNote')}
            </Alert>
          )}

          <Divider />

          <ProgramArtistContactSection
            key={`artist-section-${program.id}`}
            onModalOpenChange={setNestedModalOpen}
          />

          <Group justify="flex-end" gap="sm">
            <Button
              component={Link}
              href={`/portal/events/${program.id}`}
              variant="light"
              size="sm"
              onClick={onClose}
            >
              {t('events.workspace.openInvitations')}
            </Button>
            {editable && (
              <Button
                variant="default"
                size="sm"
                leftSection={<CafeIcon name="pencil" />}
                onClick={() => onEdit(program)}
              >
                {t('studyRooms.actions.edit')}
              </Button>
            )}
            <Button variant="default" size="sm" onClick={onClose} data-autofocus>
              {t('studyRooms.close')}
            </Button>
          </Group>
        </Stack>
      )}
    </Modal>
  );
}
