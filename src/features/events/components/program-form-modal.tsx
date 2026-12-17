'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Divider,
  Group,
  Modal,
  NumberInput,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Textarea,
} from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { ImagePicker, type ImageChange } from '@/shared/ui/image-picker';
import { programCoverPayload, programErrorKey } from '../api/programs.api';
import { ProgramAreaSelect } from './program-area-select';
import { ProgramWriteError, programWriteBlock } from './program-write-error';
import { useCreateProgram, useProgramAreas, useProgramDetail, useUpdateProgram } from '../hooks/use-programs';
import {
  MIN_PROGRAM_DATE,
  MAX_PROGRAM_DATE,
  canEditOrDeleteDraft,
  DEFAULT_HOLD_MINUTES,
  buildProgramPatchPayload,
  formatProgramCode,
  programToRecurringFormValues,
  programToSpecialFormValues,
  recurringProgramEditSchema,
  specialProgramFormSchema,
  toCreateSpecialProgramPayload,
  toEditableSnapshotFromRecurring,
  toEditableSnapshotFromSpecial,
  toVietnamDateAndTime,
  type EditableProgramSnapshot,
  type Program,
} from '../schemas/program.schema';

type ProgramFormModalProps = {
  onMissing: () => void;
  opened: boolean;
  program?: Program | null;
  onClose: () => void;
  onSaved?: (program: Program) => void;
};

type FormFieldErrors = Record<string, string>;

function defaultDateToday(): string {
  return toVietnamDateAndTime(new Date().toISOString()).date;
}

type SnapshotEdit = {
  image: ImageChange;
  savedCoverUrl: string | null;
  musicCutoff: string | null;
  onApply: (snapshot: EditableProgramSnapshot, cutoff: string | null, image: ImageChange) => void;
};

export function ProgramFormBody({
  program,
  onClose,
  onSaved,
  onPendingChange,
  canSubmit = true,
  onReload,
  schedule,
}: {
  schedule?: SnapshotEdit;
  program?: Program | null;
  canSubmit?: boolean;
  onReload?: () => void;
  onClose: () => void;
  onSaved?: (program: Program) => void;
  onPendingChange?: (pending: boolean) => void;
}) {
  const { t } = useTranslation();
  const directory = useProgramAreas();
  const createMutation = useCreateProgram();
  const updateMutation = useUpdateProgram();
  const mountedRef = useRef(true);

  const isEdit = Boolean(program);
  const isSpecial = !program || program.kind === 'SPECIAL';

  const initialSpecial = program && program.kind === 'SPECIAL' ? programToSpecialFormValues(program) : null;
  const initialRecurring = program && program.kind === 'RECURRING' ? programToRecurringFormValues(program) : null;
  const today = defaultDateToday();

  const [areaId, setAreaId] = useState<number | null>(program?.areaId ?? null);
  const [name, setName] = useState(initialSpecial?.name ?? initialRecurring?.name ?? '');
  const [description, setDescription] = useState(
    initialSpecial?.description ?? initialRecurring?.description ?? '',
  );
  const currentCoverUrl = schedule ? schedule.savedCoverUrl : program?.coverImageUrl ?? null;
  const [coverImage, setCoverImage] = useState<ImageChange>(schedule?.image);
  const [cutoff, setCutoff] = useState(schedule?.musicCutoff ?? '');
  const coverImageUrl = coverImage === undefined ? currentCoverUrl ?? '' : '';
  const [eventDate, setEventDate] = useState(
    initialSpecial?.eventDate ?? initialRecurring?.eventDate ?? today,
  );
  const [startTime, setStartTime] = useState(
    initialSpecial?.startTime ?? initialRecurring?.startTime ?? '19:30',
  );
  const [endTime, setEndTime] = useState(
    initialSpecial?.endTime ?? initialRecurring?.endTime ?? '21:30',
  );

  const [capacityLimit, setCapacityLimit] = useState<number>(initialSpecial?.capacityLimit ?? 40);
  const [surchargePerPerson, setSurchargePerPerson] = useState<number>(
    initialSpecial?.surchargePerPerson ?? 50000,
  );
  const [registrationDeadlineDate, setRegistrationDeadlineDate] = useState(
    initialSpecial?.registrationDeadlineDate ?? today,
  );
  const [registrationDeadlineTime, setRegistrationDeadlineTime] = useState(
    initialSpecial?.registrationDeadlineTime ?? '18:00',
  );
  const [cancellationDeadlineDate, setCancellationDeadlineDate] = useState(
    initialSpecial?.cancellationDeadlineDate ?? today,
  );
  const [cancellationDeadlineTime, setCancellationDeadlineTime] = useState(
    initialSpecial?.cancellationDeadlineTime ?? '17:00',
  );
  const [holdMinutes, setHoldMinutes] = useState<number>(
    initialSpecial?.holdMinutes ?? DEFAULT_HOLD_MINUTES,
  );

  const [baseline] = useState<EditableProgramSnapshot | null>(() => program ? {
    areaId: program.areaId,
    name: program.name,
    description: program.description ?? '',
    coverImageUrl: program.coverImageUrl,
    startsAt: program.startsAt,
    endsAt: program.endsAt,
    specialEvent: program.specialEvent ?? undefined,
  } : null);
  const [editRevision] = useState<number | null>(() => program?.revision ?? null);
  const [fieldErrors, setFieldErrors] = useState<FormFieldErrors>({});

  const pending = createMutation.isPending || updateMutation.isPending;
  const serverError = isEdit ? updateMutation.error : createMutation.error;
  const block = schedule ? null : programWriteBlock(serverError, program, editRevision);
  const disabled = !canSubmit || !!block || areaId === null || !directory.available(areaId);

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

  function applySchedule(next: EditableProgramSnapshot) {
    if (!schedule || !baseline || editRevision === null) return;
    const patch = buildProgramPatchPayload(baseline, next, editRevision);
    // Keep untouched timestamps exactly as received, including fractional seconds.
    schedule.onApply({
      ...next,
      coverImageUrl: coverImage instanceof File ? null : next.coverImageUrl,
      startsAt: patch?.startsAt ?? baseline.startsAt, endsAt: patch?.endsAt ?? baseline.endsAt,
      specialEvent: patch?.specialEvent ?? baseline.specialEvent ?? next.specialEvent,
    }, cutoff || null, coverImage);
    onClose();
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending || disabled) return;

    if (isSpecial) {
      const parsed = specialProgramFormSchema.safeParse({
        areaId,
        name,
        description,
        coverImageUrl,
        eventDate,
        startTime,
        endTime,
        capacityLimit,
        surchargePerPerson,
        registrationDeadlineDate,
        registrationDeadlineTime,
        cancellationDeadlineDate,
        cancellationDeadlineTime,
        holdMinutes,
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

      setFieldErrors({});
      if (schedule) return applySchedule(toEditableSnapshotFromSpecial(parsed.data));
      try {
        if (program && baseline && editRevision !== null) {
          const nextSnapshot = toEditableSnapshotFromSpecial(parsed.data);
          const patch = buildProgramPatchPayload(baseline, nextSnapshot, editRevision);
          if (!patch && !coverImage) {
            onClose();
            return;
          }
          const saved = await updateMutation.mutateAsync({
            id: program.id,
            body: programCoverPayload(patch ?? { revision: editRevision }, coverImage),
          });
          if (!mountedRef.current) return;
          onSaved?.(saved);
          onClose();
          return;
        }

        const saved = await createMutation.mutateAsync(
          programCoverPayload(toCreateSpecialProgramPayload(parsed.data), coverImage),
        );
        if (!mountedRef.current) return;
        onSaved?.(saved);
        onClose();
      } catch {
        // Mutation error state is rendered inline.
      }
      return;
    }

    const parsed = recurringProgramEditSchema.safeParse({
      areaId,
      name,
      description,
      coverImageUrl,
      eventDate,
      startTime,
      endTime,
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

    setFieldErrors({});
    if (schedule) return applySchedule(toEditableSnapshotFromRecurring(parsed.data));
    if (!program || !baseline || editRevision === null) return;
    try {
      const nextSnapshot = toEditableSnapshotFromRecurring(parsed.data);
      const patch = buildProgramPatchPayload(baseline, nextSnapshot, editRevision);
      if (!patch && !coverImage) {
        onClose();
        return;
      }
      const saved = await updateMutation.mutateAsync({
        id: program.id,
        body: programCoverPayload(patch ?? { revision: editRevision }, coverImage),
      });
      if (!mountedRef.current) return;
      onSaved?.(saved);
      onClose();
    } catch {
      // Mutation error state is rendered inline.
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate>
      <Stack gap="md">
        {!pending && (
          <ProgramWriteError error={serverError} block={block} programId={program?.id} onReload={onReload} />
        )}

        {program && (
          <Group gap="xs">
            <Text size="sm" c="dimmed">
              {t('events.programs.fields.code')}: <strong>{formatProgramCode(program.id)}</strong>
            </Text>
            <Badge variant="light" size="sm" tt="none">
              {t(`events.programs.kinds.${program.kind}`)}
            </Badge>
          </Group>
        )}

        {!isSpecial && (
          <Alert color="info" icon={<CafeIcon name="info" />}>
            {t('events.programs.recurringFreeNote')}
          </Alert>
        )}

        <TextInput
          label={t('events.programs.fields.name')}
          placeholder={t('events.programs.placeholders.name')}
          required
          maxLength={150}
          value={name}
          error={fieldErrors.name ? t(fieldErrors.name) : undefined}
          onChange={(e) => setName(e.currentTarget.value)}
          data-autofocus
        />

        <Textarea
          label={t('events.programs.fields.description')}
          placeholder={t('events.programs.placeholders.description')}
          required
          minRows={2}
          autosize
          value={description}
          error={fieldErrors.description ? t(fieldErrors.description) : undefined}
          onChange={(e) => setDescription(e.currentTarget.value)}
        />

        <ProgramAreaSelect
          directory={directory}
          value={areaId}
          disabled={pending}
          error={fieldErrors.areaId ? t(fieldErrors.areaId) : undefined}
          onChange={setAreaId}
        />
        <ImagePicker
          current={currentCoverUrl}
          change={coverImage}
          disabled={pending}
          saving={pending && coverImage instanceof File}
          ratio="16 / 9"
          onChange={setCoverImage}
        />

        <SimpleGrid cols={{ base: 1, xs: 3 }}>
          <TextInput
            type="date"
            min={MIN_PROGRAM_DATE}
            max={MAX_PROGRAM_DATE}
            label={t('events.programs.fields.eventDate')}
            required
            value={eventDate}
            error={fieldErrors.eventDate ? t(fieldErrors.eventDate) : undefined}
            onChange={(e) => setEventDate(e.currentTarget.value)}
          />
          <TextInput
            type="time"
            step={startTime.length > 5 ? 0.001 : 60}
            label={t('events.programs.fields.startTime')}
            required
            value={startTime}
            error={fieldErrors.startTime ? t(fieldErrors.startTime) : undefined}
            onChange={(e) => setStartTime(e.currentTarget.value)}
          />
          <TextInput
            type="time"
            step={endTime.length > 5 ? 0.001 : 60}
            label={t('events.programs.fields.endTime')}
            required
            value={endTime}
            error={fieldErrors.endTime ? t(fieldErrors.endTime) : undefined}
            onChange={(e) => setEndTime(e.currentTarget.value)}
          />
        </SimpleGrid>

        {schedule && (
          <TextInput type="time" label={t('events.schedules.cutoff')} description={t('events.schedules.cutoffNote')}
            value={cutoff} onChange={event => setCutoff(event.currentTarget.value)} />
        )}

        {isSpecial && (
          <>
            <Divider />
            <Alert color="info" icon={<CafeIcon name="info" />}>
              {t('events.programs.specialIndependentCapacityNote')}
            </Alert>

            <SimpleGrid cols={{ base: 1, xs: 3 }}>
              <NumberInput
                label={t('events.programs.fields.capacityLimit')}
                required
                min={1}
                max={65535}
                allowDecimal={false}
                value={capacityLimit}
                error={fieldErrors.capacityLimit ? t(fieldErrors.capacityLimit) : undefined}
                onChange={(value) => {
                  if (typeof value === 'number') setCapacityLimit(value);
                }}
              />

              <NumberInput
                label={t('events.programs.fields.surchargePerPerson')}
                required
                min={0}
                allowDecimal={false}
                thousandSeparator="."
                decimalSeparator=","
                value={surchargePerPerson}
                error={fieldErrors.surchargePerPerson ? t(fieldErrors.surchargePerPerson) : undefined}
                onChange={(value) => {
                  if (typeof value === 'number') setSurchargePerPerson(value);
                }}
              />

              <NumberInput
                label={t('events.programs.fields.holdMinutes')}
                required
                min={1}
                max={65535}
                allowDecimal={false}
                value={holdMinutes}
                error={fieldErrors.holdMinutes ? t(fieldErrors.holdMinutes) : undefined}
                onChange={(value) => {
                  if (typeof value === 'number') setHoldMinutes(value);
                }}
              />
            </SimpleGrid>

            <SimpleGrid cols={{ base: 1, xs: 2 }}>
              <TextInput
                type="date"
                min={MIN_PROGRAM_DATE}
                max={MAX_PROGRAM_DATE}
                label={t('events.programs.fields.registrationDeadline')}
                required
                value={registrationDeadlineDate}
                error={
                  fieldErrors.registrationDeadlineDate
                    ? t(fieldErrors.registrationDeadlineDate)
                    : undefined
                }
                onChange={(e) => setRegistrationDeadlineDate(e.currentTarget.value)}
              />
              <TextInput
                type="time"
                step={registrationDeadlineTime.length > 5 ? 0.001 : 60}
                label={t('events.programs.fields.registrationDeadlineTime')}
                required
                value={registrationDeadlineTime}
                error={
                  fieldErrors.registrationDeadlineTime
                    ? t(fieldErrors.registrationDeadlineTime)
                    : undefined
                }
                onChange={(e) => setRegistrationDeadlineTime(e.currentTarget.value)}
              />
            </SimpleGrid>

            <SimpleGrid cols={{ base: 1, xs: 2 }}>
              <TextInput
                type="date"
                min={MIN_PROGRAM_DATE}
                max={MAX_PROGRAM_DATE}
                label={t('events.programs.fields.cancellationDeadline')}
                required
                value={cancellationDeadlineDate}
                error={
                  fieldErrors.cancellationDeadlineDate
                    ? t(fieldErrors.cancellationDeadlineDate)
                    : undefined
                }
                onChange={(e) => setCancellationDeadlineDate(e.currentTarget.value)}
              />
              <TextInput
                type="time"
                step={cancellationDeadlineTime.length > 5 ? 0.001 : 60}
                label={t('events.programs.fields.cancellationDeadlineTime')}
                required
                value={cancellationDeadlineTime}
                error={
                  fieldErrors.cancellationDeadlineTime
                    ? t(fieldErrors.cancellationDeadlineTime)
                    : undefined
                }
                onChange={(e) => setCancellationDeadlineTime(e.currentTarget.value)}
              />
            </SimpleGrid>
          </>
        )}

        <Group justify="flex-end" gap="sm" mt="xs">
          <Button variant="default" size="sm" onClick={onClose} disabled={pending}>
            {t('foundations.cancel')}
          </Button>
          <Button type="submit" size="sm" loading={pending} disabled={disabled}>
            {t(schedule ? 'events.schedules.apply' : 'auth.save')}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

function ProgramEditFormLoader({
  programId,
  onMissing,
  onClose,
  onSaved,
  onPendingChange,
}: {
  programId: number;
  onMissing: () => void;
  onClose: () => void;
  onSaved?: (program: Program) => void;
  onPendingChange?: (pending: boolean) => void;
}) {
  const { t } = useTranslation();
  const detail = useProgramDetail(programId, onMissing);
  const [initialSettled, setInitialSettled] = useState(false);
  const [formVersion, setFormVersion] = useState(0);
  const ready = detail.isSuccess && detail.fetchStatus === 'idle';

  if (!initialSettled && ready && canEditOrDeleteDraft(detail.data)) {
    setInitialSettled(true);
  }

  if (!initialSettled && !detail.error && !ready) {
    return (
      <Text role="status" size="sm" c="dimmed" py="md">
        {t(detail.isPaused ? 'events.programs.paused' : 'auth.loading')}
      </Text>
    );
  }

  if (!detail.data || (!initialSettled && detail.error)) {
    return (
      <Stack gap="md">
        <Alert color="error" role="alert" icon={<CafeIcon name="info" />}>
          {t(programErrorKey(detail.error), { defaultValue: t('auth.errors.generic') })}
        </Alert>
        <Group justify="flex-end" gap="sm">
          <Button
            variant="default"
            size="sm"
            loading={detail.isFetching}
            onClick={() => {
              void detail.refetch();
            }}
          >
            {t('retry')}
          </Button>
          <Button variant="default" size="sm" onClick={onClose}>
            {t('foundations.cancel')}
          </Button>
        </Group>
      </Stack>
    );
  }

  if (!initialSettled && !canEditOrDeleteDraft(detail.data)) {
    return (
      <ProgramWriteError
        block="errors.PROGRAM_CHANGE_REQUIRES_COORDINATION"
        error={null}
        programId={programId}
      />
    );
  }

  return (
    <Stack gap="md">
      {detail.isPaused && <Text role="status">{t('events.programs.paused')}</Text>}
      {detail.error && (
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
      <ProgramFormBody
        key={`edit-${detail.data.id}-${formVersion}`}
        canSubmit={ready}
        onReload={async () => {
          const result = await detail.refetch();
          if (result.isSuccess && result.fetchStatus === 'idle') setFormVersion(value => value + 1);
        }}
        program={detail.data}
        onClose={onClose}
        onSaved={onSaved}
        onPendingChange={onPendingChange}
      />
    </Stack>
  );
}

/**
 * Modal form for creating a special draft program or editing an unused draft program (SK02).
 */
export function ProgramFormModal({ opened, program, onClose, onSaved, onMissing }: ProgramFormModalProps) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);

  return (
    <Modal
      opened={opened}
      onClose={() => {
        if (!saving) onClose();
      }}
      closeOnClickOutside={!saving}
      closeOnEscape={!saving}
      size={640}
      centered
      title={t(program ? 'events.programs.editTitle' : 'events.programs.createSpecial')}
      closeButtonProps={{ 'aria-label': t('auth.closeDialog'), disabled: saving }}
    >
      {opened &&
        (program ? (
          <ProgramEditFormLoader
            key={`loader-${program.id}`}
            programId={program.id}
            onMissing={onMissing}
            onClose={onClose}
            onSaved={onSaved}
            onPendingChange={setSaving}
          />
        ) : (
          <ProgramFormBody
            key="create-special"
            program={null}
            onClose={onClose}
            onSaved={onSaved}
            onPendingChange={setSaving}
          />
        ))}
    </Modal>
  );
}
