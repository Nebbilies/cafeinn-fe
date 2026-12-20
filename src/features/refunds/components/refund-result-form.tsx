'use client';

import { useState } from 'react';
import { Button, Group, Radio, Stack, Text, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useRecordRefundResult } from '../hooks/use-refund-mutations';
import { bankReferenceError, maxBankReferenceLength } from '../refund-view';
import type { RefundRequest } from '../schemas/refund.schema';
import { useRefundAction } from './use-refund-action';
import classes from './refunds.module.css';

type Outcome = 'SUCCEEDED' | 'REFUSED' | 'UNKNOWN';
const outcomes: Outcome[] = ['SUCCEEDED', 'REFUSED', 'UNKNOWN'];

/** F12–F14 "Ghi kết quả": success needs the bank's reference; "Chưa rõ" keeps the request as it is. No shift needed. */
export function RefundResultForm({ request, onDone }: { request: RefundRequest; onDone: (text: string, request: RefundRequest) => void }) {
  const { t } = useTranslation('refunds');
  const record = useRecordRefundResult();
  const { run, error, reset } = useRefundAction();
  const [outcome, setOutcome] = useState<Outcome>('SUCCEEDED');
  const [reference, setReference] = useState('');
  const [checked, setChecked] = useState(false);
  const referenceKey = outcome === 'SUCCEEDED' ? bankReferenceError(reference) : null;

  const submit = () => {
    setChecked(true);
    if (referenceKey) return;
    run(
      (requestId) => record.mutateAsync(outcome === 'SUCCEEDED'
        ? { id: request.id, outcome, bankReference: reference.trim(), requestId }
        : { id: request.id, outcome, requestId }),
      (recorded) => onDone(t(`result.done.${outcome}`, { code: recorded.code }), recorded),
    );
  };

  return (
    <Stack gap="sm">
      <Radio.Group label={t('result.outcome')} value={outcome} onChange={(value) => { setOutcome(value as Outcome); reset(); }}>
        <Stack gap="xs" mt="xs">
          {outcomes.map((value) => <Radio key={value} value={value} label={t(`result.outcomes.${value}`)} disabled={record.isPending} />)}
        </Stack>
      </Radio.Group>
      {outcome === 'SUCCEEDED' && (
        <TextInput label={t('result.bankReference')} withAsterisk maxLength={maxBankReferenceLength + 1} value={reference} disabled={record.isPending}
          error={checked && referenceKey ? t(referenceKey) : undefined} onChange={(event) => { setReference(event.currentTarget.value); reset(); }} />
      )}
      {error && <Text className={classes.error} role="alert">{error.text}</Text>}
      <Group justify="flex-end">
        <Button size="sm" loading={record.isPending} onClick={submit}>{t('result.submit')}</Button>
      </Group>
    </Stack>
  );
}
