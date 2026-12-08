import { z } from 'zod';

export const cafeTimeZone = 'Asia/Ho_Chi_Minh';
const instant = z.iso.datetime({ offset: true });

export function currentPeriod(now = new Date()) {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: cafeTimeZone }).format(now);
  return { from: today.slice(0, 7) + '-01T00:00', to: today + 'T23:59' };
}

export function periodParams(
  period: { from: string; to: string },
  { inclusiveEnd = false, maxDays }: { inclusiveEnd?: boolean; maxDays?: number } = {},
) {
  const from = period.from + ':00+07:00';
  const to = period.to + ':00+07:00';
  if (!instant.safeParse(from).success || !instant.safeParse(to).success) return null;
  const duration = Date.parse(to) + 60_000 - Date.parse(from);
  if (duration <= 0 || (maxDays !== undefined && duration > maxDays * 86_400_000)) return null;
  // The UI includes the selected end minute. Collections and audit use an
  // exclusive upper bound; operational metrics use an inclusive one.
  const endMinute = new Date(Date.parse(to) + 60_000 + 7 * 3_600_000).toISOString().slice(0, 19);
  return new URLSearchParams({
    from,
    to: inclusiveEnd ? period.to + ':59.999+07:00' : endMinute + '+07:00',
  });
}
