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
  const { draft, setDraft, recoveries, restore, retry, loading, saved, error: storageError } = useDraftRecovery(owner, generation,
    /^\d+$/.test(rawId) ? String(Number(rawId)) : rawId);
  const [restored, setRestored] = useState(false);
  const [scheduleMounted, setScheduleMounted] = useState(!showOverview);
  const [activeTab, setActiveTab] = useState<string | null>(showOverview ? 'overview' : 'invitations');
  const [leave, setLeave] = useState(false);
  const [leaving, setLeaving] = useState(false);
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
  const displayState = program ? getProgramDisplayState(program) : null;

  async function discardAndLeave() {
    setLeaving(true);
    try {
      await setDraft(null);
      router.push('/portal/events');
    } finally {
      setLeave(false);
      setLeaving(false);
    }
  }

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
            <Button variant="default" onClick={retry} disabled={loading}>{t('retry')}</Button>
          </Group>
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
              if (!draft) return;
              event.preventDefault();
              setLeave(true);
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
              {active && (
                <Menu position="bottom-end">
                  <Menu.Target>
                    <Button variant="default" size="sm" disabled={!canChange}
                      rightSection={<CafeIcon name="chevron-down" size={14} />}>
                      {t('events.workspace.programActions')}
                    </Button>
                  </Menu.Target>
                  <Menu.Dropdown>
                    {program.publicationState === 'PUBLISHED' && <Menu.Item
                      onClick={() => setTarget({ action: 'disrupt', programRevision: program.revision })}>
                      {t('events.schedules.lifecycle.disrupt')}
                    </Menu.Item>}
                    <Menu.Item color="error" onClick={() => setTarget({ action: 'cancel', programRevision: program.revision })}>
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
              </Tabs.List>

              <Tabs.Panel value="schedules" pt="md" keepMounted>
                {scheduleMounted && !loading && recoveries.length === 0 && (
                  <ScheduleTimeline program={program} ready={ready && !storageError} active={active}
                    draft={draft} setDraft={setDraft} recoveryReady={saved && !storageError} restored={restored}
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
            </Tabs>

            {target && <ProgramLifecycleModal
              target={target}
              ready={canChange}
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
      {leave && <Modal opened centered title={t('events.workspace.leaveTitle')} onClose={() => { if (!leaving) setLeave(false); }}
        closeButtonProps={{ 'aria-label': t('auth.closeDialog'), disabled: leaving }}>
        <Stack>
          <Text size="sm">{t('events.workspace.leaveNote')}</Text>
          <Group justify="flex-end">
            <Button variant="default" disabled={leaving} onClick={() => setLeave(false)}>{t('events.workspace.keepEditing')}</Button>
            <Button color="error" loading={leaving} onClick={() => void discardAndLeave().catch(() => undefined)}>
              {t('events.workspace.discardAndLeave')}
            </Button>
          </Group>
        </Stack>
      </Modal>}
    </>
  );
}
