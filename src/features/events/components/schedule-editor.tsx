'use client';

import { useState } from 'react';
import { Accordion, Alert, Badge, Button, Group, Menu, Modal, SimpleGrid, Stack, Table, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { CafeIcon } from '@/shared/ui/cafe-icon';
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
import styles from './schedule-editor.module.css';

type EditorAction =
  | { kind: 'snapshot' | 'invite' }
  | { kind: 'slot'; slot?: DraftSlot }
  | { kind: 'assign'; slot: DraftSlot }
  | { kind: 'remove'; slot: DraftSlot; artistId?: number };

function TimeRange({ slot }: { slot: Pick<DraftSlot, 'startsAt' | 'endsAt'> }) {
  return <>{programDateAndTime(slot.startsAt).time}–{programDateAndTime(slot.endsAt).time}</>;
}

function SlotDescription({ slot }: { slot: DraftSlot }) {
  const { t } = useTranslation();
  return <>{slot.content || t('events.schedules.slotKind.' + slot.kind)}</>;
}

function SnapshotInfo({ snapshot, image, reason }: { snapshot: ScheduleSnapshot; image?: File | null; reason: string | null }) {
  const { t } = useTranslation();
  const directory = useProgramAreas();
  const { program, musicCutoff } = snapshot;
  const special = program.specialEvent;
  const cover = image === undefined ? program.coverImageUrl : image;
  const fields = [
    [t('events.programs.fields.timeRange'), formatVietnamDateTime(program.startsAt) + ' – ' + programDateAndTime(program.endsAt).time],
    [t('events.programs.fields.areaId'), directory.name(program.areaId) ?? t('events.programs.areaLabel', { id: program.areaId })],
    [t('events.schedules.cutoff'), musicCutoff ?? t('events.schedules.venueCutoff')],
    ...(special ? [
      [t('events.programs.fields.capacityLimit'), t('events.programs.capacityUnit', { count: special.capacityLimit })],
      [t('events.programs.fields.surchargePerPerson'), formatVnd(special.surchargePerPerson)],
      [t('events.programs.fields.holdMinutes'), String(special.holdMinutes)],
      [t('events.programs.fields.registrationDeadline'), formatVietnamDateTime(special.registrationDeadline)],
      [t('events.programs.fields.cancellationDeadline'), formatVietnamDateTime(special.cancellationDeadline)],
    ] : []),
    ...(reason ? [[t('events.schedules.reason'), reason]] : []),
  ];

  return (
    <Accordion variant="contained">
      <Accordion.Item value="information">
        <Accordion.Control>{t('events.schedules.versionInformation')}</Accordion.Control>
        <Accordion.Panel>
          <Stack gap="md">
            <Text fw={600}>{program.name}</Text>
            <Text size="sm" className={styles.description}>{program.description || t('events.schedules.errors.PROGRAM_DESCRIPTION_REQUIRED')}</Text>
            <SimpleGrid component="dl" cols={{ base: 1, xs: 2, md: 3 }} m={0}>
              {fields.map(([label, value]) => <div key={label}>
                <Text component="dt" size="xs" c="dimmed">{label}</Text>
                <Text component="dd" size="sm" m={0}>{value}</Text>
              </div>)}
            </SimpleGrid>
            {cover && <div style={{ maxWidth: 200 }}>
              <CafeImage src={cover} alt={program.name} ratio="16 / 9" />
            </div>}
          </Stack>
        </Accordion.Panel>
      </Accordion.Item>
    </Accordion>
  );
}

function SlotTable({ slots, conflictingSlots, edit }: {
  slots: DraftSlot[];
  conflictingSlots?: [DraftSlot, DraftSlot];
  edit?: (action: EditorAction) => void;
}) {
  const { t } = useTranslation();
  const time = t('events.schedules.fields.timeRange');
  const content = t('events.schedules.slotColumn');
  const artists = t('events.schedules.fields.artists');
  const status = t('events.programs.fields.status');
  const actions = t('events.schedules.rowActions');

  return (
    <Table role="table" verticalSpacing="sm" horizontalSpacing="sm" aria-label={t('events.schedules.slotList')} className={styles.table}>
      <Table.Thead role="rowgroup" className={styles.head}>
        <Table.Tr role="row">
          <Table.Th role="columnheader" scope="col">{time}</Table.Th>
          <Table.Th role="columnheader" scope="col">{content}</Table.Th>
          <Table.Th role="columnheader" scope="col">{artists}</Table.Th>
          <Table.Th role="columnheader" scope="col">{status}</Table.Th>
          {edit && <Table.Th role="columnheader" scope="col">{actions}</Table.Th>}
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody role="rowgroup">
        {slots.map(slot => {
          const conflict = conflictingSlots?.some(row => row.rowKey === slot.rowKey);
          return (
            <Table.Tr role="row" key={slot.rowKey} data-conflict={conflict || undefined} className={styles.row}>
              <Table.Td role="cell" data-column="time">
                <Text fw={600} size="sm" style={{ whiteSpace: 'nowrap' }}><TimeRange slot={slot} /></Text>
              </Table.Td>
              <Table.Td role="cell" data-column="content">
                <Text fw={600} size="sm" className={styles.description}><SlotDescription slot={slot} /></Text>
                <Text c="dimmed" size="xs">{slot.stage}</Text>
                {slot.content && <Badge color="neutral" variant="light" size="xs" tt="none">{t('events.schedules.slotKind.' + slot.kind)}</Badge>}
              </Table.Td>
              <Table.Td role="cell" data-column="artists" data-label={artists} data-empty={!slot.assignments.length || undefined}>
                <Stack gap={4}>
                  {slot.assignments.length ? slot.assignments.map(row => (
                    <Text key={row.artistId} size="sm">{row.artistName}</Text>
                  )) : <Text size="sm" c="dimmed">—</Text>}
                </Stack>
              </Table.Td>
              <Table.Td role="cell" data-column="status" data-label={status} data-empty={(!conflict && !slot.assignments.length) || undefined}>
                <Stack gap={4} align="flex-start">
                  {conflict && <Badge color="error" variant="light" tt="none">{t('events.schedules.slotConflict')}</Badge>}
                  {slot.assignments.length ? slot.assignments.map(row => (
                    <Badge key={row.artistId} tt="none" variant="light"
                      color={row.effectiveStatus === 'PARTICIPATING' ? 'success' : 'warning'}>
                      {t('events.schedules.assignmentStatus.' + row.effectiveStatus)}
                    </Badge>
                  )) : !conflict && <Text size="sm" c="dimmed">—</Text>}
                </Stack>
              </Table.Td>
              {edit && <Table.Td role="cell" data-column="actions">
                <Menu position="bottom-end">
                  <Menu.Target>
                    <Button variant="default" size="xs" rightSection={<CafeIcon name="chevron-down" size={12} />}
                      aria-label={t('events.schedules.slotActions', { time: programDateAndTime(slot.startsAt).time })}>
                      {actions}
                    </Button>
                  </Menu.Target>
                  <Menu.Dropdown>
                    <Menu.Item onClick={() => edit({ kind: 'slot', slot })}>{t('studyRooms.actions.edit')}</Menu.Item>
                    {allowsArtists(slot) && <Menu.Item disabled={slot.assignments.length >= 20}
                      onClick={() => edit({ kind: 'assign', slot })}>{t('events.schedules.actions.assignArtist')}</Menu.Item>}
                    {slot.assignments.map(row => <Menu.Item key={row.artistId} color="error"
                      onClick={() => edit({ kind: 'remove', slot, artistId: row.artistId })}>
                      {t('events.schedules.removeNamedArtist', { name: row.artistName })}
                    </Menu.Item>)}
                    <Menu.Item color="error" onClick={() => edit({ kind: 'remove', slot })}>
                      {t('events.schedules.deleteSlot')}
                    </Menu.Item>
                  </Menu.Dropdown>
                </Menu>
              </Table.Td>}
            </Table.Tr>
          );
        })}
      </Table.Tbody>
    </Table>
  );
}

export function ScheduleEditor({ program, detail, draft, editable, conflictingSlots, onChange }: {
  program: Program;
  detail: ScheduleVersion;
  draft: ScheduleDraft | null;
  editable: boolean;
  conflictingSlots?: [DraftSlot, DraftSlot];
  onChange?: (draft: ScheduleDraft) => void;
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
    onChange?.({ ...(draft ?? startDraft(detail)), slots: next });
  }

  return (
    <Stack gap="sm">
      <Group component="header" justify="space-between" align="center" gap="sm">
        <Group gap="xs">
          <Text component="h3" fw={600}>{t('events.schedules.slotList')}</Text>
          <Text c="dimmed" size="sm">{t('events.schedules.slotCount', { count: slots.length })}</Text>
        </Group>
        {editable && <Group gap="xs">
          <Button size="sm" variant="default" disabled={!!draft || !snapshot?.program.description}
            onClick={() => edit({ kind: 'invite' })}>{t('events.schedules.inviteDraft')}</Button>
          <Button size="sm" variant="light" leftSection={<CafeIcon name="plus" size={14} />}
            disabled={!snapshot || slots.length >= 100}
            onClick={() => edit({ kind: 'slot' })}>{t('events.schedules.actions.addSlot')}</Button>
        </Group>}
      </Group>
      {sent && <Alert color="info" withCloseButton closeButtonLabel={t('studyRooms.dismiss')} onClose={() => setSent(null)}>{sent}</Alert>}
      {gaps.length > 0 && <Alert color="warning">
        {t('events.schedules.gapsWarning', { count: gaps.length })}
        {gaps.map((gap, index) => <Text size="xs" key={index}>
          {t('events.schedules.gapInterval', { stage: gap.stage,
            start: programDateAndTime(gap.startsAt).time, end: programDateAndTime(gap.endsAt).time })}
        </Text>)}
      </Alert>}
      {slots.length ? <SlotTable slots={[...slots].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))}
        conflictingSlots={conflictingSlots} edit={editable ? edit : undefined} /> :
        <Text c="dimmed" size="sm">{t('events.schedules.emptySlots')}</Text>}
      {snapshot ? <SnapshotInfo snapshot={snapshot} image={draft?.image} reason={detail.reason} /> :
        <Alert color="warning">{t('events.schedules.errors.SCHEDULE_SNAPSHOT_MISSING')}</Alert>}
      {editable && <Group>
        <Button size="xs" variant="default" onClick={() => edit({ kind: 'snapshot' })}>
          {t(snapshot ? 'events.schedules.editSnapshot' : 'events.schedules.initialize')}
        </Button>
      </Group>}

      {action?.kind === 'snapshot' && (
        <Modal opened centered size="lg" title={t('events.schedules.editSnapshot')} onClose={close}
          closeButtonProps={{ 'aria-label': t('auth.closeDialog') }}>
          <ProgramFormBody program={reviewed} onClose={close} canSubmit={!locked} schedule={{
            musicCutoff: snapshot?.musicCutoff ?? null, image: draft?.image,
            savedCoverUrl: programForSnapshot(program, (draft?.base ?? detail).snapshot).coverImageUrl,
            onApply: (fields, musicCutoff, image) => {
              if (!locked) onChange?.({ ...(draft ?? startDraft(detail)), image,
                snapshot: { program: { ...fields, kind: program.kind }, musicCutoff } });
            },
          }} />
        </Modal>
      )}
      {action?.kind === 'invite' && (
        <InviteComposeModal opened program={reviewed} canSubmit={!locked && !draft}
          scheduleVersionId={detail.id} onClose={close} onSent={invitation =>
            setSent(t('events.schedules.invitationFeedback', { name: invitation.artistName, status: t('events.invitations.delivery.' + invitation.delivery.status) }))} />
      )}
      {action?.kind === 'slot' && snapshot &&
        <ScheduleSlotModal program={snapshot.program} slot={action.slot} disabled={locked}
          onClose={close} onApply={update} />}
      {action?.kind === 'assign' &&
        <AssignmentModal programId={program.id} slot={action.slot} disabled={locked} onClose={close}
          onApply={artist => update({ ...action.slot, assignments: [...action.slot.assignments, artist] })} />}
      {action?.kind === 'remove' && (
        <Modal opened centered onClose={close} closeButtonProps={{ 'aria-label': t('auth.closeDialog') }}
          title={t(action.artistId ? 'events.schedules.actions.removeArtist' : 'events.schedules.deleteSlotTitle')}>
          <Stack>
            <Text fw={600}><SlotDescription slot={action.slot} /></Text>
            <Text size="sm">{action.slot.stage}</Text>
            <Text size="sm"><TimeRange slot={action.slot} /></Text>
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
