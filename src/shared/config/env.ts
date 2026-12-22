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
 * fixture. Off by default. While it is on, payment and receipt entries and the fixture links into BH10 are
 * hidden (no live payment yet). Read it in the API layer and in the approved visibility and label rules only.
 */
export const liveRoomsEnabled = process.env.NEXT_PUBLIC_LIVE_ROOMS === 'true';

/** Serves the preparation queue (BH04, BL-059) from the backend instead of the fixture. Off by default. */
export const livePreparationEnabled = process.env.NEXT_PUBLIC_LIVE_PREPARATION === 'true';

/**
 * Serves the cashier shift, POS menu, service contexts and order entry (BL-058) from the backend instead of the
 * fixture. Off by default, and on only together with `livePreparationEnabled`: an order created in the backend
 * must reach the backend's preparation queue. Table orders, table release, cancellation, payments, refunds and
 * rentals keep running on the fixture, so while it is on the POS hides every entry to them (the orders API layer
 * and the POS components read it).
 */
export const liveOrdersEnabled = process.env.NEXT_PUBLIC_LIVE_ORDERS === 'true' && livePreparationEnabled;
