import type { StudyRoom, StudyRoomStatus } from './types/study-room.types.ts';

/** Sorts of `GET /rooms`; `capacity.*` exist only in the fixture (the backend has none, D44). */
export const backendStudyRoomSorts = ['code.asc', 'code.desc', 'name.asc', 'name.desc', 'hourlyRate.asc', 'hourlyRate.desc'] as const;
export const fixtureOnlyStudyRoomSorts = ['capacity.asc', 'capacity.desc'] as const;
export const studyRoomSorts = [...backendStudyRoomSorts, ...fixtureOnlyStudyRoomSorts, 'id.asc'] as const;
export type StudyRoomSort = (typeof studyRoomSorts)[number];

/** The sorts the toolbar offers; capacity sorting is hidden when the backend serves the list. */
export function studyRoomSortOptions(live: boolean): readonly StudyRoomSort[] {
  return live ? backendStudyRoomSorts : [...backendStudyRoomSorts, ...fixtureOnlyStudyRoomSorts];
}

export const studyRoomPageSizes = [10, 25, 50] as const;
export type StudyRoomPageSize = (typeof studyRoomPageSizes)[number];

/**
 * Everything that changes the room list: sent in the request and in the query key. `capacity` is a
 * fixture-only filter (D44); the HTTP branch never sends it.
 */
export type StudyRoomCriteria = {
  page: number;
  pageSize: number;
  search: string;
  status: StudyRoomStatus | null;
  capacity: number | null;
  sort: StudyRoomSort;
};
export const emptyStudyRoomCriteria: StudyRoomCriteria = { page: 1, pageSize: 10, search: '', status: null, capacity: null, sort: 'code.asc' };

export function countActiveFilters({ capacity, status }: Pick<StudyRoomCriteria, 'capacity' | 'status'>) {
  return Number(capacity !== null) + Number(status !== null);
}

/** Translation key suffix of a sort: `hourlyRate.desc` → `hourlyRate-desc`. */
export const sortLabelKey = (sort: StudyRoomSort) => sort.replace('.', '-');

/** Next sequential code in the `P01` format, from the rooms it is given. */
export function nextStudyRoomCode(rooms: readonly Pick<StudyRoom, 'code'>[]) {
  const highest = rooms.reduce((max, room) => {
    const match = /^P(\d+)$/.exec(room.code);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `P${String(highest + 1).padStart(2, '0')}`;
}

type EditableValues = { code: string; name: string; capacity: number; hourlyRate: number; minimumDurationMinutes: number; amenities: string };

/** The fields of an edit that differ from the room, for `PATCH /rooms/:id`; empty when nothing changed (L4). */
export function studyRoomPatch(room: StudyRoom, input: EditableValues) {
  const patch: Partial<EditableValues> = {};
  if (input.code !== room.code) patch.code = input.code;
  if (input.name !== room.name) patch.name = input.name;
  if (input.capacity !== room.capacity) patch.capacity = input.capacity;
  if (input.hourlyRate !== room.hourlyRate) patch.hourlyRate = input.hourlyRate;
  if (input.minimumDurationMinutes !== room.minimumDurationMinutes) patch.minimumDurationMinutes = input.minimumDurationMinutes;
  if (input.amenities !== (room.amenities ?? '')) patch.amenities = input.amenities;
  return patch;
}

/** Hours and minutes of a duration in minutes, for display (L3). */
export function splitMinutes(minutes: number) {
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}

/**
 * The code field of the create dialog: the suggestion (L2) arrives after the dialog opened, so an untouched
 * field shows it, and a field the user has typed in keeps what they typed. The form is not remounted for it.
 */
export function codeFieldValue(field: { edited: boolean; typed: string }, suggestion: string): string {
  return field.edited ? field.typed : suggestion;
}
