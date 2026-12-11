import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Checkbox, Group, Modal, Paper, Stack, Text, Textarea } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { sessionQuery } from '@/features/auth/api/auth.api';
import { isCurrentSession } from '@/features/auth/api/session-scope';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { costCodes, createProfitReportSchema, revenueCodes, type PreviewLine, type ProfitPeriod, type ProfitReport } from '../api/profit-report.schema';
import { useProfitPreview, useProfitWrite } from '../hooks/use-profit-reports';
import { ProfitDenied, ProfitError, RevenueIssue } from './profit-feedback';

export function ProfitReconciliation({ accountId, period, onClose, onCreated }: { accountId: number; period: ProfitPeriod; onClose: () => void; onCreated: (report: ProfitReport) => void }) {
  const { t } = useTranslation('profit');
  const money = useFormatMoney();
  const client = useQueryClient();
  const previews = useProfitPreview(accountId, period);
  const mutation = useProfitWrite(accountId);
  const [selected, setSelected] = useState<Record<string, { digest: string; note: string; confirmed: boolean }>>({});
  const [invalid, setInvalid] = useState(false);
  const busy = previews.expenses.isFetching || previews.revenue.isFetching || mutation.isPending;
  const denied = previews.expenses.denied || previews.revenue.denied;
  const ready = previews.expenses.data && previews.revenue.data && !previews.expenses.error && !previews.revenue.error;
  const lines: PreviewLine[] = ready ? [...previews.revenue.data!.lines, ...previews.expenses.data!.categories] : [];
  function refresh() {
    mutation.reset();
    void Promise.all([previews.expenses.refetch(), previews.revenue.refetch()]);
  }
  return <Modal opened onClose={onClose} title={t('create')} size="xl" closeButtonProps={{ 'aria-label': t('close') }}>
    <Stack>
      <Text>{period.fromDate} – {period.toDate} · {t('zone')}</Text>
      <Text size="sm">{t('reconcileHint')}</Text>
      {denied ? <ProfitDenied retry={refresh} pending={busy} /> : <>
        <Button variant="default" loading={busy} onClick={refresh}>{t('refreshPreview')}</Button>
        {previews.expenses.error && <ProfitError error={previews.expenses.error} />}
        {previews.revenue.error && <ProfitError error={previews.revenue.error} />}
        {!ready && !previews.expenses.error && !previews.revenue.error && <Text role="status">{t('loading')}</Text>}
        {ready && <form onSubmit={event => {
          event.preventDefault();
          const confirmations = lines.flatMap(line => {
            const choice = selected[line.code];
            return line.canConfirm && choice?.confirmed && choice.digest === line.digest
              ? [{ code: line.code, digest: line.digest, note: choice.note.trim() }] : [];
          });
          const notes = String(new FormData(event.currentTarget).get('notes') ?? '').trim();
          const input = createProfitReportSchema.safeParse({ ...period, ...(notes && { notes }),
            revenueConfirmations: confirmations.filter(line => (revenueCodes as readonly string[]).includes(line.code)),
            expenseConfirmations: confirmations.filter(line => (costCodes as readonly string[]).includes(line.code)),
          });
          if (!input.success) { setInvalid(true); return; }
          setInvalid(false);
          const generation = client.getQueryData(sessionQuery.queryKey)?.sessionGeneration;
          mutation.mutate({ kind: 'create', input: input.data }, { onSuccess: report => {
            if (isCurrentSession(client, accountId, generation, 'reports.manage')) onCreated(report);
          } });
        }}><Stack>
          {lines.map(line => {
            const previous = selected[line.code];
            const choice = previous?.digest === line.digest ? previous : { digest: line.digest, note: '', confirmed: false };
            return <Paper withBorder p="sm" key={line.code}>
              <Stack gap="xs">
                <Group justify="space-between"><Text fw={600}>{line.code} · {t('lines.' + line.code)}</Text><Text>{line.recordedAmount === null ? t('unavailable') : money(line.recordedAmount)}</Text></Group>
                <Text size="sm" c="dimmed">{t('sourceCount', { count: line.entryCount })}</Text>
                {line.issues?.map(issue => <RevenueIssue issue={issue} key={issue} />)}
                {!line.canConfirm && <Text size="sm">{t('cannotConfirm')}</Text>}
                {line.canConfirm && <>
                  <Checkbox label={t('confirmLine', { code: line.code })} description={t(line.entryCount ? 'confirmAmount' : 'confirmZero')} checked={choice.confirmed} disabled={busy} onChange={event => { const confirmed = event.currentTarget.checked; setSelected(values => ({ ...values, [line.code]: { ...choice, confirmed } })); }} />
                  <Textarea label={t('reconciliationNote', { code: line.code })} required={choice.confirmed} disabled={!choice.confirmed || busy} maxLength={255} value={choice.note} onChange={event => { const note = event.target.value; setSelected(values => ({ ...values, [line.code]: { ...choice, note } })); }} />
                </>}
              </Stack>
            </Paper>;
          })}
          <Textarea label={t('notes')} name="notes" maxLength={255} />
          <Text size="sm" c="dimmed">{t('provisionalHint')}</Text>
          {invalid && <Text role="alert" c="error">{t('invalidConfirmation')}</Text>}
          {mutation.error && <ProfitError error={mutation.error} />}
          <Group justify="flex-end"><Button variant="default" disabled={mutation.isPending} onClick={onClose}>{t('close')}</Button><Button type="submit" loading={mutation.isPending} disabled={busy}>{t('saveVersion')}</Button></Group>
        </Stack></form>}
      </>}
    </Stack>
  </Modal>;
}
