import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Group, Modal, NativeSelect, SimpleGrid, Stack, Text, Textarea, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { sessionQuery } from '@/features/auth/api/auth.api';
import { isCurrentSession } from '@/features/auth/api/session-scope';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { ApiError } from '@/shared/api/api-error';
import { currentBusinessPeriod } from '@/shared/lib/calendar-date';
import { useExpenseDetail, useExpenseWrite } from '../hooks/use-expenses';
import { expenseCategories, expenseInputSchema, type Expense } from '../api/expenses.schema';
import type { ExpenseCommand } from '../api/expenses.api';
import { ExpenseError } from './expense-feedback';

export type ExpenseDialogState = { kind: 'create' } | { kind: 'view' | 'correct' | 'cancel'; id: number };
type DialogProps = { accountId: number; state: ExpenseDialogState; onClose: () => void; onSaved: () => void };
type ExpenseWriteProps = { mutation: ReturnType<typeof useExpenseWrite>; onSubmit: (command: ExpenseCommand) => void };

export function ExpenseDialog(props: DialogProps) {
  const { t } = useTranslation('expenses');
  const client = useQueryClient();
  const mutation = useExpenseWrite(props.accountId);
  const operationPending = useRef(false);
  function save(command: ExpenseCommand) {
    if (operationPending.current || mutation.isPending) return;
    operationPending.current = true;
    const generation = client.getQueryData(sessionQuery.queryKey)?.sessionGeneration;
    mutation.mutate(command, {
      onSuccess: () => { if (isCurrentSession(client, props.accountId, generation, 'expenses.manage')) props.onSaved(); },
      onSettled: () => { operationPending.current = false; },
    });
  }
  async function reload(request: () => Promise<boolean>) {
    if (operationPending.current || mutation.isPending) return;
    operationPending.current = true;
    try {
      if (await request()) mutation.reset();
    } finally {
      operationPending.current = false;
    }
  }
  const write = { mutation, onSubmit: save };
  return <Modal opened onClose={props.onClose} title={t(props.state.kind)} size="lg" closeButtonProps={{ 'aria-label': t('close') }}>
    {props.state.kind === 'create' ? <ExpenseForm {...props} {...write} /> : <ExistingExpense {...props} {...write} id={props.state.id} onReload={reload} />}
  </Modal>;
}

function ExistingExpense(props: DialogProps & ExpenseWriteProps & { id: number; onReload: (request: () => Promise<boolean>) => Promise<void> }) {
  const { t } = useTranslation('expenses');
  const query = useExpenseDetail(props.accountId, props.id);
  const reload = () => props.onReload(async () => (await query.refetch()).isSuccess);
  if (!query.data) return <Stack>{query.error ? <><ExpenseError error={query.error} /><Button loading={query.isFetching} disabled={props.mutation.isPending} onClick={reload}>{t('refresh')}</Button></> : <Text role="status">{t('loading')}</Text>}</Stack>;
  return <Stack>
    {query.error && <ExpenseError error={query.error} />}
    {props.state.kind === 'view' ? <ExpenseDetails expense={query.data} />
      : query.data.voidedAt ? <Text role="status">{t('alreadyCanceled')}</Text>
        : <ExpenseForm key={query.data.id + ':' + query.data.revision} {...props} expense={query.data} reloadFailed={query.isError} reloading={query.isFetching} reload={reload} />}
    {query.error && (props.state.kind === 'view' || query.data.voidedAt) && <Button loading={query.isFetching} disabled={props.mutation.isPending} onClick={reload}>{t('refresh')}</Button>}
  </Stack>;
}

function ExpenseDetails({ expense }: { expense: Expense }) {
  const { t } = useTranslation('expenses');
  const money = useFormatMoney();
  const fields = {
    sourceCode: expense.sourceCode, category: t('categories.' + expense.category), amount: money(expense.amount),
    occurredOn: expense.occurredOn, allocationEndsOn: expense.allocationEndsOn, monthlyStatementReceivedOn: expense.monthlyStatementReceivedOn,
    documentNumber: expense.documentNumber, allocationBasis: expense.allocationBasis, description: expense.description,
    revision: expense.revision, status: t(expense.voidedAt ? 'voided' : 'active'),
  };
  return <Stack>{Object.entries(fields).map(([field, value]) => <Text key={field} style={{ overflowWrap: 'anywhere' }}><Text component="span" fw={600}>{t(field)}: </Text>{value ?? t('unavailable')}</Text>)}</Stack>;
}

function ExpenseForm({ state, expense, onClose, mutation, onSubmit, reload, reloadFailed, reloading = false }: DialogProps & ExpenseWriteProps & { expense?: Expense; reload?: () => Promise<void>; reloadFailed?: boolean; reloading?: boolean }) {
  const { t } = useTranslation('expenses');
  const [category, setCategory] = useState(expense?.category ?? 'F');
  const [receivedOn, setReceivedOn] = useState(expense?.monthlyStatementReceivedOn ?? '');
  const [invalid, setInvalid] = useState(false);
  const canceling = state.kind === 'cancel';
  const correcting = state.kind === 'correct';
  const conflict = mutation.error instanceof ApiError && mutation.error.code === 'EXPENSE_STATE_CONFLICT';
  return <form onSubmit={event => {
    event.preventDefault();
    if (mutation.isPending || reloading || conflict) return;
    const form = new FormData(event.currentTarget);
    const reason = String(form.get('reason') ?? '').trim();
    let command: ExpenseCommand;
    if (canceling && expense) command = { kind: 'cancel', id: expense.id, revision: expense.revision, reason };
    else {
      const input = expenseInputSchema.safeParse({
        sourceCode: form.get('sourceCode'), category, amount: Number(form.get('amount')), allocationEndsOn: form.get('allocationEndsOn'),
        monthlyStatementReceivedOn: receivedOn || null, documentNumber: String(form.get('documentNumber') ?? '').trim() || null,
        allocationBasis: String(form.get('allocationBasis') ?? '').trim() || null, description: form.get('description'),
      });
      if (!input.success) { setInvalid(true); return; }
      command = correcting && expense ? { kind: 'correct', id: expense.id, input: { ...input.data, revision: expense.revision, reason } } : { kind: 'create', input: input.data };
    }
    setInvalid(false);
    onSubmit(command);
  }}>
    <Stack>
      {canceling ? <Text>{t('cancelHint', { code: expense?.sourceCode ?? expense?.id })}</Text> : <>
        <Text size="sm" c="dimmed">{t('recognitionHint')}</Text>
        {expense && <Text>{t('occurredOn')}: {expense.occurredOn} · {t('revision')}: {expense.revision}</Text>}
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <TextInput name="sourceCode" label={t('sourceCode')} description={t('sourceHint')} required maxLength={100} defaultValue={expense?.sourceCode ?? ''} readOnly={Boolean(expense?.sourceCode)} />
          <NativeSelect label={t('category')} value={category} onChange={event => setCategory(event.target.value as Expense['category'])} data={expenseCategories.map(value => ({ value, label: t('categories.' + value) }))} />
          <TextInput name="amount" label={t('amount')} required inputMode="numeric" pattern="[0-9]+" maxLength={10} defaultValue={expense?.amount ?? ''} />
          <TextInput type="date" name="allocationEndsOn" label={t('allocationEndsOn')} required min="1000-01-01" max="9999-12-31" defaultValue={expense?.allocationEndsOn ?? expense?.occurredOn ?? currentBusinessPeriod().toDate} />
          <TextInput type="date" label={t('monthlyStatementReceivedOn')} min="1000-01-01" max="9999-12-31" value={receivedOn} onChange={event => setReceivedOn(event.target.value)} />
          <TextInput name="documentNumber" label={t('documentNumber')} maxLength={50} defaultValue={expense?.documentNumber ?? ''} />
        </SimpleGrid>
        <Textarea name="allocationBasis" label={t('allocationBasis')} description={t('basisHint')} required={category === 'F' || Boolean(receivedOn)} maxLength={255} defaultValue={expense?.allocationBasis ?? ''} />
        <Textarea name="description" label={t('description')} required maxLength={255} defaultValue={expense?.description ?? ''} />
      </>}
      {(correcting || canceling) && <Textarea name="reason" label={t('reason')} required maxLength={255} />}
      {invalid && <Text role="alert" c="error">{t('invalid')}</Text>}
      {mutation.error && <ExpenseError error={mutation.error} />}
      {(conflict || reloadFailed) && reload && <Button variant="light" loading={reloading} disabled={mutation.isPending} onClick={reload}>{t('reloadExpense')}</Button>}
      <Group justify="flex-end">
        <Button variant="default" disabled={mutation.isPending} onClick={onClose}>{t('close')}</Button>
        <Button type="submit" color={canceling ? 'error' : undefined} loading={mutation.isPending} disabled={conflict || reloading}>{t(canceling ? 'confirmCancel' : 'save')}</Button>
      </Group>
    </Stack>
  </form>;
}
