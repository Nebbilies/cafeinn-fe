'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Badge, Box, Button, Center, Divider, Group, Loader, Paper, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { BrandLogo } from '@/shared/ui/brand-logo';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { ColorSchemeSwitcher } from '@/shared/ui/color-scheme-switcher';
import { LocaleSwitcher } from '@/shared/ui/locale-switcher';
import { invitationErrorKey, respondToInvitation } from '../api/invitations.api';
import {
  formatInvitationCode,
  isValidInvitationToken,
  type PublicInvitationOutcome,
  type PublicInvitationResponse,
} from '../schemas/invitation.schema';
import { formatVietnamDateTime, formatVietnamTime, formatVnd } from '../schemas/program.schema';

type ResponseState =
  | { kind: 'loading' }
  | { kind: 'invalid' }
  | { kind: 'error'; error: unknown }
  | { kind: 'resolved'; data: PublicInvitationResponse };

function outcomeAppearance(outcome: PublicInvitationOutcome): {
  color: string;
  titleKey: string;
  subtitleKey: string;
} {
  switch (outcome) {
    case 'ACCEPTED':
      return {
        color: 'success',
        titleKey: 'invitationPublic.acceptedTitle',
        subtitleKey: 'invitationPublic.acceptedSubtitle',
      };
    case 'DECLINED':
      return {
        color: 'warning',
        titleKey: 'invitationPublic.declinedTitle',
        subtitleKey: 'invitationPublic.declinedSubtitle',
      };
    case 'EXPIRED':
      return {
        color: 'error',
        titleKey: 'invitationPublic.expiredTitle',
        subtitleKey: 'invitationPublic.expiredSubtitle',
      };
    case 'SUPERSEDED':
      return {
        color: 'neutral',
        titleKey: 'invitationPublic.supersededTitle',
        subtitleKey: 'invitationPublic.supersededSubtitle',
      };
  }
}

/**
 * Standalone mobile-first (390px) public artist invitation response view (NS01 / NS01Decline / NS02).
 * Executes POST /api/v1/public/invitations/:token/respond once on client mount so email prefetchers
 * performing HEAD/GET requests cannot consume the token before the artist opens it.
 */
export function PublicInvitationResponseView({ token }: { token: string }) {
  const { t } = useTranslation();
  const validFormat = isValidInvitationToken(token);
  const [state, setState] = useState<ResponseState>(() =>
    validFormat ? { kind: 'loading' } : { kind: 'invalid' },
  );
  const triggeredTokenRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  const executeResponse = useCallback(async () => {
    if (!validFormat) {
      setState({ kind: 'invalid' });
      return;
    }
    setState({ kind: 'loading' });
    try {
      const data = await respondToInvitation(token);
      if (!mountedRef.current) return;
      setState({ kind: 'resolved', data });
    } catch (error) {
      if (!mountedRef.current) return;
      if (
        error instanceof ApiError &&
        (error.status === 404 || error.code === 'INVITATION_TOKEN_INVALID')
      ) {
        setState({ kind: 'invalid' });
        return;
      }
      setState({ kind: 'error', error });
    }
  }, [token, validFormat]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!validFormat) return;
    if (triggeredTokenRef.current === token) return;
    triggeredTokenRef.current = token;
    void executeResponse();
  }, [token, validFormat, executeResponse]);

  return (
    <Box component="main" mih="100dvh" px="md" py="lg">
      <Stack maw={390} mx="auto" gap="lg">
        <Group justify="space-between" align="center" wrap="nowrap">
          <BrandLogo height={72} />
          <Group gap="xs" wrap="nowrap">
            <LocaleSwitcher />
            <ColorSchemeSwitcher />
          </Group>
        </Group>

        {state.kind === 'loading' && (
          <Paper withBorder p="lg" radius="md">
            <Stack align="center" gap="md" py="md">
              <Loader size="md" />
              <Text size="sm" c="dimmed" ta="center" role="status">
                {t('invitationPublic.loading')}
              </Text>
            </Stack>
          </Paper>
        )}

        {state.kind === 'invalid' && (
          <Paper withBorder p="lg" radius="md">
            <Stack gap="md">
              <Badge color="error" variant="light" size="md" w="fit-content">
                {t('invitationPublic.invalidTitle')}
              </Badge>
              <Text fw={600} size="lg">
                {t('invitationPublic.invalidTitle')}
              </Text>
              <Text size="sm" c="dimmed">
                {t('invitationPublic.invalidSubtitle')}
              </Text>
              <Alert color="info" icon={<CafeIcon name="info" />}>
                {t('invitationPublic.changeContactNote')}
              </Alert>
            </Stack>
          </Paper>
        )}

        {state.kind === 'error' && (
          <Paper withBorder p="lg" radius="md">
            <Stack gap="md">
              <Alert color="error" role="alert" icon={<CafeIcon name="info" />}>
                {t(invitationErrorKey(state.error), { defaultValue: t('auth.errors.generic') })}
              </Alert>
              <Center>
                <Button variant="default" size="sm" onClick={() => void executeResponse()}>
                  {t('retry')}
                </Button>
              </Center>
              <Text size="xs" c="dimmed" ta="center">
                {t('invitationPublic.changeContactNote')}
              </Text>
            </Stack>
          </Paper>
        )}

        {state.kind === 'resolved' && (() => {
          const { outcome, alreadyResponded, invitation } = state.data;
          const ui = outcomeAppearance(outcome);
          const displayCode =
            invitation.code ??
            (invitation.id !== undefined ? formatInvitationCode(invitation.id) : null);

          return (
            <Paper withBorder p="lg" radius="md">
              <Stack gap="md">
                <Stack gap="xs">
                  <Badge color={ui.color} variant="dot" size="md" w="fit-content">
                    {t(`events.invitations.status.${outcome}`)}
                  </Badge>
                  <Text fw={700} size="lg">
                    {t(ui.titleKey)}
                  </Text>
                  <Text size="sm" c="dimmed">
                    {t(ui.subtitleKey)}
                  </Text>
                </Stack>

                {alreadyResponded && (
                  <Alert color="info" icon={<CafeIcon name="info" />}>
                    {t('invitationPublic.alreadyRespondedNote')}
                  </Alert>
                )}

                <Divider />

                <Stack gap="xs">
                  <Text fw={600} size="sm">
                    {t('invitationPublic.summaryTitle')}
                  </Text>

                  <Box component="dl" m={0} style={{ display: 'grid', gap: 'var(--mantine-spacing-xs)' }}>
                    <Box>
                      <Text component="dt" size="xs" c="dimmed">
                        {t('invitationPublic.programLabel')}
                      </Text>
                      <Text component="dd" m={0} size="sm" fw={500}>
                        {invitation.programName}
                      </Text>
                    </Box>

                    {displayCode && (
                      <Box>
                        <Text component="dt" size="xs" c="dimmed">
                          {t('invitationPublic.codeLabel')}
                        </Text>
                        <Text component="dd" m={0} size="sm">
                          {displayCode}
                        </Text>
                      </Box>
                    )}

                    <Box>
                      <Text component="dt" size="xs" c="dimmed">
                        {t('invitationPublic.artistLabel')}
                      </Text>
                      <Text component="dd" m={0} size="sm">
                        {invitation.artistName}
                      </Text>
                    </Box>

                    <Box>
                      <Text component="dt" size="xs" c="dimmed">
                        {t('invitationPublic.timeLabel')}
                      </Text>
                      <Text component="dd" m={0} size="sm">
                        {formatVietnamDateTime(invitation.startsAt)} –{' '}
                        {formatVietnamTime(invitation.endsAt)}
                      </Text>
                    </Box>

                    <Box>
                      <Text component="dt" size="xs" c="dimmed">
                        {t('invitationPublic.feeLabel')}
                      </Text>
                      <Text component="dd" m={0} size="sm" fw={500}>
                        {formatVnd(invitation.fee)}
                      </Text>
                    </Box>

                    <Box>
                      <Text component="dt" size="xs" c="dimmed">
                        {t('invitationPublic.contentLabel')}
                      </Text>
                      <Text component="dd" m={0} size="sm">
                        {invitation.content}
                      </Text>
                    </Box>
                  </Box>
                </Stack>

                <Divider />

                <Alert color="info" icon={<CafeIcon name="info" />}>
                  {t('invitationPublic.changeContactNote')}
                </Alert>
              </Stack>
            </Paper>
          );
        })()}
      </Stack>
    </Box>
  );
}
