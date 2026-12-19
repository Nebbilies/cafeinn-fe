import { maxResolutionReasonLength, type MaintenanceImpact, type MaintenanceResolution } from './schemas/study-room.schema.ts';

/** What the Admin chose for one held booking: another room, or a cancellation with a reason (L7). */
export type MaintenanceChoice = { action: 'TRANSFER'; targetRoomId: number | null } | { action: 'CANCEL'; reason: string };
export type MaintenanceChoices = Record<number, MaintenanceChoice>;

export const transferChoice = (targetRoomId: number | null): MaintenanceChoice => ({ action: 'TRANSFER', targetRoomId });
export const cancelChoice = (reason: string): MaintenanceChoice => ({ action: 'CANCEL', reason });

export type MaintenanceBlockReason = 'RENTAL_ACTIVE' | 'CHOICE_MISSING' | 'TARGET_MISSING' | 'REASON_MISSING' | 'REASON_TOO_LONG';

/** Whether the confirm button is off, and the translation suffix that says why (L6). The server decides the rest. */
export function maintenanceDraftState(impact: MaintenanceImpact, choices: MaintenanceChoices): { disabled: boolean; reason: MaintenanceBlockReason | null } {
  if (impact.rentals.length > 0) return { disabled: true, reason: 'RENTAL_ACTIVE' };
  for (const booking of impact.bookings) {
    const choice = choices[booking.id];
    if (!choice) return { disabled: true, reason: 'CHOICE_MISSING' };
    if (choice.action === 'TRANSFER' && choice.targetRoomId === null) return { disabled: true, reason: 'TARGET_MISSING' };
    if (choice.action === 'CANCEL') {
      const reason = choice.reason.trim();
      if (reason === '') return { disabled: true, reason: 'REASON_MISSING' };
      if (reason.length > maxResolutionReasonLength) return { disabled: true, reason: 'REASON_TOO_LONG' };
    }
  }
  return { disabled: false, reason: null };
}

/** The request body: one resolution per held booking in the preview, in its order. Choices for bookings that are gone are dropped. */
export function resolutionsOf(impact: MaintenanceImpact, choices: MaintenanceChoices): MaintenanceResolution[] {
  return impact.bookings.flatMap((booking): MaintenanceResolution[] => {
    const choice = choices[booking.id];
    if (!choice) return [];
    if (choice.action === 'TRANSFER') return choice.targetRoomId === null ? [] : [{ bookingId: booking.id, action: 'TRANSFER', targetRoomId: choice.targetRoomId }];
    return [{ bookingId: booking.id, action: 'CANCEL', reason: choice.reason.trim() }];
  });
}

/** After `ROOM_MAINTENANCE_PLAN_CHANGED` the preview is read again; choices for bookings that remain stay. */
export function choicesAfterReload(impact: MaintenanceImpact, choices: MaintenanceChoices): MaintenanceChoices {
  const remaining = new Set(impact.bookings.map((booking) => booking.id));
  return Object.fromEntries(Object.entries(choices).filter(([id]) => remaining.has(Number(id))));
}

const stayFormatter = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

function stayParts(instant: string) {
  const parts = Object.fromEntries(stayFormatter.formatToParts(new Date(instant)).map((part) => [part.type, part.value]));
  return { day: `${parts.day}/${parts.month}`, clock: `${parts.hour}:${parts.minute}` };
}

/** "05/12 14:00–16:00" for a stay in Vietnam time; "05/12 23:30 – 06/12 01:00" when it crosses midnight. */
export function formatStayWindow(start: string, end: string) {
  const from = stayParts(start);
  const to = stayParts(end);
  return from.day === to.day ? `${from.day} ${from.clock}–${to.clock}` : `${from.day} ${from.clock} – ${to.day} ${to.clock}`;
}

/**
 * "P04 · Phòng Gió" for the room a booking moved to. The server answers with the room id only, so the
 * name comes from the target list the Admin chose from; an id missing from it is shown as the id.
 */
export function targetRoomLabel(roomId: number, rooms: readonly { id: number; code: string; name: string }[] | undefined): string {
  const room = rooms?.find((item) => item.id === roomId);
  return room ? `${room.code} · ${room.name}` : String(roomId);
}
