'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Group,
  Modal,
  NumberInput,
  Stack,
  Text,
  TextInput,
  Textarea,
} from '@mantine/core';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { invitationErrorKey } from '../api/invitations.api';
import { useCreateInvitation } from '../hooks/use-invitations';
import {
  defaultInviteFormValues,
  inviteComposeFormSchema,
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
  program: Program;
  onClose: () => void;
  onSent?: (invitation: ArtistInvitation) => void;
};

type FormFieldErrors = Record<string, string>;

function InviteComposeBody({
  program,
  onClose,
  onSent,
  onPendingChange,
  onNestedModalOpenChange,
}: {
  program: Program;
  onClose: () => void;
  onSent?: (invitation: ArtistInvitation) => void;
  onPendingChange?: (pending: boolean) => void;
  onNestedModalOpenChange?: (opened: boolean) => void;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const createMutation = useCreateInvitation(program.id);
  const mountedRef = useRef(true);

  const [defaults] = useState(() => defaultInviteFormValues(program));
  const [artistId, setArtistId] = useState<number | null>(null);
  const [eventDate, setEventDate] = useState(defaults.eventDate);
  const [startTime, setStartTime] = useState(defaults.startTime);
  const [endTime, setEndTime] = useState(defaults.endTime);
  const [fee, setFee] = useState<number>(500_000);
  const [content, setContent] = useState('');
  const [responseDeadlineDate, setResponseDeadlineDate] = useState(defaults.responseDeadlineDate);
  const [responseDeadlineTime, setResponseDeadlineTime] = useState(defaults.responseDeadlineTime);
  const [fieldErrors, setFieldErrors] = useState<FormFieldErrors>({});

  const pending = createMutation.isPending;
  const denied =
    createMutation.error instanceof ApiError &&
    (createMutation.error.status === 401 || createMutation.error.code === 'FORBIDDEN')
      ? createMutation.error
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

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;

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
      const created = await createMutation.mutateAsync(toCreateInvitationPayload(parsed.data));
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
        {createMutation.error && (
          <Alert color="error" role="alert" icon={<CafeIcon name="info" />}>
            {t(invitationErrorKey(createMutation.error), {
              defaultValue: t('auth.errors.generic'),
            })}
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
            type="time"
            label={t('events.programs.fields.startTime')}
            required
            disabled={pending}
            value={startTime}
            error={fieldErrors.startTime ? t(fieldErrors.startTime) : undefined}
            onChange={(e) => setStartTime(e.currentTarget.value)}
          />
          <TextInput
            type="time"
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
          onChange={(value) => {
            if (typeof value === 'number') setFee(value);
          }}
        />

        <Textarea
          label={t('events.invitations.fields.content')}
          placeholder={t('events.invitations.placeholders.content')}
          required
          disabled={pending}
          minRows={3}
          autosize
          maxLength={2000}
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
            type="time"
            label={t('events.programs.fields.startTime')}
            aria-label={t('events.invitations.fields.responseDeadline')}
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
          <Button type="submit" size="sm" loading={pending}>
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
          onClose={onClose}
          onSent={onSent}
          onPendingChange={setSaving}
          onNestedModalOpenChange={setNestedModalOpen}
        />
      )}
    </Modal>
  );
}
