'use client';

import { useState } from 'react';
import { Alert, Badge, Button, Group, Modal, NativeSelect, Pagination, Paper, SimpleGrid, Stack, Text, Textarea } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { isUncertainProgramWrite } from '../api/programs.api';
import { scheduleErrorKey, type ScheduleAction } from '../api/schedules.api';
import { usePublicSchedule, useSchedulePages, useScheduleVersion, useScheduleWrite } from '../hooks/use-schedules';
import { formatVietnamDateTime, formatVietnamTime, type Program } from '../schemas/program.schema';
import { draftIssue, replaceFromRecovery, type ScheduleDraft } from '../schemas/schedule-draft';
import { createVersionReasonSchema, type ScheduleVersion } from '../schemas/schedule.schema';
import { PublishChecklistModal } from './publish-checklist-modal';
import { ScheduleEditor } from './schedule-editor';
import { ScheduleNotices } from './schedule-notices';

type Dialog =
  | { kind: 'create'; revision: number; base?: ScheduleVersion }
  | { kind: 'review'; target: ScheduleVersion }
  | { kind: 'discard' | 'compare' | 'replace' };

function PublicVersion({ program, knownVersion }: { program: Program; knownVersion?: number }) {
  const { t } = useTranslation();
  const guest = usePublicSchedule(program.id);
  const expected = program.publishedScheduleVersionId;
  const version = useScheduleVersion(program.id, knownVersion === undefined && guest.data?.versionId === expected ? expected : null);
  const consistent = !guest.error && (guest.data?.versionId ?? null) === expected &&
    (!guest.data || guest.data.publicationState === program.publicationState);
  const publicLabel = knownVersion ?? version.data?.version;

  return (
    <Stack gap={4} aria-label={t('events.schedules.guestView')}>
      <Text fw={600} size="sm">{t('events.schedules.guestView')}</Text>
      {guest.isPending ? <Text size="sm" c="dimmed">{t('auth.loading')}</Text> :
        !consistent ? <Group gap="xs">
          <Text size="sm" c="dimmed">{t('events.schedules.publicReadFailed')}</Text>
          <Button size="compact-xs" variant="subtle" loading={guest.isFetching} onClick={() => void guest.refetch()}>
            {t('events.schedules.retryPublic')}
          </Button>
        </Group> :
          guest.data ? <>
            <Group gap="xs">
              {publicLabel !== undefined && <Text size="sm" fw={600}>v{publicLabel}</Text>}
              <Badge variant="light" color={guest.data.publicationState === 'PUBLISHED' ? 'success'
                : guest.data.publicationState === 'UPDATING' ? 'warning' : 'neutral'} tt="none">
                {t('events.schedules.event.' + guest.data.publicationState)}
              </Badge>
            </Group>
            <Text size="xs" c="dimmed">
              {t(guest.data.bookingAllowed ? 'events.programs.bookingEligible' : 'events.programs.bookingNotEligible')}
            </Text>
          </> : <Text size="sm" c="dimmed">{t('events.schedules.private')}</Text>}
    </Stack>
  );
}

function isSettled(query: { isSuccess: boolean; fetchStatus: string }) {
  return query.isSuccess && query.fetchStatus === 'idle';
}

export function ScheduleTimeline({
  program, active, ready, draft, setDraft, recoveryReady, restored, discardPending, onDiscard, onOpenInvitations,
}: {
  program: Program;
  active: boolean;
  ready: boolean;
  draft: ScheduleDraft | null;
  setDraft: (draft: ScheduleDraft | null) => void;
  recoveryReady: boolean;
  restored: boolean;
  discardPending: boolean;
  onDiscard: (onDone: () => void) => void;
  onOpenInvitations: () => void;
}) {
  const { t } = useTranslation();
  const [historyPage, setHistoryPage] = useState(1);
  const [selected, setSelected] = useState<number | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [reason, setReason] = useState('');
  const [feedback, setFeedback] = useState<{ revision: number; text: string; queued?: number } | null>(null);
  const [uncertain, setUncertain] = useState(restored);
  const [detailVerified, setDetailVerified] = useState(!restored);
  const [readAfter, setReadAfter] = useState(() => restored ? Date.now() : 0);
  const [recovery, setRecovery] = useState<'idle' | 'loading' | 'error'>('idle');
  const [serverCopy, setServerCopy] = useState<ScheduleVersion | null>(null);
  const { newest, page, first, detail, latestDetail, versionId } = useSchedulePages(program.id, historyPage, selected);
  const write = useScheduleWrite(program.id);
  const total = page.data?.pagination.totalPages ?? first.data?.pagination.totalPages;
  if (total !== undefined && historyPage > Math.max(1, total)) setHistoryPage(Math.max(1, total));
  if (!selected && newest) setSelected(newest.id);

  const comparison = draft && newest?.id !== versionId ? latestDetail : detail;
  const server = comparison.data;
  const selectedRead = detail.dataUpdatedAt >= readAfter;
  const version = draft?.base ?? (selectedRead ? detail.data : undefined);
  const syncing = !ready || !isSettled(first) || (!!versionId && !isSettled(detail));
  const stale = !!version && (version.id !== versionId || (!!draft && newest?.id !== version.id) ||
    version.programRevision !== program.revision || server?.programRevision !== version.programRevision) && (!!draft || !syncing);
  const conflict = stale || (write.error instanceof ApiError && write.error.code === 'STALE_PROGRAM');
  const current = active && ready && isSettled(first) && !write.busy && !uncertain && !conflict && recovery !== 'loading';
  const loaded = current && selectedRead && isSettled(detail) && !!version && version.id === versionId;
  const latestDraft = !!version && newest?.id === version.id && newest.status === 'DRAFT' && version.status === 'DRAFT';
  const editable = loaded && latestDraft;
  const empty = first.data?.pagination.totalItems === 0;
  const branch = version?.status === 'FINALIZED' || version?.status === 'PUBLISHED';
  const recoveryBranch = !!draft && !!server && server.id === newest?.id &&
    (server.status === 'FINALIZED' || server.status === 'PUBLISHED');
  const canCreate = (current && !draft && (empty || (loaded && branch && !!newest && newest.status !== 'DRAFT'))) ||
    (ready && active && !uncertain && !write.busy && recovery !== 'loading' && detailVerified && isSettled(first) &&
      isSettled(comparison) && recoveryBranch && server.programRevision === program.revision && recoveryReady);
  const issue = draft && draftIssue(draft);
  const canReview = !draft && active && (latestDraft || version?.status === 'FINALIZED');
  const showCreate = active && ((!draft && (empty || (branch && newest?.status !== 'DRAFT'))) || recoveryBranch);
  const items = page.data?.items ?? [];
  const selectedItem = version ?? detail.data ?? (newest?.id === selected ? newest : undefined);
  const choices = selectedItem && !items.some(item => item.id === selectedItem.id) ? [selectedItem, ...items] : items;
  const versionNumbers = new Map(choices.map(item => [item.id, item.version]));
  for (const item of first.data?.items ?? []) versionNumbers.set(item.id, item.version);
  const knownPublic = program.publishedScheduleVersionId ? versionNumbers.get(program.publishedScheduleVersionId) : undefined;
  const historyError = historyPage > 1 ? page.error : null;
  const readError = first.error ?? detail.error;
  const problem = write.error ?? readError;
  const message = uncertain ? t('events.schedules.uncertainWrite') : problem ? t(scheduleErrorKey(problem),
    { defaultValue: t('auth.errors.generic') }) : null;
  const parsed = createVersionReasonSchema.safeParse({ reason });
  const comparisonOutdated = !!serverCopy && serverCopy.programRevision !== program.revision;
  const canReplace = !!draft && !!serverCopy && !comparisonOutdated && ready && active && !uncertain && !write.busy &&
    recoveryReady && recovery === 'idle' && detailVerified && isSettled(first) && isSettled(comparison) &&
    serverCopy.id === newest?.id && serverCopy.status === 'DRAFT' &&
    server?.programRevision === serverCopy.programRevision;

  function close() {
    if (!write.isPending && recovery !== 'loading') setDialog(null);
  }

  function choose(id: number) {
    if (draft || write.busy || recovery === 'loading') return;
    setSelected(id);
    setFeedback(null);
    write.reset();
  }

  function commit(input: ScheduleAction) {
    setFeedback(null);
    write.mutate(input, {
      onError: error => {
        setReadAfter(Date.now());
        setDetailVerified(false);
        if (isUncertainProgramWrite(error)) setUncertain(true);
        if (!(error instanceof ApiError) || ![404, 409].includes(error.status)) return;
        setDialog(null);
        if (error.code === 'SCHEDULE_VERSION_NOT_FOUND' && !draft) setSelected(null);
      },
      onSuccess: result => {
        setReadAfter(0);
        setDetailVerified(true);
        setUncertain(false);
        if (input.action !== 'create' || !draft) setDraft(null);
        setDialog(null);
        setReason('');
        if (result.detail) setSelected(result.detail.id);
        if (input.action === 'create') setHistoryPage(1);
        const action = input.action;
        const label = t('events.schedules.success.' + action, { version: result.detail?.version });
        setFeedback({
          revision: result.revision,
          text: label,
          queued: result.queued,
        });
      },
    });
  }

  function openCreate() {
    setReason('');
    setDialog({ kind: 'create', revision: program.revision, base: empty ? undefined : draft ? server : version });
  }

  async function recover(compare = false, discarded = false) {
    setRecovery('loading');
    setServerCopy(null);
    setDetailVerified(false);
    try {
      const { latest, selected: freshSelection } = await write.readCurrent(compare ? undefined : versionId);
      if (compare) {
        if (!latest) throw new Error('No server schedule to compare');
        setServerCopy(latest);
      }
      if (!compare && (!draft || discarded) && (!latest || !freshSelection)) {
        setSelected(null);
        setHistoryPage(1);
      }
      if (freshSelection?.id === versionId) setReadAfter(0);
      setDetailVerified(!!latest);
      setUncertain(false);
      write.reset();
      setRecovery('idle');
    } catch {
      setRecovery('error');
    }
  }

  return (
    <Stack gap="md">
      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
        <Paper p="md" withBorder>
          <Stack gap="xs">
            <Text fw={600} size="sm">{t('events.schedules.currentVersion')}</Text>
            {!!choices.length && <NativeSelect aria-label={t('events.schedules.currentVersion')}
              value={selected ?? ''} disabled={!!draft || write.busy || recovery === 'loading'}
              data={choices.map(item => ({
                value: String(item.id),
                label: t('events.schedules.versionChoice', { version: item.version,
                  status: t('events.schedules.versionStatus.' + item.status) }),
              }))}
              onChange={event => choose(Number(event.currentTarget.value))} />}
            {page.isPending && <Text role="status" size="sm">{t('auth.loading')}</Text>}
            {empty && <Text c="dimmed" size="sm">{t('events.schedules.emptyVersions')}</Text>}
            {historyError && <Alert color="error" role="alert">
              <Group justify="space-between">
                <Text size="sm">{t('events.schedules.historyReadFailed')}</Text>
                <Button variant="default" size="xs" loading={page.isFetching} onClick={() => void page.refetch()}>
                  {t('retry')}
                </Button>
              </Group>
            </Alert>}
            {!!total && total > 1 && <Pagination size="sm" total={total} value={historyPage} onChange={setHistoryPage} />}
          </Stack>
        </Paper>
        <Paper p="md" withBorder>
          <PublicVersion program={program} knownVersion={knownPublic} />
        </Paper>
      </SimpleGrid>

      {feedback && program.revision <= feedback.revision && (
        <Alert color="success" role="status" withCloseButton closeButtonLabel={t('studyRooms.dismiss')} onClose={() => setFeedback(null)}>
          <Text size="sm">{feedback.text}</Text>
          {!!feedback.queued && <Text size="xs">{t('events.schedules.queuedCount', { count: feedback.queued })}</Text>}
        </Alert>
      )}
      {(message || (conflict && !write.isPending) || (recovery === 'error' && dialog?.kind !== 'compare')) &&
        <Alert color="error" role="alert">
          <Group justify="space-between">
            <Text size="sm">{message || t(conflict ? 'events.schedules.errors.STALE_PROGRAM' : 'events.schedules.currentReadFailed')}</Text>
            <Button variant="default" size="xs" disabled={write.busy} loading={recovery === 'loading'} onClick={() => void recover()}>
              {t('retry')}
            </Button>
          </Group>
        </Alert>}
      {(detail.isPaused || first.isPaused) && <Alert color="warning">{t('events.programs.paused')}</Alert>}
      {!!versionId && detail.isPending && <Text role="status">{t('auth.loading')}</Text>}

      <Group justify="space-between" gap="sm">
        <Stack gap={2}>
          {draft && <Text size="sm" c="dimmed">{t('events.schedules.unsavedShort')}</Text>}
          {version && (['finalized', 'published'] as const).map(event => {
            const stamp = version[event];
            return stamp && <Group key={event} gap="xs">
              <Text size="xs" c="dimmed">{t('events.schedules.versionStamp.' + event, { time: formatVietnamDateTime(stamp.at) })}</Text>
              {stamp.employeeId && <Text size="xs" c="dimmed">{t('events.schedules.byEmployee', { id: stamp.employeeId })}</Text>}
            </Group>;
          })}
        </Stack>
        <Group gap="xs" ml="auto">
          <Button size="sm" variant="subtle" onClick={() => void recover()} disabled={write.busy}
            loading={recovery === 'loading'}>
            {t('events.invitations.actions.refresh')}
          </Button>
          {draft ? <>
            {(conflict || uncertain) && <Button size="sm" variant="default"
              disabled={write.busy || discardPending || recovery === 'loading'} onClick={() => {
                setDialog({ kind: 'compare' });
                void recover(true);
              }}>{t('events.schedules.compare')}</Button>}
            <Button size="sm" variant="default" onClick={() => setDialog({ kind: 'discard' })}
              disabled={write.busy || discardPending || recovery === 'loading'}>{t('events.schedules.discard')}</Button>
            <Button size="sm" disabled={!editable || !!issue || !recoveryReady} loading={write.isPending}
              onClick={() => commit({ action: 'save', draft })}>{t('events.schedules.save')}</Button>
          </> : null}
          {showCreate && <Button size="sm" variant={canReview ? 'default' : 'filled'} disabled={!canCreate} onClick={openCreate}>
            {t('events.schedules.actions.newVersion')}
          </Button>}
          {canReview && version && <Button size="sm" disabled={!loaded}
            onClick={() => setDialog({ kind: 'review', target: version })}>{t('events.schedules.review')}</Button>}
        </Group>
      </Group>
      {issue && <Alert color="error" role="alert" title={t('events.schedules.errors.' + issue.code)}>
        {issue.conflictingSlots && <Stack gap={4}>
          {issue.conflictingSlots.map(slot => <Text size="sm" key={slot.rowKey}>
            {t('events.schedules.conflictingSlot', {
              name: slot.content || t('events.schedules.slotKind.' + slot.kind), stage: slot.stage,
              start: formatVietnamTime(slot.startsAt), end: formatVietnamTime(slot.endsAt),
            })}
          </Text>)}
        </Stack>}
      </Alert>}
      {version && <Paper p="md" withBorder>
        <ScheduleEditor key={version.id} program={program} detail={version} draft={draft} editable={editable}
          conflictingSlots={issue?.conflictingSlots}
          onChange={next => { setFeedback(null); write.reset(); setDraft(next); }} />
      </Paper>}
      <ScheduleNotices programId={program.id} versionNumbers={versionNumbers} />

      {dialog?.kind === 'review' && <PublishChecklistModal
        program={program} target={dialog.target} pending={write.isPending} error={message}
        ready={loaded && !draft && dialog.target.id === server?.id && dialog.target.status === server.status}
        onClose={close} onOpenInvitations={() => { close(); onOpenInvitations(); }} onConfirm={() => commit({
          action: dialog.target.status === 'DRAFT' ? 'finalize' : 'publish',
          programRevision: dialog.target.programRevision, versionId: dialog.target.id,
        })} />}
      {dialog?.kind === 'create' && (
        <Modal opened centered title={t('events.schedules.createVersionTitle')} onClose={close}
          closeButtonProps={{ 'aria-label': t('auth.closeDialog'), disabled: write.isPending }}>
          <Stack>
            <Text fw={600}>{program.name}</Text>
            {dialog.base ? <>
              <Text size="sm">{t('events.schedules.cloneFromLabel', { version: dialog.base.version })}</Text>
              <Textarea label={t('events.schedules.fields.reason')} required value={reason}
                maxLength={255} disabled={write.isPending} onChange={event => setReason(event.currentTarget.value)} />
            </> : <Text size="sm">{t('events.schedules.emptyVersions')}</Text>}
            {message && <Alert role="alert" color="error">{message}</Alert>}
            <Group justify="flex-end">
              <Button variant="default" disabled={write.isPending} onClick={close}>{t('foundations.cancel')}</Button>
              <Button disabled={!canCreate || dialog.revision !== program.revision || (!!dialog.base && !parsed.success)}
                loading={write.isPending} onClick={() => commit({
                  action: 'create', programRevision: dialog.revision,
                  base: dialog.base ? { baseVersionId: dialog.base.id, reason: reason.trim() } : undefined,
                })}>{t('events.schedules.createDraft')}</Button>
            </Group>
          </Stack>
        </Modal>
      )}
      {dialog?.kind === 'compare' && (
        <Modal opened centered size="xl" title={t('events.schedules.compare')} onClose={close}
          closeButtonProps={{ 'aria-label': t('auth.closeDialog') }}>
          {recovery === 'loading' && <Text role="status">{t('auth.loading')}</Text>}
          {recovery === 'error' && <Alert color="error" role="alert">
            <Group justify="space-between">
              <Text size="sm">{t('events.schedules.currentReadFailed')}</Text>
              <Button variant="default" size="xs" onClick={() => void recover(true)}>{t('retry')}</Button>
            </Group>
          </Alert>}
          {comparisonOutdated && <Alert color="warning" mb="md" role="status">
            <Group justify="space-between">
              <Text size="sm">{t('events.schedules.outdatedServerCopy')}</Text>
              <Button variant="default" size="xs" onClick={() => void recover(true)}>
                {t('events.invitations.actions.refresh')}
              </Button>
            </Group>
          </Alert>}
          {serverCopy && draft && <SimpleGrid cols={{ base: 1, sm: 2 }}>
            <Stack>
              <Text fw={600}>{t('events.schedules.localDraft')}</Text>
              <ScheduleEditor program={program} detail={draft.base} draft={draft} editable={false} />
            </Stack>
            <Stack>
              <Text fw={600}>
                {t(comparisonOutdated ? 'events.schedules.outdatedComparisonHeading' : 'events.schedules.freshServerCopy')}
              </Text>
              <ScheduleEditor program={program} detail={serverCopy} draft={null} editable={false} />
            </Stack>
          </SimpleGrid>}
          {canReplace && <Button mt="md" onClick={() => setDialog({ kind: 'replace' })}>
            {t('events.schedules.recoveryReplace')}
          </Button>}
        </Modal>
      )}
      {dialog?.kind === 'replace' && draft && serverCopy && <Modal opened centered
        title={t('events.schedules.recoveryReplace')} onClose={close}
        closeButtonProps={{ 'aria-label': t('auth.closeDialog') }}>
        <Stack>
          <Text>{t('events.schedules.recoveryReplaceWarning')}</Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={close}>{t('foundations.cancel')}</Button>
            <Button disabled={!canReplace} onClick={() => {
              setDraft(replaceFromRecovery(draft, serverCopy));
              setSelected(serverCopy.id);
              setReadAfter(0);
              setServerCopy(null);
              write.reset();
              setDialog(null);
            }}>{t('events.schedules.recoveryReplace')}</Button>
          </Group>
        </Stack>
      </Modal>}
      {dialog?.kind === 'discard' && (
        <Modal opened centered title={t('events.schedules.discardPrompt')} onClose={close}
          closeButtonProps={{ 'aria-label': t('auth.closeDialog') }}>
          <Group justify="flex-end">
            <Button variant="default" onClick={close}>{t('foundations.cancel')}</Button>
            <Button color="error" disabled={discardPending} onClick={() => {
              setDialog(null);
              onDiscard(() => { void recover(false, true); });
            }}>{t('events.schedules.discard')}</Button>
          </Group>
        </Modal>
      )}
    </Stack>
  );
}
