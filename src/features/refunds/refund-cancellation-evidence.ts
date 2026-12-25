type Cancellation = {
  cancellation: { id: number; orderId: number; orderItemId: number; quantity: number };
  item: { id: number; orderId: number; cancelledQuantity: number };
  refundRequests: readonly { id: number; allocationId: number }[];
};

type Refund = {
  id: number;
  allocationId: number;
  targetSource: { kind: string; orderId: number | null };
  returnedItems: readonly { orderItemId: number; quantity: number }[] | null;
};

export function refundPreparationVerified(refund: Refund, evidence?: Cancellation) {
  if (!refund.returnedItems?.length) return true;
  if (!evidence || refund.targetSource.kind !== 'ORDER_ITEMS') return false;
  const { cancellation, item } = evidence;
  return evidence.refundRequests.some((request) => request.id === refund.id && request.allocationId === refund.allocationId)
    && cancellation.orderId === refund.targetSource.orderId
    && item.orderId === cancellation.orderId
    && item.id === cancellation.orderItemId
    && item.cancelledQuantity >= cancellation.quantity
    && refund.returnedItems.every((line) => line.orderItemId === item.id && line.quantity <= cancellation.quantity);
}
