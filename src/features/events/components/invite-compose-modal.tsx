'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Group,
  Modal,
  NumberInput,
  Pagination,
  Stack,
  Text,
  TextInput,
  Textarea,
} from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { invitationErrorKey } from '../api/invitations.api';
import { useCreateInvitation, useProgramInvitations } from '../hooks/use-invitations';
import {
  canSendInvitation,
  canResendOrSupersede,
  formatInvitationCode,
  type CreateInvitationInput,
  defaultInviteFormValues,
  inviteComposeFormSchema,
  MAX_INVITATION_CONTENT_LENGTH,
  toCreateInvitationPayload,
  validateInviteAgainstProgram,
  type ArtistInvitation,
} from '../schemas/invitation.schema';
import {
  formatVietnamDateTime,
  formatVietnamTime,
  type Program,
} from '../schemas/program.schema';
import { ArtistContactPicker } from './artist-contact-picker';

type InviteComposeModalProps = {
  opened: boolean;
  scheduleVersionId?: number;
  canSubmit?: boolean;
  program: Program;
  onClose: () => void;
  onSent?: (invitation: ArtistInvitation) => void;
};

type FormFieldErrors = Record<string, string>;

const programNotEligible = 'events.invitations.errors.PROGRAM_NOT_ELIGIBLE';

function ConflictingInvitations({ programId, proposal }: {
  programId: number;
  proposal: CreateInvitationInput;
}) {
  const { t } = useTranslation();
  const [page, setPage] = useState(1);
  const list = useProgramInvitations(programId, { page, pageSize: 10, artistId: proposal.artistId });
  const total = list.data?.pagination.totalPages;
  if (total !== undefined && page > Math.max(1, total)) setPage(Math.max(1, total));
  if (list.denied || !list.isSuccess) return null;

  // Time filters return contained intervals, which can miss a longer, overlapping offer.
  const conflicts = list.data.items.filter(row =>
    row.artistId === proposal.artistId && row.programId === programId &&
    !row.snapshotStale && !row.commitmentReleasedAt &&
    (row.status === 'ACCEPTED' || canResendOrSupersede(row)) &&
    Date.parse(row.startsAt) < Date.parse(proposal.endsAt) && Date.parse(row.endsAt) > Date.parse(proposal.startsAt));

  return (
    <Stack gap="xs">
      {conflicts.map(row => (
        <Text size="sm" key={row.id}>
          {formatInvitationCode(row.id)} · {row.artistName} · {t('events.invitations.status.' + row.status)}
          {' · '}{formatVietnamDateTime(row.startsAt)} – {formatVietnamTime(row.endsAt)}
        </Text>
      ))}
      {!!total && total > 1 && <Pagination size="sm" total={total} value={page} onChange={setPage} />}
    </Stack>
  );
}

function InviteComposeBody({
  program,
  scheduleVersionId,
  canSubmit,
  onClose,
  onSent,
  onPendingChange,
  onNestedModalOpenChange,
}: {
  program: Program;
  onClose: () => void;
  onSent?: (invitation: ArtistInvitation) => void;
  scheduleVersionId?: number;
  canSubmit?: boolean;
  onPendingChange?: (pending: boolean) => void;
  onNestedModalOpenChange?: (opened: boolean) => void;
}) {
  const { t } = useTranslation();
  const createMutation = useCreateInvitation(program.id);
  const mountedRef = useRef(true);

  const [defaults] = useState(() => defaultInviteFormValues(program));
  const [artistId, setArtistId] = useState<number | null>(null);
  const [eventDate, setEventDate] = useState(defaults.eventDate);
  const [startTime, setStartTime] = useState(defaults.startTime);
  const [endTime, setEndTime] = useState(defaults.endTime);
  const [fee, setFee] = useState<number | string>(500_000);
  const [content, setContent] = useState('');
  const [responseDeadlineDate, setResponseDeadlineDate] = useState(defaults.responseDeadlineDate);
  const [responseDeadlineTime, setResponseDeadlineTime] = useState(defaults.responseDeadlineTime);
  const [fieldErrors, setFieldErrors] = useState<FormFieldErrors>({});

  const pending = createMutation.isPending;
  const eligible = canSubmit !== false && canSendInvitation(program);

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

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    if (!eligible) {
      setFieldErrors({ program: programNotEligible });
      return;
    }

    const parsed = inviteComposeFormSchema.safeParse({
      artistId: artistId ?? 0,
      eventDate,
      startTime,
      endTime,
      content,
      fee,
      responseDeadlineDate,
      responseDeadlineTime,
    });
    if (!parsed.success) {
      const nextErrors: FormFieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setFieldErrors(nextErrors);
      return;
    }

    const domainErrors = validateInviteAgainstProgram(parsed.data, program);
    if (Object.keys(domainErrors).length > 0) {
      setFieldErrors(domainErrors);
      return;
    }

    setFieldErrors({});
    try {
      const created = await createMutation.mutateAsync(toCreateInvitationPayload(parsed.data, scheduleVersionId));
      if (!mountedRef.current) return;
      onSent?.(created);
      onClose();
    } catch {
      // Mutation error rendered inline.
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate>
      <Stack gap="md">
        {!eligible && (
          <Alert color="warning" role="alert">{t(fieldErrors.program ?? programNotEligible)}</Alert>
        )}
        {createMutation.error && (
          <Alert color="error" role="alert" icon={<CafeIcon name="info" />}>
            {t(invitationErrorKey(createMutation.error), {
              defaultValue: t('auth.errors.generic'),
            })}
            {createMutation.error instanceof ApiError && createMutation.error.code === 'INVITATION_CONFLICT' &&
              createMutation.variables?.artistId === artistId && (
                <ConflictingInvitations programId={program.id} proposal={createMutation.variables} />
              )}
          </Alert>
        )}

        <Text size="xs" c="dimmed">
          {t('events.invitations.programTimeHint', {
            range: `${formatVietnamDateTime(program.startsAt)} – ${formatVietnamTime(program.endsAt)}`,
          })}
        </Text>

        <ArtistContactPicker
          value={artistId}
          disabled={pending}
          error={fieldErrors.artistId ? t(fieldErrors.artistId) : undefined}
          onChange={(artist) => setArtistId(artist?.id ?? null)}
          onModalOpenChange={onNestedModalOpenChange}
        />

        <Group grow align="flex-start">
          <TextInput
            type="date"
            label={t('events.programs.fields.eventDate')}
            required
            disabled={pending}
            value={eventDate}
            error={fieldErrors.eventDate ? t(fieldErrors.eventDate) : undefined}
            onChange={(e) => setEventDate(e.currentTarget.value)}
          />
          <TextInput
            type="time" step={0.001}
            label={t('events.programs.fields.startTime')}
            required
            disabled={pending}
            value={startTime}
            error={fieldErrors.startTime ? t(fieldErrors.startTime) : undefined}
            onChange={(e) => setStartTime(e.currentTarget.value)}
          />
          <TextInput
            type="time" step={0.001}
            label={t('events.programs.fields.endTime')}
            required
            disabled={pending}
            value={endTime}
            error={fieldErrors.endTime ? t(fieldErrors.endTime) : undefined}
            onChange={(e) => setEndTime(e.currentTarget.value)}
          />
        </Group>

        <NumberInput
          label={t('events.invitations.fields.fee')}
          required
          disabled={pending}
          min={0}
          allowDecimal={false}
          thousandSeparator="."
          decimalSeparator=","
          value={fee}
          error={fieldErrors.fee ? t(fieldErrors.fee) : undefined}
          onChange={setFee}
        />

        <Textarea
          label={t('events.invitations.fields.content')}
          placeholder={t('events.invitations.placeholders.content')}
          required
          disabled={pending}
          minRows={3}
          autosize
          maxLength={MAX_INVITATION_CONTENT_LENGTH}
          value={content}
          error={fieldErrors.content ? t(fieldErrors.content) : undefined}
          onChange={(e) => setContent(e.currentTarget.value)}
        />

        <Group grow align="flex-start">
          <TextInput
            type="date"
            label={t('events.invitations.fields.responseDeadline')}
            required
            disabled={pending}
            value={responseDeadlineDate}
            error={
              fieldErrors.responseDeadlineDate ? t(fieldErrors.responseDeadlineDate) : undefined
            }
            onChange={(e) => setResponseDeadlineDate(e.currentTarget.value)}
          />
          <TextInput
            type="time" step={0.001}
            label={t('events.invitations.fields.deadlineTime')}
            required
            disabled={pending}
            value={responseDeadlineTime}
            error={
              fieldErrors.responseDeadlineTime ? t(fieldErrors.responseDeadlineTime) : undefined
            }
            onChange={(e) => setResponseDeadlineTime(e.currentTarget.value)}
          />
        </Group>

        <Group justify="flex-end" gap="sm" mt="xs">
          <Button variant="default" size="sm" onClick={onClose} disabled={pending}>
            {t('foundations.cancel')}
          </Button>
          <Button type="submit" size="sm" loading={pending} disabled={!eligible}>
            {t('events.invitations.actions.send')}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

/**
 * Staff invitation compose modal (INVITE_COMPOSE) embedding ArtistContactPicker (BL-046).
 */
export function InviteComposeModal({
  opened,
  program,
  scheduleVersionId,
  canSubmit,
  onClose,
  onSent,
}: InviteComposeModalProps) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const [nestedModalOpen, setNestedModalOpen] = useState(false);

  const locked = saving || nestedModalOpen;

  return (
    <Modal
      opened={opened}
      onClose={() => {
        if (!locked) onClose();
      }}
      closeOnClickOutside={!locked}
      closeOnEscape={!locked}
      size={600}
      centered
      title={t('events.invitations.composeTitle')}
      closeButtonProps={{ 'aria-label': t('auth.closeDialog'), disabled: saving }}
    >
      {opened && (
        <InviteComposeBody
          key={`invite-${program.id}`}
          program={program}
          scheduleVersionId={scheduleVersionId}
          canSubmit={canSubmit}
          onClose={onClose}
          onSent={onSent}
          onPendingChange={setSaving}
          onNestedModalOpenChange={setNestedModalOpen}
        />
      )}
    </Modal>
  );
}
