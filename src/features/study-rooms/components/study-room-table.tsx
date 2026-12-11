'use client';

import { Button, Table, Tooltip, VisuallyHidden } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import type { StudyRoom } from '../types/study-room.types.ts';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import classes from './study-rooms.module.css';
import tableStyles from '@/shared/ui/data-table.module.css';

type StudyRoomTableProps = {
  rooms: StudyRoom[];
  onDetail: (room: StudyRoom) => void;
  onEdit: (room: StudyRoom) => void;
  onDelete: (room: StudyRoom) => void;
};

const rowButtonClassNames = { section: classes.rowButtonSection };
const tooltipEvents = { hover: true, focus: true, touch: true };

export function StudyRoomTable({ rooms, onDetail, onEdit, onDelete }: StudyRoomTableProps) {
  const { t } = useTranslation();
  const formatMoney = useFormatMoney();

  return (
    <Table.ScrollContainer minWidth={960} type="native" className={tableStyles.scroll}>
      <Table stickyHeader className={`${tableStyles.list} ${classes.table}`}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th className={classes.code}>{t('studyRooms.columns.code')}</Table.Th>
            <Table.Th className={classes.name}>{t('studyRooms.columns.name')}</Table.Th>
            <Table.Th className={classes.capacity}>{t('studyRooms.columns.capacity')}</Table.Th>
            <Table.Th className={classes.rate}>{t('studyRooms.columns.hourlyRate')}</Table.Th>
            <Table.Th className={classes.status}>{t('studyRooms.columns.status')}</Table.Th>
            <Table.Th className={classes.actions}>{t('studyRooms.columns.actions')}</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {rooms.length === 0 ? (
            <Table.Tr>
              <Table.Td colSpan={6} className={classes.empty}>{t('studyRooms.empty')}</Table.Td>
            </Table.Tr>
          ) : rooms.map((room) => (
            <Table.Tr key={room.id}>
              <Table.Td className={classes.code}>{room.code}</Table.Td>
              <Table.Td className={classes.name}><div className={classes.nameText} title={room.name}>{room.name}</div></Table.Td>
              <Table.Td className={classes.capacity}>{room.capacity}</Table.Td>
              <Table.Td className={classes.rate}>{formatMoney(room.hourlyRate)}</Table.Td>
              <Table.Td className={classes.status}>{t(`studyRooms.status.${room.status}`)}</Table.Td>
              <Table.Td className={classes.actions}>
                <div className={classes.rowActions}>
                  <Button variant="default" size="sm" classNames={rowButtonClassNames} px={8} leftSection={<CafeIcon name="eye" />} onClick={() => onDetail(room)} aria-label={t('studyRooms.rowAction', { action: t('studyRooms.actions.detail'), name: room.name })}>
                    {t('studyRooms.actions.detail')}
                  </Button>
                  <Button variant="default" size="sm" classNames={rowButtonClassNames} px={8} leftSection={<CafeIcon name="pencil" />} onClick={() => onEdit(room)} aria-label={t('studyRooms.rowAction', { action: t('studyRooms.actions.edit'), name: room.name })}>
                    {t('studyRooms.actions.edit')}
                  </Button>
                  <Tooltip label={t('studyRooms.deleteLocked')} disabled={!room.hasUsageHistory} events={tooltipEvents} withinPortal>
                    {/* data-disabled keeps the button focusable so keyboard and touch users can reach the reason. */}
                    <Button
                      variant="default"
                      size="sm"
                      classNames={rowButtonClassNames}
                      px={8}
                      leftSection={<CafeIcon name="trash" />}
                      data-disabled={room.hasUsageHistory || undefined}
                      aria-disabled={room.hasUsageHistory || undefined}
                      aria-describedby={room.hasUsageHistory ? `delete-locked-${room.id}` : undefined}
                      onClick={room.hasUsageHistory ? undefined : () => onDelete(room)}
                      aria-label={t('studyRooms.rowAction', { action: t('studyRooms.actions.delete'), name: room.name })}
                    >
                      {t('studyRooms.actions.delete')}
                    </Button>
                  </Tooltip>
                </div>
                {room.hasUsageHistory && <VisuallyHidden id={`delete-locked-${room.id}`}>{t('studyRooms.deleteLocked')}</VisuallyHidden>}
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}
