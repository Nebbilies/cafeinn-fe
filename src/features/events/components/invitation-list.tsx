'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Badge,
  Box,
  Button,
  Divider,
  Group,
  Modal,
  Paper,
  Select,
  Stack,
  Table,
  Text,
  Textarea,
  Tooltip,
  VisuallyHidden,
} from '@mantine/core';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import tableStyles from '@/shared/ui/data-table.module.css';
import { invitationErrorKey } from '../api/invitations.api';
import {
  useProgramInvitations,
  useResendInvitation,
  useSupersedeInvitation,
} from '../hooks/use-invitations';
import { formatArtistCode } from '../schemas/artist.schema';
import {
  canResendOrSupersede,
  formatInvitationCode,
  invitationStatuses,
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

const tooltipEvents = { hover: true, focus: true, touch: true };

function invitationStatusColor(status: InvitationStatus): string {
  switch (status) {
    case 'PENDING':
      return 'warning';
    case 'ACCEPTED':
      return 'success';
    case 'DECLINED':
      return 'error';
    case 'EXPIRED':
      return 'neutral';
    case 'SUPERSEDED':
      return 'neutral';
  }
}

function InvitationDetailModal({
  invitation,
  onClose,
}: {
  invitation: ArtistInvitation | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();

  return (
    <Modal
      opened={invitation !== null}
      onClose={onClose}
      size={560}
      centered
      title={t('events.invitations.detailTitle')}
      closeButtonProps={{ 'aria-label': t('auth.closeDialog') }}
    >
      {invitation && (
        <Stack gap="md">
          <Group justify="space-between" align="flex-start" wrap="wrap">
            <Box>
              <Text fw={600} size="lg">
                {invitation.artist
                  ? `${formatArtistCode(invitation.artist.id)} · ${invitation.artist.stageName}`
                  : formatArtistCode(invitation.artistId)}
              </Text>
              <Group gap="xs" mt={4} wrap="wrap">
                <Text size="sm" c="dimmed">
                  {formatInvitationCode(invitation.id)}
                </Text>
                <Badge variant="dot" color={invitationStatusColor(invitation.status)}>
                  {t(`events.invitations.status.${invitation.status}`)}
                </Badge>
                {invitation.emailDeliveryStatus && (
                  <Badge
                    variant="light"
                    size="sm"
                    tt="none"
                    color={invitation.emailDeliveryStatus === 'SENT' ? 'success' : 'error'}
                  >
                    {t(`events.invitations.delivery.${invitation.emailDeliveryStatus}`)}
                  </Badge>
                )}
              </Group>
            </Box>
          </Group>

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
                {t('events.invitations.fields.performanceTime')}
              </Text>
              <Text component="dd" m={0}>
                {formatVietnamDateTime(invitation.startsAt)} –{' '}
                {formatVietnamTime(invitation.endsAt)}
              </Text>
            </Box>

            <Box>
              <Text component="dt" size="sm" c="dimmed">
                {t('events.invitations.fields.fee')}
              </Text>
              <Text component="dd" m={0}>
                {formatVnd(invitation.fee)}
              </Text>
            </Box>

            <Box>
              <Text component="dt" size="sm" c="dimmed">
                {t('events.invitations.fields.responseDeadline')}
              </Text>
              <Text component="dd" m={0}>
                {formatVietnamDateTime(invitation.responseDeadline)}
              </Text>
            </Box>

            {invitation.artist?.email && (
              <Box>
                <Text component="dt" size="sm" c="dimmed">
                  {t('events.artists.fields.email')}
                </Text>
                <Text component="dd" m={0}>
                  {invitation.artist.email}
                </Text>
              </Box>
            )}

            <Box style={{ gridColumn: '1 / -1' }}>
              <Text component="dt" size="sm" c="dimmed">
                {t('events.invitations.fields.content')}
              </Text>
              <Text component="dd" m={0}>
                {invitation.content}
              </Text>
            </Box>
          </Box>

          <Alert color="info" icon={<CafeIcon name="info" />}>
            {t('events.invitations.noOverrideNote')}
          </Alert>

          <Group justify="flex-end">
            <Button variant="default" size="sm" onClick={onClose} data-autofocus>
              {t('studyRooms.close')}
            </Button>
          </Group>
        </Stack>
      )}
    </Modal>
  );
}

function SupersedeInvitationModal({
  invitation,
  pending,
  error,
  onClose,
  onConfirm,
}: {
  invitation: ArtistInvitation | null;
  pending: boolean;
  error: unknown;
  onClose: () => void;
  onConfirm: (invitation: ArtistInvitation, reason: string) => void;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | undefined>(undefined);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!invitation || pending) return;
    const parsed = supersedeInvitationSchema.safeParse({ reason });
    if (!parsed.success) {
      setReasonError(parsed.error.issues[0]?.message);
      return;
    }
    setReasonError(undefined);
    onConfirm(invitation, parsed.data.reason);
  };

  return (
    <Modal
      opened={invitation !== null}
      onClose={() => {
        if (!pending) onClose();
      }}
      closeOnClickOutside={!pending}
      closeOnEscape={!pending}
      size={500}
      centered
      title={t('events.invitations.supersedeTitle')}
      closeButtonProps={{ 'aria-label': t('auth.closeDialog'), disabled: pending }}
    >
      <form onSubmit={handleSubmit} noValidate>
        <Stack gap="md">
          {error ? (
            <Alert color="error" role="alert" icon={<CafeIcon name="info" />}>
              {t(invitationErrorKey(error), { defaultValue: t('auth.errors.generic') })}
            </Alert>
          ) : null}

          <Stack gap="xs">
            <Text size="sm" fw={600}>
              {invitation
                ? `${formatInvitationCode(invitation.id)} · ${
                    invitation.artist?.stageName ?? formatArtistCode(invitation.artistId)
                  }`
                : null}
            </Text>
            <Text size="sm" c="dimmed">
              {t('events.invitations.supersedeNotice')}
            </Text>
          </Stack>

          <Textarea
            label={t('events.invitations.fields.reason')}
            placeholder={t('events.invitations.placeholders.reason')}
            required
            disabled={pending}
            minRows={2}
            autosize
            maxLength={500}
            value={reason}
            error={reasonError ? t(reasonError) : undefined}
            onChange={(e) => setReason(e.currentTarget.value)}
            data-autofocus
          />

          <Group justify="flex-end" gap="sm">
            <Button variant="default" size="sm" onClick={onClose} disabled={pending}>
              {t('foundations.cancel')}
            </Button>
            <Button type="submit" color="error" size="sm" loading={pending}>
              {t('events.invitations.actions.confirmSupersede')}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

/**
 * Staff performance invitation list for a specific program (SK04, BL-047).
 */
export function InvitationList({ program }: { program: Program }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const mountedRef = useRef(true);

  const [statusFilter, setStatusFilter] = useState<InvitationStatus | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [detailInvitationId, setDetailInvitationId] = useState<number | null>(null);
  const [superseding, setSuperseding] = useState<ArtistInvitation | null>(null);
  const [resendingId, setResendingId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ color: 'success' | 'warning'; text: string } | null>(
    null,
  );

  const list = useProgramInvitations(program.id);
  const resendMutation = useResendInvitation(program.id);
  const supersedeMutation = useSupersedeInvitation(program.id);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const denied = [list.error, resendMutation.error, supersedeMutation.error].find(
    (value) => value instanceof ApiError && (value.status === 401 || value.code === 'FORBIDDEN'),
  );

  useEffect(() => {
    if (denied) {
      client.removeQueries({ queryKey: ['private'] });
      window.location.replace(
        denied instanceof ApiError && denied.status === 401 ? '/login' : '/portal',
      );
    }
  }, [denied, client]);

  if (denied) return null;

  const canSendNew = program.status !== 'CANCELLED';
  const allItems = list.data ?? [];
  const detailInvitation =
    detailInvitationId !== null
      ? (allItems.find((item) => item.id === detailInvitationId) ?? null)
      : null;
  const filteredItems = statusFilter
    ? allItems.filter((item) => item.status === statusFilter)
    : allItems;

  return (
    <Stack gap="md">
      <Paper withBorder p="md">
        <Stack gap="md">
          <Group justify="space-between" wrap="wrap" gap="sm">
            <Select
              aria-label={t('events.invitations.fields.status')}
              placeholder={t('events.invitations.fields.status')}
              clearable
              value={statusFilter}
              data={invitationStatuses.map((value) => ({
                value,
                label: t(`events.invitations.status.${value}`),
              }))}
              onChange={(value) => {
                setStatusFilter(invitationStatuses.find((status) => status === value) ?? null);
              }}
            />

            <Tooltip
              label={t('events.invitations.cancelledProgramNote')}
              disabled={canSendNew}
              events={tooltipEvents}
              withinPortal
            >
              <Button
                size="sm"
                leftSection={<CafeIcon name="plus" />}
                data-disabled={!canSendNew || undefined}
                aria-disabled={!canSendNew || undefined}
                onClick={canSendNew ? () => setComposeOpen(true) : undefined}
              >
                {t('events.invitations.actions.send')}
              </Button>
            </Tooltip>
          </Group>

          <Alert color="info" icon={<CafeIcon name="info" />}>
            {t('events.invitations.noOverrideNote')}
          </Alert>

          {feedback && (
            <Alert
              color={feedback.color}
              withCloseButton
              closeButtonLabel={t('studyRooms.dismiss')}
              onClose={() => setFeedback(null)}
            >
              {feedback.text}
            </Alert>
          )}

          {list.error && (
            <Alert color="error" role="alert" icon={<CafeIcon name="info" />}>
              <Group justify="space-between" align="center" gap="sm" wrap="wrap">
                <Text size="sm">
                  {t(invitationErrorKey(list.error), { defaultValue: t('auth.errors.generic') })}
                </Text>
                <Button
                  variant="default"
                  size="xs"
                  loading={list.isFetching}
                  onClick={() => {
                    void list.refetch();
                  }}
                >
                  {t('retry')}
                </Button>
              </Group>
            </Alert>
          )}

          {resendMutation.error && (
            <Alert color="error" role="alert" icon={<CafeIcon name="info" />}>
              {t(invitationErrorKey(resendMutation.error), {
                defaultValue: t('auth.errors.generic'),
              })}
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
                {list.isPending ? (
                  <Table.Tr>
                    <Table.Td colSpan={7}>
                      <Text role="status" c="dimmed" ta="center" py="md">
                        {t('auth.loading')}
                      </Text>
                    </Table.Td>
                  </Table.Tr>
                ) : filteredItems.length === 0 ? (
                  <Table.Tr>
                    <Table.Td colSpan={7}>
                      <Text c="dimmed" ta="center" py="md">
                        {t('events.invitations.empty')}
                      </Text>
                    </Table.Td>
                  </Table.Tr>
                ) : (
                  filteredItems.map((invitation) => {
                    const actionable = canResendOrSupersede(invitation);
                    const isResending = resendingId === invitation.id && resendMutation.isPending;
                    return (
                      <Table.Tr key={invitation.id}>
                        <Table.Td>{formatInvitationCode(invitation.id)}</Table.Td>
                        <Table.Td>
                          <Text size="sm" fw={500}>
                            {invitation.artist?.stageName ?? formatArtistCode(invitation.artistId)}
                          </Text>
                          <Text size="xs" c="dimmed">
                            {formatArtistCode(invitation.artistId)}
                            {invitation.artist?.email ? ` · ${invitation.artist.email}` : ''}
                          </Text>
                        </Table.Td>
                        <Table.Td>
                          <Text size="sm">
                            {formatVietnamDateTime(invitation.startsAt)} –{' '}
                            {formatVietnamTime(invitation.endsAt)}
                          </Text>
                        </Table.Td>
                        <Table.Td>{formatVnd(invitation.fee)}</Table.Td>
                        <Table.Td>{formatVietnamDateTime(invitation.responseDeadline)}</Table.Td>
                        <Table.Td>
                          <Stack gap={4}>
                            <Badge variant="dot" color={invitationStatusColor(invitation.status)}>
                              {t(`events.invitations.status.${invitation.status}`)}
                            </Badge>
                            {invitation.emailDeliveryStatus && (
                              <Badge
                                variant="light"
                                size="xs"
                                tt="none"
                                color={
                                  invitation.emailDeliveryStatus === 'SENT' ? 'success' : 'error'
                                }
                              >
                                {t(`events.invitations.delivery.${invitation.emailDeliveryStatus}`)}
                              </Badge>
                            )}
                          </Stack>
                        </Table.Td>
                        <Table.Td>
                          <Box pos="relative">
                            <Group gap={4} wrap="nowrap">
                              <Button
                                variant="default"
                                size="xs"
                                leftSection={<CafeIcon name="eye" size={14} />}
                                onClick={() => setDetailInvitationId(invitation.id)}
                              >
                                {t('studyRooms.actions.detail')}
                              </Button>
                              <Tooltip
                                label={t('events.invitations.onlyPendingAction')}
                                disabled={actionable}
                                events={tooltipEvents}
                                withinPortal
                              >
                                <Button
                                  variant="default"
                                  size="xs"
                                  loading={isResending}
                                  data-disabled={!actionable || undefined}
                                  aria-disabled={!actionable || undefined}
                                  aria-describedby={
                                    !actionable ? `invite-locked-${invitation.id}` : undefined
                                  }
                                  onClick={
                                    actionable
                                      ? async () => {
                                          if (resendMutation.isPending) return;
                                          setResendingId(invitation.id);
                                          try {
                                            const updated = await resendMutation.mutateAsync(
                                              invitation.id,
                                            );
                                            if (!mountedRef.current) return;
                                            setFeedback(
                                              updated.emailDeliveryStatus === 'FAILED'
                                                ? {
                                                    color: 'warning',
                                                    text: t('events.invitations.resendFailed'),
                                                  }
                                                : {
                                                    color: 'success',
                                                    text: t('events.invitations.resent'),
                                                  },
                                            );
                                          } catch {
                                            // Error shown inline.
                                          } finally {
                                            if (mountedRef.current) setResendingId(null);
                                          }
                                        }
                                      : undefined
                                  }
                                >
                                  {t('events.invitations.actions.resend')}
                                </Button>
                              </Tooltip>
                              <Tooltip
                                label={t('events.invitations.onlyPendingAction')}
                                disabled={actionable}
                                events={tooltipEvents}
                                withinPortal
                              >
                                <Button
                                  variant="default"
                                  size="xs"
                                  data-disabled={!actionable || undefined}
                                  aria-disabled={!actionable || undefined}
                                  aria-describedby={
                                    !actionable ? `invite-locked-${invitation.id}` : undefined
                                  }
                                  onClick={
                                    actionable
                                      ? () => {
                                          if (supersedeMutation.isPending) return;
                                          supersedeMutation.reset();
                                          setSuperseding(invitation);
                                        }
                                      : undefined
                                  }
                                >
                                  {t('events.invitations.actions.supersede')}
                                </Button>
                              </Tooltip>
                            </Group>
                            {!actionable && (
                              <VisuallyHidden id={`invite-locked-${invitation.id}`}>
                                {t('events.invitations.onlyPendingAction')}
                              </VisuallyHidden>
                            )}
                          </Box>
                        </Table.Td>
                      </Table.Tr>
                    );
                  })
                )}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        </Stack>
      </Paper>

      <InviteComposeModal
        opened={composeOpen}
        program={program}
        onClose={() => setComposeOpen(false)}
        onSent={(created) => {
          setFeedback(
            created.emailDeliveryStatus === 'FAILED'
              ? { color: 'warning', text: t('events.invitations.sentEmailFailed') }
              : { color: 'success', text: t('events.invitations.sent') },
          );
        }}
      />

      <InvitationDetailModal
        invitation={detailInvitation}
        onClose={() => setDetailInvitationId(null)}
      />

      <SupersedeInvitationModal
        key={superseding ? `supersede-${superseding.id}` : 'supersede-closed'}
        invitation={superseding}
        pending={supersedeMutation.isPending}
        error={supersedeMutation.error}
        onClose={() => {
          if (!supersedeMutation.isPending) setSuperseding(null);
        }}
        onConfirm={async (invitation, reason) => {
          try {
            await supersedeMutation.mutateAsync({ id: invitation.id, reason });
            if (!mountedRef.current) return;
            setSuperseding((current) => (current?.id === invitation.id ? null : current));
            setFeedback({ color: 'success', text: t('events.invitations.superseded') });
          } catch {
            // Error shown in modal.
          }
        }}
      />
    </Stack>
  );
}
