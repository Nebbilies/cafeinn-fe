'use client';

import Link from 'next/link';
import { Anchor, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import type { BacklogEntry } from '../schemas/shift.schema';
import { backlogGroups, backlogKindKey, backlogStateKey, entryHref, entryLocation } from '../shift-view';
import classes from './shifts.module.css';

/** Unfinished work by kind with counts (S7); each entry links to the screen that resolves it. */
export function BacklogList({ entries }: { entries: readonly BacklogEntry[] }) {
  const { t } = useTranslation('shifts');
  if (entries.length === 0) return <Text size="sm" c="dimmed">{t('backlog.empty')}</Text>;
  return (
    <div className={classes.backlog}>
      {backlogGroups(entries).map((group) => (
        <section key={group.kind} aria-label={t(backlogKindKey(group.kind))}>
          <h3 className={classes.groupTitle}>
            <span>{t(backlogKindKey(group.kind))}</span>
            <span className={classes.count}>{group.entries.length}</span>
          </h3>
          <ul className={classes.entries}>
            {group.entries.map((entry) => <BacklogRow key={entry.key} entry={entry} />)}
          </ul>
        </section>
      ))}
    </div>
  );
}

function BacklogRow({ entry }: { entry: BacklogEntry }) {
  const { t } = useTranslation('shifts');
  const formatMoney = useFormatMoney();
  const href = entryHref(entry);
  const location = entryLocation(entry) ?? (entry.kind === 'ORDER' ? t('backlog.takeaway') : null);
  const details = [
    t(backlogStateKey(entry)),
    entry.kind !== 'ORDER' && entry.order ? t('backlog.order', { code: entry.order.code }) : null,
    entry.pendingUnits > 0 ? t('backlog.pendingUnits', { count: entry.pendingUnits }) : null,
  ].filter(Boolean).join(' · ');
  return (
    <li className={classes.entry}>
      <div className={classes.entryText}>
        <span>
          {href ? <Anchor component={Link} href={href} size="sm" fw={600}>{entry.code}</Anchor> : <Text span size="sm" fw={600}>{entry.code}</Text>}
          {location && <span> · {location}</span>}
        </span>
        <span className={classes.meta}>{details}</span>
      </div>
      <div className={classes.entryAmounts}>
        {entry.due > 0 && <span>{t('backlog.due', { amount: formatMoney(entry.due) })}</span>}
        {entry.paid > 0 && <span className={classes.meta}>{t('backlog.paid', { amount: formatMoney(entry.paid) })}</span>}
      </div>
    </li>
  );
}
