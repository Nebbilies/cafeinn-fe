'use client';

import { Badge, Paper, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { BrandLogo } from '@/shared/ui/brand-logo';
import { contentKeys, displayStateKey, liveQrDeadline } from '../customer-display';
import { LiveQr, useQrVisibleUntil } from './live-qr';
import { vietnamDateTime } from '../payment-view';
import { useCustomerDisplaySnapshot } from '../hooks/use-customer-display-snapshot';
import type { CustomerDisplaySnapshot } from '../schemas/customer-display.schema';
import classes from './payments.module.css';
import tableStyles from '@/shared/ui/data-table.module.css';

/** BH05Customer: read-only, no controls (CD1); it shows what BH05 publishes (CD2). */
export function CustomerDisplayPage() {
  const snapshot = useCustomerDisplaySnapshot();
  return (
    <main className={classes.display}>
      <header className={classes.displayHeader}><BrandLogo height={48} /></header>
      {snapshot.state === 'IDLE' || !snapshot.order ? <Idle /> : <OrderView snapshot={snapshot} />}
    </main>
  );
}

function Idle() {
  const { t } = useTranslation('payments');
  return (
    <section className={classes.displayIdle} aria-live="polite">
      <BrandLogo height={128} />
      <p className={classes.displayGreeting}>{t('display.welcome')}</p>
    </section>
  );
}

const stateColor = {
  UNPAID: 'info',
  AWAITING_BANK: 'warning',
  NEEDS_RECONCILIATION: 'warning',
  PAID: 'success',
  IDLE: 'neutral',
} as const;

function OrderView({ snapshot }: { snapshot: CustomerDisplaySnapshot }) {
  const { t } = useTranslation('payments');
  const formatMoney = useFormatMoney();
  const order = snapshot.order!;
  const lineKeys = contentKeys(snapshot.lines, (line) => `line|${line.name}|${line.notes ?? ''}|${line.unitPrice}`);
  const extraKeys = contentKeys(snapshot.extras, (extra) => `extra|${extra.label}|${extra.detail ?? ''}`);
  return (
    <div className={classes.displayBody}>
      <Paper withBorder radius="md" className={classes.panel} component="section" aria-labelledby="display-order">
        <header className={classes.displayOrderHeading}>
          <h1 id="display-order" className={classes.displayTitle}>{t('display.title')}</h1>
          <Text size="lg" fw={600}>{order.code}</Text>
          {order.location && <Text c="dimmed">{order.location}</Text>}
        </header>
        {snapshot.lines.length > 0 && <table className={`${tableStyles.table} ${classes.table} ${classes.displayTable}`}>
          <thead>
            <tr>
              <th scope="col">{t('sources.item')}</th>
              <th scope="col" className={classes.number}>{t('sources.quantity')}</th>
              <th scope="col" className={classes.number}>{t('sources.unitPrice')}</th>
              <th scope="col" className={classes.number}>{t('sources.amount')}</th>
            </tr>
          </thead>
          <tbody>
            {snapshot.lines.map((line, row) => (
              <tr key={lineKeys[row]}>
                <td>{line.name}{line.notes && <span className={classes.meta}>{line.notes}</span>}</td>
                <td className={classes.number}>{line.quantity}</td>
                <td className={classes.number}>{formatMoney(line.unitPrice)}</td>
                <td className={classes.number}>{formatMoney(line.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>}
        {snapshot.extras.length > 0 && <dl className={classes.totals}>
          {snapshot.extras.map((extra, row) => (
            <div className={classes.totalRow} key={extraKeys[row]}>
              <dt>{extra.label}{extra.detail && <span className={classes.meta}>{extra.detail}</span>}</dt>
              <dd>{formatMoney(extra.amount)}</dd>
            </div>
          ))}
        </dl>}
        <div className={classes.displayTotal}><span>{t('display.total')}</span><span>{formatMoney(snapshot.total)}</span></div>
      </Paper>
      <Paper withBorder radius="md" className={classes.displayAside} component="section" aria-live="polite" aria-label={t(displayStateKey(snapshot.state))}>
        <Badge size="lg" variant="light" className={classes.statusBadge} color={stateColor[snapshot.state]}>
          {t(displayStateKey(snapshot.state))}
        </Badge>
        <Aside snapshot={snapshot} />
      </Paper>
    </div>
  );
}

function Aside({ snapshot }: { snapshot: CustomerDisplaySnapshot }) {
  const { t } = useTranslation('payments');
  const formatMoney = useFormatMoney();
  const liveQr = snapshot.qr && 'qrPayload' in snapshot.qr ? snapshot.qr : null;
  const liveVisible = useQrVisibleUntil(liveQr ? liveQrDeadline(liveQr) : undefined);
  if (snapshot.state === 'PAID') return <Text size="xl" fw={600}>{t('display.thanks')}</Text>;
  if (snapshot.state === 'NEEDS_RECONCILIATION') return <Text size="lg">{t('display.wait')}</Text>;
  if (liveQr) {
    return liveVisible ? (
      <>
        <Text size="lg" fw={600}>{t('display.scan')}</Text>
        <LiveQr payload={liveQr.qrPayload} label={t('qr.image')} className={classes.displayQr} />
        <span className={classes.displayAmount}>{formatMoney(liveQr.amount)}</span>
        <dl className={`${classes.facts} ${classes.qrFacts}`}>
          <div className={classes.fact}><dt>{t('qr.content')}</dt><dd>{liveQr.transferContent}</dd></div>
          <div className={classes.fact}><dt>{t('live.expiryLabel')}</dt><dd>{vietnamDateTime(liveQr.expiresAt)}</dd></div>
        </dl>
      </>
    ) : <Text>{t('display.wait')}</Text>;
  }
  if (snapshot.qr && 'imageDataUrl' in snapshot.qr) {
    return (
      <>
        <Text size="lg" fw={600}>{t('display.scan')}</Text>
        {/* eslint-disable-next-line @next/next/no-img-element -- a data URL from the server (D27) */}
        <img className={classes.displayQr} src={snapshot.qr.imageDataUrl} alt={t('qr.image')} />
        <span className={classes.displayAmount}>{formatMoney(snapshot.qr.amount)}</span>
        <dl className={`${classes.facts} ${classes.qrFacts}`}>
          <div className={classes.fact}><dt>{t('qr.content')}</dt><dd>{snapshot.qr.transferContent}</dd></div>
        </dl>
        <Text size="xs" c="dimmed">{t('qr.illustrative')}</Text>
      </>
    );
  }
  if (snapshot.method === 'CASH') {
    return (
      <>
        <Text size="lg" fw={600}>{t('display.cashTitle')}</Text>
        <Text>{t('display.cashText')}</Text>
      </>
    );
  }
  return <Text>{t(snapshot.state === 'AWAITING_BANK' ? 'display.wait' : 'display.transferSoon')}</Text>;
}
