import type { FixtureAccount } from '../../room-bookings/fixture.ts';
import type { FixtureRefundRequest, RefundFixtureState } from '../api/refund-fixture-state.ts';

/** Seeded staff who requested and decided the demo requests; the signed-in person is neither (F6 shows on their own). */
const requesters: FixtureAccount[] = [{ id: 2, name: 'Phạm Gia Minh' }, { id: 3, name: 'Đỗ Minh Khôi' }];

/**
 * Demo refund requests *(fixture)*: one in each of "Chờ duyệt", "Đã duyệt", "Chờ xử lý", "Đã hoàn" and
 * "Từ chối", from two seeded employees, on the seeded paid table and room orders. They are money-only
 * adjustments, so the preparation queue keeps its seeded units. The completed one is a cash refund of the
 * open shift, so the drawer and BH12 show "Hoàn tiền mặt".
 */
export function seedRefunds(state: RefundFixtureState) {
  const { payments, room, pos } = state;
  const minutesAgo = (minutes: number) => new Date(room.time() - minutes * 60_000).toISOString();
  const paidOrders = room.orders.filter((order) => order.status === 'PAID');
  const tableOrder = paidOrders.find((order) => order.serviceType === 'DINE_IN');
  const roomOrder = paidOrders.find((order) => order.rentalIds.length > 0);
  const shift = pos.shift.current;
  if (!tableOrder || !roomOrder || !shift) return;
  const allocation = (orderId: number) => state.allocationsOf(orderId)[0];

  function add(orderId: number, amount: number, reason: string, by: FixtureAccount, at: number, status: FixtureRefundRequest['status'], decision?: { by: FixtureAccount; basis: string; at: number }) {
    const source = allocation(orderId);
    const request: FixtureRefundRequest = {
      id: state.takeRequestId(), target: { kind: 'ALLOCATION', allocationId: source.id }, paymentId: source.paymentId, orderId, source: source.source,
      amount, items: [], reason, status, requestedBy: by, requestedAt: minutesAgo(at),
      decision: decision ? { by: decision.by, basis: decision.basis, at: minutesAgo(decision.at) } : null,
    };
    state.requests.push(request);
    return request;
  }

  function refund(request: FixtureRefundRequest, method: 'CASH' | 'BANK_TRANSFER', at: number, completed: boolean) {
    state.transactions.push({
      id: payments.takeTransactionId(), requestId: request.id, method, amount: request.amount, shiftId: shift!.id,
      status: completed ? 'SUCCEEDED' : 'PENDING', startedAt: minutesAgo(at), completedAt: completed ? minutesAgo(at) : null, bankReference: null,
    });
  }

  const [minh, khoi] = requesters;
  refund(add(roomOrder.id, 20_000, 'Phòng ồn do sửa chữa bên cạnh', khoi, 150, 'COMPLETED', { by: minh, basis: 'Đã xác minh với quản lý ca', at: 140 }), 'CASH', 130, true);
  add(roomOrder.id, 10_000, 'Khách đề nghị giảm giá', minh, 120, 'REJECTED', { by: khoi, basis: 'Không có lỗi từ quán', at: 110 });
  refund(add(roomOrder.id, 15_000, 'Máy lạnh hỏng 30 phút', minh, 90, 'APPROVED', { by: khoi, basis: 'Đúng quy định bồi hoàn', at: 80 }), 'BANK_TRANSFER', 70, false);
  add(tableOrder.id, 10_000, 'Đồ uống pha sai vị', khoi, 40, 'APPROVED', { by: minh, basis: 'Khách đã trả lại ly', at: 30 });
  add(tableOrder.id, 15_000, 'Khách phàn nàn món ra chậm', minh, 10, 'PENDING_APPROVAL');
}
