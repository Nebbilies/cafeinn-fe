'use client';

import { Box, Center, Image } from '@mantine/core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CafeIcon } from './cafe-icon';

export function CafeImage({ src, alt, ratio = '4 / 3', lazy = true }: {
  src?: string | null; alt: string; ratio?: string; lazy?: boolean;
}) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState<string>();
  return (
    <Box style={{ aspectRatio: ratio, overflow: 'hidden', background: 'var(--mantine-color-default-hover)' }}>
      {src && src !== failed ? (
        <Image src={src} alt={alt} w="100%" h="100%" fit="cover" loading={lazy ? 'lazy' : 'eager'} onError={() => setFailed(src)} />
      ) : (
        <Center h="100%" c="dimmed" role="img" aria-label={t('images.unavailable')}>
          <CafeIcon name="menu-book" size={28} />
        </Center>
      )}
    </Box>
  );
}
