'use client';

import { Alert, Box, Group, Paper, Stack, Text, Title } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { BrandLogo } from '@/shared/ui/brand-logo';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { ColorSchemeSwitcher } from '@/shared/ui/color-scheme-switcher';
import { LocaleSwitcher } from '@/shared/ui/locale-switcher';

// A token alone cannot identify the invitation and choice required by the email confirmation form.
export function PublicInvitationResponseView() {
  const { t } = useTranslation();
  return (
    <Box component="main" mih="100dvh" px="md" py="lg">
      <Stack maw={390} mx="auto" gap="lg">
        <Stack align="center" gap="sm">
          <BrandLogo height={72} />
          <Group justify="center" gap="xs" wrap="wrap">
            <LocaleSwitcher />
            <ColorSchemeSwitcher />
          </Group>
        </Stack>
        <Paper withBorder p="lg" radius="md">
          <Stack gap="md">
            <Title order={1} size="h3">{t('invitationPublic.legacyTitle')}</Title>
            <Text size="sm">{t('invitationPublic.legacyInstructions')}</Text>
            <Alert color="info" icon={<CafeIcon name="info" />}>
              {t('invitationPublic.changeContactNote')}
            </Alert>
          </Stack>
        </Paper>
      </Stack>
    </Box>
  );
}
