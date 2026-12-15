'use client';

import { Box, Button, FileButton, Stack, Text, UnstyledButton } from '@mantine/core';
import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { CafeIcon } from './cafe-icon';
import { CafeImage } from './cafe-image';
import classes from './image-picker.module.css';

export type ImageChange = File | null | undefined;
const accepted = ['image/jpeg', 'image/png', 'image/webp'];
const maxSizeMb = 5;
const maxSizeBytes = maxSizeMb * 1024 ** 2;

export function ImagePicker({ current, change, onChange, disabled, saving, ratio }: {
  current?: string | null; change: ImageChange; onChange: (change: ImageChange) => void;
  disabled?: boolean; saving?: boolean; ratio?: string;
}) {
  const { t } = useTranslation();
  const id = useId();
  const resetInput = useRef<() => void>(null);
  const [preview, setPreview] = useState<string>();
  const [error, setError] = useState<string>();
  const [over, setOver] = useState(false);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  function choose(file: File | null) {
    resetInput.current?.();
    if (file && (!accepted.includes(file.type) || file.size > maxSizeBytes)) {
      setError(t(file.size > maxSizeBytes ? 'images.tooLarge' : 'images.invalid'));
      return;
    }
    setError(undefined);
    setPreview(file ? URL.createObjectURL(file) : undefined);
    onChange(file ?? undefined);
  }

  function drop(event: DragEvent<HTMLButtonElement>) {
    event.preventDefault();
    setOver(false);
    if (disabled || !event.dataTransfer.files.length) return;
    if (event.dataTransfer.files.length > 1) {
      setError(t('images.oneFile'));
      return;
    }
    choose(event.dataTransfer.files[0]);
  }

  const file = change instanceof File ? change : null;
  const uri = file ? preview : change === null ? undefined : current;

  function removePreview() {
    if (file) {
      choose(null);
      return;
    }
    setError(undefined);
    setPreview(undefined);
    onChange(null);
  }

  return (
    <Stack gap="xs">
      <FileButton accept={accepted.join(',')} resetRef={resetInput} onChange={choose} disabled={disabled}>
        {(button) => (
          <UnstyledButton {...button} type="button" className={classes.zone} disabled={disabled}
            data-over={over || undefined} data-invalid={Boolean(error) || undefined} aria-invalid={Boolean(error)}
            aria-labelledby={`${id}-title`} aria-describedby={`${id}-limit${error ? ` ${id}-error` : ''}`}
            onDragOver={(event) => {
              if (!event.dataTransfer.types.includes('Files')) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
              setOver(!disabled);
            }}
            onDragLeave={(event) => {
              if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setOver(false);
            }}
            onDrop={drop}>
            <span className={classes.icon}><CafeIcon name="upload" size={21} /></span>
            <span>
              <Text id={`${id}-title`} component="span" display="block" size="sm" fw={600}>
                {t(uri ? 'images.replace' : 'images.choose')}
              </Text>
              <Text id={`${id}-limit`} component="span" display="block" size="xs" c="dimmed">
                {t('images.limit', { size: maxSizeMb })}
              </Text>
            </span>
          </UnstyledButton>
        )}
      </FileButton>
      {error && <Text id={`${id}-error`} role="alert" size="xs" c="error">{error}</Text>}
      {uri && (
        <div className={classes.preview}>
          <Box w={180} maw="100%"><CafeImage src={uri} alt={t('images.preview')} ratio={ratio} lazy={false} /></Box>
          <Stack className={classes.details} gap={4} align="flex-start">
            <Text size="sm" fw={600}>{t('images.preview')}</Text>
            <Button size="compact-xs" variant="subtle" color="error" bd="none" ps={0} pe={4} disabled={disabled}
              leftSection={<CafeIcon name="trash" size={14} />} title={file ? t('images.clearSelection') : undefined}
              onClick={removePreview}>{t('images.remove')}</Button>
            {saving ? <Text role="status" size="xs" c="dimmed">{t('images.saving')}</Text>
              : file && <Text size="xs" c="dimmed" title={file.name} truncate>{file.name}</Text>}
          </Stack>
        </div>
      )}
      {change === null && current && <Text size="xs" c="dimmed">{t('images.willRemove')}</Text>}
    </Stack>
  );
}
