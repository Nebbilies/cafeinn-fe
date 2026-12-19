'use client';

import { useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { UnstyledButton } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import {
  daySlots, formatTime, minutesIntoDay, parseTime,
  type CellRef, type CellState, type LocalDate, type OpeningHours, type SelectionState,
} from '../room-schedule';
import { cellStatesOf } from '../room-availability-view';
import type { AvailabilityCell } from '../schemas/room-booking.schema';
import classes from './room-grid.module.css';

export type GridBlockTone = 'busy' | 'held' | 'in-use' | 'awaiting';
export type GridBlock = {
  key: string;
  start: string;
  end: string;
  label: string;
  secondaryLabel?: string;
  tone: GridBlockTone;
  /** Accessible description; blocks with `onClick` become buttons (staff booking blocks). */
  description?: string;
  onClick?: () => void;
};
/** A room of the availability page: its half-hour cells decide what can be selected; blocks only label stays on top. */
export type GridRoom = { id: number; code: string; name: string; capacity: number; slots: AvailabilityCell[]; blocks: GridBlock[] };

type RoomGridProps = {
  variant: 'guest' | 'staff';
  date: LocalDate;
  hours: OpeningHours;
  rooms: GridRoom[];
  now: Date;
  selection: SelectionState;
  label: string;
  /** Staff walk-in (D12): the started cell can begin a selection. Never set on the guest grid. */
  allowCurrentCell?: boolean;
  onCellSelect: (cell: CellRef, cells: CellState[]) => void;
};

/** "Phòng Mộc" → "Mộc", as the grid labels in the design ("P01 · Mộc"). */
export function shortRoomName(name: string) {
  return name.replace(/^Phòng\s+/i, '');
}

const geometry = {
  guest: { cell: 44, labels: 96, axisEvery: 1 },
  staff: { cell: 24, labels: 160, axisEvery: 2 },
} as const;

export function RoomGrid({ variant, date, hours, rooms, now, selection, label, allowCurrentCell = false, onCellSelect }: RoomGridProps) {
  const { t } = useTranslation();
  const slots = daySlots(hours);
  const open = parseTime(hours.opensAt);
  const span = parseTime(hours.closesAt) - open;
  const { cell, labels, axisEvery } = geometry[variant];
  const [focus, setFocus] = useState<{ row: number; index: number }>({ row: 0, index: 0 });
  const gridRef = useRef<HTMLDivElement>(null);
  const cellsByRoom = rooms.map((room) => cellStatesOf(room.slots, now, { allowCurrentCell }));
  const current = { row: Math.min(focus.row, Math.max(0, rooms.length - 1)), index: Math.min(focus.index, slots.length - 1) };

  const isSelected = (roomId: number, index: number) => {
    const range = selection.selection;
    if (range) return range.roomId === roomId && index >= range.startIndex && index <= range.endIndex;
    return selection.anchor?.roomId === roomId && selection.anchor.index === index;
  };

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, row: number, index: number) {
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0],
      Home: [0, -index], End: [0, slots.length - 1 - index],
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    const next = { row: Math.min(Math.max(row + move[0], 0), rooms.length - 1), index: Math.min(Math.max(index + move[1], 0), slots.length - 1) };
    setFocus(next);
    gridRef.current?.querySelector<HTMLButtonElement>(`[data-cell="${next.row}:${next.index}"]`)?.focus();
  }

  const style = { '--grid-cell': `${cell / 16}rem`, '--grid-labels': `${labels / 16}rem`, '--grid-slots': slots.length } as CSSProperties;
  const blockStyle = (block: GridBlock): CSSProperties | null => {
    const start = Math.max(minutesIntoDay(date, block.start), open) - open;
    const end = Math.min(minutesIntoDay(date, block.end), open + span) - open;
    if (end <= start) return null;
    // Percentages of the row, so blocks stay aligned when the cells stretch to fill a wide screen.
    return { left: `${(start / span) * 100}%`, width: `${((end - start) / span) * 100}%` };
  };

  return (
    <div className={classes.grid} data-variant={variant} style={style} role="group" aria-label={label} ref={gridRef}>
      <div className={classes.labels}>
        <div className={classes.cornerHeader}>{t('roomBookings.grid.room')}</div>
        {rooms.map((room) => (
          <div key={room.id} className={classes.roomLabel}>
            <span className={classes.roomName}>{shortRoomName(room.name)}</span>
            <span className={classes.roomCapacity}><strong>{room.code}</strong>{t('roomBookings.guests', { count: room.capacity })}</span>
          </div>
        ))}
      </div>
      <div className={classes.viewport}>
        <div className={classes.timeline}>
          <div className={classes.axis} aria-hidden="true">
            {slots.map((slot) => (
              <span key={slot.index} className={classes.axisLabel}>
                {slot.index % axisEvery === 0 ? slot.label : ''}
              </span>
            ))}
          </div>
          {rooms.map((room, row) => {
            const cells = cellsByRoom[row];
            return (
              <div key={room.id} className={classes.row}>
                <div className={classes.cells}>
                  {slots.map((slot, index) => {
                    const state = cells[index];
                    const selected = isSelected(room.id, index);
                    const stateLabel = t(`roomBookings.cell.${state}`);
                    return (
                      <UnstyledButton
                        key={slot.index}
                        className={classes.cell}
                        data-state={state}
                        data-selected={selected || undefined}
                        data-cell={`${row}:${index}`}
                        tabIndex={current.row === row && current.index === index ? 0 : -1}
                        aria-pressed={selected}
                        aria-label={`${room.code}, ${slot.label}–${formatTime(slot.endMinutes)}, ${stateLabel}`}
                        onFocus={() => setFocus({ row, index })}
                        onKeyDown={(event) => moveFocus(event, row, index)}
                        onClick={() => onCellSelect({ roomId: room.id, index }, cells)}
                      />
                    );
                  })}
                </div>
                {room.blocks.map((block) => {
                  const position = blockStyle(block);
                  if (!position) return null;
                  return block.onClick ? (
                    <UnstyledButton key={block.key} className={classes.block} data-tone={block.tone} style={position} onClick={block.onClick} aria-label={block.description ?? block.label} title={block.description}>
                      {block.label}{block.secondaryLabel && <small className={classes.blockState}>{block.secondaryLabel}</small>}
                    </UnstyledButton>
                  ) : (
                    <div key={block.key} className={classes.block} data-tone={block.tone} style={position} aria-hidden="true" title={block.description}>
                      {block.label}{block.secondaryLabel && <small className={classes.blockState}>{block.secondaryLabel}</small>}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

const legendItems = {
  guest: ['free', 'busy', 'selected'],
  staff: ['free', 'held', 'in-use', 'awaiting'],
} as const;

export function RoomGridLegend({ variant }: { variant: 'guest' | 'staff' }) {
  const { t } = useTranslation();
  return (
    <ul className={classes.legend} aria-label={t('roomBookings.legend.label')}>
      {legendItems[variant].map((item) => (
        <li key={item}><span className={classes.swatch} data-swatch={item} />{t(`roomBookings.legend.${item}`)}</li>
      ))}
    </ul>
  );
}
