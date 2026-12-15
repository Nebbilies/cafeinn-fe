import { Button, Group, NumberInput, Select, Stack, Text, type ComboboxItem } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import type { useProgramAreas } from '../hooks/use-programs';

type Props = {
  directory: ReturnType<typeof useProgramAreas>;
  value: number | null;
  onChange: (value: number | null) => void;
  filter?: boolean;
  disabled?: boolean;
  error?: string;
};

export function ProgramAreaSelect({ directory, value, onChange, filter, disabled, error }: Props) {
  const { t } = useTranslation();
  const label = t('events.programs.fields.areaId');
  const field = {
    label: filter ? undefined : label,
    'aria-label': label,
    placeholder: filter ? t('events.programs.allAreas') : t('events.programs.chooseArea'),
    required: !filter,
    disabled,
  };

  if (directory.manual) {
    return (
      <NumberInput
        {...field}
        label={filter ? undefined : t('events.programs.areaNumber')}
        min={1}
        max={2_147_483_647}
        allowDecimal={false}
        value={value ?? ''}
        onChange={id => onChange(typeof id === 'number' ? id : null)}
        error={error}
      />
    );
  }

  const options: ComboboxItem[] = directory.areas.map(area => ({ value: String(area.id), label: area.name }));
  const unavailable = value !== null && !directory.name(value) && !directory.loading;
  if (value !== null && !directory.name(value)) {
    options.push({ value: String(value), label: t('events.programs.areaLabel', { id: value }), disabled: true });
  }
  const notice = directory.error ? t('events.programs.areaLoadFailed')
    : directory.paused ? t('events.programs.paused')
    : !directory.loading && !directory.areas.length ? t('events.programs.noAreas')
    : null;

  return (
    <Stack gap={4}>
      <Select
        {...field}
        searchable
        clearable={filter}
        allowDeselect={filter}
        data={options}
        value={value === null ? null : String(value)}
        onChange={id => onChange(id === null ? null : Number(id))}
        disabled={disabled || (!options.length && !value)}
        error={!filter && unavailable && !notice ? t('events.programs.errors.AREA_UNAVAILABLE') : error}
        nothingFoundMessage={t('events.programs.noAreas')}
      />
      {notice && (
        <Group gap="xs" role="status">
          <Text size="xs" c="dimmed">{notice}</Text>
          <Button size="compact-xs" variant="subtle" onClick={() => void directory.retry()}>
            {t('retry')}
          </Button>
        </Group>
      )}
    </Stack>
  );
}
