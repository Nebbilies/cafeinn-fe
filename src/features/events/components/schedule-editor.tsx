'use client';

import { useState } from 'react';
import { Alert, Badge, Button, Group, Modal, Paper, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { CafeImage } from '@/shared/ui/cafe-image';
import { useProgramAreas } from '../hooks/use-programs';
import { formatVietnamDateTime, formatVnd, programDateAndTime, type Program } from '../schemas/program.schema';
import {
  allowsArtists, draftSlots, programForSnapshot, startDraft, type DraftSlot, type ScheduleDraft,
} from '../schemas/schedule-draft';
import {
  detectScheduleGaps, type ScheduleSnapshot, type ScheduleVersion,
} from '../schemas/schedule.schema';
import { AssignmentModal } from './assignment-modal';
import { InviteComposeModal } from './invite-compose-modal';
import { ProgramFormBody } from './program-form-modal';
import { ScheduleSlotModal } from './schedule-slot-modal';

type EditorAction =
  | { kind: 'snapshot' | 'invite' }
  | { kind: 'slot'; slot?: DraftSlot }
  | { kind: 'assign'; slot: DraftSlot }
  | { kind: 'remove'; slot: DraftSlot; artistId?: number };

function SnapshotInfo({ snapshot, image }: { snapshot: ScheduleSnapshot; image?: File | null }) {
  const { t } = useTranslation();
  const directory = useProgramAreas();
  const { program, musicCutoff } = snapshot;
  const special = program.specialEvent;
  const cover = image === undefined ? program.coverImageUrl : image;
  return (
    <Stack gap={4} style={{ overflowWrap: 'anywhere' }}>
      <Text fw={600}>{program.name}</Text>
      <Text size="sm">
        {formatVietnamDateTime(program.startsAt)} – {programDateAndTime(program.endsAt).time}
        {' · '}{directory.name(program.areaId) ?? t('events.programs.areaLabel', { id: program.areaId })}
        {musicCutoff && ' · ' + t('events.schedules.cutoff') + ' ' + musicCutoff}
      </Text>
      <Text size="sm" c="dimmed" style={{ whiteSpace: 'pre-wrap' }}>
        {program.description || t('events.schedules.errors.PROGRAM_DESCRIPTION_REQUIRED')}
      </Text>
      {special && <>
        <Text size="sm">
          {t('events.programs.capacityUnit', { count: special.capacityLimit })} · {formatVnd(special.surchargePerPerson)}
          {' · '}{t('events.programs.fields.holdMinutes')} {special.holdMinutes}
        </Text>
        <Text size="xs" c="dimmed">
          {t('events.programs.fields.registrationDeadline')} {formatVietnamDateTime(special.registrationDeadline)}
          {' · '}{t('events.programs.fields.cancellationDeadline')} {formatVietnamDateTime(special.cancellationDeadline)}
        </Text>
      </>}
      {cover && <div style={{ maxWidth: 200 }}>
        <CafeImage src={cover} alt={program.name} ratio="16 / 9" />
      </div>}
    </Stack>
  );
}

function SlotRow({ slot, edit }: { slot: DraftSlot; edit?: (action: EditorAction) => void }) {
  const { t } = useTranslation();
  return (
    <Paper p="sm" withBorder>
      <Stack gap="xs" style={{ overflowWrap: 'anywhere' }}>
        <Group justify="space-between" gap="xs">
          <Group gap="xs">
            <Text size="sm" fw={600}>{programDateAndTime(slot.startsAt).time} – {programDateAndTime(slot.endsAt).time}</Text>
            <Badge variant="light" tt="none">{t('events.schedules.slotKind.' + slot.kind)}</Badge>
            <Text size="sm" fw={500}>{slot.stage}</Text>
            {slot.id && <Text size="xs" c="dimmed">#{slot.id}</Text>}
          </Group>
          {edit && <Group gap="xs">
            {allowsArtists(slot) && (
              <Button size="xs" variant="light" disabled={slot.assignments.length >= 20}
                onClick={() => edit({ kind: 'assign', slot })}>{t('events.schedules.actions.assignArtist')}</Button>
            )}
            <Button size="xs" variant="default" onClick={() => edit({ kind: 'slot', slot })}>
              {t('studyRooms.actions.edit')}
            </Button>
            <Button size="xs" variant="subtle" color="error" onClick={() => edit({ kind: 'remove', slot })}>
              {t('studyRooms.actions.delete')}
            </Button>
          </Group>}
        </Group>
        {slot.content && <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{slot.content}</Text>}
        {slot.assignments.map(row => (
          <Group key={row.artistId} justify="space-between" gap="xs">
            <Group gap="xs">
              <Text size="sm">{row.artistName} · {row.invitationId ? '#' + row.invitationId : t('events.schedules.noLink')}</Text>
              {row.status !== row.effectiveStatus &&
                <Text size="xs" c="dimmed">{t('events.schedules.assignmentStatus.' + row.status)} →</Text>}
              <Badge tt="none" variant="dot" color={row.effectiveStatus === 'PARTICIPATING' ? 'success' : 'warning'}>
                {t('events.schedules.assignmentStatus.' + row.effectiveStatus)}
              </Badge>
            </Group>
            {edit && <Button size="xs" variant="subtle" color="error"
              onClick={() => edit({ kind: 'remove', slot, artistId: row.artistId })}>
              {t('events.schedules.actions.removeArtist')}
            </Button>}
          </Group>
        ))}
      </Stack>
    </Paper>
  );
}

export function ScheduleEditor({ program, detail, draft, editable, onChange }: {
  program: Program;
  detail: ScheduleVersion;
  draft: ScheduleDraft | null;
  editable: boolean;
  onChange: (draft: ScheduleDraft) => void;
}) {
  const { t } = useTranslation();
  const [dialog, setDialog] = useState<{ action: EditorAction; revision: number } | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const snapshot = draft ? draft.snapshot : detail.snapshot;
  const slots = draft?.slots ?? draftSlots(detail);
  const gaps = detectScheduleGaps(slots, snapshot?.program);
  const reviewed = programForSnapshot(program, snapshot);
  const action = dialog?.action;
  const locked = !editable || dialog?.revision !== detail.programRevision;

  function edit(action: EditorAction) {
    setSent(null);
    setDialog({ action, revision: detail.programRevision });
  }

  function close() { setDialog(null); }

  function update(slot: DraftSlot, remove = false) {
    if (locked) return;
    const next = [...slots];
    const index = slots.findIndex(row => row.rowKey === slot.rowKey);
    if (index < 0) next.push(slot);
    else if (remove) next.splice(index, 1);
    else next[index] = slot;
    onChange({ ...(draft ?? startDraft(detail)), slots: next });
  }

  return (
    <Stack gap="sm">
      {snapshot ? <SnapshotInfo snapshot={snapshot} image={draft?.image} /> : (
        <Alert color="warning">{t('events.schedules.errors.SCHEDULE_SNAPSHOT_MISSING')}</Alert>
      )}
      {draft?.image && <Text size="sm">{t('events.programs.fields.coverImage')} · {draft.image.name}</Text>}
      {editable && <Group gap="xs">
        <Button size="sm" variant="default" onClick={() => edit({ kind: 'snapshot' })}>
          {t(snapshot ? 'events.schedules.editSnapshot' : 'events.schedules.initialize')}
        </Button>
        <Button size="sm" variant="default" disabled={!!draft || !snapshot?.program.description}
          onClick={() => edit({ kind: 'invite' })}>{t('events.schedules.inviteDraft')}</Button>
        <Button size="sm" disabled={!snapshot || slots.length >= 100}
          onClick={() => edit({ kind: 'slot' })}>{t('events.schedules.actions.addSlot')}</Button>
      </Group>}
      {sent && <Alert color="info" withCloseButton onClose={() => setSent(null)}>{sent}</Alert>}
      {gaps.length > 0 && <Alert color="warning">
        {t('events.schedules.gapsWarning', { count: gaps.length })}
        {gaps.map((gap, index) => <Text size="xs" key={index}>
          {gap.stage} · {programDateAndTime(gap.startsAt).time} – {programDateAndTime(gap.endsAt).time}
        </Text>)}
      </Alert>}
      {!slots.length && <Text c="dimmed" size="sm">{t('events.schedules.emptySlots')}</Text>}
      {[...slots].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)).map(slot =>
        <SlotRow key={slot.rowKey} slot={slot} edit={editable ? edit : undefined} />)}

      {action?.kind === 'snapshot' && (
        <Modal opened centered size="lg" title={t('events.schedules.editSnapshot')} onClose={close}>
          <ProgramFormBody program={reviewed} onClose={close} canSubmit={!locked} schedule={{
            musicCutoff: snapshot?.musicCutoff ?? null, image: draft?.image,
            onApply: (fields, musicCutoff, image) => {
              if (!locked) onChange({ ...(draft ?? startDraft(detail)), image,
                snapshot: { program: { ...fields, kind: program.kind }, musicCutoff } });
            },
          }} />
        </Modal>
      )}
      {action?.kind === 'invite' && (
        <InviteComposeModal opened program={reviewed} canSubmit={!locked && !draft}
          scheduleVersionId={detail.id} onClose={close} onSent={invitation =>
            setSent(invitation.artistName + ' · ' + t('events.invitations.delivery.' + invitation.delivery.status))} />
      )}
      {action?.kind === 'slot' && snapshot &&
        <ScheduleSlotModal program={snapshot.program} slot={action.slot} disabled={locked}
          onClose={close} onApply={update} />}
      {action?.kind === 'assign' &&
        <AssignmentModal programId={program.id} slot={action.slot} disabled={locked} onClose={close}
          onApply={artist => update({ ...action.slot, assignments: [...action.slot.assignments, artist] })} />}
      {action?.kind === 'remove' && (
        <Modal opened centered onClose={close}
          title={t(action.artistId ? 'events.schedules.actions.removeArtist' : 'events.schedules.deleteSlotTitle')}>
          <Stack>
            <Text>{action.slot.stage} · {formatVietnamDateTime(action.slot.startsAt)}</Text>
            <Text size="sm">{t(action.artistId ? 'events.schedules.removeNote' : 'events.schedules.deleteSlotNotice')}</Text>
            <Group justify="flex-end">
              <Button variant="default" onClick={close}>{t('foundations.cancel')}</Button>
              <Button color="error" disabled={locked} onClick={() => {
                if (action.artistId) {
                  update({ ...action.slot, assignments: action.slot.assignments.filter(row => row.artistId !== action.artistId) });
                } else update(action.slot, true);
                close();
              }}>{t('studyRooms.actions.delete')}</Button>
            </Group>
          </Stack>
        </Modal>
      )}
    </Stack>
  );
}
