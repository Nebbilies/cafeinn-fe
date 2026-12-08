// Responses from the BL-064 backend contract, including partial evidence and
// a return against an order collected before the selected period.
const totals = {
  collected: '130000', refunded: '15000', net: '115000', orderCount: 2,
  fullyCollectedOrderCount: 1, partiallyCollectedOrderCount: 1, unclassifiedOrderCount: 0,
  averagePayment: '65000.00',
  sources: [
    { source: 'ORDER_ITEMS', collected: '60000', refunded: '15000', net: '45000' },
    { source: 'EVENT_SURCHARGE', collected: '20000', refunded: '0', net: '20000' },
    { source: 'ROOM_RENTAL', collected: '50000', refunded: '0', net: '50000' },
  ],
};

export const collectionResponse = {
  currency: 'VND', timeZone: 'Asia/Ho_Chi_Minh', viewerId: 1,
  generatedAt: '2026-12-08T00:00:00.000Z',
  filters: { from: '2026-12-01T00:00:00+07:00', to: '2027-01-01T00:00:00+07:00', groupBy: 'day' },
  dataStatus: 'MISSING_DATA', issues: ['MOVEMENT_EVIDENCE_MISSING'],
  summary: totals,
  buckets: [{ period: '2026-12-06', ...totals }],
  items: [
    { kind: 'COLLECTION', id: 1, transactionId: 1, orderId: 2, occurredAt: '2026-12-06T00:00:00.000Z', source: 'ORDER_ITEMS', method: 'CASH', shiftId: 1, amount: '60000' },
    { kind: 'REFUND', id: 1, transactionId: 3, orderId: 41, occurredAt: '2026-12-06T01:00:00.000Z', source: 'ORDER_ITEMS', method: 'BANK_TRANSFER', shiftId: 2, amount: '15000' },
  ],
  pagination: { page: 2, pageSize: 20, totalItems: 22, totalPages: 2 },
  bestSellingItems: {
    status: 'MISSING_DATA', items: [{ menuItemId: 5, name: 'Coffee', quantity: -1, salesValue: '-20000' }],
  },
};

export const metricsResponse = {
  averagePreparationMinutes: null,
  events: [{ name: 'Acoustic', bookings: 10, arrivals: 8, noShowRate: 0.2, revenue: 50000 }],
  roomUtilization: [{ room: 'Room 1', slot: '07:00', utilizationRate: 0.5 }],
  artists: [{ name: 'Artist 1', events: 1, attendance: 8, revenue: 50000 }],
  shifts: [{ shiftId: 1, countedCash: 95000, expectedCash: 100000, explanation: null }],
  dataStatus: 'MISSING_DATA', issues: ['PREPARATION_EVENTS_MISSING', 'SHIFT_OTHER_CASH_MOVEMENTS_UNAVAILABLE'],
};

export const auditSummaryResponse = {
  id: '9007199254740993', createdAt: '2026-12-06T12:00:00.000Z',
  actor: { id: 1, fullName: 'Admin' }, action: 'ROOM_EXTENDED', entityType: 'RoomRental', entityId: '7',
};

export const auditDetailResponse = {
  ...auditSummaryResponse,
  details: {
    oldExpectedCheckout: '2026-12-06T12:00:00.000Z', newExpectedCheckout: '2026-12-06T13:00:00.000Z',
    previous_expected_checkout_at: '2026-12-06T12:00:00.000Z', expected_checkout_at: '2026-12-06T13:00:00.000Z',
  },
  related: { orderIds: [31], transactionIds: [120, 135], shiftIds: [1, 2] },
};

export const auditPageResponse = {
  items: [auditSummaryResponse], pagination: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 },
};
