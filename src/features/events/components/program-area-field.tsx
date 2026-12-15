'use client';

import { Button, Group, Select, Stack, Text, TextInput, type ComboboxItem } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import type { useProgramArea } from '../hooks/use-programs';

type ProgramAreaFieldProps = {
  selection: ReturnType<typeof useProgramArea>;
  disabled?: boolean;
  error?: string;
  onChange?: () => void;
};

export function ProgramAreaField({ selection, disabled, error, onChange }: ProgramAreaFieldProps) {
  const { t } = useTranslation();
  const { areaId, areas, savedArea, list, setAreaId } = selection;
  const options: ComboboxItem[] = areas.map(({ id, name }) => ({ value: String(id), label: name }));
  const selected = areaId === null ? null : String(areaId);
  if (selected && !options.some(({ value }) => value === selected)) {
    const label = savedArea && 'kind' in savedArea ? savedArea.name : t('events.programs.areaOptions.saved');
    options.unshift({ value: selected, label, disabled: true });
  }
  const fieldProps = {
    label: t('events.programs.fields.area'),
    required: true,
    disabled,
    error: areaId === null ? error : undefined,
  };
  const canChoose = options.length > 1 || (options.length === 1 && selected === null);

  return (
    <Stack gap={4} maw={300}>
      {canChoose ? (
        <Select
          {...fieldProps}
          placeholder={t('events.programs.areaOptions.choose')}
          allowDeselect={false}
          value={selected}
          data={options}
          onChange={(value) => {
            if (value === null) return;
            setAreaId(Number(value));
            onChange?.();
          }}
          comboboxProps={{ withinPortal: false }}
        />
      ) : (
        <TextInput {...fieldProps} value={options[0]?.label ?? ''} readOnly />
      )}
      {list.isError ? (
        <Group gap="xs">
          <Text size="xs" role="alert" c="error">{t('events.programs.areaOptions.error')}</Text>
          <Button variant="subtle" size="compact-xs" disabled={disabled} loading={list.isFetching}
            onClick={() => void list.refetch()}>{t('retry')}</Button>
        </Group>
      ) : list.isPending ? (
        <Text size="xs" role="status" c="dimmed">{t('events.programs.areaOptions.loading')}</Text>
      ) : areas.length === 0 && (
        <Text size="xs" role="status" c="dimmed">{t('events.programs.areaOptions.empty')}</Text>
      )}
    </Stack>
  );
}
