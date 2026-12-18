'use client';

import { ActionIcon, Button, Menu, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { CafeIcon, type CafeIconName } from './cafe-icon';
import classes from './list-pagination.module.css';

export type PaginationSummary = { page: number; pageCount: number; start: number; end: number; total: number };

export { listPageSizes } from '../api/pagination.schema';

export function summarizeListPage(
  { page, pageSize, totalPages, totalItems }: { page: number; pageSize: number; totalPages: number; totalItems: number },
  itemCount: number,
): PaginationSummary {
  const offset = (page - 1) * pageSize;
  return {
    page, pageCount: Math.max(1, totalPages), total: totalItems,
    start: itemCount ? offset + 1 : 0,
    end: itemCount ? offset + itemCount : 0,
  };
}

type ListPaginationProps<Size extends number> = {
  summary: PaginationSummary;
  pageSize: Size;
  pageSizes: readonly Size[];
  /** Accessible name of the navigation landmark. */
  label: string;
  compact?: boolean;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: Size) => void;
};

/** Data-browser footer: result summary, page size menu and first/previous/next/last controls. */
export function ListPagination<Size extends number>({ summary, pageSize, pageSizes, label, compact = false, onPageChange, onPageSizeChange }: ListPaginationProps<Size>) {
  const { t } = useTranslation();
  const { page, pageCount, start, end, total } = summary;
  const pageButton = (icon: CafeIconName, buttonLabel: string, target: number, disabled: boolean) => (
    <ActionIcon variant="default" size={compact ? 32 : 36} aria-label={buttonLabel} disabled={disabled} onClick={() => onPageChange(target)}>
      <CafeIcon name={icon} />
    </ActionIcon>
  );

  return (
    <nav className={compact ? `${classes.pagination} ${classes.compact}` : classes.pagination} aria-label={label}>
      <Text size="sm" c="dimmed" className={classes.summary} aria-live="polite">
        {total ? t('shared.pagination.summary', { start, end, total }) : t('shared.pagination.empty')}
      </Text>
      <Menu position="top-end" withinPortal>
        <Menu.Target>
          <Button variant="default" size={compact ? 'xs' : 'sm'} rightSection={<CafeIcon name="chevron-down" />} aria-label={`${t('shared.pagination.pageSizeLabel')}: ${t('shared.pagination.pageSize', { count: pageSize })}`}>
            {t(compact ? 'shared.pagination.compactPageSize' : 'shared.pagination.pageSize', { count: pageSize })}
          </Button>
        </Menu.Target>
        <Menu.Dropdown>
          {pageSizes.map((size) => (
            <Menu.Item key={size} onClick={() => onPageSizeChange(size)} aria-current={size === pageSize || undefined} fw={size === pageSize ? 600 : undefined}>
              {t('shared.pagination.pageSize', { count: size })}
            </Menu.Item>
          ))}
        </Menu.Dropdown>
      </Menu>
      {pageButton('chevrons-left', t('shared.pagination.first'), 1, page <= 1)}
      {pageButton('chevron-left', t('shared.pagination.previous'), page - 1, page <= 1)}
      <Text size="sm" className={classes.pageLabel} aria-current="page">{t('shared.pagination.page', { page, count: pageCount })}</Text>
      {pageButton('chevron-right', t('shared.pagination.next'), page + 1, page >= pageCount)}
      {pageButton('chevrons-right', t('shared.pagination.last'), pageCount, page >= pageCount)}
    </nav>
  );
}
