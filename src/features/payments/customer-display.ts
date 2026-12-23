import { vietnamTimeRange } from './payment-view.ts';
import {
  customerDisplayMessageSchema, type CustomerDisplayMessage, type CustomerDisplaySnapshot, type CustomerDisplayState,
} from './schemas/customer-display.schema.ts';
import type { PaymentMethod, PaymentSummary, QrInstruction } from './schemas/payment.schema.ts';
import type { LivePaymentSources } from './schemas/payment-live.schema.ts';
import type { LiveOrder } from '../orders/index.ts';

/** The window name "Màn khách" opens, so a second click focuses the same window. */
export const customerDisplayWindow = (source: string) => `cafeinn-customer-display-${source}`;
const customerDisplayRoute = '/customer-display';
let tabSource: Promise<string> | undefined;

/** Claim the source for the document lifetime, including navigation away from BH05. */
export function customerDisplayTabSource() {
  return tabSource ??= claimDisplaySource();
}

async function claimDisplaySource() {
  const fresh = crypto.randomUUID();
  // Without cross-document ownership, prefer an isolated channel over reusing a stored ID.
  if (!navigator.locks) return fresh;
  try {
    const previous = sessionStorage.getItem('cafeinn.display-source');
    const reused = previous && customerDisplaySource('#' + previous);
    const source = reused && await claim(reused) ? reused : await claim(fresh) ? fresh : crypto.randomUUID();
    sessionStorage.setItem('cafeinn.display-source', source);
    return source;
  } catch {
    return fresh;
  }
}

function claim(source: string) {
  const decision = Promise.withResolvers<boolean>();
  void navigator.locks.request(customerDisplayChannel(source), { ifAvailable: true }, (lock) => {
    decision.resolve(lock !== null);
    // The browser releases the lock when the owning document is destroyed.
    if (lock) return new Promise<void>(() => {});
  }).catch(decision.reject);
  return decision.promise;
}

export function liveQrDeadline(qr: { expiresAt: string; freshUntil: number }) {
  return Math.min(Date.parse(qr.expiresAt), qr.freshUntil);
}

export function customerDisplayChannel(source: string) {
  return `cafeinn.customer-display.${source}`;
}

export function customerDisplayPath(source: string) {
  return `${customerDisplayRoute}#${source}`;
}

export function customerDisplaySource(hash: string): string | null {
  return /^#[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(hash) ? hash.slice(1) : null;
}

export const idleSnapshot: CustomerDisplaySnapshot = {
  version: 1, state: 'IDLE', order: null, lines: [], extras: [], total: 0, method: null, qr: null,
};

type Translate = (key: string, values?: Record<string, unknown>) => string;

/**
 * CD1–CD3: what the customer sees for the order BH05 shows. Only customer-facing fields are
 * copied, field by field, so nothing staff-only can slip through. `t` is the `payments`
 * translator of the BH05 window.
 */
/** The service location is separate from the billed room's time range. */
function displayLocation({ order }: PaymentSummary, t: Translate): string {
  if (order.table) return t('display.table', { code: order.table.code });
  if (!order.rental) return t('display.takeaway');
  return order.rental.room.name;
}

/**
 * React keys for display rows, which carry no id (CD3): the row's content, numbered when the same
 * content repeats, so a row keeps its key when another row is added or removed.
 */
export function contentKeys<T>(rows: readonly T[], contentOf: (row: T) => string): string[] {
  const seen = new Map<string, number>();
  return rows.map((row) => {
    const content = contentOf(row);
    const count = (seen.get(content) ?? 0) + 1;
    seen.set(content, count);
    return `${content}#${count}`;
  });
}

const liveDisplayLocation = {
  DINE_IN: 'display.dineIn',
  STUDY_ROOM: 'display.roomService',
  TAKEAWAY: 'display.takeaway',
} as const;

export function buildLiveSnapshot({
  data, detail, state, qr, t,
}: {
  data: LivePaymentSources;
  detail: LiveOrder | undefined;
  state: Exclude<CustomerDisplayState, 'IDLE'>;
  qr: CustomerDisplaySnapshot['qr'];
  t: Translate;
}): CustomerDisplaySnapshot {
  const items = detail?.id === data.orderId && detail.itemsAmount === data.sources.items.amount
    ? detail.items.filter((item) => item.quantity > item.cancelledQuantity)
    : [];
  const lines = items.map((item) => ({
    name: item.menuItemName,
    notes: null,
    quantity: item.quantity - item.cancelledQuantity,
    unitPrice: item.unitPrice,
    amount: item.lineTotal,
  }));
  const extras: CustomerDisplaySnapshot['extras'] = [];
  if (lines.length === 0 && data.sources.items.amount > 0) {
    extras.push({ label: t('live.items'), detail: null, amount: data.sources.items.amount });
  }
  for (const { amount } of data.sources.eventSurcharges) {
    extras.push({ label: t('live.surcharge'), detail: null, amount });
  }
  for (const room of data.sources.roomRentals) {
    const time = room.checkedOutAt ? vietnamTimeRange(room.checkedInAt, room.checkedOutAt) : null;
    extras.push({ label: t('display.roomService'), detail: time, amount: room.amount });
  }
  return {
    version: 1,
    state,
    order: { code: data.orderCode, location: t(liveDisplayLocation[data.serviceType]) },
    lines,
    extras,
    total: data.totalAmount,
    method: state === 'AWAITING_BANK' ? 'BANK_TRANSFER' : state === 'UNPAID' ? 'CASH' : null,
    qr: state === 'AWAITING_BANK' ? qr : null,
  };
}

export function buildSnapshot({ summary, method, qr, t }: {
  summary: PaymentSummary | undefined;
  method: PaymentMethod;
  qr: QrInstruction | null;
  t: Translate;
}): CustomerDisplaySnapshot {
  if (!summary || summary.paymentState === 'CANCELLED') return idleSnapshot;
  const state: CustomerDisplayState = summary.paymentState;
  const { order } = summary;
  const location = displayLocation(summary, t);
  const showQr = state === 'AWAITING_BANK' && qr !== null;
  return {
    version: 1,
    state,
    order: { code: order.code, location },
    lines: summary.items
      .filter((item) => item.quantity > item.cancelledQuantity)
      .map((item) => ({ name: item.name, notes: item.notes, quantity: item.quantity - item.cancelledQuantity, unitPrice: item.unitPrice, amount: item.amount })),
    extras: [
      ...summary.surcharges.map((surcharge) => ({ label: surcharge.label, detail: t('display.surchargeDetail', { quantity: surcharge.quantity }), amount: surcharge.amount })),
      ...summary.roomCharges.map((room) => ({
        label: t('display.roomService'),
        detail: `${room.room.name}\n${vietnamTimeRange(room.checkedInAt, room.checkedOutAt)}`,
        amount: room.amount,
      })),
    ],
    total: summary.amounts.total,
    method: state === 'AWAITING_BANK' ? 'BANK_TRANSFER' : method,
    qr: showQr ? { imageDataUrl: qr.imageDataUrl, transferContent: qr.transferContent, amount: qr.amount } : null,
  };
}

/** The display's state label (CD1). */
export function displayStateKey(state: CustomerDisplayState) {
  return `display.state.${state}` as const;
}

/** A channel message from another window, or null when it is not one this version understands. */
export function parseDisplayMessage(data: unknown): CustomerDisplayMessage | null {
  const parsed = customerDisplayMessageSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

/**
 * BH05 side of D7, outside React so it can be tested: publishes snapshots, answers a display's
 * `request` with the latest one, and sends idle when BH05 goes away (CD2), also when the tab
 * closes without React cleanup (`pagehide`). A page restored from the back/forward cache
 * (`pageshow`) publishes again. `page` is the window.
 */
export function createDisplayPublisher(page: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>, source: string) {
  const channel = new BroadcastChannel(customerDisplayChannel(source));
  let latest: CustomerDisplaySnapshot = idleSnapshot;
  const send = (snapshot: CustomerDisplaySnapshot) => channel.postMessage({ type: 'snapshot', snapshot } satisfies CustomerDisplayMessage);
  channel.onmessage = (event: MessageEvent) => {
    if (parseDisplayMessage(event.data)?.type === 'request') send(latest);
  };
  const hide = () => send(idleSnapshot);
  const show = () => send(latest);
  page.addEventListener('pagehide', hide);
  page.addEventListener('pageshow', show);
  return {
    publish(snapshot: CustomerDisplaySnapshot) {
      latest = snapshot;
      send(snapshot);
    },
    dispose() {
      page.removeEventListener('pagehide', hide);
      page.removeEventListener('pageshow', show);
      send(idleSnapshot);
      channel.close();
    },
  };
}
