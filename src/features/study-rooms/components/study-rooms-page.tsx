'use client';

import { useCallback, useState } from 'react';
import { Alert, Button, Paper } from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { useTranslation } from 'react-i18next';
import { liveRoomsEnabled } from '@/shared/config/env';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { PortalPageHeader } from '@/features/portal';
import type { StudyRoom, StudyRoomInput } from '../types/study-room.types.ts';
import { studyRoomFixtures } from '../fixtures/study-rooms.fixture.ts';
import {
  emptyStudyRoomCriteria, studyRoomPageSizes, studyRoomPatch, studyRoomSortOptions,
  type StudyRoomCriteria, type StudyRoomPageSize,
} from '../study-room-list.ts';
import { studyRoomErrorCode, studyRoomErrorKey } from '../api/study-rooms.queries';
import { useNextStudyRoomCode, useStudyRooms } from '../hooks/use-study-rooms';
import { useCreateStudyRoom, useDeleteStudyRoom, useExitMaintenance, useUpdateStudyRoom } from '../hooks/use-study-room-mutations';
import { StudyRoomToolbar } from './study-room-toolbar';
import { StudyRoomTable } from './study-room-table';
import { ListPagination, summarizeListPage } from '@/shared/ui/list-pagination';
import { StudyRoomFormModal } from './study-room-form-modal';
import { StudyRoomDeleteModal, StudyRoomDetailModal } from './study-room-dialogs';
import { EnterMaintenanceDialog } from './enter-maintenance-dialog';
import { FeedbackToast } from '@/shared/ui/feedback-toast';
import classes from './study-rooms.module.css';

type Dialog =
  | { kind: 'create' }
  | { kind: 'edit' | 'detail' | 'delete' | 'maintenance'; room: StudyRoom };

// The capacity filter and sort are fixture-only (D44); the HTTP switch of the rooms hides them.
// The backend has no capacity sort or filter (D44): they exist on the fixture only.
const capacityControls = !liveRoomsEnabled;
const capacityOptions = [...new Set(studyRoomFixtures.map((room) => room.capacity))].sort((a, b) => a - b);

/**
 * Admin screen "Phòng học và bảng giá" (Figma AD04). The list is one server page: search, status, sort
 * and paging travel in the request and the query key (L1).
 */
export function StudyRoomsPage() {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [debouncedSearch] = useDebouncedValue(search, 300);
  const [criteria, setCriteria] = useState(emptyStudyRoomCriteria);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [writeError, setWriteError] = useState<unknown>(null);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);

  const request: StudyRoomCriteria = { ...criteria, search: debouncedSearch.trim() };
  const list = useStudyRooms(request);
  const nextCode = useNextStudyRoomCode(dialog?.kind === 'create');
  const create = useCreateStudyRoom();
  const update = useUpdateStudyRoom();
  const remove = useDeleteStudyRoom();
  const exit = useExitMaintenance();

  // L1: when totals shrink (a delete, a narrower search), return to the last page that exists. React allows
  // this adjustment during render, guarded so that it runs once.
  const lastPage = list.data && !list.isPlaceholderData ? Math.max(1, list.data.pagination.totalPages) : null;
  if (lastPage !== null && criteria.page > lastPage) setCriteria((current) => ({ ...current, page: lastPage }));

  const closeDialog = () => { setDialog(null); setWriteError(null); };
  const closeToast = useCallback(() => setToast(null), []);
  const notify = (text: string) => setToast({ id: Date.now(), text });
  const change = (part: Partial<StudyRoomCriteria>) => setCriteria((current) => ({ ...current, ...part, page: 1 }));
  const errorKey = writeError ? studyRoomErrorKey(writeError) : null;

  const saveRoom = async (input: StudyRoomInput) => {
    setWriteError(null);
    try {
      if (dialog?.kind === 'edit') {
        const patch = studyRoomPatch(dialog.room, input);
        if (Object.keys(patch).length > 0) await update.mutateAsync({ id: dialog.room.id, body: patch });
      } else {
        await create.mutateAsync(input);
      }
    } catch (error) {
      setWriteError(error);
      throw error;
    }
    closeDialog();
    notify(t('studyRooms.saved'));
  };

  const deleteRoom = async (room: StudyRoom) => {
    setWriteError(null);
    try {
      await remove.mutateAsync(room.id);
    } catch (error) {
      setWriteError(error);
      throw error;
    }
    closeDialog();
    notify(t('studyRooms.deleted'));
  };

  const reopenRoom = async (room: StudyRoom) => {
    setWriteError(null);
    try {
      await exit.mutateAsync(room.id);
    } catch (error) {
      setWriteError(error);
      throw error;
    }
    closeDialog();
    notify(t('studyRooms.saved'));
  };

  const page = list.data;
  const summary = page ? summarizeListPage(page.pagination, page.items.length) : { page: criteria.page, pageCount: 1, start: 0, end: 0, total: 0 };
  const open = (kind: 'edit' | 'detail' | 'delete') => (room: StudyRoom) => { setWriteError(null); setDialog({ kind, room }); };

  return (
    <>
      <PortalPageHeader
        title={t('studyRooms.title')}
        actions={<Button size="sm" leftSection={<CafeIcon name="plus" />} onClick={() => { setWriteError(null); setDialog({ kind: 'create' }); }}>{t('studyRooms.add')}</Button>}
      />
      <div className={classes.workspace}>
        <Paper withBorder radius="md" className={classes.browser}>
          <StudyRoomToolbar
            search={search}
            onSearchChange={(value) => { setSearch(value); setCriteria((current) => ({ ...current, page: 1 })); }}
            sort={criteria.sort}
            onSortChange={(sort) => change({ sort })}
            filters={criteria}
            onFiltersChange={change}
            sortOptions={studyRoomSortOptions(!capacityControls)}
            capacityOptions={capacityControls ? capacityOptions : null}
          />
          {list.isError && !page ? (
            <Alert color="error" role="alert" m="md">
              {t(studyRoomErrorKey(list.error))}{' '}
              <Button variant="subtle" size="compact-sm" onClick={() => void list.refetch()}>{t('studyRooms.retry')}</Button>
            </Alert>
          ) : (
            <StudyRoomTable
              rooms={page?.items ?? []}
              loading={list.isPending}
              onDetail={open('detail')}
              onEdit={open('edit')}
              onDelete={open('delete')}
            />
          )}
          <ListPagination
            summary={summary}
            pageSize={criteria.pageSize as StudyRoomPageSize}
            pageSizes={studyRoomPageSizes}
            label={t('studyRooms.paginationLabel')}
            onPageChange={(next) => setCriteria((current) => ({ ...current, page: next }))}
            onPageSizeChange={(pageSize) => change({ pageSize })}
          />
        </Paper>
      </div>

      <StudyRoomFormModal
        opened={dialog?.kind === 'create' || dialog?.kind === 'edit'}
        room={dialog?.kind === 'edit' ? dialog.room : undefined}
        suggestedCode={dialog?.kind === 'create' ? nextCode.data ?? '' : ''}
        onSubmit={saveRoom}
        errorKey={errorKey}
        codeTaken={studyRoomErrorCode(writeError) === 'ROOM_CODE_EXISTS'}
        onClose={closeDialog}
      />
      <StudyRoomDetailModal
        room={dialog?.kind === 'detail' ? dialog.room : undefined}
        onClose={closeDialog}
        onEdit={(room) => { setWriteError(null); setDialog({ kind: 'edit', room }); }}
        onMaintenance={(room) => { setWriteError(null); setDialog({ kind: 'maintenance', room }); }}
        onReopen={reopenRoom}
        errorKey={errorKey}
      />
      <EnterMaintenanceDialog
        room={dialog?.kind === 'maintenance' ? dialog.room : undefined}
        onClose={closeDialog}
        onEntered={() => { closeDialog(); notify(t('studyRooms.saved')); }}
      />
      <StudyRoomDeleteModal room={dialog?.kind === 'delete' ? dialog.room : undefined} onClose={closeDialog} onConfirm={deleteRoom} errorKey={errorKey} />
      <FeedbackToast message={toast} onClose={closeToast} />
    </>
  );
}
