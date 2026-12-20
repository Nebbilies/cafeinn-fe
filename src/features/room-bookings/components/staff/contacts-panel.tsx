'use client';

import { Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { formatTimeRange } from '../../room-schedule';
import type { StayContact } from '../../room-availability-view';
import classes from './staff.module.css';

/** "Liên hệ người đặt": code · room, name and phone for the day's stays (BH08, V6). */
export function ContactsPanel({ contacts }: { contacts: StayContact[] }) {
  const { t } = useTranslation();
  return (
    <section className={classes.contacts} aria-labelledby="room-contacts-title">
      <Text id="room-contacts-title" component="h2" size="sm" fw={500}>{t('roomBookings.staff.contacts')}</Text>
      {contacts.length === 0 ? (
        <Text size="sm" c="dimmed">{t('roomBookings.staff.noContacts')}</Text>
      ) : (
        <ul className={classes.contactList}>
          {contacts.map((contact) => (
            <li key={contact.key} className={classes.contactRow}>
              <span>{contact.bookingCode && <strong>{contact.bookingCode}</strong>}<span className={classes.secondary}>{contact.roomName}</span></span>
              <span>{formatTimeRange(contact.startsAt, contact.endsAt)}</span>
              <span>{contact.contactName}</span>
              <a href={`tel:${contact.phone.replace(/[\s.]/g, '')}`} className={classes.phone}>{contact.phone}</a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
