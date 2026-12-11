'use client';

import { useRef, useState } from 'react';
import { Button, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useSimulateBankEvent } from '../hooks/use-payment-mutations';
import type { BankDemoEvent } from '../schemas/payment.schema';
import classes from './payments.module.css';

const events: BankDemoEvent[] = ['EXACT', 'WRONG_AMOUNT', 'DUPLICATE', 'LATE', 'ORDER_UPDATE_FAILED', 'NO_OPEN_SHIFT', 'REOPEN_SHIFT'];

/**
 * Fixture-only "Mô phỏng ngân hàng" (D9): each button delivers a simulated webhook that the
 * fixture processes like the server would (P10). Rendered only while the API runs on the fixture.
 */
export function BankSimulatorMenu({ orderId }: { orderId: number }) {
  const { t } = useTranslation('payments');
  const simulate = useSimulateBankEvent();
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const sending = useRef(false);

  const send = (event: BankDemoEvent) => {
    if (sending.current) return;
    sending.current = true;
    setMessage(null);
    simulate.mutateAsync({ orderId, event })
      .then(() => setMessage({ text: t('demo.sent', { event: t(`demo.${event}`) }), error: false }))
      .catch(() => setMessage({ text: t('demo.failed'), error: true }))
      .finally(() => { sending.current = false; });
  };

  return (
    <section className={classes.demo} aria-label={t('demo.title')}>
      <Text size="sm" fw={600}>{t('demo.title')} · <Text span size="xs" c="dimmed">{t('demo.hint')}</Text></Text>
      <div className={classes.demoButtons}>
        {events.map((event) => (
          <Button key={event} size="xs" variant="default" disabled={simulate.isPending} onClick={() => send(event)}>{t(`demo.${event}`)}</Button>
        ))}
      </div>
      <Text size="xs" role="status" c={message?.error ? 'var(--cafe-status-error)' : 'dimmed'}>{message?.text}</Text>
    </section>
  );
}
