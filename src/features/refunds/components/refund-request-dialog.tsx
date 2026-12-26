'use client';

import Link from 'next/link';
import { liveRefundsEnabled } from '@/shared/config/env';
import { useRef, useState } from 'react';
import { Badge, Button, Group, Loader, Modal, NumberInput, SegmentedControl, Stack, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { sessionQuery } from '@/features/auth/api/auth.api';
import type { Payment } from '@/features/payments/schemas/payment.schema';
import { ApiError } from '@/shared/api/api-error';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { RefundError } from '../api/refund-error';
import { refundErrorKey } from '../api/refunds.queries';
import { useCreateRefund } from '../hooks/use-refund-mutations';
import { useRefundSources } from '../hooks/use-refund-sources';
import {
  chosenItems, collectionAmount, collectionRequestState, formMode, refundEntryState, refundStatusView, requestState, sourceText,
  type FormMode, type ItemChoice, type RequestState,
} from '../refund-view';
import type { CreateRefundInput, RefundRequest, RefundSource } from '../schemas/refund.schema';
import { RefundItemPicker } from './refund-item-picker';
import { RefundTextField } from './refund-reason-field';
import { RefundSourcePicker } from './refund-source-picker';
import classes from './refunds.module.css';

/** An order's sources (BH06, order detail), or a collection in *Cần đối soát* refunded in full (F20). */
export type RefundDialogTarget =
  | { kind: 'ORDER'; orderId: number }
  | { kind: 'COLLECTION'; payment: Payment; orderId: number | null };

export function salesRefundsPath(requestId?: number) {
  const search = new URLSearchParams();
  if (liveRefundsEnabled) search.set('source', 'fixture');
  if (requestId !== undefined) {
    search.set('status', 'ALL');
    search.set('request', String(requestId));
  }
  return `/portal/sales/refunds${search.size ? `?${search}` : ''}`;
}

/** BH07 "Đề nghị điều chỉnh": one source, an amount up to what is left, and a reason. */
export function RefundRequestDialog({ target, onClose }: { target: RefundDialogTarget | null; onClose: () => void }) {
  const { t } = useTranslation('refunds');
  const key = target === null ? 'none' : target.kind === 'ORDER' ? `order:${target.orderId}` : `collection:${target.payment.id}`;
  return (
    <Modal opened={target !== null} onClose={onClose} size={640} centered title={t('request.title')} closeButtonProps={{ 'aria-label': t('close') }}>
      {/* A new key per target: its own request id, reason and choices. */}
      {target && <RequestBody key={key} target={target} onClose={onClose} />}
    </Modal>
  );
}

function RequestBody({ target, onClose }: { target: RefundDialogTarget; onClose: () => void }) {
  const [created, setCreated] = useState<RefundRequest | null>(null);
  if (created) return <Created request={created} onClose={onClose} />;
  return target.kind === 'ORDER'
    ? <OrderRequest orderId={target.orderId} onClose={onClose} onCreated={setCreated} />
    : <CollectionRequest payment={target.payment} orderId={target.orderId} onClose={onClose} onCreated={setCreated} />;
}

/** Shared sending: one request id per action, a synchronous guard, and the server's refusal as text. */
function useSend(onCreated: (request: RefundRequest) => void) {
  const { t } = useTranslation('refunds');
  const formatMoney = useFormatMoney();
  const create = useCreateRefund();
  const [error, setError] = useState<string | null>(null);
  // The pending state renders a tick after the click, so a fast double click would send twice.
  const sending = useRef(false);
  // Kept after a network error so the retry is the same action; dropped after the server answered.
  const requestId = useRef<string | null>(null);
  const reset = () => { requestId.current = null; setError(null); };
  const send = (input: Omit<CreateRefundInput, 'requestId'>, orderId: number | null) => {
    if (sending.current) return;
    sending.current = true;
    requestId.current ??= crypto.randomUUID();
    setError(null);
    create.mutateAsync({ ...input, orderId, requestId: requestId.current })
      .then((request) => { requestId.current = null; onCreated(request); })
      .catch((caught: unknown) => {
        if (caught instanceof ApiError) requestId.current = null;
        // F3/F4: the amounts reload (the mutation refetches the sources); the reason stays.
        if (caught instanceof RefundError && caught.code === 'REFUND_AMOUNT_EXCEEDED' && caught.refundable !== undefined) {
          setError(t('apiErrors.REFUND_AMOUNT_EXCEEDED', { amount: formatMoney(caught.refundable) }));
          return;
        }
        setError(t(refundErrorKey(caught)));
      })
      .finally(() => { sending.current = false; });
  };
  return { send, error, reset, pending: create.isPending };
}

function useCanRequest() {
  return !refundEntryState(useQuery(sessionQuery).data?.permissions).disabled;
}

function OrderRequest({ orderId, onClose, onCreated }: { orderId: number; onClose: () => void; onCreated: (request: RefundRequest) => void }) {
  const { t } = useTranslation('refunds');
  const query = useRefundSources(orderId);
  const canRequest = useCanRequest();
  const [allocationId, setAllocationId] = useState<number | null>(null);
  const [mode, setMode] = useState<FormMode>('items');
  const [choices, setChoices] = useState<ItemChoice[]>([]);
  const [amount, setAmount] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const { send, error, reset, pending } = useSend(onCreated);
  const formatMoney = useFormatMoney();

  if (query.isError && !query.data) {
    return (
      <Stack gap="sm" align="flex-start" role="alert">
        <Text size="sm">{t(refundErrorKey(query.error))}</Text>
        <Button variant="default" size="sm" onClick={() => query.refetch()}>{t('retry')}</Button>
      </Stack>
    );
  }
  if (!query.data) return <Group justify="center" py="xl"><Loader size="sm" aria-label={t('loading')} /></Group>;

  const sources = query.data.sources;
  // The first source with something left is preselected; a reload keeps the choice.
  const source: RefundSource | null = sources.find((item) => item.allocationId === allocationId)
    ?? (allocationId === null ? sources.find((item) => item.refundable > 0) ?? null : null);
  const currentMode = source ? formMode(source, mode) : mode;
  const form = requestState({ source, mode: currentMode, choices, amount, reason, canRequest });
  const edit = (apply: () => void) => { apply(); reset(); };

  const submit = () => {
    setChecked(true);
    if (form.disabled || !source) return;
    send({
      target: { kind: 'ALLOCATION', allocationId: source.allocationId },
      amount: form.amount,
      items: currentMode === 'items' ? chosenItems(choices) : [],
      reason: reason.trim(),
    }, orderId);
  };

  return (
    <Stack gap="md">
      <Text size="sm">{t('request.order', { code: query.data.order.code })}</Text>
      {sources.length === 0
        ? <Text size="sm" role="status">{t('request.noSources')}</Text>
        : <RefundSourcePicker sources={sources} value={source?.allocationId ?? null} disabled={pending} onChange={(next) => edit(() => { setAllocationId(next); setChoices([]); setAmount(null); })} />}
      {source?.kind === 'ITEMS' && (
        <SegmentedControl
          value={currentMode}
          disabled={pending}
          onChange={(next) => edit(() => setMode(next as FormMode))}
          data={[{ value: 'items', label: t('request.modes.items') }, { value: 'amount', label: t('request.modes.amount') }]}
        />
      )}
      {source && currentMode === 'items' && <RefundItemPicker items={source.items} choices={choices} disabled={pending} onChange={(next) => edit(() => setChoices(next))} />}
      {source && currentMode === 'amount' && (
        <NumberInput
          label={t('request.amount')}
          description={t('request.amountHint', { amount: formatMoney(source.refundable) })}
          withAsterisk
          min={1}
          max={source.refundable}
          step={1_000}
          allowDecimal={false}
          allowNegative={false}
          thousandSeparator="."
          decimalSeparator=","
          suffix=" ₫"
          disabled={pending}
          value={amount ?? ''}
          onChange={(value) => edit(() => setAmount(typeof value === 'number' ? value : null))}
        />
      )}
      <RefundTextField label={t('request.reason')} value={reason} disabled={pending} errorKey={checked && form.reasonKey?.startsWith('request.reasons.reason') ? form.reasonKey : null}
        onChange={(value) => edit(() => setReason(value))} />
      <Footer form={form} checked={checked} error={error} pending={pending} onClose={onClose} onSubmit={submit} />
    </Stack>
  );
}

function CollectionRequest({ payment, orderId, onClose, onCreated }: {
  payment: Payment; orderId: number | null; onClose: () => void; onCreated: (request: RefundRequest) => void;
}) {
  const { t } = useTranslation('refunds');
  const canRequest = useCanRequest();
  const formatMoney = useFormatMoney();
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const { send, error, reset, pending } = useSend(onCreated);
  const amount = collectionAmount(payment);
  const form = collectionRequestState({ amount, reason, canRequest });
  const submit = () => {
    setChecked(true);
    if (form.disabled) return;
    send({ target: { kind: 'COLLECTION', paymentId: payment.id }, amount, items: [], reason: reason.trim() }, orderId);
  };
  return (
    <Stack gap="md">
      <dl className={classes.facts}>
        <dt>{t('request.collection.code')}</dt><dd>{payment.code}</dd>
        <dt>{t('request.collection.reason')}</dt><dd>{payment.reconciliationReason ? t(`collectionReasons.${payment.reconciliationReason}`) : '–'}</dd>
        <dt>{t('request.collection.amount')}</dt><dd>{formatMoney(amount)}</dd>
      </dl>
      <Text size="sm" c="dimmed">{t('request.collection.fullOnly')}</Text>
      <RefundTextField label={t('request.reason')} value={reason} disabled={pending} errorKey={checked && form.reasonKey?.startsWith('request.reasons.reason') ? form.reasonKey : null}
        onChange={(value) => { setReason(value); reset(); }} />
      <Footer form={form} checked={checked} error={error} pending={pending} onClose={onClose} onSubmit={submit} />
    </Stack>
  );
}

function Footer({ form, checked, error, pending, onClose, onSubmit }: {
  form: RequestState; checked: boolean; error: string | null; pending: boolean; onClose: () => void; onSubmit: () => void;
}) {
  const { t } = useTranslation('refunds');
  const formatMoney = useFormatMoney();
  const blocking = form.reasonKey && !form.reasonKey.startsWith('request.reasons.reason') ? form.reasonKey : null;
  return (
    <>
      {(checked || form.reasonKey === 'request.reasons.noPermission') && blocking && <Text size="sm" c="dimmed" role="status">{t(blocking)}</Text>}
      {error && <Text className={classes.error} role="alert">{error}</Text>}
      <Group justify="flex-end" gap="sm">
        <Button variant="default" size="sm" disabled={pending} onClick={onClose} data-autofocus>{t('back')}</Button>
        <Button size="sm" loading={pending} disabled={form.reasonKey === 'request.reasons.noPermission'} onClick={onSubmit}>
          {form.amount > 0 ? t('request.submitAmount', { amount: formatMoney(form.amount) }) : t('request.submit')}
        </Button>
      </Group>
    </>
  );
}

/** F1 success: the request code with "Chờ duyệt" and a link to follow it. */
function Created({ request, onClose }: { request: RefundRequest; onClose: () => void }) {
  const { t } = useTranslation('refunds');
  const formatMoney = useFormatMoney();
  const status = refundStatusView(request);
  return (
    <Stack gap="md" role="status">
      <Group gap="sm">
        <Text fw={600}>{t('request.created', { code: request.code, amount: formatMoney(request.amount) })}</Text>
        <Badge color={status.color} variant="light" tt="none">{t(status.key)}</Badge>
      </Group>
      <Text size="sm" c="dimmed">{sourceText(request.source, t)}</Text>
      <Group justify="flex-end" gap="sm">
        <Button variant="default" size="sm" onClick={onClose} data-autofocus>{t('close')}</Button>
        <Button component={Link} href={salesRefundsPath(request.id)} size="sm">{t('request.viewSent')}</Button>
      </Group>
    </Stack>
  );
}
