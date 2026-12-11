import { parsePositiveId } from '../../shared/utils/url-id.ts';
import type { PosTable } from './schemas/order.schema.ts';

export const tableBoardPageSizes = [10, 25, 50] as const;
export const tableBoardStates = ['VACANT', 'OCCUPIED', 'PAID', 'INACTIVE'] as const;
type BoardState = (typeof tableBoardStates)[number];
export type TableBoardFilters = {
  area: number | null;
  state: BoardState | null;
  search: string;
  page: number;
  pageSize: (typeof tableBoardPageSizes)[number];
};

type Search = Pick<URLSearchParams, 'get'>;

export function usesPosWorkspace(params: Search) {
  return ['table', 'rental', 'order', 'new', 'choose'].some((key) => params.get(key) !== null);
}

export function tableBoardFilters(params: Search): TableBoardFilters {
  return {
    area: parsePositiveId(params.get('area')),
    state: tableBoardStates.find((state) => state === params.get('state')) ?? null,
    search: params.get('q')?.slice(0, 10) ?? '',
    page: parsePositiveId(params.get('page')) ?? 1,
    pageSize: tableBoardPageSizes.find((size) => String(size) === params.get('pageSize')) ?? 10,
  };
}

export function withTableBoardFilters(path: string, filters?: TableBoardFilters) {
  if (!filters) return path;
  const [pathname, existing] = path.split('?');
  const params = new URLSearchParams(existing);
  if (filters.area !== null) params.set('area', String(filters.area));
  if (filters.state !== null) params.set('state', filters.state);
  if (filters.search) params.set('q', filters.search);
  if (filters.page !== 1) params.set('page', String(filters.page));
  if (filters.pageSize !== 10) params.set('pageSize', String(filters.pageSize));
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

export function tableBoardPath(filters?: TableBoardFilters) {
  return withTableBoardFilters('/portal/sales', filters);
}

export function tableOrderPath(tableId: number, orderId?: number, filters?: TableBoardFilters) {
  const path = `/portal/sales/tables/${tableId}/orders`;
  return withTableBoardFilters(orderId === undefined ? path : `${path}?order=${orderId}`, filters);
}

export function tableAvailable(table: PosTable) {
  return table.status === 'ACTIVE' && table.area.status === 'ACTIVE';
}

export function tableServiceState(table: PosTable): Exclude<BoardState, 'INACTIVE'> {
  if (table.occupancy === 'OCCUPIED' && !table.openOrder && table.latestPaidOrder) return 'PAID';
  return table.occupancy;
}
