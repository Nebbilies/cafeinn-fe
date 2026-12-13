'use client';

import { useState, type FormEvent } from 'react';
import { Alert, Button, Group, Modal, NumberInput, Select, Stack, Text, TextInput } from '@mantine/core';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  areaFields, areaKind, getDirectoryRecord, operationalStatus, tableFields, type AreaRecord,
  type DirectoryMode, type DirectoryRecord, type saveDirectoryRecord,
} from '../api/tables.api';

export type DirectoryDialogState =
  | { kind: 'create' }
  | { kind: 'detail' | 'edit' | 'delete'; record: DirectoryRecord };

type DirectoryDialogProps = {
  mode: DirectoryMode;
  scope: readonly unknown[];
  dialog: DirectoryDialogState;
  areaOptions: Pick<UseQueryResult<AreaRecord[]>, 'data' | 'isPending' | 'isError' | 'isFetching' | 'refetch'>;
  error?: string;
  pending: boolean;
  onClose: () => void;
  onSubmit: (input: Parameters<typeof saveDirectoryRecord>[0] | { mode: DirectoryMode; deleteId: number }) => void;
};

function RecordDetail({ mode, scope, id }: Pick<DirectoryDialogProps, 'mode' | 'scope'> & { id: number }) {
  const { t } = useTranslation('tables');
  const detail = useQuery({
    queryKey: [...scope, mode, 'detail', id],
    queryFn: ({ signal }) => getDirectoryRecord(mode, id, signal),
    retry: false,
  });
  if (detail.isError) return <Alert color="error" role="alert">{t('errors.generic')} <Button size="compact-sm" variant="subtle" onClick={() => detail.refetch()}>{t('retry')}</Button></Alert>;
  if (!detail.data) return <Text role="status">{t('loading')}</Text>;
  const record = detail.data;
  const fields = 'code' in record ? [
    [t('code'), record.code], [t('area'), record.areaName], [t('seats'), record.seats],
    [t('occupancy'), t('occupancies.' + record.occupancy)],
  ] : [
    [t('name'), record.name], [t('areaKind'), t('kind.' + record.kind)], [t('tableCount'), record.tableCount],
  ];
  return (
    <Stack component="dl" gap="xs" m={0}>
      {[...fields, [t('operationalStatus'), t('status.' + record.status)]].map(([label, value]) => (
        <Group key={label} justify="space-between" gap="xs">
          <Text component="dt" c="dimmed">{label}</Text>
          <Text component="dd" m={0} style={{ overflowWrap: 'anywhere' }}>{value}</Text>
        </Group>
      ))}
    </Stack>
  );
}

export function DirectoryDialog({ mode, scope, dialog, areaOptions, error, pending, onClose, onSubmit }: DirectoryDialogProps) {
  const { t } = useTranslation('tables');
  const areas = areaOptions.data ?? [];
  const record = dialog.kind === 'create' ? undefined : dialog.record;
  const table = record && 'code' in record ? record : undefined;
  const area = record && 'kind' in record ? record : undefined;
  const [name, setName] = useState(table?.code ?? area?.name ?? '');
  const [status, setStatus] = useState(record?.status ?? 'ACTIVE');
  const [kind, setKind] = useState(area?.kind ?? 'REGULAR');
  const [areaId, setAreaId] = useState(table ? String(table.areaId) : null);
  const [seats, setSeats] = useState<number | string>(table?.seats ?? '');
  const areaChoices = areas.map((entry) => ({ label: entry.name, value: String(entry.id), disabled: entry.status !== 'ACTIVE' && String(entry.id) !== areaId }));
  if (table && !areaChoices.some((choice) => choice.value === String(table.areaId))) {
    areaChoices.push({ label: table.areaName, value: String(table.areaId), disabled: String(table.areaId) !== areaId });
  }
  const areaInput = areaFields.safeParse({ name, kind, status });
  const tableInput = tableFields.safeParse({ code: name, areaId: Number(areaId), seats, status });
  const areaChanges = areaInput.success ? {
    ...(areaInput.data.name !== area?.name && { name: areaInput.data.name }),
    ...(areaInput.data.kind !== area?.kind && { kind: areaInput.data.kind }),
    ...(areaInput.data.status !== area?.status && { status: areaInput.data.status }),
  } : undefined;
  const tableChanges = tableInput.success ? {
    ...(tableInput.data.code !== table?.code && { code: tableInput.data.code }),
    ...(tableInput.data.seats !== table?.seats && { seats: tableInput.data.seats }),
    ...(tableInput.data.areaId !== table?.areaId && { areaId: tableInput.data.areaId }),
    ...(tableInput.data.status !== table?.status && { status: tableInput.data.status }),
  } : undefined;
  const inactiveDestination = mode === 'tables' && areaId !== null &&
    (areas.find((entry) => String(entry.id) === areaId)?.status ?? (String(table?.areaId) === areaId ? table?.areaStatus : undefined)) !== 'ACTIVE';
  const canKeepArea = table && String(table.areaId) === areaId && (status !== 'ACTIVE' || status === table.status);
  const changes = mode === 'areas' ? areaChanges : tableChanges;
  const valid = changes && Object.keys(changes).length > 0 && (!inactiveDestination || canKeepArea);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid || pending) return;
    if (mode === 'areas' && areaChanges) {
      onSubmit({ mode, id: area?.id, body: areaChanges });
    }
    if (mode === 'tables' && tableChanges) {
      onSubmit({ mode, id: table?.id, body: tableChanges });
    }
  }

  return (
    <Modal opened centered onClose={onClose} title={t('dialog.' + dialog.kind, { subject: t(mode === 'areas' ? 'area' : 'table') })}
      closeOnClickOutside={!pending} closeOnEscape={!pending} closeButtonProps={{ 'aria-label': t('close'), disabled: pending }}>
      <Stack>
        {error && <Alert color="error" role="alert">{error}</Alert>}
        {dialog.kind === 'detail' && <RecordDetail mode={mode} scope={scope} id={dialog.record.id} />}
        {dialog.kind === 'delete' && (
          <>
            <Text>{t('confirmDelete', { name })}</Text>
            <Group justify="flex-end">
              <Button variant="default" disabled={pending} onClick={onClose}>{t('cancel')}</Button>
              <Button color="error" loading={pending} onClick={() => onSubmit({ mode, deleteId: dialog.record.id })}>{t('delete')}</Button>
            </Group>
          </>
        )}
        {(dialog.kind === 'create' || dialog.kind === 'edit') && (
          <form onSubmit={submit}>
            <Stack>
              <TextInput data-autofocus required label={t(mode === 'areas' ? 'name' : 'code')} maxLength={mode === 'areas' ? 100 : 10}
                value={name} onChange={(event) => setName(event.currentTarget.value)} />
              {mode === 'areas' ? (
                <Select required allowDeselect={false} label={t('areaKind')}
                  data={areaKind.options.map((value) => ({ value, label: t('kind.' + value) }))} value={kind}
                  onChange={(value) => { const parsed = areaKind.safeParse(value); if (parsed.success) setKind(parsed.data); }} />
              ) : (
                <>
                  <Select required searchable allowDeselect={false} label={t('area')} data={areaChoices} value={areaId} onChange={setAreaId}
                    disabled={areaChoices.length === 0} />
                  {areaOptions.isError ? (
                    <Alert color="error" role="alert">{t('errors.areaOptions')}{' '}
                      <Button size="compact-sm" variant="subtle" loading={areaOptions.isFetching} disabled={pending}
                        onClick={() => areaOptions.refetch()}>{t('retry')}</Button>
                    </Alert>
                  ) : areaOptions.isPending || areaOptions.isFetching ? (
                    <Text size="sm" role="status">{t(areaOptions.isPending ? 'loadingAreas' : 'refreshingAreas')}</Text>
                  ) : areas.length === 0 && (
                    <Text size="sm" role="status">{t('noAreas')}</Text>
                  )}
                  <NumberInput required label={t('seats')} value={seats} onChange={setSeats} min={1} max={255} allowNegative={false} allowDecimal={false} clampBehavior="none" />
                  {inactiveDestination && !canKeepArea && <Text size="sm" c="error">{t('errors.AREA_UNAVAILABLE')}</Text>}
                </>
              )}
              <Select required allowDeselect={false} label={t('operationalStatus')} value={status}
                data={operationalStatus.options.map((value) => ({ value, label: t('status.' + value) }))}
                onChange={(value) => { const parsed = operationalStatus.safeParse(value); if (parsed.success) setStatus(parsed.data); }} />
              <Group justify="flex-end">
                <Button variant="default" disabled={pending} onClick={onClose}>{t('cancel')}</Button>
                <Button type="submit" loading={pending} disabled={!valid}>{t('save')}</Button>
              </Group>
            </Stack>
          </form>
        )}
      </Stack>
    </Modal>
  );
}
