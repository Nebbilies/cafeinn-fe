'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { Alert, Button, Group, Menu, Paper, Popover, Select, Table, Text, TextInput } from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { errorKey, sessionQuery } from '@/features/auth/api/auth.api';
import { PortalPageHeader } from '@/features/portal/components/portal-page-header';
import { PortalIcon } from '@/features/portal/components/portal-icon';
import { ApiError } from '@/shared/api/api-error';
import { imageErrorKey } from '@/shared/api/image-errors';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { FeedbackToast, type FeedbackMessage } from '@/shared/ui/feedback-toast';
import { ListPagination } from '@/shared/ui/list-pagination';
import tableStyles from '@/shared/ui/data-table.module.css';
import { listCategoryOptions, listMenu, MenuImageSaveError, menuStatuses, mutateMenu, type MenuMode, type MenuSort, type MenuStatus } from '../api/menu.api';
import { publicMenuKey } from '../api/public-menu.api';
import { MenuDialog, type MenuDialogState } from './menu-dialog';
import classes from './menu.module.css';

const pageSizes = [10, 25, 50] as const;
const sorts = ['name.asc', 'name.desc', 'id.asc'] as const;
const filterComboboxProps = { withinPortal: false };
const localErrors = new Set(['DUPLICATE_IDENTIFIER', 'MENU_CATEGORY_IN_USE', 'MENU_CATEGORY_NOT_FOUND', 'MENU_ITEM_IN_USE', 'MENU_ITEM_NOT_FOUND']);

export function MenuWorkspace({ mode }: { mode: MenuMode }) {
  const { t } = useTranslation();
  const session = useQuery(sessionQuery);
  if (!session.data) return <Text role="status">{t('auth.loading')}</Text>;
  const { id, permissions } = session.data;
  const manage = permissions.includes('menu.manage');
  if (!manage && (mode === 'categories' || !permissions.includes('menu.status'))) {
    return <Alert m="lg" color="error" role="alert">{t('auth.errors.FORBIDDEN')}</Alert>;
  }
  return <MenuDirectory key={id + ':' + manage} mode={mode} staffId={id} manage={manage} />;
}

function MenuDirectory({ mode, staffId, manage }: { mode: MenuMode; staffId: number; manage: boolean }) {
  const { t } = useTranslation();
  const money = useFormatMoney();
  const client = useQueryClient();
  const [query, setQuery] = useState<{ page: number; pageSize: (typeof pageSizes)[number]; search: string; sort: MenuSort }>({
    page: 1, pageSize: 10, search: '', sort: 'name.asc',
  });
  const [status, setStatus] = useState<MenuStatus>();
  const [category, setCategory] = useState<string>();
  const [hasItems, setHasItems] = useState<string>();
  const [dialog, setDialog] = useState<MenuDialogState>();
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null);
  const clearFeedback = useCallback(() => setFeedback(null), []);
  const itemsMode = mode === 'items';
  const keys = ['private', 'menu', staffId, manage ? 'manage' : 'status'] as const;
  const params = { ...query, search: query.search.trim(), ...(itemsMode ? { status, categoryId: category } : { hasItems }) };
  const { data: result, isPending, isFetching, isSuccess, isFetchedAfterMount, fetchStatus, error, refetch } = useQuery({
    queryKey: [...keys, mode, 'list', params],
    queryFn: ({ signal }) => listMenu(mode, params, signal),
    retry: false,
  });
  const options = useQuery({
    queryKey: [...keys, 'category-options'],
    queryFn: ({ signal }) => listCategoryOptions(signal),
    enabled: itemsMode,
    retry: false,
  });
  const categoryChoices = (options.data ?? []).map((entry) => ({ label: entry.name, value: String(entry.id) }));
  const mutation = useMutation({
    mutationFn: mutateMenu,
    onSuccess: async () => {
      await Promise.all([client.invalidateQueries({ queryKey: keys }), client.invalidateQueries({ queryKey: publicMenuKey })]);
      setDialog(undefined);
      setFeedback({ id: Date.now(), text: t('menu.saved') });
    },
    onError: async (failure) => {
      if (failure instanceof MenuImageSaveError) {
        await Promise.all([client.invalidateQueries({ queryKey: keys }), client.invalidateQueries({ queryKey: publicMenuKey })]);
        failure = failure.cause instanceof Error ? failure.cause : failure;
      }
      if (!(failure instanceof ApiError)) return;
      if (failure.status === 401 || failure.status === 403) {
        await client.invalidateQueries({ queryKey: sessionQuery.queryKey });
      }
      if ([403, 404, 409].includes(failure.status)) {
        await client.invalidateQueries({ queryKey: keys });
      }
    },
  });

  const lastPage = Math.max(1, result?.pagination.totalPages ?? query.page);
  const pageOutsideResult = query.page > lastPage;
  if (pageOutsideResult && isSuccess && isFetchedAfterMount && fetchStatus === 'idle') {
    setQuery({ ...query, page: lastPage });
  }
  const data = pageOutsideResult ? undefined : result;
  const pageCount = data ? lastPage : query.page;
  const rows = data?.items ?? [];
  const total = data?.pagination.totalItems ?? 0;
  const offset = (query.page - 1) * query.pageSize;
  const start = total === 0 ? 0 : offset + 1;
  const title = t(itemsMode ? 'menu.itemsTitle' : 'menu.categoriesTitle');
  const filtersActive = itemsMode ? Boolean(category || status) : hasItems !== undefined;
  const clearFilters = () => {
    setStatus(undefined);
    setCategory(undefined);
    setHasItems(undefined);
    setQuery({ ...query, page: 1 });
  };
  const changePage = (page: number) => setQuery({ ...query, page });
  const startDialog = (next: MenuDialogState) => {
    mutation.reset();
    setDialog(next);
  };
  const underlyingError = mutation.error instanceof MenuImageSaveError ? mutation.error.cause : mutation.error;
  const mutationError = underlyingError instanceof ApiError && localErrors.has(underlyingError.code)
    ? t('menu.errors.' + underlyingError.code)
    : mutation.error ? t(imageErrorKey(underlyingError) ?? errorKey(underlyingError), { defaultValue: t('auth.errors.generic') }) : undefined;
  const resetDuplicateName = mutation.error instanceof ApiError && mutation.error.code === 'DUPLICATE_IDENTIFIER'
    ? mutation.reset : undefined;
  const statusChoices = menuStatuses.map((value) => ({ value, label: t('menu.status.' + value) }));
  const columnCount = itemsMode ? (manage ? 6 : 5) : 3;

  return (
    <>
      <PortalPageHeader title={title} actions={manage ? (
        <>
          <Button size="sm" leftSection={<CafeIcon name="plus" />} disabled={mutation.isPending} onClick={() => startDialog({ kind: 'create' })}>
            {t(itemsMode ? 'menu.addItem' : 'menu.addCategory')}
          </Button>
          <Button component={Link} href={itemsMode ? '/portal/menu/categories' : '/portal/menu'} variant="default" size="sm">
            {t(itemsMode ? 'menu.categoriesTitle' : 'menu.backToItems')}
          </Button>
        </>
      ) : undefined} />
      <div className={classes.workspace}>
        <Paper withBorder className={classes.browser}>
          <Group gap="sm" className={classes.toolbar}>
            <Menu>
              <Menu.Target><Button variant="default" size="sm">{t('menu.sort')}</Button></Menu.Target>
              <Menu.Dropdown>
                {sorts.map((sort) => <Menu.Item key={sort} aria-current={query.sort === sort || undefined} onClick={() => setQuery({ ...query, page: 1, sort })}>{t('menu.sorts.' + sort)}</Menu.Item>)}
              </Menu.Dropdown>
            </Menu>
            <span className={classes.spacer} aria-hidden />
            <Popover position="bottom-end" trapFocus withArrow>
              <Popover.Target>
                <Button variant={filtersActive ? 'light' : 'default'} size="sm" leftSection={<CafeIcon name="chevron-down" />}>{t('menu.filters')}</Button>
              </Popover.Target>
              <Popover.Dropdown>
                <div className={classes.filters}>
                  {itemsMode ? (
                    <>
                      <Select searchable clearable comboboxProps={filterComboboxProps} label={t('menu.category')} data={categoryChoices} value={category ?? null} onChange={(value) => { setCategory(value ?? undefined); changePage(1); }} />
                      <Select clearable comboboxProps={filterComboboxProps} label={t('menu.columns.status')} data={statusChoices} value={status ?? null} onChange={(value) => { setStatus((value as MenuStatus | null) ?? undefined); changePage(1); }} />
                    </>
                  ) : (
                    <Select clearable comboboxProps={filterComboboxProps} label={t('menu.columns.itemCount')} data={[{ value: 'true', label: t('menu.hasItems') }, { value: 'false', label: t('menu.noItems') }]} value={hasItems ?? null} onChange={(value) => { setHasItems(value ?? undefined); changePage(1); }} />
                  )}
                  {filtersActive && <Button variant="subtle" size="sm" onClick={clearFilters}>{t('menu.clearFilters')}</Button>}
                </div>
              </Popover.Dropdown>
            </Popover>
            <TextInput className={classes.search} leftSection={<PortalIcon name="search" />} aria-label={t('menu.search')} placeholder={t('menu.search')} maxLength={100} value={query.search} onChange={(event) => setQuery({ ...query, search: event.currentTarget.value, page: 1 })} />
          </Group>
          {mutationError && !dialog && <Alert color="error" role="alert">{mutationError}</Alert>}
          {options.isError && itemsMode && (
            <Alert color="error" role="alert">
              {t('menu.optionsError')} <Button variant="subtle" size="compact-sm" onClick={() => void options.refetch()}>{t('auth.retry')}</Button>
            </Alert>
          )}
          {error && (
            <Alert color="error" role="alert">
              {t(errorKey(error), { defaultValue: t('auth.errors.generic') })} <Button variant="subtle" size="compact-sm" onClick={() => void refetch()}>{t('auth.retry')}</Button>
            </Alert>
          )}
          <Table.ScrollContainer minWidth={itemsMode ? (manage ? 940 : 650) : 580} className={tableStyles.scroll} type="native">
            <Table stickyHeader className={`${tableStyles.list} ${classes.table}`} aria-label={title} aria-busy={isFetching}>
              <Table.Thead>
                <Table.Tr>
                  {itemsMode && <Table.Th className={classes.code}>{t('menu.columns.code')}</Table.Th>}
                  <Table.Th>{t(itemsMode ? 'menu.columns.name' : 'menu.categoriesName')}</Table.Th>
                  {itemsMode ? (
                    <>
                      <Table.Th className={classes.category}>{t('menu.category')}</Table.Th>
                      <Table.Th className={classes.price}>{t('menu.columns.price')}</Table.Th>
                      <Table.Th className={classes.status}>{t('menu.columns.status')}</Table.Th>
                    </>
                  ) : <Table.Th className={classes.count}>{t('menu.columns.itemCount')}</Table.Th>}
                  {manage && <Table.Th className={classes.actions}>{t('auth.actions')}</Table.Th>}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {rows.length === 0 && (
                  <Table.Tr><Table.Td colSpan={columnCount} className={classes.empty}>
                    {!data && (isPending || isFetching) ? t('auth.loading') : error ? t('menu.unavailable') : t('menu.empty')}
                  </Table.Td></Table.Tr>
                )}
                {rows.map((entry) => {
                  const item = 'status' in entry ? entry : null;
                  const locked = 'itemCount' in entry ? entry.itemCount > 0 : entry.hasOrderHistory;
                  return (
                    <Table.Tr key={entry.id}>
                      {item && <Table.Td className={classes.code}>{entry.code}</Table.Td>}
                      <Table.Td className={classes.breakText}>{entry.name}</Table.Td>
                      {item ? (
                        <>
                          <Table.Td className={classes.breakText}>{item.category.name}</Table.Td>
                          <Table.Td className={classes.price}>{money(item.unitPrice)}</Table.Td>
                          <Table.Td className={classes.status}>
                            {manage || item.status !== 'DISCONTINUED' ? (
                              <Select
                                aria-label={t('menu.statusFor', { name: item.name })}
                                data={manage ? statusChoices : statusChoices.filter(({ value }) => value !== 'DISCONTINUED')}
                                value={item.status}
                                onChange={(value) => {
                                  if (value && value !== item.status) mutation.mutate({ kind: 'status', id: item.id, status: value as MenuStatus });
                                }}
                                size="xs" allowDeselect={false} disabled={mutation.isPending}
                              />
                            ) : t('menu.status.DISCONTINUED')}
                          </Table.Td>
                        </>
                      ) : 'itemCount' in entry && <Table.Td className={classes.count}>{entry.itemCount}</Table.Td>}
                      {manage && (
                        <Table.Td>
                          <Group gap={6} justify="center" wrap="nowrap">
                            <Button variant="default" size="compact-sm" leftSection={<CafeIcon name="eye" />} disabled={mutation.isPending} aria-label={t('menu.actionFor', { action: t('menu.detail'), name: entry.name })} onClick={() => startDialog({ kind: 'detail', record: entry })}>{t('menu.detail')}</Button>
                            <Button variant="default" size="compact-sm" leftSection={<CafeIcon name="pencil" />} disabled={mutation.isPending} aria-label={t('menu.actionFor', { action: t('menu.edit'), name: entry.name })} onClick={() => startDialog({ kind: 'edit', record: entry })}>{t('menu.edit')}</Button>
                            <Button variant="default" size="compact-sm" color="error" leftSection={<CafeIcon name="trash" />} disabled={locked || mutation.isPending} title={locked ? t('menu.deleteLocked') : undefined} aria-label={t('menu.actionFor', { action: t('menu.delete'), name: entry.name })} onClick={() => startDialog({ kind: 'delete', record: entry })}>{t('menu.delete')}</Button>
                          </Group>
                        </Table.Td>
                      )}
                    </Table.Tr>
                  );
                })}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
          <ListPagination label={title} summary={{ page: query.page, pageCount, start, end: Math.min(total, offset + rows.length), total }}
            pageSize={query.pageSize} pageSizes={pageSizes} onPageChange={changePage} onPageSizeChange={(pageSize) => setQuery({ ...query, page: 1, pageSize })} />
        </Paper>
      </div>
      {dialog && <MenuDialog mode={mode} keys={keys} dialog={dialog} categories={categoryChoices} pending={mutation.isPending} error={mutationError} onNameEdit={resetDuplicateName} onClose={() => setDialog(undefined)} onSubmit={mutation.mutateAsync} />}
      <FeedbackToast message={feedback} onClose={clearFeedback} />
    </>
  );
}
