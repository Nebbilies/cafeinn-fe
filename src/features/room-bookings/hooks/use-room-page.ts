'use client';

import { useState } from 'react';

/** The page of rooms under the grid (V2). Changing `resetKey` (date, guest count, window) returns to page 1 without an effect. */
export function useRoomPage(resetKey: string) {
  const [state, setState] = useState<{ key: string; page: number }>({ key: resetKey, page: 1 });
  const page = state.key === resetKey ? state.page : 1;
  return [page, (next: number) => setState({ key: resetKey, page: next })] as const;
}
