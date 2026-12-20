'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Alert, Badge, Button, Group, Menu, Modal, Paper, Stack, Tabs, Text } from '@mantine/core';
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
  getProgramDisplayState,
} from '../schemas/program.schema';
import { canSendInvitation } from '../schemas/invitation.schema';
import { useDraftRecovery } from '../hooks/use-draft-recovery';
import { ProgramLifecycleModal, type LifecycleTarget } from './cancel-program-modal';
import { InvitationList } from './invitation-list';
import { displayStateColor } from './program-detail-modal';
import { ScheduleTimeline } from './schedule-timeline';
import { StaffBookings } from '@/features/event-bookings';

type WorkspaceProps = { rawId: string; showOverview: boolean };

export function EventWorkspacePage({ rawId, showOverview }: WorkspaceProps) {
  const { scope, allowed } = useProgramAccess();
  if (!allowed || !scope) return null;
  return <Workspace key={`${scope.accountId}:${scope.generation}:${rawId}`} rawId={rawId} showOverview={showOverview}
    owner={scope.accountId} generation={scope.generation} />;
}

function Workspace({ rawId, showOverview, owner, generation }: WorkspaceProps & { owner: number; generation: string }) {
  const { t } = useTranslation();
  const directory = useProgramAreas();
  const router = useRouter();
  const [target, setTarget] = useState<LifecycleTarget | null>(null);
  const { draft, setDraft, recoveries, unreadableRecovery, restore, restorePending, retry, discard, discardPending, loading, saved, error: storageError } =
    useDraftRecovery(owner, generation, /^\d+$/.test(rawId) ? String(Number(rawId)) : rawId);
  const [restored, setRestored] = useState(false);
  const [scheduleMounted, setScheduleMounted] = useState(!showOverview);
  const [activeTab, setActiveTab] = useState<string | null>(showOverview ? 'overview' : 'invitations');
  const [leave, setLeave] = useState<'confirm' | 'sourceRetained' | null>(null);
  const [retainedSource, setRetainedSource] = useState(false);
  const [workspaceFeedback, setWorkspaceFeedback] = useState<{ revision: number; text: string; queued: number } | null>(null);

  const programId = /^\d+$/.test(rawId) && Number(rawId) > 0 && Number(rawId) <= 2_147_483_647
    ? Number(rawId)
    : null;
  const detail = useProgramDetail(programId);

  const missing = detail.error instanceof ApiError && detail.error.code === 'PROGRAM_NOT_FOUND';
  const program = missing || detail.data?.id !== programId ? undefined : detail.data;
  const ready = detail.isSuccess && detail.fetchStatus === 'idle';
  const active = !!program && canSendInvitation(program);
  const canChange = ready && active && !draft;
  const canDisrupt = ready && active;
  const canCancel = ready && program?.status !== 'CANCELLED';
  const lifecycleReady = { cancel: canCancel, disrupt: canDisrupt, release: canChange };
  const displayState = program ? getProgramDisplayState(program) : null;

  function discardAndLeave() {
    setLeave(null);
    discard(sourceRetained => {
      setRetainedSource(sourceRetained);
      if (sourceRetained) setLeave('sourceRetained');
      else router.push('/portal/events');
    });
  }

  return (
    <>
      <PortalPageHeader
        title={program?.name ?? t('portal.sections.events')}
        context={program ? formatProgramCode(program.id) : undefined}
      />

      <Stack p="lg" gap="md">
        {loading && <Text role="status">{t('auth.loading')}</Text>}
        {draft && !saved && !storageError && <Text role="status">
          {t(discardPending ? 'events.schedules.discardPending' : 'events.schedules.recoverySaving')}
        </Text>}
        {retainedSource && <Alert color="warning" withCloseButton closeButtonLabel={t('studyRooms.dismiss')}
          onClose={() => setRetainedSource(false)}>
          {t('events.schedules.recoverySourceRetained')}
        </Alert>}
        {storageError && <Alert color="error" role="alert">
          <Group justify="space-between">
            <Text>{t(discardPending ? 'events.schedules.discardStorageError' : 'events.schedules.recoveryStorageError')}</Text>
            <Button variant="default" onClick={retry} disabled={loading}>{t('retry')}</Button>
          </Group>
        </Alert>}
        {unreadableRecovery && <Alert color="warning" role="status">
          {t('events.schedules.unreadableRecovery')}
        </Alert>}
        {recoveries.length > 0 && <Alert color="warning">
          <Group justify="space-between">
            <Text>{t('events.schedules.recoveryFound')}</Text>
            {recoveries.map(record => <Button key={record.key} onClick={() => {
              setRestored(true);
              restore(record);
              setScheduleMounted(true);
              setActiveTab('schedules');
            }}>{t('events.schedules.recoveryRestore', { version: record.draft.base.version })}</Button>)}
          </Group>
        </Alert>}
        <Group justify="space-between" wrap="wrap" gap="sm">
          <Button
            component={Link}
            href="/portal/events"
            onNavigate={(event) => {
              if (!draft && !discardPending) return;
              event.preventDefault();
              if (!discardPending) setLeave('confirm');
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
            <Text size="sm">{workspaceFeedback.text}</Text>
            {workspaceFeedback.queued > 0 && <Text size="xs">{t('events.schedules.queuedCount', { count: workspaceFeedback.queued })}</Text>}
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
            <Group justify="space-between" align="flex-end" gap="sm">
              <Stack gap={4}>
                <Group gap="xs">
                  <Badge variant="light" size="sm" tt="none">{t('events.programs.kinds.' + program.kind)}</Badge>
                  <Badge variant="dot" size="sm" color={displayStateColor(displayState)} tt="none">
                    {t('events.programs.displayState.' + displayState)}
                  </Badge>
                </Group>
                <Text size="sm">{formatVietnamDateTime(program.startsAt)} – {formatVietnamTime(program.endsAt)}</Text>
                <Text size="sm" c="dimmed">{directory.name(program.areaId) ?? t('events.programs.areaLabel', { id: program.areaId })}</Text>
              </Stack>
              {ready && program.status !== 'CANCELLED' && (
                <Menu position="bottom-end">
                  <Menu.Target>
                    <Button variant="default" size="sm" disabled={!canDisrupt && !canCancel}
                      rightSection={<CafeIcon name="chevron-down" size={14} />}>
                      {t('events.workspace.programActions')}
                    </Button>
                  </Menu.Target>
                  <Menu.Dropdown>
                    {active && program.publicationState === 'PUBLISHED' && <Menu.Item disabled={!canDisrupt}
                      onClick={() => setTarget({ action: 'disrupt', programRevision: program.revision })}>
                      {t('events.schedules.lifecycle.disrupt')}
                    </Menu.Item>}
                    <Menu.Item color="error" disabled={!canCancel} onClick={() => setTarget({ action: 'cancel', programRevision: program.revision })}>
                      {t('events.schedules.actions.cancelProgram')}
                    </Menu.Item>
                  </Menu.Dropdown>
                </Menu>
              )}
            </Group>

            {program.publicationState === 'UPDATING' && (
              <Alert color="warning">
                {t(program.kind === 'SPECIAL' ? 'events.programs.updating' : 'events.programs.scheduleUpdating')}
              </Alert>
            )}
            <Tabs
              value={activeTab}
              keepMounted={false}
              onChange={(tab) => {
                setActiveTab(tab);
                if (tab === 'schedules') setScheduleMounted(true);
              }}
            >
              <Tabs.List>
                <Tabs.Tab value="invitations">{t('events.workspace.invitationsTab')}</Tabs.Tab>
                <Tabs.Tab value="schedules">{t('events.workspace.schedulesTab')}</Tabs.Tab>
                <Tabs.Tab value="overview">{t('events.workspace.overviewTab')}</Tabs.Tab>
                {program.kind === 'SPECIAL' && <Tabs.Tab value="bookings">{t('bookings:staffLookup')}</Tabs.Tab>}
              </Tabs.List>

              <Tabs.Panel value="schedules" pt="md" keepMounted>
                {scheduleMounted && (
                  <ScheduleTimeline key={restored ? 'restored' : 'schedule'} program={program}
                    ready={ready && !loading && !storageError && !discardPending && !restorePending && recoveries.length === 0} active={active}
                    draft={draft} setDraft={next => setDraft(next, sourceRetained => {
                      if (sourceRetained) setRetainedSource(true);
                    })} recoveryReady={saved && !storageError} restored={restored}
                    discardPending={discardPending} onDiscard={onDone => discard(sourceRetained => {
                      setRetainedSource(sourceRetained);
                      onDone();
                    })}
                    onOpenInvitations={() => setActiveTab('invitations')} />
                )}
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
              {program.kind === 'SPECIAL' && <Tabs.Panel value="bookings" pt="md" keepMounted>
                <StaffBookings programId={program.id} bookingAllowed={program.bookingAllowed && ready} visible={activeTab === 'bookings'} />
              </Tabs.Panel>}
            </Tabs>

            {target && <ProgramLifecycleModal
              target={target}
              ready={lifecycleReady[target.action]}
              program={program}
              onClose={() => setTarget(null)}
              onDone={(queued, revision) => {
                setWorkspaceFeedback({
                  revision,
                  text: t('events.schedules.lifecycle.' + target.action + 'Done'), queued,
                });
                setTarget(null);
              }}
            />}
          </>
        )}
      </Stack>
      {leave === 'confirm' && <Modal opened centered title={t('events.workspace.leaveTitle')} onClose={() => setLeave(null)}
        closeButtonProps={{ 'aria-label': t('auth.closeDialog') }}>
        <Stack>
          <Text size="sm">{t('events.workspace.leaveNote')}</Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setLeave(null)}>{t('events.workspace.keepEditing')}</Button>
            <Button color="error" onClick={discardAndLeave}>{t('events.workspace.discardAndLeave')}</Button>
          </Group>
        </Stack>
      </Modal>}
      {leave === 'sourceRetained' && <Modal opened centered title={t('events.workspace.recoverySourceRetainedTitle')}
        onClose={() => setLeave(null)} closeButtonProps={{ 'aria-label': t('auth.closeDialog') }}>
        <Stack>
          <Text size="sm">{t('events.schedules.recoverySourceRetained')}</Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setLeave(null)}>{t('foundations.cancel')}</Button>
            <Button onClick={() => router.push('/portal/events')}>{t('events.workspace.backToEvents')}</Button>
          </Group>
        </Stack>
      </Modal>}
    </>
  );
}
