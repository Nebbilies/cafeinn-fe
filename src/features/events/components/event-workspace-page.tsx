'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Alert, Badge, Box, Button, Group, Modal, Paper, Stack, Tabs, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { PortalPageHeader } from '@/features/portal/components/portal-page-header';
import { programErrorKey } from '../api/programs.api';
import { useProgramAccess, useProgramAreas, useProgramDetail } from '../hooks/use-programs';
import {
  formatProgramCode,
  formatVietnamDateTime,
  formatVietnamTime,
  formatVnd,
  getProgramDisplayState,
} from '../schemas/program.schema';
import { canSendInvitation } from '../schemas/invitation.schema';
import { useDraftRecovery } from '../hooks/use-draft-recovery';
import { ProgramLifecycleModal, type LifecycleTarget } from './cancel-program-modal';
import { InvitationList } from './invitation-list';
import { displayStateColor } from './program-detail-modal';
import { ScheduleTimeline } from './schedule-timeline';

type WorkspaceProps = { rawId: string; showOverview: boolean };

export function EventWorkspacePage({ rawId, showOverview }: WorkspaceProps) {
  const { scope, allowed } = useProgramAccess();
  if (!allowed || !scope) return null;
  return <Workspace key={`${scope.accountId}:${scope.generation}:${rawId}`} rawId={rawId} showOverview={showOverview}
    owner={scope.accountId} generation={scope.generation} />;
}

function Workspace({ rawId, showOverview, owner, generation }: WorkspaceProps & { owner: number; generation: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const directory = useProgramAreas();
  const [target, setTarget] = useState<LifecycleTarget | null>(null);
  const { draft, setDraft, recoveries, restore, retry, loading, saved, error: storageError } = useDraftRecovery(owner, generation,
    /^\d+$/.test(rawId) ? String(Number(rawId)) : rawId);
  const [restored, setRestored] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [scheduleMounted, setScheduleMounted] = useState(!showOverview);
  const [workspaceFeedback, setWorkspaceFeedback] = useState<{ revision: number; text: string } | null>(null);

  const programId = /^\d+$/.test(rawId) && Number(rawId) > 0 && Number(rawId) <= 2_147_483_647
    ? Number(rawId)
    : null;
  const detail = useProgramDetail(programId);

  const missing = detail.error instanceof ApiError && detail.error.code === 'PROGRAM_NOT_FOUND';
  const program = missing || detail.data?.id !== programId ? undefined : detail.data;
  const ready = detail.isSuccess && detail.fetchStatus === 'idle';
  const active = !!program && canSendInvitation(program);
  const canChange = ready && active && !draft;
  const canCancel = ready && program?.status !== 'CANCELLED' && !draft;
  const displayState = program ? getProgramDisplayState(program) : null;

  return (
    <>
      <PortalPageHeader
        title={program?.name ?? t('portal.sections.events')}
        context={program ? formatProgramCode(program.id) : undefined}
      />

      <Stack p="lg" gap="md">
        {loading && <Text role="status">{t('auth.loading')}</Text>}
        {draft && !saved && !storageError && <Text role="status">{t('events.schedules.recoverySaving')}</Text>}
        {storageError && <Alert color="error" role="alert">
          <Group justify="space-between">
            <Text>{t('events.schedules.recoveryStorageError')}</Text>
            <Button variant="default" onClick={async () => {
              if (await retry()) setLeaving(false);
            }} disabled={loading}>{t('retry')}</Button>
          </Group>
        </Alert>}
        {recoveries.length > 0 && <Alert color="warning">
          <Group justify="space-between">
            <Text>{t('events.schedules.recoveryFound')}</Text>
            {recoveries.map(record => <Button key={record.key} onClick={() => {
              setRestored(true);
              restore(record);
              setScheduleMounted(true);
            }}>{t('events.schedules.recoveryRestore')} · v{record.draft.base.version}</Button>)}
          </Group>
        </Alert>}
        <Group justify="space-between" wrap="wrap" gap="sm">
          <Button
            component={Link}
            href="/portal/events"
            onNavigate={event => {
              if (draft || leaving) {
                event.preventDefault();
                setLeaving(true);
              }
            }}
            variant="subtle"
            size="xs"
            leftSection={<CafeIcon name="chevron-left" size={14} />}
          >
            {t('events.workspace.backToEvents')}
          </Button>
        </Group>

        {workspaceFeedback && program && program.revision <= workspaceFeedback.revision && (
          <Alert
            color="success"
            withCloseButton
            closeButtonLabel={t('studyRooms.dismiss')}
            onClose={() => setWorkspaceFeedback(null)}
          >
            {workspaceFeedback.text}
          </Alert>
        )}

        {programId === null && (
          <Alert color="error" role="alert" icon={<CafeIcon name="info" />}>
            {t('events.programs.errors.PROGRAM_NOT_FOUND')}
          </Alert>
        )}

        {programId !== null && (detail.isPaused || detail.isPending) && (
          <Text role="status" c="dimmed">
            {t(detail.isPaused ? 'events.programs.paused' : 'auth.loading')}
          </Text>
        )}

        {programId !== null && detail.error && (
          <Alert color="error" role="alert" icon={<CafeIcon name="info" />}>
            <Group justify="space-between" align="center" gap="sm" wrap="wrap">
              <Text size="sm">
                {t(programErrorKey(detail.error), { defaultValue: t('auth.errors.generic') })}
              </Text>
              <Button
                variant="default"
                size="xs"
                loading={detail.isFetching}
                onClick={() => {
                  void detail.refetch();
                }}
              >
                {t('retry')}
              </Button>
            </Group>
          </Alert>
        )}

        {program && displayState && (
          <>
            <Paper withBorder p="md">
              <Group justify="space-between" align="flex-start" wrap="wrap" gap="md">
                <Box style={{ minWidth: 0, flex: '1 1 18rem', overflowWrap: 'anywhere' }}>
                  <Group gap="xs" wrap="wrap">
                    <Text fw={600} size="md">
                      {program.name}
                    </Text>
                    <Badge variant="light" size="sm" tt="none">
                      {t(`events.programs.kinds.${program.kind}`)}
                    </Badge>
                    <Badge variant="dot" size="sm" color={displayStateColor(displayState)}>
                      {t(`events.programs.displayState.${displayState}`)}
                    </Badge>
                  </Group>
                  <Text size="sm" c="dimmed" mt={4}>
                    {formatVietnamDateTime(program.startsAt)} – {formatVietnamTime(program.endsAt)}
                  </Text>
                  <Text size="sm" c="dimmed">
                    {directory.name(program.areaId) ?? t('events.programs.areaLabel', { id: program.areaId })}
                  </Text>
                </Box>

                <Group gap="md" wrap="wrap" align="center">
                  {program.specialEvent && (
                    <Group gap="md" wrap="wrap">
                      <Text size="sm">
                        {t('events.programs.capacityUnit', {
                          count: program.specialEvent.capacityLimit,
                        })}
                      </Text>
                      <Text size="sm" c="dimmed">
                        {program.specialEvent.surchargePerPerson === 0
                          ? t('events.programs.freeLabel')
                          : formatVnd(program.specialEvent.surchargePerPerson)}
                      </Text>
                    </Group>
                  )}

                  {ready && active && program.publicationState === 'PUBLISHED' && (
                    <Button variant="default" size="xs" disabled={!canChange}
                      onClick={() => setTarget({ action: 'disrupt', programRevision: program.revision })}>
                      {t('events.schedules.lifecycle.disrupt')}
                    </Button>
                  )}
                  {ready && program.status !== 'CANCELLED' && (
                    <Button
                      variant="light"
                      color="error"
                      size="xs"
                      disabled={!canCancel}
                      onClick={() => setTarget({ action: 'cancel', programRevision: program.revision })}
                    >
                      {t('events.schedules.actions.cancelProgram')}
                    </Button>
                  )}
                </Group>
              </Group>
            </Paper>

            {program.publicationState === 'UPDATING' && (
              <Alert color="warning">
                {t(program.kind === 'SPECIAL' ? 'events.programs.updating' : 'events.programs.scheduleUpdating')}
              </Alert>
            )}
            <Tabs
              defaultValue={showOverview ? 'overview' : 'invitations'}
              keepMounted={false}
              onChange={(tab) => {
                if (tab === 'schedules') setScheduleMounted(true);
              }}
            >
              <Tabs.List>
                <Tabs.Tab value="invitations">{t('events.workspace.invitationsTab')}</Tabs.Tab>
                <Tabs.Tab value="schedules">{t('events.workspace.schedulesTab')}</Tabs.Tab>
                <Tabs.Tab value="overview">{t('events.workspace.overviewTab')}</Tabs.Tab>
              </Tabs.List>

              <Tabs.Panel value="schedules" pt="md" keepMounted>
                {scheduleMounted && <ScheduleTimeline key={restored ? 'restored' : 'current'} program={program}
                  ready={ready && !storageError && !loading && recoveries.length === 0} active={active}
                  draft={draft} setDraft={setDraft}
                  recoveryReady={saved && !storageError && !loading && recoveries.length === 0} restored={restored} />}
              </Tabs.Panel>

              <Tabs.Panel value="invitations" pt="md">
                <InvitationList program={program} onRelease={canChange ? invitation => setTarget({
                  action: 'release', invitationId: invitation.id, artistName: invitation.artistName,
                  programRevision: program.revision,
                }) : undefined} />
              </Tabs.Panel>

              <Tabs.Panel value="overview" pt="md">
                <Paper withBorder p="md">
                  <Stack gap="sm">
                    <Text size="sm" c="dimmed">
                      {t('events.programs.fields.description')}
                    </Text>
                    <Text size="sm">{program.description || t('auth.notProvided')}</Text>
                    {program.kind === 'RECURRING' && (
                      <Alert color="info" icon={<CafeIcon name="info" />}>
                        {t('events.programs.recurringFreeNote')}
                      </Alert>
                    )}
                  </Stack>
                </Paper>
              </Tabs.Panel>
            </Tabs>

            {target && <ProgramLifecycleModal
              target={target}
              ready={target.action === 'cancel' ? canCancel : canChange}
              program={program}
              onClose={() => setTarget(null)}
              onDone={(queued, revision) => {
                setWorkspaceFeedback({
                  revision,
                  text: t('events.schedules.lifecycle.' + target.action + 'Done') +
                    ' · ' + t('events.schedules.queued', { count: queued }),
                });
                setTarget(null);
              }}
            />}
          </>
        )}
      </Stack>
      {leaving && <Modal opened centered title={t('events.schedules.discardPrompt')}
        onClose={() => { if (!loading) setLeaving(false); }}
        closeButtonProps={{ disabled: loading, 'aria-label': t('auth.closeDialog') }}>
        <Stack>
          {storageError && <Alert color="error" role="alert">{t('events.schedules.recoveryStorageError')}</Alert>}
          <Group justify="flex-end">
            <Button variant="default" disabled={loading} onClick={() => setLeaving(false)}>{t('foundations.cancel')}</Button>
            <Button color="error" loading={loading} onClick={async () => {
              if (await setDraft(null)) {
                setLeaving(false);
                router.push('/portal/events');
              }
            }}>{t(storageError ? 'retry' : 'events.schedules.discard')}</Button>
          </Group>
        </Stack>
      </Modal>}
    </>
  );
}
