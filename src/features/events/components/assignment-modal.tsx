'use client';

import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Group, Modal, Pagination, Select, Stack, Text } from '@mantine/core';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { invitationErrorKey } from '../api/invitations.api';
import { scheduleErrorKey } from '../api/schedules.api';
import { useProgramInvitations } from '../hooks/use-invitations';
import { useAttachSlotAssignment } from '../hooks/use-schedules';
import { formatInvitationCode } from '../schemas/invitation.schema';
import { formatVietnamDateTime, formatVietnamTime } from '../schemas/program.schema';
import {
  attachAssignmentFormSchema,
  doesInvitationMatchSlotTime,
  type ArtistAssignment,
  type ScheduleSlot,
} from '../schemas/schedule.schema';
import { ArtistContactPicker } from './artist-contact-picker';

type AssignmentModalProps = {
  opened: boolean;
  programId: number;
  versionId: number | null;
  slot: ScheduleSlot | null;
  canSubmit?: boolean;
  onClose: () => void;
  onAssigned?: (assignment: ArtistAssignment) => void;
};

function AssignmentModalBody({
  programId,
  versionId,
  slot,
  canSubmit = true,
  onClose,
  onAssigned,
  onPendingChange,
  onNestedModalOpenChange,
}: {
  programId: number;
  versionId: number;
  slot: ScheduleSlot;
  canSubmit?: boolean;
  onClose: () => void;
  onAssigned?: (assignment: ArtistAssignment) => void;
  onPendingChange?: (pending: boolean) => void;
  onNestedModalOpenChange?: (opened: boolean) => void;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const attachMutation = useAttachSlotAssignment(programId);
  const mountedRef = useRef(true);

  const [artistId, setArtistId] = useState<number | null>(null);
  const [invitationId, setInvitationId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const invitationsQuery = useProgramInvitations(programId, {
    page,
    pageSize: 10,
    artistId: artistId ?? undefined,
    startsAfter: slot.startsAt,
    endsBefore: slot.endsAt,
  }, artistId !== null);
  const [artistError, setArtistError] = useState<string | undefined>(undefined);

  const pending = attachMutation.isPending;
  const denied =
    attachMutation.error instanceof ApiError &&
    (attachMutation.error.status === 401 || attachMutation.error.code === 'FORBIDDEN')
      ? attachMutation.error
      : null;

  useEffect(() => {
    if (denied) {
      client.removeQueries({ queryKey: ['private'] });
      window.location.replace(denied.status === 401 ? '/login' : '/portal');
    }
  }, [denied, client]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      onPendingChange?.(false);
    };
  }, [onPendingChange]);

  useEffect(() => {
    onPendingChange?.(pending);
  }, [pending, onPendingChange]);

  const pages = invitationsQuery.data?.pagination.totalPages;
  if (pages !== undefined && page > Math.max(1, pages)) {
    setPage(Math.max(1, pages));
    setInvitationId(null);
  }

  // The server's time filters include shorter performances inside the slot.
  const matchingInvitations = (invitationsQuery.data?.items ?? []).filter(
    inv => inv.artistId === artistId && inv.status !== 'SUPERSEDED' && doesInvitationMatchSlotTime(inv, slot),
  );
  if (invitationId && (invitationsQuery.denied || !matchingInvitations.some(inv => String(inv.id) === invitationId))) {
    setInvitationId(null);
  }
  const blocked = invitationsQuery.denied || (invitationId !== null &&
    (invitationsQuery.isFetching || invitationsQuery.isError));

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending || blocked) return;
    if (!canSubmit) {
      onClose();
      return;
    }

    const parsed = attachAssignmentFormSchema.safeParse({
      artistId: artistId ?? 0,
      invitationId: invitationId ? Number(invitationId) : null,
    });
    if (!parsed.success) {
      setArtistError(parsed.error.issues[0]?.message);
      return;
    }

    setArtistError(undefined);
    try {
      const created = await attachMutation.mutateAsync({
        versionId,
        slotId: slot.id,
        body: {
          artistId: parsed.data.artistId,
          invitationId: parsed.data.invitationId ?? null,
        },
      });
      if (!mountedRef.current) return;
      onAssigned?.(created);
      onClose();
    } catch {
      // Error rendered inline.
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate>
      <Stack gap="md">
        <Alert color="info" icon={<CafeIcon name="info" />}>
          {t('events.schedules.assignNote')}
        </Alert>

        {!canSubmit && (
          <Alert color="warning" role="alert" icon={<CafeIcon name="info" />}>
            {t('events.schedules.errors.SCHEDULE_VERSION_LOCKED')}
          </Alert>
        )}

        {attachMutation.error && !denied && (
          <Alert color="error" role="alert" icon={<CafeIcon name="info" />}>
            {t(scheduleErrorKey(attachMutation.error), { defaultValue: t('auth.errors.generic') })}
          </Alert>
        )}

        <Text size="xs" c="dimmed">
          {t(`events.schedules.slotKind.${slot.kind}`)} · {slot.stage} ·{' '}
          {formatVietnamDateTime(slot.startsAt)} – {formatVietnamTime(slot.endsAt)}
        </Text>

        <ArtistContactPicker
          value={artistId}
          disabled={pending}
          error={artistError ? t(artistError) : undefined}
          onChange={(artist) => {
            setArtistId(artist?.id ?? null);
            setPage(1);
            setInvitationId(null);
          }}
          onModalOpenChange={onNestedModalOpenChange}
        />

        {artistId !== null && invitationsQuery.isPending && !invitationsQuery.denied && (
          <Text role="status" size="xs" c="dimmed">
            {t('auth.loading')}
          </Text>
        )}

        {artistId !== null && (invitationsQuery.denied || invitationsQuery.error) && (
          <Alert color="error" role="alert" icon={<CafeIcon name="info" />}>
            <Group justify="space-between" align="center" gap="sm" wrap="wrap">
              <Text size="sm">
                {t(invitationsQuery.denied ? 'auth.errors.FORBIDDEN' : invitationErrorKey(invitationsQuery.error), {
                  defaultValue: t('auth.errors.generic'),
                })}
              </Text>
              <Button
                variant="default"
                size="xs"
                loading={invitationsQuery.isFetching}
                onClick={() => {
                  void invitationsQuery.refetch();
                }}
              >
                {t('retry')}
              </Button>
            </Group>
          </Alert>
        )}

        {artistId !== null && !invitationsQuery.denied && matchingInvitations.length > 0 && (
          <Select
            label={t('events.schedules.fields.invitationLink')}
            placeholder={t('events.schedules.placeholders.invitationLink')}
            clearable
            disabled={pending}
            value={invitationId}
            data={matchingInvitations.map((inv) => ({
              value: String(inv.id),
              label: `${formatInvitationCode(inv.id)} · ${formatVietnamTime(inv.startsAt)}–${formatVietnamTime(inv.endsAt)} · ${t(`events.invitations.status.${inv.status}`)}`,
            }))}
            onChange={setInvitationId}
            comboboxProps={{ withinPortal: false }}
          />
        )}

        {artistId !== null && invitationsQuery.isSuccess && !invitationsQuery.denied && matchingInvitations.length === 0 && (
          <Text size="xs" c="dimmed">
            {t(pages && pages > 1 ? 'events.invitations.noMatchOnPage' : 'events.schedules.noMatchingTimeInvitation')}
          </Text>
        )}

        {artistId !== null && !invitationsQuery.denied && pages !== undefined && pages > 1 && (
          <Pagination
            aria-label={t('events.invitations.candidatePagination')}
            size="sm"
            disabled={pending}
            total={pages}
            value={page}
            onChange={value => {
              setPage(value);
              setInvitationId(null);
            }}
          />
        )}

        <Group justify="flex-end" gap="sm" mt="xs">
          <Button variant="default" size="sm" onClick={onClose} disabled={pending}>
            {t('foundations.cancel')}
          </Button>
          <Button type="submit" size="sm" loading={pending} disabled={!canSubmit || blocked}>
            {t('events.schedules.actions.assignArtist')}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

/**
 * Attach an artist contact to a schedule slot (SK03Assignment).
 * Enforces QD20: staff cannot manually mark an assignment as PARTICIPATING.
 */
export function AssignmentModal({
  opened,
  programId,
  versionId,
  slot,
  canSubmit = true,
  onClose,
  onAssigned,
}: AssignmentModalProps) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const [nestedModalOpen, setNestedModalOpen] = useState(false);

  const locked = saving || nestedModalOpen;

  return (
    <Modal
      opened={opened && versionId !== null && slot !== null}
      onClose={() => {
        if (!locked) onClose();
      }}
      closeOnClickOutside={!locked}
      closeOnEscape={!locked}
      size={540}
      centered
      title={t('events.schedules.assignTitle')}
      closeButtonProps={{ 'aria-label': t('auth.closeDialog'), disabled: saving }}
    >
      {opened && versionId !== null && slot !== null && (
        <AssignmentModalBody
          key={`assign-${programId}-${versionId}-${slot.id}-${slot.startsAt}-${slot.endsAt}`}
          programId={programId}
          versionId={versionId}
          slot={slot}
          canSubmit={canSubmit}
          onClose={onClose}
          onAssigned={onAssigned}
          onPendingChange={setSaving}
          onNestedModalOpenChange={setNestedModalOpen}
        />
      )}
    </Modal>
  );
}
