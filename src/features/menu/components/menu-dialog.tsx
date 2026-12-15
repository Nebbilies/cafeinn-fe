'use client';

import { useState, type FormEvent } from 'react';
import { Alert, Button, Group, Modal, NumberInput, Select, Stack, Text, Textarea, TextInput } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { CafeImage } from '@/shared/ui/cafe-image';
import { ImagePicker, type ImageChange } from '@/shared/ui/image-picker';
import { getMenuRecord, listStatusHistory, MenuImageSaveError, type MenuItem, type MenuMode, type MenuMutation, type MenuRecord } from '../api/menu.api';

export type MenuDialogState =
  | { kind: 'create' }
  | { kind: 'detail' | 'edit' | 'delete'; record: MenuRecord };

type DialogProps = {
  mode: MenuMode;
  keys: readonly unknown[];
  dialog: MenuDialogState;
  categories: { value: string; label: string }[];
  pending: boolean;
  error?: string;
  onNameEdit?: () => void;
  onClose: () => void;
  onSubmit: (input: MenuMutation) => Promise<unknown>;
};

function RecordDetails({ mode, keys, id }: { mode: MenuMode; keys: readonly unknown[]; id: number }) {
  const { t, i18n } = useTranslation();
  const money = useFormatMoney();
  const [historyPage, setHistoryPage] = useState(1);
  const detail = useQuery({
    queryKey: [...keys, 'detail', mode, id],
    queryFn: ({ signal }) => getMenuRecord(mode, id, signal),
  });
  const history = useQuery({
    queryKey: [...keys, 'status-history', id, historyPage],
    queryFn: ({ signal }) => listStatusHistory(id, historyPage, signal),
    enabled: mode === 'items',
  });
  if (detail.isError) return <Alert color="error">{t('auth.errors.generic')}</Alert>;
  if (!detail.data) return <Text role="status">{t('auth.loading')}</Text>;
  const entry = detail.data;
  const date = new Intl.DateTimeFormat(i18n.language === 'en' ? 'en-US' : 'vi-VN', {
    dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh',
  });
  return (
    <Stack gap="sm">
      <Text fw={600}>{entry.name} ({entry.code})</Text>
      <Text style={{ overflowWrap: 'anywhere' }}>{entry.description || t('auth.notProvided')}</Text>
      {'itemCount' in entry ? (
        <Text>{t('menu.columns.itemCount')} {entry.itemCount}</Text>
      ) : (
        <>
          <Text>{entry.category.name} / {money(entry.unitPrice)} / {t('menu.status.' + entry.status)}</Text>
          {entry.imageUrl && <CafeImage src={entry.imageUrl} alt={entry.name} ratio="16 / 9" />}
          <Text component="h3" fw={600} mb={0}>{t('menu.history')}</Text>
          {history.isPending && <Text role="status">{t('auth.loading')}</Text>}
          {history.isError && <Alert color="error">{t('auth.errors.generic')}</Alert>}
          {history.data?.items.length === 0 && <Text c="dimmed">{t('menu.noHistory')}</Text>}
          {history.data && history.data.items.length > 0 && (
            <Stack component="ul" gap={6} m={0} ps="md">
              {history.data.items.map((event) => (
                <Text component="li" size="sm" key={event.id}>
                  {t('menu.historyEntry', {
                    before: t('menu.status.' + event.before),
                    after: t('menu.status.' + event.after),
                    actor: event.employeeName ?? t('auth.notProvided'),
                    time: date.format(new Date(event.createdAt)),
                  })}
                </Text>
              ))}
            </Stack>
          )}
          {history.data && history.data.pagination.totalPages > 1 && (
            <Group justify="flex-end">
              <Button variant="default" size="xs" disabled={historyPage === 1} onClick={() => setHistoryPage(historyPage - 1)}>{t('shared.pagination.previous')}</Button>
              <Button variant="default" size="xs" disabled={historyPage >= history.data.pagination.totalPages} onClick={() => setHistoryPage(historyPage + 1)}>{t('shared.pagination.next')}</Button>
            </Group>
          )}
        </>
      )}
    </Stack>
  );
}

export function MenuDialog({ mode, keys, dialog, categories, pending, error, onNameEdit, onClose, onSubmit }: DialogProps) {
  const { t } = useTranslation();
  const [saved, setSaved] = useState<MenuItem>();
  const [image, setImage] = useState<ImageChange>();
  const entry = saved ?? (dialog.kind === 'create' ? undefined : dialog.record);
  const item = entry && 'status' in entry ? entry : undefined;
  const [name, setName] = useState(entry?.name ?? '');
  const [description, setDescription] = useState(entry?.description ?? '');
  const [categoryId, setCategoryId] = useState(item ? String(item.categoryId) : null);
  const [price, setPrice] = useState<number | string>(item?.unitPrice ?? '');
  const itemFieldsValid = mode === 'categories' || (!!categoryId && typeof price === 'number' && Number.isInteger(price) && price >= 0 && price <= 4_294_967_295);
  const fields = {
    ...(name.trim() !== entry?.name && { name: name.trim() }),
    ...(description.trim() !== (entry?.description ?? '') && { description: description.trim() || null }),
    ...(mode === 'items' && Number(categoryId) !== item?.categoryId && { categoryId: Number(categoryId) }),
    ...(mode === 'items' && price !== item?.unitPrice && { unitPrice: Number(price) }),
  };
  const formValid = name.trim().length > 0 && itemFieldsValid && (Object.keys(fields).length > 0 || image !== undefined);
  const subject = t(mode === 'items' ? 'menu.item' : 'menu.categorySubject');

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!formValid) return;
    try {
      await onSubmit({ kind: 'save', mode, id: entry?.id, body: fields, image });
    } catch (error) {
      if (error instanceof MenuImageSaveError) setSaved(error.saved);
    }
  }

  return (
    <Modal
      opened centered
      onClose={onClose}
      title={t('menu.dialog.' + dialog.kind, { subject })}
      closeOnEscape={!pending}
      closeOnClickOutside={!pending}
      closeButtonProps={{ 'aria-label': t('auth.closeDialog'), disabled: pending }}
    >
      <Stack>
        {error && <Alert color="error" role="alert">{error}</Alert>}
        {dialog.kind === 'detail' && entry && <RecordDetails id={entry.id} mode={mode} keys={keys} />}
        {dialog.kind === 'delete' && entry && (
          <>
            <Text>{t('menu.confirmDelete', { name: entry.name })}</Text>
            <Group justify="flex-end">
              <Button variant="default" disabled={pending} onClick={onClose}>{t('menu.close')}</Button>
              <Button color="error" loading={pending} onClick={() => { void onSubmit({ kind: 'delete', mode, id: entry.id }).catch(() => {}); }}>{t('menu.delete')}</Button>
            </Group>
          </>
        )}
        {(dialog.kind === 'create' || dialog.kind === 'edit') && (
          <form onSubmit={save}>
            <Stack>
              {entry && <Text size="sm" c="dimmed">{t(mode === 'items' ? 'menu.columns.code' : 'menu.categoryCode')} {entry.code}</Text>}
              <TextInput
                data-autofocus
                label={t(mode === 'items' ? 'menu.columns.name' : 'menu.categoriesName')}
                value={name}
                onChange={(event) => {
                  setName(event.currentTarget.value);
                  onNameEdit?.();
                }}
                maxLength={100}
                required
              />
              {mode === 'items' && (
                <>
                  <Select searchable label={t('menu.category')} data={categories} value={categoryId} onChange={setCategoryId} allowDeselect={false} required />
                  <NumberInput label={t('menu.columns.price')} value={price} onChange={setPrice} min={0} max={4_294_967_295} allowNegative={false} allowDecimal={false} clampBehavior="none" hideControls required />
                  <ImagePicker current={item?.imageUrl} change={image} onChange={setImage} disabled={pending}
                    saving={pending && image instanceof File} />
                </>
              )}
              <Textarea label={t('menu.description')} value={description} onChange={(event) => setDescription(event.currentTarget.value)} maxLength={255} autosize minRows={2} />
              <Group justify="flex-end">
                <Button variant="default" disabled={pending} onClick={onClose}>{t('menu.close')}</Button>
                <Button type="submit" disabled={!formValid} loading={pending}>{t(saved && error ? 'images.retry' : 'menu.save')}</Button>
              </Group>
            </Stack>
          </form>
        )}
      </Stack>
    </Modal>
  );
}
