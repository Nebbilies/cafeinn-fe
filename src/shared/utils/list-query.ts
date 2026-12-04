/** Case- and diacritic-insensitive search text ("Phòng Mộc" matches "phong moc"). */
export function normalizeSearchText(value: string) {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLocaleLowerCase('vi').trim();
}

export type PageSlice<T> = { items: T[]; page: number; pageCount: number; start: number; end: number; total: number };

/** Returns one page, clamping the requested page into range (an empty list has one empty page). */
export function paginate<T>(items: readonly T[], page: number, pageSize: number): PageSlice<T> {
  const total = items.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(Math.max(1, page), pageCount);
  const offset = (current - 1) * pageSize;
  const pageItems = items.slice(offset, offset + pageSize);
  return { items: pageItems, page: current, pageCount, start: total ? offset + 1 : 0, end: offset + pageItems.length, total };
}
