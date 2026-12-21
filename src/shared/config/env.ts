import { z } from 'zod';

const apiUrl = z.url().refine((value) => ['http:', 'https:'].includes(new URL(value).protocol));
export const publicEnvironment = {
  apiBaseUrl: z.union([z.literal('/api/v1'), apiUrl]).parse(
    process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1',
  ).replace(/\/+$/, ''),
};

/**
 * Serves study rooms, availability and bookings (BL-054 to BL-056) from the backend instead of the fixture.
 * Off by default. Check-in, rentals and checkout (BL-057) have no endpoints yet, so their controls are
 * hidden while it is on. Read it in the API layer and in those BL-057 controls only.
 */
export const liveRoomsEnabled = process.env.NEXT_PUBLIC_LIVE_ROOMS === 'true';

/**
 * Serves the cashier shift, POS menu, service contexts and order entry (BL-058) from the backend instead of the
 * fixture. Off by default. Table orders, table release, cancellation, payments, refunds and preparation keep their
 * current behavior. Read it in the orders API layer only.
 */
export const liveOrdersEnabled = process.env.NEXT_PUBLIC_LIVE_ORDERS === 'true';
