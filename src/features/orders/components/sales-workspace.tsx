'use client';

import { useReducer } from 'react';
import { useSearchParams } from 'next/navigation';
import { useAddOrderItems, usePlaceOrder } from '../hooks/use-order-mutations';
import { draftReducer, emptyDraft, parsePosContext, type PosContext } from '../pos-view';
import { usesPosWorkspace } from '../table-sales-navigation';
import { PosPage } from './pos/pos-page';
import { TableBoard } from './table-board';

export function SalesWorkspace() {
  const params = useSearchParams();
  // The draft and its in-flight confirmation belong to Sales, including browser Back to the board.
  const [draft, dispatch] = useReducer(draftReducer, emptyDraft);
  const place = usePlaceOrder();
  const addItems = useAddOrderItems();
  const takeaway = params.get('new') === 'takeaway';
  const context: PosContext | null = parsePosContext(params) ?? (takeaway ? { serviceType: 'TAKEAWAY', orderId: null } : null);

  // Bind a context-free draft before the cart is first shown in a service context.
  if (draft.lines.length > 0 && draft.context === null && context !== null) dispatch({ type: 'bind', context });

  return usesPosWorkspace(params)
    ? <PosPage context={context} draft={draft} dispatch={dispatch} place={place} addItems={addItems} />
    : <TableBoard />;
}
