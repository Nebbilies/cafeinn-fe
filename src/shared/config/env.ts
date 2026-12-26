import { z } from 'zod';

const apiUrl = z.string().refine((value) => {
  try {
    const { hostname, protocol } = new URL(value);
    // URL parsing normalizes IPv4 addresses. Match the same loopback hosts as the rewrite upstream.
    const loopback = hostname === 'localhost' || hostname === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(hostname);
    return protocol === 'https:' || (protocol === 'http:' && loopback);
  } catch {
    return false;
  }
}, 'NEXT_PUBLIC_API_BASE_URL must be an HTTPS URL or a loopback HTTP URL.');
export const publicEnvironment = {
  apiBaseUrl: z.union([z.literal('/api/v1'), apiUrl]).parse(
    process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1',
  ).replace(/\/+$/, ''),
};

/**
 * Serves study rooms, availability, bookings and rentals (BL-054 to BL-057) from the backend instead of the
 * fixture. Off by default. Live rentals use live payment and keep fixture receipt links hidden.
 */
export const liveRoomsEnabled = process.env.NEXT_PUBLIC_LIVE_ROOMS === 'true';

/** Serves the preparation queue (BH04, BL-059) from the backend instead of the fixture. Off by default. */
export const livePreparationEnabled = process.env.NEXT_PUBLIC_LIVE_PREPARATION === 'true';

/**
 * Serves the cashier shift, POS menu, service contexts and order entry (BL-058) from the backend instead of the
 * fixture. Off by default, and on only together with `livePreparationEnabled`: an order created in the backend
 * must reach the backend's preparation queue. POS payments follow the order source. Table release,
 * cancellation, refunds and receipts retain their existing fixture behavior.
 */
export const liveOrdersEnabled = process.env.NEXT_PUBLIC_LIVE_ORDERS === 'true' && livePreparationEnabled;

/** Enables backend shift management. Live consumers always read backend shift status. */
export const liveShiftsEnabled = process.env.NEXT_PUBLIC_LIVE_SHIFTS === 'true';

export const liveReceiptsEnabled = process.env.NEXT_PUBLIC_LIVE_RECEIPTS === 'true';
export const liveRefundsEnabled = process.env.NEXT_PUBLIC_LIVE_REFUNDS === 'true';

const printMode = process.env.NEXT_PUBLIC_LIVE_RECEIPT_PRINT;
export const liveReceiptPrint = liveReceiptsEnabled && (printMode === 'browser' || printMode === 'backend') ? printMode : null;
export const liveReceiptEmail = liveReceiptsEnabled && process.env.NEXT_PUBLIC_LIVE_RECEIPT_EMAIL === 'true';
