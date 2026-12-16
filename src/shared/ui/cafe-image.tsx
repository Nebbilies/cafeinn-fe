'use client';

import { Box, Center, Image } from '@mantine/core';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CafeIcon } from './cafe-icon';

export function CafeImage({ src, alt, ratio = '4 / 3', lazy = true }: {
  src?: string | File | null; alt: string; ratio?: string; lazy?: boolean;
}) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState<string | File>();
  // Scope the temporary URL to the mounted image, including a reopened draft.
  const previewFile = useCallback((image: HTMLImageElement | null) => {
    if (!image || !(src instanceof File)) return;
    const url = URL.createObjectURL(src);
    image.src = url;
    return () => URL.revokeObjectURL(url);
  }, [src]);
  return (
    <Box style={{ aspectRatio: ratio, overflow: 'hidden', background: 'var(--mantine-color-default-hover)' }}>
      {src && src !== failed ? (
        <Image src={typeof src === 'string' ? src : undefined} ref={typeof src === 'string' ? undefined : previewFile}
          alt={alt} w="100%" h="100%" fit="cover" loading={lazy ? 'lazy' : 'eager'} onError={() => setFailed(src)} />
      ) : (
        <Center h="100%" c="dimmed" role="img" aria-label={t('images.unavailable')}>
          <CafeIcon name="menu-book" size={28} />
        </Center>
      )}
    </Box>
  );
}
