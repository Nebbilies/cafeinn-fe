'use client';

import { useState, type FormEvent } from 'react';
import {
  Alert,
  Badge,
  Box,
  Button,
  Checkbox,
  Divider,
  Group,
  Modal,
  Pagination,
  Paper,
  Select,
  Stack,
  Table,
  Text,
  Textarea,
} from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import tableStyles from '@/shared/ui/data-table.module.css';
import { invitationErrorKey, invitationWarningKey } from '../api/invitations.api';
import {
  useInvitationAction,
  useInvitationDetail,
  useProgramInvitations,
} from '../hooks/use-invitations';
import { formatArtistCode } from '../schemas/artist.schema';
import {
  canResendOrSupersede,
  canRetryInvitation,
  canSendInvitation,
  formatInvitationCode,
  invitationStatuses,
  MAX_WITHDRAW_REASON_LENGTH,
  supersedeInvitationSchema,
  type ArtistInvitation,
  type InvitationStatus,
} from '../schemas/invitation.schema';
import {
  formatVietnamDateTime,
  formatVietnamTime,
  formatVnd,
  type Program,
} from '../schemas/program.schema';
import { InviteComposeModal } from './invite-compose-modal';

const statusColors = {
  PENDING: 'warning',
  ACCEPTED: 'success',
  DECLINED: 'error',
  EXPIRED: 'neutral',
  SUPERSEDED: 'neutral',
};

const deliveryColors = {
  PENDING: 'neutral',
  CLAIMED: 'info',
  SENT: 'success',
  FAILED: 'error',
  UNKNOWN: 'warning',
};

type Dialog = { id: number; mode: 'detail' | 'retry' | 'withdraw' };
type Feedback = { invitation: ArtistInvitation; action: 'create' | 'retry' | 'withdraw' };

function InvitationBadges({ invitation }: { invitation: ArtistInvitation }) {
  const { t } = useTranslation();
  const { status, delivery } = invitation;
  return (
    <>
      {!invitation.snapshotStale && (
        <Badge variant="dot" color={statusColors[status]}>
          {t(`events.invitations.status.${status}`)}
        </Badge>
      )}
      {invitation.commitmentReleasedAt && (
        <Text size="xs" c="dimmed">{t('events.schedules.released')} · {formatVietnamDateTime(invitation.commitmentReleasedAt)}</Text>
      )}
      <Badge variant="light" size="sm" tt="none" color={deliveryColors[delivery.status]}>
        {t(`events.invitations.delivery.${delivery.status}`)}
      </Badge>
    </>
  );
}

function InvitationWarnings({ invitation }: { invitation: ArtistInvitation }) {
  const { t } = useTranslation();
  const code = invitation.deliveryWarning?.code;
  return (
    <>
      {code && <Text size="sm">{t(invitationWarningKey(code))}</Text>}
      {invitation.snapshotStale && code !== 'DELIVERY_STATE_UNAVAILABLE' && (
        <Text size="sm">{t('events.invitations.errors.DELIVERY_STATE_UNAVAILABLE')}</Text>
      )}
    </>
  );
}

function InvitationFeedback({ invitation, action, onClose }: Feedback & { onClose: () => void }) {
  const { t } = useTranslation();
  const withdrawn = invitation.status === 'SUPERSEDED';
  const success = !invitation.snapshotStale && !invitation.deliveryWarning &&
    (action === 'withdraw' ? withdrawn : invitation.delivery.status === 'SENT');
  const message = action === 'withdraw'
    ? withdrawn ? 'superseded' : 'responsePreserved'
    : action === 'create' ? 'saved' : 'deliveryResult';

  return (
    <Alert
      color={success ? 'success' : 'warning'}
      withCloseButton
      closeButtonLabel={t('studyRooms.dismiss')}
      onClose={onClose}
    >
      <Stack gap="xs">
        <Group gap="xs">
          <Text size="sm" fw={600}>
            {formatInvitationCode(invitation.id)} · {t(`events.invitations.${message}`)}
          </Text>
          <InvitationBadges invitation={invitation} />
        </Group>
        <InvitationWarnings invitation={invitation} />
        {action !== 'withdraw' && !invitation.deliveryWarning && invitation.status === 'PENDING' &&
          invitation.delivery.status !== 'SENT' && (
            <Text size="sm">{t('events.invitations.checkDelivery')}</Text>
          )}
      </Stack>
    </Alert>
  );
}

function InvitationSummary({ invitation }: { invitation: ArtistInvitation }) {
  const { t } = useTranslation();
  const { delivery } = invitation;
  const fields = [
    ['performanceTime', `${formatVietnamDateTime(invitation.startsAt)} – ${formatVietnamTime(invitation.endsAt)}`],
    ['fee', formatVnd(invitation.fee)],
    ['responseDeadline', formatVietnamDateTime(invitation.responseDeadline)],
    ['respondedAt', invitation.respondedAt && !invitation.snapshotStale ? formatVietnamDateTime(invitation.respondedAt) : null],
    ['attempts', String(delivery.attempts)],
    ['lastAttempt', delivery.lastAttemptAt && formatVietnamDateTime(delivery.lastAttemptAt)],
  ] as const;

  return (
    <>
      <Text fw={600} size="lg" style={{ overflowWrap: 'anywhere' }}>
        {formatInvitationCode(invitation.id)} · {invitation.artistName || formatArtistCode(invitation.artistId)}
      </Text>
      <Group gap="xs"><InvitationBadges invitation={invitation} /></Group>
      {(invitation.snapshotStale || invitation.deliveryWarning) && (
        <Alert color="warning"><InvitationWarnings invitation={invitation} /></Alert>
      )}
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
        {fields.map(([key, value]) => value !== null && (
          <Box key={key}>
            <Text component="dt" size="sm" c="dimmed">{t(`events.invitations.fields.${key}`)}</Text>
            <Text component="dd" m={0}>{value}</Text>
          </Box>
        ))}
        <Box style={{ gridColumn: '1 / -1' }}>
          <Text component="dt" size="sm" c="dimmed">{t('events.invitations.fields.content')}</Text>
          <Text component="dd" m={0} style={{ whiteSpace: 'pre-wrap' }}>{invitation.content}</Text>
        </Box>
      </Box>
    </>
  );
}

const dialogTitles = {
  detail: 'events.invitations.detailTitle',
  retry: 'events.invitations.retryTitle',
  withdraw: 'events.invitations.supersedeTitle',
};

function InvitationDialog({
  program,
  dialog: { mode, id },
  onClose,
  onDone,
}: {
  program: Program;
  dialog: Dialog;
  onClose: () => void;
  onDone: (feedback: Feedback) => void;
}) {
  const { t } = useTranslation();
  const detail = useInvitationDetail(program.id, id);
  const mutation = useInvitationAction(program.id);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string>();
  const [confirmedAttempt, setConfirmedAttempt] = useState<number | null>(null);
  const invitation = detail.data;
  const pending = mutation.isPending;
  const uncertain = mode === 'retry' && invitation?.delivery.status === 'UNKNOWN';
  const eligible = invitation && (mode === 'retry'
    ? canRetryInvitation(invitation, program)
    : canResendOrSupersede(invitation));
  const detailReady = detail.isSuccess && detail.fetchStatus === 'idle';
  const ready = eligible && detailReady && !pending &&
    (!uncertain || confirmedAttempt === invitation.delivery.attempts);

  function refresh() {
    setConfirmedAttempt(null);
    mutation.reset();
    void detail.refetch();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!invitation || !ready || mode === 'detail') return;
    const callbacks = {
      onSuccess: (updated: ArtistInvitation) => onDone({ invitation: updated, action: mode }),
      onError: (error: Error) => {
        setConfirmedAttempt(null);
        if (error instanceof ApiError && [401, 403].includes(error.status)) return;
        void detail.refetch();
      },
    };

    if (mode === 'retry') {
      if (!canRetryInvitation(invitation, program)) return refresh();
      const confirmUncertainAttempt = uncertain ? invitation.delivery.attempts : undefined;
      mutation.mutate({ kind: 'retry', id, confirmUncertainAttempt }, callbacks);
      return;
    }

    if (!canResendOrSupersede(invitation)) return refresh();
    const parsed = supersedeInvitationSchema.safeParse({ reason });
    if (!parsed.success) {
      setReasonError(parsed.error.issues[0]?.message);
      return;
    }
    setReasonError(undefined);
    mutation.mutate({ kind: 'withdraw', id, reason: parsed.data.reason }, callbacks);
  }

  const error = detail.error ?? mutation.error;
  return (
    <Modal
      opened
      onClose={() => { if (!pending) onClose(); }}
      closeOnClickOutside={!pending}
      closeOnEscape={!pending}
      size={560}
      centered
      title={t(dialogTitles[mode])}
      closeButtonProps={{ 'aria-label': t('auth.closeDialog'), disabled: pending }}
    >
      <form onSubmit={submit} noValidate>
        <Stack gap="md">
          {(detail.isPaused || detail.isPending) && (
            <Text role="status">{t(detail.isPaused ? 'events.invitations.waitingForConnection' : 'auth.loading')}</Text>
          )}
          {error && (
            <Alert color="error" role="alert" icon={<CafeIcon name="info" />}>
              {t(invitationErrorKey(error), { defaultValue: t('auth.errors.generic') })}
            </Alert>
          )}
          {invitation && (
            <>
              <InvitationSummary invitation={invitation} />
              {mode !== 'detail' && !eligible && (
                <Alert color="warning">{t('events.invitations.actionUnavailable')}</Alert>
              )}
              {mode === 'retry' && eligible && (
                <Alert color={uncertain ? 'warning' : 'info'}>
                  {uncertain ? (
                    <Checkbox
                      label={t('events.invitations.confirmUncertain', { attempt: invitation.delivery.attempts })}
                      checked={confirmedAttempt === invitation.delivery.attempts}
                      disabled={pending || !detailReady}
                      onChange={event => setConfirmedAttempt(
                        event.currentTarget.checked ? invitation.delivery.attempts : null,
                      )}
                    />
                  ) : t('events.invitations.retryNotice')}
                </Alert>
              )}
              {mode === 'withdraw' && eligible && (
                <Textarea
                  label={t('events.invitations.fields.reason')}
                  description={t('events.invitations.supersedeNotice')}
                  placeholder={t('events.invitations.placeholders.reason')}
                  required
                  disabled={pending}
                  minRows={2}
                  autosize
                  maxLength={MAX_WITHDRAW_REASON_LENGTH}
                  value={reason}
                  error={reasonError ? t(reasonError) : undefined}
                  onChange={event => setReason(event.currentTarget.value)}
                  data-autofocus
                />
              )}
            </>
          )}
          <Group justify="space-between" gap="sm">
            <Button variant="subtle" size="sm" loading={detail.isFetching} disabled={pending} onClick={refresh}>
              {t('events.invitations.actions.refresh')}
            </Button>
            <Group gap="sm">
              <Button variant="default" size="sm" onClick={onClose} disabled={pending}>
                {t(mode === 'detail' ? 'studyRooms.close' : 'foundations.cancel')}
              </Button>
              {mode !== 'detail' && (
                <Button
                  type="submit"
                  size="sm"
                  color={mode === 'withdraw' ? 'error' : undefined}
                  disabled={!ready}
                  loading={pending}
                >
                  {t(mode === 'retry' ? 'events.invitations.actions.resend' : 'events.invitations.actions.confirmSupersede')}
                </Button>
              )}
            </Group>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

export function InvitationList({ program, onRelease }: {
  program: Program;
  onRelease?: (invitation: ArtistInvitation) => void;
}) {
  const { t } = useTranslation();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<InvitationStatus | null>(null);
  const [dialog, setDialog] = useState<Dialog | 'compose' | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const list = useProgramInvitations(program.id, { page, pageSize: 10, status });
  const pagination = list.data?.pagination;
  const items = list.data?.items ?? [];
  const canSend = canSendInvitation(program);

  if (pagination && page > Math.max(1, pagination.totalPages)) {
    setPage(Math.max(1, pagination.totalPages));
  }

  if (list.denied) {
    if (dialog) setDialog(null);
    if (feedback) setFeedback(null);
    return (
      <Alert color="error" role="alert">
        <Group justify="space-between">
          {t('auth.errors.FORBIDDEN')}
          <Button variant="default" loading={list.isFetching} onClick={() => void list.refetch()}>
            {t('retry')}
          </Button>
        </Group>
      </Alert>
    );
  }

  return (
    <Stack gap="md">
      <Paper withBorder p="md">
        <Stack gap="md">
          <Group justify="space-between" wrap="wrap" gap="sm">
            <Select
              aria-label={t('events.invitations.fields.status')}
              placeholder={t('events.invitations.fields.status')}
              clearable
              value={status}
              data={invitationStatuses.map(value => ({
                value,
                label: t(`events.invitations.status.${value}`),
              }))}
              onChange={value => {
                setStatus(invitationStatuses.find(item => item === value) ?? null);
                setPage(1);
              }}
            />
            <Group gap="sm">
              <Button variant="default" size="sm" loading={list.isFetching} onClick={() => void list.refetch()}>
                {t('events.invitations.actions.refresh')}
              </Button>
              <Button
                size="sm"
                leftSection={<CafeIcon name="plus" />}
                disabled={!canSend}
                onClick={() => setDialog('compose')}
              >
                {t('events.invitations.actions.send')}
              </Button>
            </Group>
          </Group>

          <Alert color="info" icon={<CafeIcon name="info" />}>
            {t(canSend ? 'events.invitations.noOverrideNote' : 'events.invitations.errors.PROGRAM_NOT_ELIGIBLE')}
          </Alert>

          {feedback && <InvitationFeedback {...feedback} onClose={() => setFeedback(null)} />}
          {list.error && (
            <Alert color="error" role="alert" icon={<CafeIcon name="info" />}>
              {t(invitationErrorKey(list.error), { defaultValue: t('auth.errors.generic') })}
            </Alert>
          )}

          <Table.ScrollContainer minWidth={880} type="native" className={tableStyles.scroll}>
            <Table stickyHeader className={tableStyles.list}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>{t('events.invitations.fields.code')}</Table.Th>
                  <Table.Th>{t('events.invitations.fields.artist')}</Table.Th>
                  <Table.Th>{t('events.invitations.fields.performanceTime')}</Table.Th>
                  <Table.Th>{t('events.invitations.fields.fee')}</Table.Th>
                  <Table.Th>{t('events.invitations.fields.responseDeadline')}</Table.Th>
                  <Table.Th>{t('events.invitations.fields.status')}</Table.Th>
                  <Table.Th>{t('auth.actions')}</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {list.isPending && (
                  <Table.Tr>
                    <Table.Td colSpan={7}>
                      <Text role="status" c="dimmed" ta="center" py="md">{t('auth.loading')}</Text>
                    </Table.Td>
                  </Table.Tr>
                )}
                {list.isSuccess && items.length === 0 && (
                  <Table.Tr>
                    <Table.Td colSpan={7}>
                      <Text c="dimmed" ta="center" py="md">{t('events.invitations.empty')}</Text>
                    </Table.Td>
                  </Table.Tr>
                )}
                {items.map(invitation => (
                  <Table.Tr key={invitation.id}>
                    <Table.Td>{formatInvitationCode(invitation.id)}</Table.Td>
                    <Table.Td>
                      <Text size="sm" fw={500}>{invitation.artistName}</Text>
                      <Text size="xs" c="dimmed">{formatArtistCode(invitation.artistId)}</Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">
                        {formatVietnamDateTime(invitation.startsAt)} – {formatVietnamTime(invitation.endsAt)}
                      </Text>
                    </Table.Td>
                    <Table.Td>{formatVnd(invitation.fee)}</Table.Td>
                    <Table.Td>{formatVietnamDateTime(invitation.responseDeadline)}</Table.Td>
                    <Table.Td>
                      <Stack gap={4}><InvitationBadges invitation={invitation} /></Stack>
                    </Table.Td>
                    <Table.Td>
                      <Group gap={4} wrap="nowrap">
                        <Button
                          variant="default"
                          size="xs"
                          leftSection={<CafeIcon name="eye" size={14} />}
                          onClick={() => setDialog({ mode: 'detail', id: invitation.id })}
                        >
                          {t('studyRooms.actions.detail')}
                        </Button>
                        {onRelease && invitation.status === 'ACCEPTED' && !invitation.commitmentReleasedAt &&
                          !invitation.snapshotStale && (
                          <Button variant="default" size="xs" disabled={!list.isSuccess || list.fetchStatus !== 'idle'}
                            onClick={() => onRelease(invitation)}>
                            {t('events.schedules.lifecycle.release')}
                          </Button>
                        )}
                        <Button
                          variant="default"
                          size="xs"
                          disabled={!canRetryInvitation(invitation, program)}
                          onClick={() => setDialog({ mode: 'retry', id: invitation.id })}
                        >
                          {t('events.invitations.actions.resend')}
                        </Button>
                        <Button
                          variant="default"
                          size="xs"
                          disabled={!canResendOrSupersede(invitation)}
                          onClick={() => setDialog({ mode: 'withdraw', id: invitation.id })}
                        >
                          {t('events.invitations.actions.supersede')}
                        </Button>
                      </Group>
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
          {pagination && (
            <Group justify="space-between">
              <Text size="sm" c="dimmed">
                {t('events.invitations.total', { count: pagination.totalItems })}
              </Text>
              {pagination.totalPages > 1 && (
                <Pagination
                  aria-label={t('events.invitations.pagination')}
                  value={page}
                  total={pagination.totalPages}
                  onChange={setPage}
                />
              )}
            </Group>
          )}
        </Stack>
      </Paper>

      <InviteComposeModal
        opened={dialog === 'compose'}
        program={program}
        onClose={() => setDialog(null)}
        onSent={invitation => {
          setFeedback({ action: 'create', invitation });
          setStatus(null);
          setPage(1);
        }}
      />

      {dialog && dialog !== 'compose' && (
        <InvitationDialog
          key={`${dialog.mode}-${dialog.id}`}
          program={program}
          dialog={dialog}
          onClose={() => setDialog(null)}
          onDone={result => {
            setFeedback(result);
            setDialog(null);
          }}
        />
      )}
    </Stack>
  );
}
