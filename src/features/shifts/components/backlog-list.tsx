'use client';

import Link from 'next/link';
import { Anchor, Badge, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import type { BacklogEntry } from '../schemas/shift.schema';
import { backlogGroups, backlogKindKey, backlogStateKey, entryHref, entryLocation } from '../shift-view';
import classes from './shifts.module.css';

/** Unfinished work by kind with counts (S7); each entry links to the screen that resolves it. */
export function BacklogList({ entries, collapsed = false }: { entries: readonly BacklogEntry[]; collapsed?: boolean }) {
  const { t } = useTranslation('shifts');
  if (entries.length === 0) return <Text size="sm" c="dimmed">{t('backlog.empty')}</Text>;
  return (
    <div className={classes.backlog}>
      {backlogGroups(entries).map((group) => (
        <section key={group.kind} aria-label={t(backlogKindKey(group.kind))}>
          <details className={classes.backlogGroup} open={!collapsed && group.entries.length <= 2}>
            <summary className={classes.groupTitle}>
              <span>{t(backlogKindKey(group.kind))}</span>
              <span className={classes.count}>{group.entries.length}</span>
              <span className={classes.groupChevron}><CafeIcon name="chevron-down" size={16} /></span>
            </summary>
            <ul className={classes.entries}>
              {group.entries.map((entry) => <BacklogRow key={entry.key} entry={entry} />)}
            </ul>
          </details>
        </section>
      ))}
    </div>
  );
}

function BacklogRow({ entry }: { entry: BacklogEntry }) {
  const { t } = useTranslation('shifts');
  const formatMoney = useFormatMoney();
  const href = entryHref(entry);
  const status = t(backlogStateKey(entry));
  const location = entryLocation(entry) ?? (entry.kind === 'ORDER' ? t('backlog.takeaway') : null);
  return (
    <li className={classes.entry}>
      <div className={classes.entryText}>
        {href ? <Anchor component={Link} href={href} size="sm" fw={600}>{entry.code}</Anchor> : <Text span size="sm" fw={600}>{entry.code}</Text>}
        {location && <span>{location}</span>}
        {entry.kind === 'RENTAL' || entry.kind === 'REFUND' || entry.kind === 'PAYMENT' ? (
          <Badge
            size="sm"
            variant="light"
            color={entry.state === 'IN_USE' || entry.state === 'APPROVED' ? 'info' : 'warning'}
            className={classes.roomStatus}
            classNames={{ label: classes.roomStatusLabel }}
          >
            {status}
          </Badge>
        ) : <span className={classes.meta}>{status}</span>}
        {entry.kind !== 'ORDER' && entry.order && <span className={classes.meta}>{t('backlog.order', { code: entry.order.code })}</span>}
        {entry.pendingUnits > 0 && <span className={classes.meta}>{t('backlog.pendingUnits', { count: entry.pendingUnits })}</span>}
      </div>
      <div className={classes.entryAmounts}>
        {entry.due > 0 && <span><span className={classes.meta}>{t('backlog.due')}</span><strong>{formatMoney(entry.due)}</strong></span>}
        {entry.paid > 0 && <span><span className={classes.meta}>{t('backlog.paid')}</span><strong>{formatMoney(entry.paid)}</strong></span>}
      </div>
    </li>
  );
}
