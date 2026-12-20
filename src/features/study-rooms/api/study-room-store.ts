import { z } from 'zod';
import { ApiError } from '../../../shared/api/api-error.ts';
import { normalizeSearchText } from '../../../shared/utils/list-query.ts';
import type { FixtureState } from '../../room-bookings/fixture.ts';
import { intervalsOverlap, rentalStatus } from '../../room-bookings/fixture.ts';
import {
  createStudyRoomSchema, enterMaintenanceBodySchema, enterMaintenanceResultSchema, maintenanceImpactSchema, patchStudyRoomSchema,
  studyRoomPageSchema, studyRoomSchema,
  type CreateStudyRoomBody, type EnterMaintenanceBody, type EnterMaintenanceResult, type MaintenanceImpact, type PatchStudyRoomBody,
  type StudyRoom, type StudyRoomPage,
} from '../schemas/study-room.schema.ts';
import { studyRoomSorts, type StudyRoomCriteria, type StudyRoomSort } from '../study-room-list.ts';

/** Error with the backend's stable code (`INVALID_INPUT`, `ROOM_NOT_FOUND`, `ROOM_CODE_EXISTS`, …). */
export class StudyRoomError extends ApiError {}

const collator = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' });
const maxSearchLength = 50;

const comparators: Record<StudyRoomSort, (a: StudyRoom, b: StudyRoom) => number> = {
  'id.asc': (a, b) => a.id - b.id,
  'code.asc': (a, b) => collator.compare(a.code, b.code),
  'code.desc': (a, b) => collator.compare(b.code, a.code),
  'name.asc': (a, b) => collator.compare(a.name, b.name),
  'name.desc': (a, b) => collator.compare(b.name, a.name),
  'hourlyRate.asc': (a, b) => a.hourlyRate - b.hourlyRate,
  'hourlyRate.desc': (a, b) => b.hourlyRate - a.hourlyRate,
  'capacity.asc': (a, b) => a.capacity - b.capacity,
  'capacity.desc': (a, b) => b.capacity - a.capacity,
};

const criteriaSchema = z.object({
  page: z.int().min(1),
  pageSize: z.int().min(1).max(50),
  search: z.string().trim().max(maxSearchLength),
  status: z.enum(['ACTIVE', 'MAINTENANCE']).nullable(),
  capacity: z.int().min(1).max(255).nullable(),
  sort: z.enum(studyRoomSorts),
});

const invalid = () => new StudyRoomError(400, 'INVALID_INPUT');

/**
 * Fixture of the BL-054 room endpoints over the shared room state, answering the backend's shapes and
 * codes: `GET/POST /rooms`, `GET/PATCH/DELETE /rooms/:id`. The state's `rooms` hold the live rooms and
 * `deletedRooms` the soft-deleted ones, whose codes stay reserved.
 */
export function createStudyRoomStore(state: FixtureState) {
  const { rooms, deletedRooms, rentals, orders, policy, nowIso, time, heldBookings, expireHolds, occupiedIntervals } = state;

  const toDto = (room: (typeof rooms)[number]): StudyRoom => studyRoomSchema.parse({ ...room });
  const live = (id: number) => {
    const room = rooms.find((item) => item.id === id);
    if (!room) throw new StudyRoomError(404, 'ROOM_NOT_FOUND');
    return room;
  };
  const codeTaken = (code: string, exceptId: number | null) =>
    [...rooms, ...deletedRooms].some((room) => room.id !== exceptId && room.code === code);
  const parseBody = <T>(schema: z.ZodType<T>, body: unknown) => {
    const result = schema.safeParse(body);
    if (!result.success) throw invalid();
    return result.data;
  };
  const emptyToNull = <T extends { amenities?: string | null }>(body: T): T =>
    body.amenities === '' ? { ...body, amenities: null } : body;

  /** Why a room cannot be deleted, in the order the backend checks them; null when it can be. */
  function deleteBlocker(roomId: number) {
    expireHolds();
    const roomRentals = rentals.filter((rental) => rental.roomId === roomId);
    if (roomRentals.some((rental) => rentalStatus(rental) === 'IN_USE')) return 'ROOM_IN_USE';
    if (heldBookings().some((booking) => booking.roomId === roomId && Date.parse(booking.end) > time())) return 'ROOM_HAS_FUTURE_BOOKING';
    const unpaid = roomRentals.some((rental) => orders.some((order) => order.id === rental.orderId && order.status === 'OPEN'));
    if (unpaid) return 'ROOM_HAS_OUTSTANDING_CHARGE';
    return roomRentals.length > 0 ? 'ROOM_HAS_RENTAL_HISTORY' : null;
  }

  /** Held bookings that still hold the room: checkout not passed and the hold grace after the start not over (L6). */
  const holdingBookings = (roomId: number) => {
    expireHolds();
    return heldBookings()
      .filter((booking) => booking.roomId === roomId && Date.parse(booking.end) > time() && Date.parse(booking.start) + policy.holdExpiryMinutes * 60_000 > time())
      .sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.id - b.id);
  };
  const activeRentals = (roomId: number) => rentals.filter((rental) => rental.roomId === roomId && rentalStatus(rental) === 'IN_USE');

  return {
    /** GET /rooms?page&pageSize&search&status&sort (`capacity` is a fixture-only filter). */
    listStudyRooms(criteria: StudyRoomCriteria): StudyRoomPage {
      const { page, pageSize, search, status, capacity, sort } = parseBody(criteriaSchema, criteria);
      const term = normalizeSearchText(search);
      const matches = rooms.map(toDto)
        .filter((room) => !term || normalizeSearchText(room.code).includes(term) || normalizeSearchText(room.name).includes(term))
        .filter((room) => status === null || room.status === status)
        .filter((room) => capacity === null || room.capacity === capacity)
        .sort((a, b) => comparators[sort](a, b) || a.id - b.id);
      const offset = (page - 1) * pageSize;
      return studyRoomPageSchema.parse({
        items: matches.slice(offset, offset + pageSize),
        pagination: { page, pageSize, totalItems: matches.length, totalPages: Math.ceil(matches.length / pageSize) },
      });
    },

    /** GET /rooms/:id */
    getStudyRoom: (id: number): StudyRoom => toDto(live(id)),

    /** POST /rooms → 201. A new room is active. */
    createStudyRoom(body: CreateStudyRoomBody): StudyRoom {
      const input = emptyToNull(parseBody(createStudyRoomSchema, body));
      if (codeTaken(input.code, null)) throw new StudyRoomError(409, 'ROOM_CODE_EXISTS');
      const at = nowIso();
      const room = {
        id: Math.max(0, ...rooms.map((item) => item.id), ...deletedRooms.map((item) => item.id)) + 1,
        ...input, amenities: input.amenities ?? null, status: 'ACTIVE' as const, createdAt: at, updatedAt: at,
      };
      rooms.push(room);
      return toDto(room);
    },

    /** PATCH /rooms/:id: only the fields sent change; status is not accepted. */
    updateStudyRoom(id: number, body: PatchStudyRoomBody): StudyRoom {
      const room = live(id);
      const patch = emptyToNull(parseBody(patchStudyRoomSchema, body));
      if (patch.code !== undefined && codeTaken(patch.code, id)) throw new StudyRoomError(409, 'ROOM_CODE_EXISTS');
      Object.assign(room, patch, { updatedAt: nowIso() });
      return toDto(room);
    },

    /** DELETE /rooms/:id → 204. A soft delete: the code stays reserved and history is kept. */
    deleteStudyRoom(id: number): void {
      const room = live(id);
      const blocker = deleteBlocker(id);
      if (blocker) throw new StudyRoomError(409, blocker);
      rooms.splice(rooms.indexOf(room), 1);
      deletedRooms.push({ ...room, status: 'MAINTENANCE', updatedAt: nowIso() });
    },

    /** GET /rooms/:id/maintenance-impact */
    getMaintenanceImpact(id: number): MaintenanceImpact {
      const room = live(id);
      return maintenanceImpactSchema.parse({
        room: { id: room.id, code: room.code, name: room.name, status: room.status },
        bookings: holdingBookings(id).map((booking) => ({
          id: booking.id, contactName: booking.contactName, guestCount: booking.guestCount,
          manualContactPhone: booking.email === null ? booking.phone : null,
          expectedCheckinAt: booking.start, expectedCheckoutAt: booking.end,
        })),
        rentals: activeRentals(id).map((rental) => ({
          id: rental.id, contactName: rental.contactName, guestCount: rental.guestCount,
          checkedInAt: rental.checkedInAt, expectedCheckoutAt: rental.expectedCheckoutAt,
        })),
      });
    },

    /**
     * POST /rooms/:id/enter-maintenance: closes the room and resolves each held booking that still holds it
     * (transfer or cancel). Every check comes before the first write, so a refusal changes nothing (L7).
     */
    enterMaintenance(id: number, body: EnterMaintenanceBody): EnterMaintenanceResult {
      const room = live(id);
      const { resolutions } = parseBody(enterMaintenanceBodySchema, body);
      if (room.status === 'MAINTENANCE') throw new StudyRoomError(409, 'ROOM_ALREADY_IN_MAINTENANCE');
      if (activeRentals(id).length > 0) throw new StudyRoomError(409, 'ROOM_IN_USE');
      const holding = holdingBookings(id);
      const resolved = new Set(resolutions.map((item) => item.bookingId));
      if (holding.length !== resolutions.length || holding.some((booking) => !resolved.has(booking.id))) {
        throw new StudyRoomError(409, 'ROOM_MAINTENANCE_PLAN_CHANGED');
      }
      // Transfers planned so far also take their slots, so two bookings cannot land on one another.
      const planned = new Map<number, { start: string; end: string }[]>();
      for (const booking of holding) {
        const resolution = resolutions.find((item) => item.bookingId === booking.id)!;
        if (resolution.action !== 'TRANSFER') continue;
        const target = rooms.find((item) => item.id === resolution.targetRoomId);
        if (!target || target.id === id || target.status !== 'ACTIVE') throw new StudyRoomError(422, 'ROOM_UNAVAILABLE');
        if (booking.guestCount > target.capacity) throw new StudyRoomError(409, 'ROOM_CAPACITY_EXCEEDED');
        const taken = [...occupiedIntervals(target.id), ...(planned.get(target.id) ?? [])];
        if (taken.some((interval) => intervalsOverlap(interval, booking))) throw new StudyRoomError(409, 'BOOKING_SLOT_TAKEN');
        planned.set(target.id, [...(planned.get(target.id) ?? []), { start: booking.start, end: booking.end }]);
      }
      const manualContacts: EnterMaintenanceResult['manualContacts'] = [];
      for (const booking of holding) {
        const resolution = resolutions.find((item) => item.bookingId === booking.id)!;
        if (resolution.action === 'TRANSFER') booking.roomId = resolution.targetRoomId;
        else { booking.status = 'CANCELLED'; booking.cancelReason = resolution.reason; }
        if (booking.email === null) {
          const contact = { bookingId: booking.id, contactName: booking.contactName, phone: booking.phone };
          manualContacts.push(resolution.action === 'TRANSFER' ? { ...contact, action: 'TRANSFER', targetRoomId: resolution.targetRoomId } : { ...contact, action: 'CANCEL' });
        }
      }
      Object.assign(room, { status: 'MAINTENANCE', updatedAt: nowIso() });
      return enterMaintenanceResultSchema.parse({ manualContacts });
    },

    /** POST /rooms/:id/exit-maintenance → 204 */
    exitMaintenance(id: number): StudyRoom {
      const room = live(id);
      if (room.status !== 'MAINTENANCE') throw new StudyRoomError(409, 'ROOM_NOT_IN_MAINTENANCE');
      Object.assign(room, { status: 'ACTIVE', updatedAt: nowIso() });
      return toDto(room);
    },
  };
}

export type StudyRoomStore = ReturnType<typeof createStudyRoomStore>;
