'use client';

import { useEffect } from 'react';
import { CheckIcon, Notification } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { CafeIcon } from './cafe-icon';
import classes from './feedback-toast.module.css';

const autoCloseMs = 4000;

export type FeedbackMessage = { id: number; text: string; tone?: 'info' | 'success' | 'warning' };

const iconClass = {
  info: classes.infoIcon,
  success: classes.successIcon,
  warning: classes.warningIcon,
};

/** Short confirmation after a change; the live region stays mounted so screen readers announce it. */
export function FeedbackToast({ message, onClose }: { message: FeedbackMessage | null; onClose: () => void }) {
  const { t } = useTranslation();

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(onClose, autoCloseMs);
    return () => window.clearTimeout(timer);
  }, [message, onClose]);

  return (
    <div role="status" aria-live="polite" className={classes.toast}>
      {message && (
        <Notification
          key={message.id}
          role="presentation"
          icon={message.tone === 'success' ? <CheckIcon size={16} aria-hidden="true" /> : <CafeIcon name="info" size={20} />}
          classNames={{ icon: iconClass[message.tone ?? 'info'] }}
          withBorder
          onClose={onClose}
          closeButtonProps={{ 'aria-label': t('shared.dismiss') }}
        >
          {message.text}
        </Notification>
      )}
    </div>
  );
}
