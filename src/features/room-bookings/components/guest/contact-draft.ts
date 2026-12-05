import type { BookingContactValues } from '../../schemas/room-booking.schema';

// Contact details typed in KH09, kept in memory only (never in storage) so a guest sent back to
// the grid after a conflict does not retype them. Lost on reload by design.
let draft: Omit<BookingContactValues, 'guestCount'> | null = null;

export function saveContactDraft(values: BookingContactValues) {
  draft = { contactName: values.contactName, phone: values.phone, email: values.email };
}

export function contactDraft(guestCount: number): BookingContactValues {
  return { contactName: '', phone: '', email: '', ...draft, guestCount };
}
