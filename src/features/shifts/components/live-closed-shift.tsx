'use client';

import { Alert, Button, Paper, Stack, Text, Title } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import type { closeEvidence } from '../live-shift-result';
import type { LiveCloseResult } from '../schemas/shift-live.schema';
import { signedMoney } from '../shift-view';
import { CashRow } from './cash-rows';
import { LiveCashRows } from './live-cash-rows';
import { LiveHandover } from './live-handover';
import classes from './live-shifts.module.css';
import cashClasses from './shifts.module.css';

type CloseEvidence = ReturnType<typeof closeEvidence>;

export function LiveClosedShift({ result, evidence, compact, fetching, onRetry }: {
  result: LiveCloseResult | NonNullable<CloseEvidence>;
  evidence: CloseEvidence;
  compact: boolean;
  fetching: boolean;
  onRetry: () => void;
}) {
  const { t } = useTranslation('shifts');
  const money = useFormatMoney();
  const title = `${t('closed.title')} #${result.shift.id}`;
  const breakdown = evidence?.cash;
  const work = evidence?.handover ?? result.handover;
  const content = (
    <div className={classes.resultColumns}>
      <Stack gap="sm">
        <dl className={cashClasses.rows}>
          <CashRow label={t('live.shiftKeeper')}>{evidence?.employee.fullName || '#' + result.shift.employeeId}</CashRow>
          <CashRow label={t('live.shiftCloser')}>
            {evidence?.closedByEmployee?.fullName ||
              (evidence?.closedByEmployeeId != null ? '#' + evidence.closedByEmployeeId : t('live.unknown'))}
          </CashRow>
        </dl>
        <dl className={cashClasses.cashFocus}>
          <CashRow label={t('live.expected')}>{money(result.expectedCash)}</CashRow>
          <CashRow label={t('live.counted')}>{money(result.countedCash)}</CashRow>
          <CashRow label={t('live.difference')} strong>{signedMoney(result.difference, money)}</CashRow>
        </dl>
        {result.explanation && (
          <div className={classes.explanation}>
            <Text size="sm" fw={600}>{t('live.explanation')}</Text>
            <Text size="sm">{result.explanation}</Text>
          </div>
        )}
        {breakdown ? <LiveCashRows opening={result.shift.openingBalance} cash={breakdown} /> : (
          <>
            <dl className={cashClasses.rows}><CashRow label={t('live.opening')}>{money(result.shift.openingBalance)}</CashRow></dl>
            <Alert color="info" role="status">
              {t(fetching ? 'live.breakdownLoading' : 'live.breakdownUnavailable')}
              {!fetching && <Button ml="sm" size="xs" variant="default" onClick={onRetry}>{t('retry')}</Button>}
            </Alert>
          </>
        )}
      </Stack>
      {work && (
        <Stack gap="xs">
          <Title order={3} size="h5">{t('closed.backlog')}</Title>
          <LiveHandover work={work} />
        </Stack>
      )}
    </div>
  );

  return (
    <Paper withBorder className={compact ? classes.compactResult : classes.result}>
      {compact ? (
        <details className={classes.history}>
          <summary className={classes.historySummary} data-within-result>
            <CafeIcon name="clock" />
            <Text component="span" fw={600}>{title}</Text>
            <span className={classes.chevron}><CafeIcon name="chevron-down" /></span>
          </summary>
          {content}
        </details>
      ) : (
        <Stack gap="sm">
          <Title order={2} size="h3">{title}</Title>
          {content}
        </Stack>
      )}
    </Paper>
  );
}
