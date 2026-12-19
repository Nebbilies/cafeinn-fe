import { z } from 'zod';
import { ApiError } from '../../../shared/api/api-error.ts';
import { normalizeSearchText } from '../../../shared/utils/list-query.ts';
import type { FixtureState } from '../../room-bookings/fixture.ts';
import { rentalStatus } from '../../room-bookings/fixture.ts';
import {
  createStudyRoomSchema, patchStudyRoomSchema, studyRoomPageSchema, studyRoomSchema,
  type CreateStudyRoomBody, type PatchStudyRoomBody, type StudyRoom, type StudyRoomPage,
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
  const { rooms, deletedRooms, rentals, orders, nowIso, time, heldBookings, expireHolds } = state;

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
  };
}

export type StudyRoomStore = ReturnType<typeof createStudyRoomStore>;
