import { z } from 'zod';

export const calendarDate = z.iso.date().refine(value => value >= '1000-01-01');
export const reportPeriodSchema = z.strictObject({ fromDate: calendarDate, toDate: calendarDate })
  .refine(value => value.fromDate <= value.toDate, { path: ['toDate'] });

export function currentBusinessPeriod(now = new Date()) {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(now);
  return { fromDate: today.slice(0, 7) + '-01', toDate: today };
}

export function validOptionalDates(fromDate: string, toDate: string) {
  return (!fromDate || calendarDate.safeParse(fromDate).success)
    && (!toDate || calendarDate.safeParse(toDate).success)
    && (!fromDate || !toDate || fromDate <= toDate);
}
