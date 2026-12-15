import Link from 'next/link';
import { Alert, Button, Stack } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { isUncertainProgramWrite, programErrorKey } from '../api/programs.api';
import { canEditOrDeleteDraft, type Program } from '../schemas/program.schema';

export function programWriteBlock(error: unknown, program?: Program | null, revision?: number | null) {
  if (isUncertainProgramWrite(error)) return 'uncertainWrite';
  if (error instanceof ApiError && error.code === 'PROGRAM_NOT_FOUND') return 'errors.PROGRAM_NOT_FOUND';
  if ((program && !canEditOrDeleteDraft(program)) ||
      (error instanceof ApiError && error.code === 'PROGRAM_CHANGE_REQUIRES_COORDINATION')) {
    return 'errors.PROGRAM_CHANGE_REQUIRES_COORDINATION';
  }
  if ((program && revision != null && program.revision !== revision) ||
      (error instanceof ApiError && error.code === 'STALE_PROGRAM')) return 'errors.STALE_PROGRAM';
  return null;
}

export function ProgramWriteError({ error, block, programId, onReload }: {
  error: unknown;
  block: ReturnType<typeof programWriteBlock>;
  programId?: number;
  onReload?: () => void;
}) {
  const { t } = useTranslation();
  if (!error && !block) return null;
  return (
    <Alert color="error" role="alert">
      <Stack gap="xs" align="flex-start">
        {t(block ? `events.programs.${block}` : programErrorKey(error), { defaultValue: t('auth.errors.generic') })}
        {block === 'errors.PROGRAM_CHANGE_REQUIRES_COORDINATION' && programId && (
          <Button component={Link} href={`/portal/events/${programId}?tab=overview`} variant="default" size="xs">
            {t('events.programs.reviewProgram')}
          </Button>
        )}
        {block === 'errors.STALE_PROGRAM' && onReload && (
          <Button size="xs" variant="default" onClick={onReload}>
            {t('events.programs.discardAndReload')}
          </Button>
        )}
      </Stack>
    </Alert>
  );
}
