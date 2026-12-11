'use client';

import { useSearchParams } from 'next/navigation';
import { usesPosWorkspace } from '../table-sales-navigation';
import { PosPage } from './pos/pos-page';
import { TableBoard } from './table-board';

export function SalesWorkspace() {
  const params = useSearchParams();
  return usesPosWorkspace(params) ? <PosPage /> : <TableBoard />;
}
