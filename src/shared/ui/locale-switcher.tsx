'use client';

import { SegmentedControl, VisuallyHidden } from '@mantine/core';
import { useRouter } from 'next/navigation';
import { useTranslation } from 'react-i18next';
import { isLocale, localeCookie } from '@/shared/i18n/config';

const languages = [{ value: 'vi', label: 'Tiếng Việt' }, { value: 'en', label: 'English' }] as const;

export function LocaleSwitcher({ compact = false }: { compact?: boolean }) {
  const { t, i18n } = useTranslation();
  const router = useRouter();

  function changeLocale(value: string) {
    if (!isLocale(value)) return;
    document.cookie = localeCookie + '=' + value + '; Path=/; Max-Age=31536000; SameSite=Lax' +
      (location.protocol === 'https:' ? '; Secure' : '');
    document.documentElement.lang = value;
    void i18n.changeLanguage(value);
    router.refresh();
  }

  return (
    <SegmentedControl
      aria-label={t('language')}
      size={compact ? 'xs' : undefined}
      value={i18n.resolvedLanguage ?? 'vi'}
      onChange={changeLocale}
      data={languages.map(({ value, label }) => ({
        value,
        label: compact ? (
          <>
            <span aria-hidden="true">{value.toUpperCase()}</span>
            <VisuallyHidden>{label}</VisuallyHidden>
          </>
        ) : label,
      }))}
    />
  );
}
