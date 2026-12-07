'use client';

import { useState } from 'react';
import {
  emptySelection, roomCellStates, selectCell,
  type CellRef, type CellStateOptions, type DaySlot, type Interval, type LocalDate, type RoomStatus, type SelectionContext, type SelectionState,
} from '../room-schedule';

/**
 * Two-tap grid selection. Changing `resetKey` (date and guest count) clears it, as the
 * specification requires, without an effect.
 */
export function useGridSelection(resetKey: string) {
  const [state, setState] = useState<{ key: string; value: SelectionState }>({ key: resetKey, value: emptySelection });
  const selection = state.key === resetKey ? state.value : emptySelection;
  return {
    selection,
    select: (cell: CellRef, context: SelectionContext) => setState((current) => ({
      key: resetKey,
      value: selectCell(current.key === resetKey ? current.value : emptySelection, cell, context),
    })),
    clear: () => setState({ key: resetKey, value: emptySelection }),
  };
}

/** True while every selected cell is still free after a refetch (someone else may have booked). */
export function isSelectionStillFree(
  selection: SelectionState,
  room: { status: RoomStatus; busy: readonly Interval[] } | undefined,
  date: LocalDate,
  slots: readonly DaySlot[],
  now: Date,
  options: CellStateOptions = {},
) {
  const range = selection.selection;
  if (!range || !room) return false;
  const cells = roomCellStates(room, date, slots, now, options);
  // A walk-in range may start at the current cell; once that cell has passed, the range is stale.
  return cells.slice(range.startIndex, range.endIndex + 1).every((cell, offset) => cell === 'free' || (offset === 0 && range.walkInOnly && cell === 'current'));
}
