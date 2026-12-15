'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Chip,
  Divider,
  Group,
  Modal,
  Paper,
  ScrollArea,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Textarea,
} from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { ImagePicker, type ImageChange } from '@/shared/ui/image-picker';
import { isUncertainProgramWrite, programCoverPayload, programErrorKey } from '../api/programs.api';
import { ApiError } from '@/shared/api/api-error';
import { ProgramAreaSelect } from './program-area-select';
import { useCreateRecurringBatch, usePreviewRecurringBatch, useProgramAreas } from '../hooks/use-programs';
import {
  MAX_PROGRAM_DATE,
  MAX_SELECTED_DATES,
  MIN_PROGRAM_DATE,
  formatProgramCode,
  formatVietnamTime,
  recurringBatchFormSchema,
  toRecurringBatchInput,
  toVietnamDateAndTime,
  weekdays,
  type RecurringBatchCreated,
  type RecurringPreview,
  type Weekday,
} from '../schemas/program.schema';

type RecurringBatchModalProps = {
  opened: boolean;
  onClose: () => void;
  onCreated?: (result: RecurringBatchCreated) => void;
};

type FormFieldErrors = Record<string, string>;

function RecurringBatchBody({
  onClose,
  onCreated,
  onPendingChange,
}: {
  onClose: () => void;
  onCreated?: (result: RecurringBatchCreated) => void;
  onPendingChange?: (pending: boolean) => void;
}) {
  const { t } = useTranslation();
  const previewMutation = usePreviewRecurringBatch();
  const createMutation = useCreateRecurringBatch();
  const mountedRef = useRef(true);
  const previewRequestIdRef = useRef(0);

  const directory = useProgramAreas();
  const [areaId, setAreaId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [coverImage, setCoverImage] = useState<ImageChange>();
  const [fromDate, setFromDate] = useState(
    () => toVietnamDateAndTime(new Date().toISOString()).date,
  );
  const [toDate, setToDate] = useState(
    () => toVietnamDateAndTime(new Date(Date.now() + 28 * 86_400_000).toISOString()).date,
  );
  const [selectedWeekdays, setSelectedWeekdays] = useState<Weekday[]>(['FRI', 'SAT']);
  const [startTime, setStartTime] = useState('19:30');
  const [endTime, setEndTime] = useState('21:30');
  const [fieldErrors, setFieldErrors] = useState<FormFieldErrors>({});

  const [preview, setPreview] = useState<RecurringPreview | null>(null);
  const [previewInput, setPreviewInput] = useState<ReturnType<typeof toRecurringBatchInput> | null>(
    null,
  );
  const [selectedDates, setSelectedDates] = useState<string[]>([]);

  const pending = previewMutation.isPending || createMutation.isPending;
  const serverError = createMutation.error ?? previewMutation.error;
  const uncertain = isUncertainProgramWrite(createMutation.error);
  const canPreview = !uncertain && areaId !== null && directory.available(areaId);
  const canCreate = canPreview && selectedDates.length > 0 && selectedDates.length <= MAX_SELECTED_DATES;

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

  const invalidatePreview = () => {
    previewRequestIdRef.current += 1;
    if (!previewMutation.isIdle) previewMutation.reset();
    if (!uncertain && createMutation.isError) createMutation.reset();
    if (preview) {
      setPreview(null);
      setPreviewInput(null);
      setSelectedDates([]);
    }
  };

  const handlePreview = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending || !canPreview) return;

    const parsed = recurringBatchFormSchema.safeParse({
      areaId,
      name,
      description,
      coverImageUrl: '',
      fromDate,
      toDate,
      weekdays: selectedWeekdays,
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
    createMutation.reset();
    invalidatePreview();
    const requestId = ++previewRequestIdRef.current;
    const input = toRecurringBatchInput(parsed.data);
    try {
      const result = await previewMutation.mutateAsync(input);
      if (!mountedRef.current || previewRequestIdRef.current !== requestId) return;
      setPreview(result);
      setPreviewInput(input);
      const available = result.occurrences
        .filter(item => item.conflictProgramIds.length === 0)
        .map(item => item.date);
      setSelectedDates(available.length <= MAX_SELECTED_DATES ? available : []);
    } catch {
      // Error rendered inline.
    }
  };

  const handleCreate = async () => {
    if (pending || !previewInput || !canCreate) return;
    try {
      const result = await createMutation.mutateAsync(
        programCoverPayload({ input: previewInput, selectedDates }, coverImage),
      );
      if (!mountedRef.current) return;
      onCreated?.(result);
      onClose();
    } catch (error) {
      if (!mountedRef.current) return;
      if (isUncertainProgramWrite(error) || (error instanceof ApiError &&
          ['PREVIEW_STALE', 'AREA_NOT_FOUND', 'AREA_UNAVAILABLE'].includes(error.code))) {
        setPreview(null);
        setPreviewInput(null);
        setSelectedDates([]);
      }
    }
  };

  const creating = createMutation.isPending;
  const validDates =
    preview?.occurrences
      .filter((item) => item.conflictProgramIds.length === 0)
      .map((item) => item.date) ?? [];

  return (
    <form onSubmit={handlePreview} noValidate>
      <Stack gap="md">
        <Alert color="info" icon={<CafeIcon name="info" />}>
          {t('events.programs.recurringFreeNote')}
        </Alert>

        {serverError && (
          <Alert color="error" role="alert" icon={<CafeIcon name="info" />}>
            {uncertain ? t('events.programs.uncertainWrite')
              : t(programErrorKey(serverError), { defaultValue: t('auth.errors.generic') })}
          </Alert>
        )}

        <TextInput
          label={t('events.programs.fields.name')}
          placeholder={t('events.programs.placeholders.name')}
          required
          disabled={creating}
          maxLength={150}
          value={name}
          error={fieldErrors.name ? t(fieldErrors.name) : undefined}
          onChange={(e) => {
            setName(e.currentTarget.value);
            invalidatePreview();
          }}
          data-autofocus
        />

        <Textarea
          label={t('events.programs.fields.description')}
          placeholder={t('events.programs.placeholders.description')}
          required
          disabled={creating}
          minRows={2}
          autosize
          value={description}
          error={fieldErrors.description ? t(fieldErrors.description) : undefined}
          onChange={(e) => {
            setDescription(e.currentTarget.value);
            invalidatePreview();
          }}
        />

        <ProgramAreaSelect
          directory={directory}
          value={areaId}
          disabled={creating}
          error={fieldErrors.areaId ? t(fieldErrors.areaId) : undefined}
          onChange={value => {
            setAreaId(value);
            invalidatePreview();
          }}
        />
        <ImagePicker
          change={coverImage}
          ratio="16 / 9"
          disabled={pending}
          saving={creating && coverImage instanceof File}
          onChange={(value) => {
            setCoverImage(value);
            if (createMutation.isError && !uncertain) createMutation.reset();
          }}
        />

        <SimpleGrid cols={{ base: 1, xs: 2 }}>
          <TextInput
            type="date"
            min={MIN_PROGRAM_DATE}
            max={MAX_PROGRAM_DATE}
            label={t('events.programs.fields.fromDate')}
            required
            disabled={creating}
            value={fromDate}
            error={fieldErrors.fromDate ? t(fieldErrors.fromDate) : undefined}
            onChange={(e) => {
              setFromDate(e.currentTarget.value);
              invalidatePreview();
            }}
          />
          <TextInput
            type="date"
            min={MIN_PROGRAM_DATE}
            max={MAX_PROGRAM_DATE}
            label={t('events.programs.fields.toDate')}
            required
            disabled={creating}
            value={toDate}
            error={fieldErrors.toDate ? t(fieldErrors.toDate) : undefined}
            onChange={(e) => {
              setToDate(e.currentTarget.value);
              invalidatePreview();
            }}
          />
        </SimpleGrid>

        <SimpleGrid cols={{ base: 1, xs: 2 }}>
          <TextInput
            type="time"
            label={t('events.programs.fields.startTime')}
            required
            disabled={creating}
            value={startTime}
            error={fieldErrors.startTime ? t(fieldErrors.startTime) : undefined}
            onChange={(e) => {
              setStartTime(e.currentTarget.value);
              invalidatePreview();
            }}
          />
          <TextInput
            type="time"
            label={t('events.programs.fields.endTime')}
            required
            disabled={creating}
            value={endTime}
            error={fieldErrors.endTime ? t(fieldErrors.endTime) : undefined}
            onChange={(e) => {
              setEndTime(e.currentTarget.value);
              invalidatePreview();
            }}
          />
        </SimpleGrid>

        <Stack gap={6}>
          <Text size="sm" fw={500}>
            {t('events.programs.fields.weekdays')}
          </Text>
          <Chip.Group
            multiple
            value={selectedWeekdays}
            onChange={(next) => {
              setSelectedWeekdays(next.filter((d): d is Weekday => weekdays.includes(d as Weekday)));
              invalidatePreview();
            }}
          >
            <Group gap="xs">
              {weekdays.map((day) => (
                <Chip key={day} value={day} size="xs" variant="light" disabled={creating}>
                  {t(`events.programs.weekdays.${day}`)}
                </Chip>
              ))}
            </Group>
          </Chip.Group>
          {fieldErrors.weekdays && (
            <Text size="xs" c="error">
              {t(fieldErrors.weekdays)}
            </Text>
          )}
        </Stack>

        <Group justify="flex-end" gap="sm">
          <Button
            type="submit"
            variant="light"
            size="sm"
            loading={previewMutation.isPending}
            disabled={creating || !canPreview}
          >
            {t('events.programs.previewAction')}
          </Button>
        </Group>

        {preview && (
          <>
            <Divider />
            <Group justify="space-between" align="center" wrap="wrap">
              <Stack gap={6} role="status">
                <Text size="sm" c="dimmed">
                  {t('events.programs.previewDays', { count: preview.candidateCount })}
                </Text>
                <Group gap="xs" wrap="wrap">
                  <Badge color={preview.validCount > 0 ? 'success' : 'gray'} variant="light" tt="none">
                    {t('events.programs.previewAvailable', { count: preview.validCount })}
                  </Badge>
                  <Badge color={preview.candidateCount > preview.validCount ? 'error' : 'gray'} variant="light" tt="none">
                    {t('events.programs.previewConflicts', { count: preview.candidateCount - preview.validCount })}
                  </Badge>
                  <Text size="sm" fw={600}>
                    {t('events.programs.previewSelected', { count: selectedDates.length })}
                  </Text>
                </Group>
              </Stack>
              {validDates.length > 0 && validDates.length <= MAX_SELECTED_DATES && (
                <Button
                  variant="subtle"
                  size="xs"
                  disabled={creating}
                  onClick={() => setSelectedDates(validDates)}
                >
                  {t('events.programs.selectAllValid')}
                </Button>
              )}
            </Group>

            {validDates.length > MAX_SELECTED_DATES && (
              <Alert color="info">{t('events.programs.selectLimit', { max: MAX_SELECTED_DATES })}</Alert>
            )}
            {preview.occurrences.length === 0 ? (
              <Text size="sm" c="dimmed">
                {t('events.programs.noValidOccurrences')}
              </Text>
            ) : (
              <ScrollArea.Autosize mah={220}>
                <Stack gap="xs">
                  {preview.occurrences.map((item) => {
                    const hasConflict = item.conflictProgramIds.length > 0;
                    const checked = selectedDates.includes(item.date);
                    return (
                      <Paper key={item.date} withBorder p="xs" radius="sm">
                        <Group justify="space-between" gap="xs">
                          <Checkbox
                            checked={checked}
                            disabled={hasConflict || creating || (!checked && selectedDates.length >= MAX_SELECTED_DATES)}
                            label={
                              <Stack component="span" gap={2}>
                                <Text component="span" size="sm" fw={500}>
                                  <time dateTime={item.date}>{item.date.split('-').reverse().join('/')}</time>
                                </Text>
                                <Text component="span" size="xs" c="dimmed">
                                  {formatVietnamTime(item.startsAt)}–{formatVietnamTime(item.endsAt)}
                                </Text>
                              </Stack>
                            }
                            onChange={(event) => {
                              const isChecked = event.currentTarget.checked;
                              setSelectedDates((current) =>
                                isChecked
                                  ? [...current, item.date]
                                  : current.filter((d) => d !== item.date),
                              );
                            }}
                          />
                          {hasConflict ? (
                            <Badge color="error" variant="light" size="sm" tt="none">
                              {t('events.programs.conflictBadge', {
                                ids: item.conflictProgramIds.map(formatProgramCode).join(', '),
                              })}
                            </Badge>
                          ) : (
                            <Badge color="success" variant="light" size="sm" tt="none">
                              {t('events.programs.availableBadge')}
                            </Badge>
                          )}
                        </Group>
                      </Paper>
                    );
                  })}
                </Stack>
              </ScrollArea.Autosize>
            )}
          </>
        )}

        <Group justify="flex-end" gap="sm" mt="xs">
          <Button variant="default" size="sm" onClick={onClose} disabled={pending}>
            {t('foundations.cancel')}
          </Button>
          {preview && (
            <Button
              size="sm"
              loading={createMutation.isPending}
              disabled={pending || !canCreate}
              onClick={handleCreate}
            >
              {t('events.programs.createBatchAction', { count: selectedDates.length })}
            </Button>
          )}
        </Group>
      </Stack>
    </form>
  );
}

/**
 * Modal for previewing and creating recurring draft programs in batch (BL-048 / BL-066).
 */
export function RecurringBatchModal({ opened, onClose, onCreated }: RecurringBatchModalProps) {
  const { t } = useTranslation();
  const [pending, setPending] = useState(false);

  return (
    <Modal
      opened={opened}
      onClose={() => {
        if (!pending) onClose();
      }}
      closeOnClickOutside={!pending}
      closeOnEscape={!pending}
      size={660}
      centered
      title={t('events.programs.createRecurring')}
      closeButtonProps={{ 'aria-label': t('auth.closeDialog'), disabled: pending }}
    >
      {opened && (
        <RecurringBatchBody
          key="recurring-batch"
          onClose={onClose}
          onCreated={onCreated}
          onPendingChange={setPending}
        />
      )}
    </Modal>
  );
}
