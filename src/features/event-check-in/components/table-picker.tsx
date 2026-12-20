import { useState } from 'react';
import { Select, Text, type ComboboxItem } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useAdmissionTables, type Reception } from '../hooks/use-admissions';
import { ReadState } from './reception-list';

export function TablePicker({ desk, value, onChange }: {
  desk: Reception; value: string | null; onChange: (id: string | null) => void;
}) {
  const { t } = useTranslation('admissions');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<ComboboxItem | null>(null);
  const result = useAdmissionTables(desk, 1, search.trim());
  const options = (result.data?.items ?? []).map(({ id, code }) => ({ value: String(id), label: code }));
  if (selected && !options.some((option) => option.value === selected.value)) options.unshift(selected);
  return <div><Select searchable clearable label={t('table')} value={value} onChange={(id, option) => {
    setSelected(id === null ? null : option);
    onChange(id);
  }}
    searchValue={search} onSearchChange={setSearch} maxLength={100}
    data={options} filter={({ options }) => options}
    nothingFoundMessage={result.isSuccess ? t('noTables') : undefined} />
    {(!selected || result.isError || result.isPaused) && <ReadState query={result} />}
    {(result.data?.pagination.totalPages ?? 0) > 1 && <Text size="sm">{t('narrowTables')}</Text>}
  </div>;
}
