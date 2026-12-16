'use client';

import { useEffect, useRef, useState } from 'react';
import { Alert, Badge, Button, Group, Modal, Pagination, Paper, Stack, Text, Textarea } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { isUncertainProgramWrite } from '../api/programs.api';
import { scheduleErrorKey, type ScheduleAction } from '../api/schedules.api';
import { usePublicSchedule, useSchedulePages, useScheduleWrite } from '../hooks/use-schedules';
import { useProgramDetail } from '../hooks/use-programs';
import { formatVietnamDateTime, type Program } from '../schemas/program.schema';
import { draftIssue, replaceFromRecovery, type ScheduleDraft } from '../schemas/schedule-draft';
import { createVersionReasonSchema, type ScheduleVersion } from '../schemas/schedule.schema';
import { PublishChecklistModal } from './publish-checklist-modal';
import { ScheduleEditor } from './schedule-editor';
import { ScheduleNotices } from './schedule-notices';

type Dialog =
  | { kind: 'create'; revision: number; base?: ScheduleVersion }
  | { kind: 'review'; target: ScheduleVersion }
  | { kind: 'discard' | 'compare' | 'replace' };

function PublicVersion({ program }: { program: Program }) {
  const { t } = useTranslation();
  const guest = usePublicSchedule(program.id);
  if (guest.isPending) return null;
  const expected = program.publishedScheduleVersionId;
  if (guest.error || (guest.data?.versionId ?? null) !== expected ||
      (guest.data && guest.data.publicationState !== program.publicationState)) {
    return <Button size="xs" variant="subtle" onClick={() => void guest.refetch()}>
      {t('events.schedules.retryPublic')}
    </Button>;
  }
  if (!guest.data) return <Text size="sm" c="dimmed">{t('events.schedules.private')}</Text>;
  return <Text size="sm" c="dimmed">
    {t('events.schedules.public')} #{guest.data.versionId} · {t('events.schedules.event.' + guest.data.publicationState)}
    {' · '}{t(guest.data.bookingAllowed ? 'events.programs.bookingEligible' : 'events.programs.bookingNotEligible')}
  </Text>;
}

function isSettled(query: { isSuccess: boolean; fetchStatus: string }) {
  return query.isSuccess && query.fetchStatus === 'idle';
}

export function ScheduleTimeline({ program, active, ready, draft, setDraft, recoveryReady, restored }: {
  program: Program;
  active: boolean;
  ready: boolean;
  draft: ScheduleDraft | null;
  setDraft: (draft: ScheduleDraft | null) => Promise<boolean>;
  recoveryReady: boolean;
  restored: boolean;
}) {
  const { t } = useTranslation();
  const [historyPage, setHistoryPage] = useState(1);
  const [selected, setSelected] = useState<number | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [reason, setReason] = useState('');
  const [feedback, setFeedback] = useState<{ revision: number; text: string } | null>(null);
  const [uncertain, setUncertain] = useState(restored);
  const [detailVerified, setDetailVerified] = useState(!restored);
  const [readAfter, setReadAfter] = useState(() => restored ? Date.now() : 0);
  const { newest, page, first, detail, latestDetail, versionId, readVersion } = useSchedulePages(program.id, historyPage, selected);
  const programRead = useProgramDetail(program.id);
  const selectedVersion = useRef(versionId);
  useEffect(() => { selectedVersion.current = versionId; }, [versionId]);
  const write = useScheduleWrite(program.id);
  const total = page.data?.pagination.totalPages ?? first.data?.pagination.totalPages;
  if (total !== undefined && historyPage > Math.max(1, total)) setHistoryPage(Math.max(1, total));
  if (!selected && newest) setSelected(newest.id);

  const comparison = draft && newest?.id !== versionId ? latestDetail : detail;
  const server = comparison.data;
  const selectedRead = detail.dataUpdatedAt >= readAfter;
  const version = draft?.base ?? (selectedRead ? detail.data : undefined);
  const stale = !!version && (version.id !== versionId || (!!draft && newest?.id !== version.id) || version.programRevision !== program.revision ||
    server?.programRevision !== version.programRevision);
  const conflict = stale || (write.error instanceof ApiError && write.error.code === 'STALE_PROGRAM');
  const current = active && ready && isSettled(first) && !write.busy && !uncertain && !conflict;
  const loaded = current && selectedRead && isSettled(detail) && !!version && version.id === versionId;
  const latestDraft = !!version && newest?.id === version.id && newest.status === 'DRAFT' && version.status === 'DRAFT';
  const editable = loaded && latestDraft;
  const empty = first.data?.pagination.totalItems === 0;
  const branch = version?.status === 'FINALIZED' || version?.status === 'PUBLISHED';
  const recoveryBranch = !!draft && !!server && server.id === newest?.id &&
    (server.status === 'FINALIZED' || server.status === 'PUBLISHED');
  const canCreate = (current && !draft && (empty || (loaded && branch && !!newest && newest.status !== 'DRAFT'))) ||
    (ready && active && !uncertain && !write.busy && detailVerified && isSettled(first) &&
      isSettled(comparison) && recoveryBranch && server.programRevision === program.revision && recoveryReady);
  const issue = draft && draftIssue(draft);
  const readError = (historyPage === 1 ? null : first.error) ?? detail.error;
  const problem = write.error ?? readError;
  const message = uncertain ? t('events.schedules.uncertainWrite') : problem ? t(scheduleErrorKey(problem),
    { defaultValue: t('auth.errors.generic') }) : null;
  const parsed = createVersionReasonSchema.safeParse({ reason });
  const canReplace = !!draft && !!server && ready && active && !uncertain && !write.busy &&
    detailVerified && isSettled(first) && isSettled(comparison) && server.id === newest?.id &&
    server.status === 'DRAFT' && server.programRevision === program.revision;

  function close() {
    if (!write.isPending) setDialog(null);
  }

  function choose(id: number) {
    if (draft || write.busy) return;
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
          text: result.queued === undefined ? label : label + ' · ' + t('events.schedules.queued', { count: result.queued }),
        });
      },
    });
  }

  function openCreate() {
    setReason('');
    setDialog({ kind: 'create', revision: program.revision, base: empty ? undefined : draft ? server : version });
  }

  async function refresh(discarding = false) {
    const requestedVersion = versionId;
    await write.refresh();
    const [programResult, listResult] = await Promise.all([
      programRead.refetch(), first.refetch(),
    ]);
    if (programResult.isSuccess && listResult.isSuccess && listResult.data.pagination.totalItems === 0) {
      if (requestedVersion === selectedVersion.current) {
        if (!draft || discarding) setSelected(null);
        setUncertain(false);
      }
      write.reset();
      return;
    }
    const latestId = listResult.data?.items[0]?.id;
    const selectedReadPromise = requestedVersion ? detail.refetch() : Promise.resolve(null);
    const [detailResult, latestResult] = await Promise.all([
      selectedReadPromise,
      latestId ? readVersion(latestId).catch(() => null) : Promise.resolve(null),
    ]);
    const sameSelection = requestedVersion === selectedVersion.current;
    if (detailResult?.error instanceof ApiError && detailResult.error.status === 404 &&
      (!draft || discarding) && sameSelection) setSelected(null);
    if (detailResult?.isSuccess && detailResult.data.id === requestedVersion && sameSelection) setReadAfter(0);
    const latestRead = !!latestResult && listResult.isSuccess && latestResult.id === latestId;
    setDetailVerified(latestRead);
    if (programResult.isSuccess && latestRead && sameSelection) setUncertain(false);
    write.reset();
  }

  return (
    <Stack gap="md">
      <Paper p="md" withBorder>
        <Stack gap="sm">
          <Group justify="space-between">
            <Stack gap={2}>
              <Text fw={600}>{t('events.schedules.versionLabel')}</Text>
              <PublicVersion program={program} />
            </Stack>
            <Group gap="xs">
              <Button size="sm" variant="default" onClick={() => void refresh()}
                disabled={write.busy} loading={page.isFetching || detail.isFetching}>
                {t('events.invitations.actions.refresh')}
              </Button>
              {active && (empty || (branch && newest?.status !== 'DRAFT') || recoveryBranch) && (
                <Button size="sm" disabled={!canCreate} onClick={openCreate}>
                  {t('events.schedules.actions.newVersion')}
                </Button>
              )}
            </Group>
          </Group>
          {page.isPending && <Text role="status">{t('auth.loading')}</Text>}
          {empty && <Text c="dimmed" size="sm">{t('events.schedules.emptyVersions')}</Text>}
          <Group gap="xs">
            {page.data?.items.map(item => (
              <Button key={item.id} size="xs" variant={item.id === selected ? 'filled' : 'default'}
                aria-pressed={item.id === selected} disabled={!!draft || write.busy} onClick={() => choose(item.id)}>
                {t('events.schedules.versionOption', { version: item.version,
                  status: t('events.schedules.versionStatus.' + item.status) })}
              </Button>
            ))}
          </Group>
          {!!total && total > 1 && <Pagination size="sm" total={total} value={historyPage} onChange={setHistoryPage} />}
        </Stack>
      </Paper>

      {feedback && program.revision <= feedback.revision && (
        <Alert color="success" role="status" withCloseButton onClose={() => setFeedback(null)}>{feedback.text}</Alert>
      )}
      {page.error && <Alert color="error" role="alert">
        <Group justify="space-between">
          {t(scheduleErrorKey(page.error), { defaultValue: t('auth.errors.generic') })}
          <Button variant="default" size="xs" loading={page.isFetching} disabled={write.busy}
            onClick={() => void page.refetch()}>{t('retry')}</Button>
        </Group>
      </Alert>}
      {(message || (conflict && !write.isPending)) && <Alert color="error" role="alert">
        <Group justify="space-between">
          {message || t('events.programs.errors.STALE_PROGRAM')}
          <Button variant="default" size="xs" disabled={write.busy} onClick={() => void refresh()}>{t('retry')}</Button>
        </Group>
      </Alert>}
      {(detail.isPaused || first.isPaused) && <Alert color="warning">{t('events.programs.paused')}</Alert>}
      {!!versionId && detail.isPending && <Text role="status">{t('auth.loading')}</Text>}
      {version && (
        <Paper p="md" withBorder>
          <Stack gap="md">
            <Group justify="space-between">
              <Group gap="xs">
                <Text fw={600}>v{version.version}</Text>
                <Badge tt="none">{t('events.schedules.versionStatus.' + version.status)}</Badge>
                <Text size="xs" c="dimmed">#{version.id} · {formatVietnamDateTime(version.updatedAt)}</Text>
              </Group>
              {!draft && (latestDraft || version.status === 'FINALIZED') && active && (
                <Button size="sm" variant="light" disabled={!loaded}
                  onClick={() => setDialog({ kind: 'review', target: version })}>
                  {t('events.schedules.review')}
                </Button>
              )}
            </Group>
            {version.reason && <Text size="sm" style={{ overflowWrap: 'anywhere' }}>{version.reason}</Text>}
            {(['finalized', 'published'] as const).map(event => {
              const stamp = version[event];
              return stamp && <Text key={event} size="xs" c="dimmed">
                {t('events.schedules.' + event, { version: version.version })} · {formatVietnamDateTime(stamp.at)}
                {stamp.employeeId && ' · #' + stamp.employeeId}
              </Text>;
            })}
            {draft && (
              <Alert color="warning">
                <Group justify="space-between">
                  <Stack gap={2}>
                    <Text fw={500} size="sm">{t('events.schedules.unsaved')}</Text>
                    {issue && <Text size="sm">{t('events.schedules.errors.' + issue)}</Text>}
                  </Stack>
                  <Group gap="xs">
                    {server && detailVerified && isSettled(comparison) && (conflict || uncertain) && (
                      <Button size="sm" variant="default" onClick={() => setDialog({ kind: 'compare' })}>
                        {t('events.schedules.compare')}
                      </Button>
                    )}
                    <Button size="sm" variant="default" onClick={() => setDialog({ kind: 'discard' })} disabled={write.busy}>
                      {t('events.schedules.discard')}
                    </Button>
                    <Button size="sm" disabled={!editable || !!issue || !recoveryReady} loading={write.isPending}
                      onClick={() => commit({ action: 'save', draft })}>{t('events.schedules.save')}</Button>
                  </Group>
                </Group>
              </Alert>
            )}
            <ScheduleEditor key={version.id} program={program} detail={version} draft={draft} editable={editable}
              onChange={next => { setFeedback(null); write.reset(); setDraft(next); }} />
          </Stack>
        </Paper>
      )}
      <ScheduleNotices programId={program.id} />

      {dialog?.kind === 'review' && <PublishChecklistModal
        program={program} target={dialog.target} pending={write.isPending} error={message}
        ready={loaded && !draft && dialog.target.id === server?.id && dialog.target.status === server.status}
        onClose={close} onConfirm={() => commit({
          action: dialog.target.status === 'DRAFT' ? 'finalize' : 'publish',
          programRevision: dialog.target.programRevision, versionId: dialog.target.id,
        })} />}
      {dialog?.kind === 'create' && (
        <Modal opened centered title={t('events.schedules.createVersionTitle')} onClose={close}
          closeButtonProps={{ disabled: write.isPending, 'aria-label': t('auth.closeDialog') }}>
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
      {dialog?.kind === 'compare' && server && (
        <Modal opened centered size="xl" title={t('events.schedules.compare')} onClose={close}
          closeButtonProps={{ 'aria-label': t('auth.closeDialog') }}>
          {server.programRevision < program.revision && <Alert color="warning" mb="md">
            <Group justify="space-between">
              <Text>{t('events.schedules.comparisonOutdated')}</Text>
              <Button variant="default" disabled={write.busy} loading={comparison.isFetching}
                onClick={() => void refresh()}>{t('events.invitations.actions.refresh')}</Button>
            </Group>
          </Alert>}
          <ScheduleEditor program={program} detail={server} draft={null} editable={false} onChange={setDraft} />
          {canReplace && <Button mt="md" onClick={() => setDialog({ kind: 'replace' })}>
            {t('events.schedules.recoveryReplace')}
          </Button>}
        </Modal>
      )}
      {dialog?.kind === 'replace' && draft && server && <Modal opened centered
        title={t('events.schedules.recoveryReplace')} onClose={close}
        closeButtonProps={{ 'aria-label': t('auth.closeDialog') }}>
        <Stack>
          <Text>{t('events.schedules.recoveryReplaceWarning')}</Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={close}>{t('foundations.cancel')}</Button>
            <Button disabled={!canReplace} onClick={() => {
              setDraft(replaceFromRecovery(draft, server));
              setSelected(server.id);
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
            <Button color="error" onClick={async () => {
              const discarded = await setDraft(null);
              setDialog(null);
              if (discarded) void refresh(true);
            }}>{t('events.schedules.discard')}</Button>
          </Group>
        </Modal>
      )}
    </Stack>
  );
}
